import { pick, numJosa, type Lang } from "@/lib/lang";

export const MIN_PER_CLASS = 4; // 클래스당 최소 샘플 수 (이보다 적으면 학습 버튼 잠금)

// F3 — 학습 설정 코드 셀(config)의 허용 범위. 슬라이더 폴백도 같은 값을 쓴다(스펙 v3 §3 F3)
export const EPOCHS_MIN = 5;
export const EPOCHS_MAX = 30;
export const LR_MIN = 0.0001;
export const LR_MAX = 0.5;
// F5 — 판단보류 기준 실험의 슬라이더·코드 셀 공용 범위(%). 저장/기본 기준(HOLD_THRESHOLD)과는 별개
export const THRESH_MIN_PCT = 50;
export const THRESH_MAX_PCT = 95;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// F3·F4·F5 코드 셀 파싱 — sensor/page.tsx 의 checkEduSql 과 같은 엄격성
// (소문자·한 칸 띄어쓰기·세미콜론까지 정확해야 통과, 처음 어긋난 지점을 짚는다)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** 다음 글자가 "정확히 한 칸" 공백인지 검사하는 공용 헬퍼 — 세 파서가 함께 쓴다 */
function makeSpaceAfter(s: string, iRef: { i: number }, lang: Lang) {
  return (label: string, labelEn: string = label): string | null => {
    if (iRef.i >= s.length)
      return pick(
        lang,
        "문장이 아직 끝나지 않았어요 — 세미콜론(;)까지 마저 써요.",
        "The statement isn't finished yet — write all the way to the semicolon (;)."
      );
    if (s[iRef.i] !== " ")
      return pick(lang, `「${label}」 뒤에 빈칸 한 칸이 필요해요.`, `Add one space after "${labelEn}".`);
    iRef.i += 1;
    if (s[iRef.i] === " ")
      return pick(
        lang,
        `띄어쓰기는 한 칸만 써요 — 「${label}」 뒤에 빈칸이 두 개 이상이에요.`,
        `Use just one space — there are two or more spaces after "${labelEn}".`
      );
    return null;
  };
}

// F3 — 학습 설정 코드 셀: const config = { epochs: 15, learningRate: 0.001 };
type ConfigParse =
  | { ok: true; epochs: number; learningRate: number; notice: string | null }
  | { ok: false; error: string };

