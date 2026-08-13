import { pick, type Lang } from "@/lib/lang";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// F10 — 판정 코드 2줄 게이트: 학생이 직접 타이핑한 두 줄을 엄격하게 검사한다
//   ▸ 정답(값 치환 없이 모두에게 글자 그대로 동일):
//       const shot = webcam.capture();
//       const result = model.predict(shot);
//   ▸ STEP 3 checkEduSql과 같은 엄격성 — 소문자·띄어쓰기 한 칸·세미콜론까지 정확해야
//     통과하고, 처음 어긋난 지점을 짚어 주는 오류 메시지로 스스로 고치게 한다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
export type CodeCheck = { ok: true } | { ok: false; error: string };

function checkCodeLine(
  raw: string,
  lineNo: 1 | 2,
  varName: string,
  callExpr: string,
  lang: Lang = "ko"
): CodeCheck {
  const err = (error: string): CodeCheck => ({ ok: false, error });
  const m = (ko: string, en: string): CodeCheck => err(pick(lang, ko, en));
  const s = raw;
  let i = 0;
  const word = () => (/^[^\s]+/.exec(s.slice(i)) ?? [""])[0];
  // 문장이 예상보다 일찍 끝나 캡처한 토큰이 빈 문자열이면 "지금 입력: 「」"(빈 따옴표)로
  // 보이는 대신, 뭐가 빠졌는지 알려준다 (yolo parseConfigCell의 gotClause 패턴)
  const gotClause = (w: string): [string, string] =>
    w.length > 0
      ? [`지금 입력: 「${w}」`, `You typed: "${w}"`]
      : ["여기에 와야 할 내용이 빠져 있어요.", "There's nothing here — something is missing."];
  const spaceAfter = (label: string, labelEn: string = label): string | null => {
    if (i >= s.length)
      return pick(
        lang,
        `${lineNo}번째 줄이 아직 끝나지 않았어요 — 세미콜론(;)까지 마저 써요.`,
        `Line ${lineNo} isn't finished yet — write all the way to the semicolon (;).`
      );
    if (s[i] !== " ")
      return pick(lang, `「${label}」 뒤에 빈칸 한 칸이 필요해요.`, `Add one space after "${labelEn}".`);
    i += 1;
    if (s[i] === " ")
      return pick(
        lang,
        `띄어쓰기는 한 칸만 써요 — 「${label}」 뒤에 빈칸이 두 개 이상이에요.`,
        `Use just one space — there are two or more spaces after "${labelEn}".`
      );
    return null;
  };

  // 1) const
  {
    const w = word();
    if (w !== "const") {
      if (w.toLowerCase() === "const")
        return m(
          `키워드는 소문자로 써요. 지금 입력: 「${w}」`,
          `Write the keyword in lowercase. You typed: "${w}"`
        );
      const [tk, te] = gotClause(w);
      return m(
        `${lineNo}번째 줄은 const로 시작해야 해요. ${tk}`,
        `Line ${lineNo} should start with const. ${te}`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter("const");
    if (e) return err(e);
  }

  // 2) 변수 이름
  {
    const w = word();
    if (w !== varName) {
      const bare = w.split("=")[0];
      if (bare === varName && w.length > varName.length)
        return m(
          `등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`,
          `Put one space on each side of the equals sign (=). You typed: "${w}"`
        );
      const [tk, te] = gotClause(w);
      return m(
        `변수 이름은 ${varName}이어야 해요. ${tk}`,
        `The variable name should be ${varName}. ${te}`
      );
    }
    i += w.length;
  }
  {
    const e = spaceAfter(varName);
    if (e) return err(e);
  }

  // 3) =
  if (s[i] !== "=") {
    const [tk, te] = gotClause(word());
    return m(
      `${varName} 다음에는 등호(=)가 와야 해요. ${tk}`,
      `An equals sign (=) should come after ${varName}. ${te}`
    );
  }
  i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 4) 호출식 (세미콜론이 공백 없이 바로 붙어 있으면 함께 잡히므로 떼어낸다)
  {
    const w = word();
    const bareCall = w.endsWith(";") ? w.slice(0, -1) : w;
    if (bareCall !== callExpr) {
      if (bareCall.toLowerCase() === callExpr.toLowerCase())
        return m(
          `알파벳 대소문자까지 정확히 맞춰 써요. 지금 입력: 「${w}」`,
          `Match uppercase and lowercase letters exactly. You typed: "${w}"`
        );
      // 괄호 안에 빈칸을 넣으면 word()가 그 앞에서 끊겨 「model.predict(」 처럼 잘린 인용이
      // 나가고, 무엇이 잘못됐는지 안 보인다. 괄호 안 빈칸을 따로 짚어 준다.
      const restOfLine = s.slice(i).split("\n")[0];
      // 괄호 앞이든 안이든 빈칸이 들어가면 word()가 그 앞에서 끊겨 「webcam.capture」 처럼
      // 잘린 인용이 나가고 무엇이 잘못됐는지 안 보인다. 빈칸만 지우면 정답이 되는 경우를 짚는다.
      // 실제로 호출식 안에 빈칸이 있을 때만 — `webcam.capture();;` 처럼 빈칸이 하나도
      // 없는 입력에서도 공백 제거 비교는 참이 되어 엉뚱한 안내가 나갔다.
      const callRegion = restOfLine.slice(0, (restOfLine.indexOf(")") + 1) || restOfLine.length);
      if (restOfLine.replace(/\s+/g, "").startsWith(callExpr) && /\s/.test(callRegion))
        // 점 앞뒤·여는 괄호 뒤·닫는 괄호 앞 등 호출식 어디에 빈칸이 있어도 이 조건은 참이
        // 된다 — "함수 이름과 괄호 사이"로 위치를 못박으면 실제 빈칸 자리와 다른 곳을
        // 가리킬 수 있다. 정답 전체를 보여 주므로 위치를 짚지 않아도 고칠 수 있다.
        return m(
          `빈칸 없이 붙여 써요: ${callExpr}; 지금 입력: 「${restOfLine.trim()}」`,
          `Write it with no spaces at all: ${callExpr}; You typed: "${restOfLine.trim()}"`
        );
      const [tk, te] = gotClause(w);
      return m(
        `${lineNo}번째 줄은 ${callExpr}; 이어야 해요. ${tk}`,
        `Line ${lineNo} should be ${callExpr};. ${te}`
      );
    }
    i += bareCall.length;
  }

  // 5) 세미콜론 — 앞에 공백 없이 바로 붙여야 한다
  if (i >= s.length)
    return m(
      `문장은 세미콜론(;)으로 끝나야 해요.`,
      `The statement must end with a semicolon (;).`
    );
  if (s[i] !== ";") {
    if (s[i] === " ")
      return m(
        "세미콜론(;)은 띄지 않고 바로 앞 글자 뒤에 붙여 써요.",
        "Don't add a space before the semicolon (;) — put it right after."
      );
    return m(
      `${lineNo}번째 줄은 세미콜론(;)으로 끝나야 해요. 지금 입력: 「${s.slice(i, i + 8)}」`,
      `Line ${lineNo} must end with a semicolon (;). You typed: "${s.slice(i, i + 8)}"`
    );
  }
  i += 1;

  if (i < s.length)
    return m(
      `세미콜론 뒤에는 아무것도 쓰지 않아요. 지금 입력: 「${s.slice(i).trim()}」`,
      `Don't write anything after the semicolon. You typed: "${s.slice(i).trim()}"`
    );

  return { ok: true };
}

export function checkCameraCode(input: string, lang: Lang = "ko"): CodeCheck {
  const err = (error: string): CodeCheck => ({ ok: false, error });
  const m = (ko: string, en: string): CodeCheck => err(pick(lang, ko, en));
  // PPT·판서를 옮길 때 섞일 수 있는 줄바꿈 없는 공백(nbsp)만 일반 공백으로 (검사 완화 아님)
  const raw = input.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ");
  if (!raw.trim())
    return m(
      "화면(또는 판서)의 코드 두 줄을 그대로 입력한 뒤 실행을 눌러요.",
      "Type the two lines of code from the screen (or board) exactly, then press Run."
    );
  const body = raw.replace(/[\r\n]+$/, ""); // 끝의 빈 줄(마지막 Enter)만 허용
  const lines = body.split("\n").map((l) => l.trim());
  if (lines.length < 2)
    return m(
      "한 줄에 한 문장씩, 두 줄로 나눠 써요. Enter로 줄을 바꿔요.",
      "Write one statement per line, on two lines. Press Enter to start a new line."
    );
  if (lines.length > 2)
    return m(
      "정확히 두 줄만 입력해요 — 지금은 줄이 그보다 많아요.",
      "Type exactly two lines — you currently have more than that."
    );

  const r1 = checkCodeLine(lines[0], 1, "shot", "webcam.capture()", lang);
  if (!r1.ok) return r1;
  const r2 = checkCodeLine(lines[1], 2, "result", "model.predict(shot)", lang);
  if (!r2.ok) return r2;
  return { ok: true };
}

// 붙여넣어 실행(구제) 버튼이 채워 넣는 정답 — 검사기가 요구하는 것과 글자 그대로 같다
export const CAMERA_CODE_ANSWER =
  "const shot = webcam.capture();\nconst result = model.predict(shot);";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// F11(심화) — HOLD 상수 셀 검사기: const HOLD = 0.75; 형태의 한 줄만 허용
//   ▸ 이 화면 한정 "표시용" 판단보류 기준만 바꾼다 — 저장·채점 기준(HOLD_THRESHOLD=75,
//     lib/trainer.ts 와 동일)은 이 화면에서도 불변이다. camera_frames.note 는 항상
//     그 진짜 기준으로 저장된다(capture() 참고).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
export const HOLD_CELL_MIN = 0.05;
export const HOLD_CELL_MAX = 0.99;
export type HoldCheck =
  | { ok: true; pct: number; clamped: boolean }
  | { ok: false; error: string };

export function checkHoldCell(input: string, lang: Lang = "ko"): HoldCheck {
  const err = (error: string): HoldCheck => ({ ok: false, error });
  const m = (ko: string, en: string): HoldCheck => err(pick(lang, ko, en));
  const s = input.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ").trim();
  if (!s) return m("코드를 입력한 뒤 실행을 눌러요.", "Type the code, then press Run.");
  if (s.includes("\n")) return m("한 줄로 이어 써요.", "Write it on a single line.");
  let i = 0;
  const word = () => (/^[^\s]+/.exec(s.slice(i)) ?? [""])[0];
  // 캡처한 토큰이 빈 문자열이면 "지금 입력: 「」" 대신 빠진 내용을 알려준다
  //   (yolo parseConfigCell의 gotClause 패턴)
  const gotClause = (w: string): [string, string] =>
    w.length > 0
      ? [`지금 입력: 「${w}」`, `You typed: "${w}"`]
      : ["여기에 와야 할 내용이 빠져 있어요.", "There's nothing here — something is missing."];
  const spaceAfter = (label: string, labelEn: string = label): string | null => {
    if (i >= s.length)
      return pick(
        lang,
        "문장이 아직 끝나지 않았어요 — 세미콜론(;)까지 마저 써요.",
        "The statement isn't finished yet — write all the way to the semicolon (;)."
      );
    if (s[i] !== " ")
      return pick(lang, `「${label}」 뒤에 빈칸 한 칸이 필요해요.`, `Add one space after "${labelEn}".`);
    i += 1;
    if (s[i] === " ") return pick(lang, "띄어쓰기는 한 칸만 써요.", "Use just one space.");
    return null;
  };

  {
    const w = word();
    if (w !== "const") {
      if (w.toLowerCase() === "const")
        return m(`키워드는 소문자로 써요. 지금 입력: 「${w}」`, `Write the keyword in lowercase. You typed: "${w}"`);
      const [tk, te] = gotClause(w);
      return m(`const로 시작해야 해요. ${tk}`, `It should start with const. ${te}`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("const");
    if (e) return err(e);
  }

  {
    const w = word();
    if (w !== "HOLD") {
      const bare = w.split("=")[0];
      if (bare === "HOLD" && w.length > 4)
        return m(
          `등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`,
          `Put one space on each side of the equals sign (=). You typed: "${w}"`
        );
      const [tk, te] = gotClause(w);
      return m(`상수 이름은 HOLD여야 해요. ${tk}`, `The constant name should be HOLD. ${te}`);
    }
    i += w.length;
  }
  {
    const e = spaceAfter("HOLD");
    if (e) return err(e);
  }

  if (s[i] !== "=") {
    const [tk, te] = gotClause(word());
    return m(
      `HOLD 다음에는 등호(=)가 와야 해요. ${tk}`,
      `An equals sign (=) should come after HOLD. ${te}`
    );
  }
  i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  const w = word();
  // 뒤딸린 세미콜론은 몇 개든 떼고 숫자를 본다 — 하나만 떼면 "0.6;;" 이 숫자가 아닌 걸로
  // 잡혀 "숫자를 써야 해요"가 숫자를 짚는 자기모순 안내가 된다.
  const numStr = w.replace(/;+$/, "");
  if (!/^\d*\.?\d+$/.test(numStr)) {
    const [tk, te] = gotClause(w);
    return m(`숫자를 써야 해요. ${tk}`, `It should be a number. ${te}`);
  }
  if (/;;+$/.test(w))
    return m(
      "세미콜론(;)은 문장 끝에 하나만 붙여요.",
      "Use just one semicolon (;) at the end of the statement."
    );
  i += numStr.length;

  if (i >= s.length)
    return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
  if (s[i] !== ";") {
    if (s[i] === " ")
      return m(
        "세미콜론(;)은 띄지 않고 숫자 바로 뒤에 붙여 써요.",
        "Don't add a space before the semicolon (;) — put it right after the number."
      );
    return m(
      `숫자 다음은 세미콜론(;)이어야 해요. 지금 입력: 「${s.slice(i, i + 8)}」`,
      `A semicolon (;) should come right after the number. You typed: "${s.slice(i, i + 8)}"`
    );
  }
  i += 1;
  if (i < s.length)
    return m(
      `세미콜론 뒤에는 아무것도 쓰지 않아요. 지금 입력: 「${s.slice(i).trim()}」`,
      `Don't write anything after the semicolon. You typed: "${s.slice(i).trim()}"`
    );

  let num = Number(numStr);
  if (!Number.isFinite(num)) return m("숫자를 알아볼 수 없어요.", "Couldn't read that number.");
  // %로 생각한 학생이 75 를 치면 조용히 0.99 로 올라가, 신뢰도 80% 판정이 「판단보류」로
  //   뒤집힌다 — 학생은 75% 기준을 세운 줄 알고 활동지에 그렇게 적는다. 쌍둥이 셀인
  //   STEP 2 ⑦ threshold 는 같은 실수를 오류로 돌려세운다. 여기도 같은 말을 한다.
  if (num > 1)
    return m(
      `기준은 0~1 사이 비율로 써요 — ${numStr}%는 ${(num / 100).toFixed(2)}예요.`,
      `Write HOLD as a 0-1 ratio — ${numStr}% is ${(num / 100).toFixed(2)}.`
    );
  let clamped = false;
  if (num < HOLD_CELL_MIN) {
    num = HOLD_CELL_MIN;
    clamped = true;
  }
  if (num > HOLD_CELL_MAX) {
    num = HOLD_CELL_MAX;
    clamped = true;
  }
  return { ok: true, pct: Math.round(num * 100), clamped };
}
