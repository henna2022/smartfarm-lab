import { pick, type Lang } from "@/lib/lang";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// control/* 코드 셀 검사기 공용 마이크로 파서 — 소문자·한 칸 띄어쓰기·세미콜론까지
// 정확해야 통과하는 엄격한 한 줄(또는 두 줄) 문법 검사기들이 함께 쓰는 부품이다.
// 처음 어긋난 지점 하나만 짚고 정답은 알려주지 않는다는 원칙은 각 검사기가 그대로 유지하고,
// 여기서는 그 검사기들이 반복해서 쌓던 토큰 읽기·빈칸 검사·빈 토큰 안내·공백 정규화만 모은다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// PPT·판서·표·엑셀에서 복사할 때 섞일 수 있는 줄바꿈 없는 공백(nbsp 등)만 일반 공백으로
// 바꾼다 (검사 완화 아님 — 화면에서 눈으로 구분되지 않는 공백 문자만 정규화한다).
const SPACE_CHARS = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
// 탭(U+0009)까지 정규화하는 건 parseRuleCell.ts만의 의도적 확장이다 — 표·코드에디터·
// 엑셀에서 복사해 붙여넣을 때 and/or 앞뒤 구분자가 탭으로 들어오면, 정규화 없이는 andTypo·
// hasAnd 감지 정규식(전부 리터럴 ASCII 공백만 매칭)이 실패해 엉뚱한 안내로 샌다. 다른
// 검사기에서 탭까지 정규화하면 엄격 검사가 그만큼 완화되므로, opts.tabs로 켤 때만 적용한다.
const SPACE_CHARS_WITH_TABS = /[\t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
// 화면에 아무것도 그려지지 않는 제로폭 문자는 지운다(검사 완화 아님, 눈에 안 보이는 문자만).
const ZERO_WIDTH_CHARS = /[\u200B-\u200D\u2060\uFEFF]/g;

export function normalizeSpaces(s: string, opts?: { tabs?: boolean }): string {
  return s.replace(ZERO_WIDTH_CHARS, "").replace(opts?.tabs ? SPACE_CHARS_WITH_TABS : SPACE_CHARS, " ");
}

/** 코드 글자와 눈으로 구분되지 않는 문자(전각 ASCII U+FF01~FF5E, 스마트 따옴표, 줄표류)가 섞여 있으면
 *  첫 글자를 짚어 키보드의 반각 글자로 바꾸라는 안내 [ko, en]. 없으면 null.
 *  한글 IME 전각 모드·문서 복사(자동 교정 따옴표·줄표)에서 섞이는 부류다. 통과 여부는 바꾸지 않고
 *  원인만 짚는다(검사 완화 아님). */
const LOOKALIKES: Record<string, string> = {
  "\u2018": "'", "\u2019": "'", "\u201A": "'", "\u201B": "'",
  "\u201C": '"', "\u201D": '"', "\u201E": '"', "\u201F": '"',
  "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2212": "-",
};
export function fullwidthHint(s: string): [string, string] | null {
  const m = /[\uFF01-\uFF5E\u2018-\u201F\u2010-\u2015\u2212]/.exec(s);
  if (!m) return null;
  const fw = m[0];
  const half = LOOKALIKES[fw] ?? String.fromCharCode(fw.charCodeAt(0) - 0xfee0);
  return [
    `「${fw}」는 코드에서 쓰는 「${half}」와 다른 글자예요(전각 입력이나 문서 복사에서 섞여요). 영문 입력 상태에서 「${half}」를 직접 쳐요.`,
    `"${fw}" isn't the "${half}" that code uses (it sneaks in from full-width input or copied documents). Switch to English input and type "${half}" yourself.`,
  ];
}

/** 공백에서 끊기는 다음 토큰을 읽는다 — iRef.i부터 다음 빈칸(또는 문자열 끝) 전까지 */
export function makeWord(s: string, iRef: { i: number }) {
  return () => (/^[^\s]+/.exec(s.slice(iRef.i)) ?? [""])[0];
}

// 문장이 예상보다 일찍 끝나 캡처한 토큰이 빈 문자열이면 "잘못된 부분: 「」"(빈 따옴표)로
// 보이는 대신, 뭐가 빠졌는지 알려준다 (실기 검증에서 발견된 오류)
export function gotClause(w: string): [string, string] {
  return w.length > 0
    ? [`잘못된 부분: 「${w}」`, `Wrong part: "${w}"`]
    : ["여기에 와야 할 내용이 빠져 있어요.", "There's nothing here: something is missing."];
}

/** 다음 글자가 "정확히 한 칸" 공백인지 검사하는 공용 헬퍼.
 *  msgs로 문장이 아직 안 끝났을 때(unfinished)·빈칸이 두 개 이상일 때(doubleSpace) 안내문을
 *  바꿔 끼울 수 있다 — 생략하면 "세미콜론까지 마저 써요" 계열의 기본 문구를 쓴다.
 *  msgs.style 은 빈칸 안내(한 칸 없음·두 칸 이상) 앞에 붙는 말이다. SQL 처럼 빈칸 개수가 문법이 아니라
 *  수업 표기 약속인 검사기가 「표기 약속: 」을 붙인다(문장 미완성 안내에는 안 붙는다).
 *  (「${label}」 뒤에 빈칸 한 칸이 필요해요 안내는 모든 검사기가 공유해 여기선 바꿀 수 없다.) */
export function makeSpaceAfter(
  s: string,
  iRef: { i: number },
  lang: Lang,
  msgs?: {
    unfinished?: { ko: string; en: string };
    doubleSpace?: { ko: string; en: string };
    style?: { ko: string; en: string };
  }
) {
  const styled = (ko: string, en: string) => pick(lang, (msgs?.style?.ko ?? "") + ko, (msgs?.style?.en ?? "") + en);
  return (label: string, labelEn: string = label): string | null => {
    if (iRef.i >= s.length) {
      const u = msgs?.unfinished;
      return u
        ? pick(lang, u.ko, u.en)
        : pick(
            lang,
            "문장이 아직 끝나지 않았어요. 세미콜론(;)까지 마저 써요.",
            "The statement isn't finished yet. Write all the way to the semicolon (;)."
          );
    }
    if (s[iRef.i] !== " ")
      return styled(`「${label}」 뒤에 빈칸 한 칸이 필요해요.`, `Add one space after "${labelEn}".`);
    iRef.i += 1;
    if (s[iRef.i] === " ") {
      const d = msgs?.doubleSpace;
      return d
        ? styled(d.ko, d.en)
        : styled(
            `띄어쓰기는 한 칸만 써요. 「${label}」 뒤에 빈칸이 두 개 이상이에요.`,
            `Use just one space. There are two or more spaces after "${labelEn}".`
          );
    }
    return null;
  };
}