export function parseConfigCell(input: string, lang: Lang): ConfigParse {
  const err = (error: string): ConfigParse => ({ ok: false, error });
  const m = (ko: string, en: string) => err(pick(lang, ko, en));
  const s = input.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ").trim();
  if (!s)
    return m("코드 셀에 config를 입력한 뒤 실행을 눌러요.", "Type the config into the code cell, then press Run.");
  if (s.includes("\n"))
    return m("문장은 줄바꿈 없이 한 줄로 이어 써요.", "Write it on one line, with no line breaks.");

  const iRef = { i: 0 };
  const word = () => (/^[^\s]+/.exec(s.slice(iRef.i)) ?? [""])[0];
  const spaceAfter = makeSpaceAfter(s, iRef, lang);
  // 문장이 예상보다 일찍 끝나 캡처한 토큰이 빈 문자열이면 "지금 입력: 「」"(빈 따옴표)로
  // 보이는 대신, 뭐가 빠졌는지 알려준다 (실기 검증에서 발견된 오류)
  const gotClause = (w: string): [string, string] =>
    w.length > 0
      ? [`지금 입력: 「${w}」`, `You typed: "${w}"`]
      : ["여기에 와야 할 내용이 빠져 있어요.", "There's nothing here — something is missing."];

  // 1) const
  {
    const w = word();
    if (w !== "const") {
      const [tk, te] = gotClause(w);
      return m(`const로 시작해요. ${tk}`, `Start with const. ${te}`);
    }
    iRef.i += w.length;
  }
  { const e = spaceAfter("const"); if (e) return err(e); }

  // 2) config
  {
    const w = word();
    if (w !== "config") {
      const bare = w.split("=")[0];
      if (bare === "config" && w.length > bare.length)
        return m(`등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`, `Put one space on each side of the equals sign (=). You typed: "${w}"`);
      const [tk, te] = gotClause(w);
      return m(`변수 이름은 config예요. ${tk}`, `The variable name is config. ${te}`);
    }
    iRef.i += w.length;
  }
  { const e = spaceAfter("config"); if (e) return err(e); }

  // 3) =
  if (s[iRef.i] !== "=") {
    const [tk, te] = gotClause(word());
    return m(`config 다음에는 등호(=)가 와야 해요. ${tk}`, `An equals sign (=) should come after config. ${te}`);
  }
  iRef.i += 1;
  { const e = spaceAfter("="); if (e) return err(e); }

  // 4) {
  if (s[iRef.i] !== "{") {
    const [tk, te] = gotClause(word());
    return m(`여는 중괄호({)가 와야 해요. ${tk}`, `An opening brace ({) should come next. ${te}`);
  }
  iRef.i += 1;
  { const e = spaceAfter("{"); if (e) return err(e); }

  // 5) epochs:
  {
    const w = word();
    if (w !== "epochs:") {
      const bare = w.split(":")[0];
      if (bare === "epochs") {
        // config·threshold 검사와 같은 결 — "콜론 자체가 없음"과 "콜론은 있는데 그
        // 뒤에 빈칸 없이 다음 글자가 붙음"(예: epochs:15)을 구분한다. 구분 안 하면
        // 이미 콜론을 붙인 학생에게 "콜론을 붙여 써요"라는 자기모순 안내가 나간다.
        if (w === bare)
          return m("epochs 다음에는 콜론(:)을 붙여 써요(빈칸 없이): epochs:", "Put a colon (:) right after epochs, no space before it: epochs:");
        return m(
          `콜론(:) 뒤에 빈칸 한 칸이 필요해요. 지금 입력: 「${w}」`,
          `Add one space after the colon (:). You typed: "${w}"`
        );
      }
      const [tk, te] = gotClause(w);
      return m(`epochs로 시작해야 해요. ${tk}`, `It should start with epochs. ${te}`);
    }
    iRef.i += w.length;
  }
  { const e = spaceAfter("epochs:"); if (e) return err(e); }

  // 6) epochs 값 — word()는 공백에서만 끊기므로, 바로 붙은 콤마(15,)는 떼어내고 검사한다.
  //    ___ 는 이 실습의 "빈칸" 표시 — 기본값을 그대로 실행하지 못하게, 학생이 직접
  //    5~30 사이 숫자로 바꿔 써야 파싱이 통과한다 (게이트 강화, 슬라이더 폴백은 그대로 구제 경로).
  const epochsWord = word();
  const epochsHasComma = epochsWord.endsWith(",");
  const epochsTok = epochsHasComma ? epochsWord.slice(0, -1) : epochsWord;
  if (!/^-?\d+$/.test(epochsTok)) {
    if (epochsTok === "___")
      return m(
        "___ 자리에 반복 횟수(5~30)를 직접 써 넣어요. 기본 권장은 15예요.",
        "Type the number of training rounds (5-30) in place of ___. The default recommendation is 15."
      );
    // 콤마 뒤에 공백 없이 다음 항목이 바로 붙은 경우(예: 15,learningRate:) — 숫자는 제대로
    // 썼는데 "정수로 써요"라고 하면 엉뚱한 데를 고치게 된다. sensor 의 SELECT 파서와
    // 같은 결로 진짜 원인(빈칸 누락)을 짚어준다.
    // 인용은 epochsTok(콤마 하나를 이미 벗겨낸 값)이 아니라 epochsWord(원문 그대로)를
    // 써야 한다 — 콤마를 두 번 찍은 오타(예: "15,,")에서 epochsTok만 보여주면 학생이
    // 실제로 친 글자 수와 달라져("15,,"인데 "15,"로 보임) 자기가 친 걸 못 알아본다.
    const midComma = epochsTok.split(",");
    if (midComma.length > 1 && /^-?\d+$/.test(midComma[0]))
      return m(
        `콤마(,) 뒤에 빈칸 한 칸이 필요해요. 지금 입력: 「${epochsWord}」`,
        `Add one space after the comma (,). You typed: "${epochsWord}"`
      );
    const [tk, te] = gotClause(epochsTok);
    return m(`epochs는 정수로 써요 (예: 15). ${tk}`, `Write epochs as a whole number (e.g. 15). ${te}`);
  }
  iRef.i += epochsTok.length;
  const epochsRaw = parseInt(epochsTok, 10);

  // 7) ,
  if (s[iRef.i] !== ",") {
    // 숫자와 콤마를 띄어 쓴 경우 — word()는 빈칸에서 끊겨 빈 토큰을 잡고, 그러면
    // "여기에 와야 할 내용이 빠져 있어요"가 된다. 화면에는 콤마가 멀쩡히 보이는데.
    if (/^\s+,/.test(s.slice(iRef.i)))
      return m(
        "콤마(,)는 숫자 바로 뒤에 붙여 써요 — 앞은 띄지 않아요.",
        "Put the comma (,) right after the number — no space before it."
      );
    const [tk, te] = gotClause(word());
    return m(`epochs 값 다음에는 콤마(,)가 와야 해요. ${tk}`, `A comma (,) should come after the epochs value. ${te}`);
  }
  iRef.i += 1;
  { const e = spaceAfter(","); if (e) return err(e); }

  // 8) learningRate:
  {
    const w = word();
    if (w !== "learningRate:") {
      const bare = w.split(":")[0];
      if (bare === "learningRate") {
        // epochs: 검사와 같은 이유로 "콜론 없음"과 "콜론은 있는데 뒤에 빈칸이 없음"을 구분한다.
        if (w === bare)
          return m("learningRate 다음에는 콜론(:)을 붙여 써요(빈칸 없이): learningRate:", "Put a colon (:) right after learningRate, no space before it: learningRate:");
        return m(
          `콜론(:) 뒤에 빈칸 한 칸이 필요해요. 지금 입력: 「${w}」`,
          `Add one space after the colon (:). You typed: "${w}"`
        );
      }
      const [tk, te] = gotClause(w);
      return m(`learningRate가 와야 해요. ${tk}`, `learningRate should come next. ${te}`);
    }
    iRef.i += w.length;
  }
  { const e = spaceAfter("learningRate:"); if (e) return err(e); }

  // 9) learningRate 값
  const lrTok = word();
  if (!/^-?\d*\.?\d+$/.test(lrTok)) {
    // 값 뒤에 공백 없이 닫는 중괄호가 바로 붙은 경우(예: 0.001};) — 숫자는 제대로
    // 썼는데 "숫자로 써요"라고 하면 엉뚱한 데를 고치게 된다. 진짜 원인(빈칸 누락)을 짚어준다.
    if (/^-?\d*\.?\d+\}/.test(lrTok))
      return m(
        `닫는 중괄호(}) 앞에 빈칸 한 칸이 필요해요. 지금 입력: 「${lrTok}」`,
        `Add one space before the closing brace (}). You typed: "${lrTok}"`
      );
    const [tk, te] = gotClause(lrTok);
    return m(`learningRate는 숫자로 써요 (예: 0.001). ${tk}`, `Write learningRate as a number (e.g. 0.001). ${te}`);
  }
  iRef.i += lrTok.length;
  const lrRaw = parseFloat(lrTok);
  { const e = spaceAfter("값", "value"); if (e) return err(e.replace("「값」", "값").replace('"value"', "the value")); }

  // 10) }
  if (s[iRef.i] !== "}") {
    const [tk, te] = gotClause(word());
    return m(`닫는 중괄호(})가 와야 해요. ${tk}`, `A closing brace (}) should come next. ${te}`);
  }
  iRef.i += 1;

  // 11) 세미콜론으로 끝
  if (iRef.i >= s.length)
    return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
  if (s[iRef.i] !== ";") {
    if (s[iRef.i] === " ")
      return m("세미콜론(;)은 띄지 않고 중괄호 바로 뒤에 붙여 써요.", "Don't add a space before the semicolon (;) — put it right after the brace.");
    return m(`마지막은 세미콜론(;)이어야 해요. 지금 입력: 「${s.slice(iRef.i, iRef.i + 8)}」`, `The statement must end with a semicolon (;). You typed: "${s.slice(iRef.i, iRef.i + 8)}"`);
  }
  iRef.i += 1;
  if (iRef.i < s.length)
    return m("세미콜론(;) 뒤에는 더 이상 아무것도 없어야 해요.", "Nothing should come after the semicolon (;).");

  // 파싱 통과 — 범위 밖이면 클램프하고 안내만 (에러 아님)
  const epochs = Math.min(EPOCHS_MAX, Math.max(EPOCHS_MIN, epochsRaw));
  const learningRate = Math.min(LR_MAX, Math.max(LR_MIN, lrRaw));
  const notices: string[] = [];
  if (epochs !== epochsRaw)
    notices.push(
      pick(
        lang,
        `epochs를 ${epochsRaw} → ${numJosa(epochs, "으로")} 조정했어요 (허용 범위 ${EPOCHS_MIN}~${EPOCHS_MAX}).`,
        `Adjusted epochs from ${epochsRaw} to ${epochs} (allowed range ${EPOCHS_MIN}-${EPOCHS_MAX}).`
      )
    );
  if (learningRate !== lrRaw)
    notices.push(
      pick(
        lang,
        `learningRate를 ${lrRaw} → ${numJosa(learningRate, "으로")} 조정했어요 (허용 범위 ${LR_MIN}~${LR_MAX}).`,
        `Adjusted learningRate from ${lrRaw} to ${learningRate} (allowed range ${LR_MIN}-${LR_MAX}).`
      )
    );
  return { ok: true, epochs, learningRate, notice: notices.length ? notices.join(" · ") : null };
}

