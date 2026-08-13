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

export function normalizeSpaces(s: string, opts?: { tabs?: boolean }): string {
  return s.replace(opts?.tabs ? SPACE_CHARS_WITH_TABS : SPACE_CHARS, " ");
}

/** 공백에서 끊기는 다음 토큰을 읽는다 — iRef.i부터 다음 빈칸(또는 문자열 끝) 전까지 */
export function makeWord(s: string, iRef: { i: number }) {
  return () => (/^[^\s]+/.exec(s.slice(iRef.i)) ?? [""])[0];
}

// 문장이 예상보다 일찍 끝나 캡처한 토큰이 빈 문자열이면 "지금 입력: 「」"(빈 따옴표)로
// 보이는 대신, 뭐가 빠졌는지 알려준다 (실기 검증에서 발견된 오류)
export function gotClause(w: string): [string, string] {
  return w.length > 0
    ? [`지금 입력: 「${w}」`, `You typed: "${w}"`]
    : ["여기에 와야 할 내용이 빠져 있어요.", "There's nothing here — something is missing."];
}

/** 다음 글자가 "정확히 한 칸" 공백인지 검사하는 공용 헬퍼.
 *  msgs로 문장이 아직 안 끝났을 때(unfinished)·빈칸이 두 개 이상일 때(doubleSpace) 안내문을
 *  바꿔 끼울 수 있다 — 생략하면 "세미콜론까지 마저 써요" 계열의 기본 문구를 쓴다.
 *  (「${label}」 뒤에 빈칸 한 칸이 필요해요 안내는 모든 검사기가 공유해 여기선 바꿀 수 없다.) */
export function makeSpaceAfter(
  s: string,
  iRef: { i: number },
  lang: Lang,
  msgs?: {
    unfinished?: { ko: string; en: string };
    doubleSpace?: { ko: string; en: string };
  }
) {
  return (label: string, labelEn: string = label): string | null => {
    if (iRef.i >= s.length) {
      const u = msgs?.unfinished;
      return u
        ? pick(lang, u.ko, u.en)
        : pick(
            lang,
            "문장이 아직 끝나지 않았어요 — 세미콜론(;)까지 마저 써요.",
            "The statement isn't finished yet — write all the way to the semicolon (;)."
          );
    }
    if (s[iRef.i] !== " ")
      return pick(lang, `「${label}」 뒤에 빈칸 한 칸이 필요해요.`, `Add one space after "${labelEn}".`);
    iRef.i += 1;
    if (s[iRef.i] === " ") {
      const d = msgs?.doubleSpace;
      return d
        ? pick(lang, d.ko, d.en)
        : pick(
            lang,
            `띄어쓰기는 한 칸만 써요 — 「${label}」 뒤에 빈칸이 두 개 이상이에요.`,
            `Use just one space — there are two or more spaces after "${labelEn}".`
          );
    }
    return null;
  };
}