// F4(심화 · 전원 공통) — 지표 계산 코드 셀: const <이름> = <식>;
//   정밀도 const precision = tp / (tp + fp);
//   재현율 const recall = tp / (tp + fn);
//   F1     const f1 = 2 * precision * recall / (precision + recall);
//   tp·fp·fn 은 학생 자신의 실측 혼동행렬 값(주석으로 자동 주입) — 여기선 식의 형태만 검사한다.
//   검사 방식은 다른 셀들과 같다: 처음 어긋난 지점 하나만 짚고, 정답은 알려주지 않는다.
type PrecisionParse = { ok: true } | { ok: false; error: string };

// 식을 토큰 배열로 적어 둔다. gap=true 면 그 앞에 빈칸이 한 칸 있어야 한다.
//   여는 괄호 뒤·닫는 괄호 앞·세미콜론 앞은 붙여 쓴다(gap=false).
type MetricTok = { t: string; gap: boolean };

function metricTokens(varName: string, expr: string): MetricTok[] {
  // expr 예: "tp / (tp + fn)" — 빈칸으로 끊고, 괄호는 이웃 토큰에 붙여 쓴다는 규칙을 적용
  const raw = expr.split(" ");
  const out: MetricTok[] = [
    { t: "const", gap: false },
    { t: varName, gap: true },
    { t: "=", gap: true },
  ];
  raw.forEach((w, i) => {
    if (w.startsWith("(")) {
      out.push({ t: "(", gap: true });
      out.push({ t: w.slice(1), gap: false });
    } else if (w.endsWith(")")) {
      out.push({ t: w.slice(0, -1), gap: i > 0 });
      out.push({ t: ")", gap: false });
    } else {
      out.push({ t: w, gap: true });
    }
  });
  out.push({ t: ";", gap: false });
  return out;
}

// 토큰별 안내 문구 — 기호는 이름으로 불러 준다(학생이 무엇을 칠지 알아야 한다)
const METRIC_TOK_KO: Record<string, string> = {
  "/": "나눗셈 기호(/)",
  "*": "곱셈 기호(*)",
  "+": "더하기 기호(+)",
  "(": "여는 괄호(()",
  ")": "닫는 괄호())",
  "=": "등호(=)",
};
// 낱말 토큰 뒤의 이/가 — 영어 낱말은 '읽는 소리'로 받침을 따진다(lib/lang.ts 의 josa()는
// 한글 앞말 전용이라 fn·precision 같은 낱말에서 늘 "가"를 골라 "fn가"가 된다).
//   에프엔·프리시전·리콜·에프원 → 받침 있음(이) · 티피·에프피·이 → 받침 없음(가)
const METRIC_TOK_GA: Record<string, string> = {
  tp: "tp가",
  fp: "fp가",
  fn: "fn이",
  precision: "precision이",
  recall: "recall이",
  f1: "f1이",
  "2": "2가",
};
const josaGa = (t: string) => METRIC_TOK_GA[t] ?? `${t}가`;

// 지표 셀이 보여주는 "목표 수식"은 수학식이라 const·세미콜론이 없다. 검사기는 자바스크립트
// 문장을 요구하므로, 화면 그대로 옮겨 친 학생은 반드시 두 번 실패한다(3차 베타 B-1과 같은
// 표시-검사 불일치). 정답을 알려주지 않으면서 그 간극만 메우는 한 줄 — 판서 ②(슬라이드 14)에서
// 이미 배운 규칙을 다시 짚어 준다.
export const METRIC_JS_HINT: Record<Lang, string> = {
  ko: "// 자바스크립트 문장으로 옮겨 써요 — const 로 시작하고 세미콜론(;)으로 끝내요 (판서 ②와 같은 규칙)",
  en: "// write it as a JavaScript statement — start with const, end with a semicolon (;)",
};

const METRIC_TOK_EN: Record<string, string> = {
  "/": "A division sign (/)",
  "*": "A multiplication sign (*)",
  "+": "A plus sign (+)",
  "(": "An opening parenthesis (()",
  ")": "A closing parenthesis ())",
  "=": "An equals sign (=)",
};

export function parseMetricCell(
  input: string,
  lang: Lang,
  varName: string,
  expr: string
): PrecisionParse {
  const err = (error: string): PrecisionParse => ({ ok: false, error });
  const m = (ko: string, en: string) => err(pick(lang, ko, en));
  const s = input.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ").trim();
  if (!s)
    return m(
      `${varName} 식을 입력한 뒤 실행을 눌러요.`,
      `Type the ${varName} expression, then press Run.`
    );
  if (s.includes("\n"))
    return m("문장은 줄바꿈 없이 한 줄로 이어 써요.", "Write it on one line, with no line breaks.");

  const toks = metricTokens(varName, expr);
  const iRef = { i: 0 };
  const word = () => (/^[^\s]+/.exec(s.slice(iRef.i)) ?? [""])[0];
  // parseConfigCell 과 같은 패턴 — 빈 토큰이면 「」(빈 따옴표) 대신 뭐가 빠졌는지 알려준다
  const gotClause = (w: string): [string, string] =>
    w.length > 0
      ? [`지금 입력: 「${w}」`, `You typed: "${w}"`]
      : ["여기에 와야 할 내용이 빠져 있어요.", "There's nothing here — something is missing."];

  for (let k = 0; k < toks.length; k++) {
    const { t, gap } = toks[k];
    const prev = k > 0 ? toks[k - 1].t : "";

    // 1) 앞 빈칸 — 한 칸만
    if (gap) {
      if (iRef.i >= s.length)
        return m(
          "문장이 아직 끝나지 않았어요 — 세미콜론(;)까지 마저 써요.",
          "The statement isn't finished yet — write it through to the semicolon (;)."
        );
      if (s[iRef.i] !== " ") {
        // 변수 이름에 등호가 붙어 버린 흔한 실수를 따로 짚는다
        const w = word();
        if (prev === varName && w.startsWith("="))
          return m(
            `등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${varName}${w}」`,
            `Put one space on each side of the equals sign (=). You typed: "${varName}${w}"`
          );
        return m(
          `「${prev}」 뒤에 빈칸 한 칸이 필요해요.`,
          `Add one space after "${prev}".`
        );
      }
      iRef.i += 1;
      if (s[iRef.i] === " ")
        return m(
          `띄어쓰기는 한 칸만 써요 — 「${prev}」 뒤에 빈칸이 두 개 이상이에요.`,
          `Use just one space — there are two or more spaces after "${prev}".`
        );
    } else if (s[iRef.i] === " " && t === ";") {
      return m(
        "세미콜론(;)은 띄지 않고 괄호 바로 뒤에 붙여 써요.",
        "Don't add a space before the semicolon (;) — put it right after the parenthesis."
      );
    } else if (s[iRef.i] === " ") {
      return m(
        `「${prev}」 뒤에는 붙여 써요 — 빈칸을 넣지 않아요.`,
        `Write it right after "${prev}" — no space there.`
      );
    }

    // 2) 토큰 자체
    const isWord = /^[A-Za-z0-9_]/.test(t);
    // 낱말 토큰은 접두사 일치만으로 넘기면 안 된다 — tp 가 tpp 를 통과시키고 나면
    // 다음 검사가 「tp」 뒤에 빈칸을 띄우라고 엉뚱한 곳을 짚는다. 뒤에 낱말 글자가
    // 붙어 있으면 여기서 "다른 이름을 썼다"고 바로 잡아 준다.
    const glued = isWord && /[A-Za-z0-9_]/.test(s[iRef.i + t.length] ?? "");
    if (s.startsWith(t, iRef.i) && !glued) {
      iRef.i += t.length;
      continue;
    }
    if (iRef.i >= s.length && t === ";")
      return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
    // 어긋난 자리에서 학생이 실제로 친 토큰을 잘라 보여 준다(기호는 한 글자만)
    let seen = isWord
      ? word().replace(/^[(]+/, "").replace(/[();]+$/, "")
      : s.slice(iRef.i, iRef.i + 1);
    // 다듬은 결과가 기대 토큰과 같아지면(예: 「(2」 → 「2」) "2가 와야 하는데 2를 썼다"는
    // 자기부정 문구가 된다 — 그럴 때는 학생이 실제로 친 원문을 그대로 보여 준다.
    if (seen === t) seen = word();
    const [tk, te] = gotClause(seen);
    if (k === 0) return m(`const로 시작해요. ${tk}`, `Start with const. ${te}`);
    if (k === 1) return m(`변수 이름은 ${varName}이에요. ${tk}`, `The variable name is ${varName}. ${te}`);
    if (t === ";")
      return m(`마지막은 세미콜론(;)이어야 해요. ${tk}`, `The statement must end with a semicolon (;). ${te}`);
    if (METRIC_TOK_KO[t])
      return m(`${METRIC_TOK_KO[t]}가 와야 해요. ${tk}`, `${METRIC_TOK_EN[t]} should come next. ${te}`);
    return m(`${josaGa(t)} 와야 해요. ${tk}`, `${t} should come next. ${te}`);
  }

  if (iRef.i < s.length)
    return m(
      "세미콜론(;) 뒤에는 더 이상 아무것도 없어야 해요.",
      "Nothing should come after the semicolon (;)."
    );
  return { ok: true };
}

// F5(심화) — 임계값 상수 코드 셀: const threshold = 0.75; (슬라이더와 같은 %로 환산해 재채점)
type ThresholdParse =
  | { ok: true; pct: number; notice: string | null }
  | { ok: false; error: string };

export function parseThresholdCell(input: string, lang: Lang): ThresholdParse {
  const err = (error: string): ThresholdParse => ({ ok: false, error });
  const m = (ko: string, en: string) => err(pick(lang, ko, en));
  const s = input.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ").trim();
  if (!s)
    return m("threshold 값을 입력한 뒤 실행을 눌러요.", "Type a threshold value, then press Run.");
  if (s.includes("\n"))
    return m("문장은 줄바꿈 없이 한 줄로 이어 써요.", "Write it on one line, with no line breaks.");

  const iRef = { i: 0 };
  const word = () => (/^[^\s]+/.exec(s.slice(iRef.i)) ?? [""])[0];
  const spaceAfter = makeSpaceAfter(s, iRef, lang);
  // parseConfigCell 과 같은 패턴 — 빈 토큰이면 「」(빈 따옴표) 대신 뭐가 빠졌는지 알려준다
  const gotClause = (w: string): [string, string] =>
    w.length > 0
      ? [`지금 입력: 「${w}」`, `You typed: "${w}"`]
      : ["여기에 와야 할 내용이 빠져 있어요.", "There's nothing here — something is missing."];

  // 1) const
  {
    const w = word();
    if (w !== "const") {
      const [tk, te] = gotClause(w);
      return m(`const로 시작해요. ${tk}`, `Start with const. ${te}`);
    }
    iRef.i += w.length;
  }
  { const e = spaceAfter("const"); if (e) return err(e); }

  // 2) threshold
  {
    const w = word();
    if (w !== "threshold") {
      const bare = w.split("=")[0];
      if (bare === "threshold" && w.length > bare.length)
        return m(`등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`, `Put one space on each side of the equals sign (=). You typed: "${w}"`);
      const [tk, te] = gotClause(w);
      return m(`변수 이름은 threshold예요. ${tk}`, `The variable name is threshold. ${te}`);
    }
    iRef.i += w.length;
  }
  { const e = spaceAfter("threshold"); if (e) return err(e); }

  // 3) =
  if (s[iRef.i] !== "=") {
    const [tk, te] = gotClause(word());
    return m(`threshold 다음에는 등호(=)가 와야 해요. ${tk}`, `An equals sign (=) should come after threshold. ${te}`);
  }
  iRef.i += 1;
  { const e = spaceAfter("="); if (e) return err(e); }

  // 4) 값 — word()는 공백에서만 끊기므로, 바로 붙는 세미콜론(0.75;)은 떼어내고 검사한다
  const rawTok = word();
  const tok = rawTok.endsWith(";") ? rawTok.slice(0, -1) : rawTok;
  if (!/^-?\d*\.?\d+$/.test(tok)) {
    const [tk, te] = gotClause(tok);
    return m(`threshold는 숫자로 써요 (예: 0.75). ${tk}`, `Write threshold as a number (e.g. 0.75). ${te}`);
  }
  iRef.i += tok.length;
  const raw = parseFloat(tok);
  // 옆 슬라이더는 %(50~95)인데 이 셀은 0~1 비율이다. %로 생각한 학생이 75 를 치면
  // 조용히 0.95 로 클램프돼, 활동지 「75 %」 줄에 95% 기준의 숫자를 적게 된다.
  if (raw > 1)
    return m(
      `기준은 0~1 사이 비율로 써요 — ${tok}%는 ${(raw / 100).toFixed(2)}예요.`,
      `Write the threshold as a 0-1 ratio — ${tok}% is ${(raw / 100).toFixed(2)}.`
    );

  // 5) 세미콜론으로 끝
  if (iRef.i >= s.length)
    return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
  if (s[iRef.i] !== ";") {
    if (s[iRef.i] === " ")
      return m("세미콜론(;)은 띄지 않고 숫자 바로 뒤에 붙여 써요.", "Don't add a space before the semicolon (;) — put it right after the number.");
    return m(`마지막은 세미콜론(;)이어야 해요. 지금 입력: 「${s.slice(iRef.i, iRef.i + 8)}」`, `The statement must end with a semicolon (;). You typed: "${s.slice(iRef.i, iRef.i + 8)}"`);
  }
  iRef.i += 1;
  if (iRef.i < s.length)
    return m("세미콜론(;) 뒤에는 더 이상 아무것도 없어야 해요.", "Nothing should come after the semicolon (;).");

  const pctRaw = Math.round(raw * 100);
  const pct = Math.min(THRESH_MAX_PCT, Math.max(THRESH_MIN_PCT, pctRaw));
  const notice =
    pct !== pctRaw
      ? pick(
          lang,
          `threshold를 ${raw} → ${numJosa((pct / 100).toFixed(2), "으로")} 조정했어요 (허용 범위 ${THRESH_MIN_PCT / 100}~${THRESH_MAX_PCT / 100}).`,
          `Adjusted threshold from ${raw} to ${(pct / 100).toFixed(2)} (allowed range ${THRESH_MIN_PCT / 100}-${THRESH_MAX_PCT / 100}).`
        )
      : null;
  return { ok: true, pct, notice };
}

// ━━━ 시험 문제(홀드아웃) 기본 자동 선택 개수 ━━━
//   ▸ 예전 train() 이 무작위 분할에 쓰던 공식 그대로: 클래스당 25%(최소 2장), 단
//     학습용으로 최소 MIN_PER_CLASS 장은 남긴다. 학생이 직접 고르지 않아도 이 값으로
//     바로 채워지므로, 위저드 순서가 평소엔 그대로 이어진다.
export function defaultHoldCount(len: number): number {
  if (len <= 0) return 0;
  const raw = Math.min(Math.max(2, Math.floor(len * 0.25)), len - MIN_PER_CLASS + 1);
  return Math.max(1, Math.min(raw, len));
}
