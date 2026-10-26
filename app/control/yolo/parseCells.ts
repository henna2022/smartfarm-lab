import { pick, numJosa, type Lang } from "@/lib/lang";
import { normalizeSpaces, makeWord, gotClause, makeSpaceAfter, fullwidthHint } from "@/lib/typedCode";

// 클래스당 최소 샘플 수 (이보다 적으면 학습 버튼 잠금) — 시험 1 · 검증 1 · 학습 TRAIN_MIN 장을 남길 수 있는 장수
export const TRAIN_MIN = 3; // 클래스마다 학습 사진으로 남겨야 하는 최소 장수
export const MIN_PER_CLASS = TRAIN_MIN + 2;

// F3 — 학습 설정 코드 셀(config)의 허용 범위. 슬라이더 폴백도 같은 값을 쓴다(스펙 v3 §3 F3)
export const EPOCHS_MIN = 5;
export const EPOCHS_MAX = 30;
export const LR_MIN = 0.0001;
export const LR_MAX = 0.5;
// F5 — 판단보류 기준 실험의 슬라이더·코드 셀 공용 범위(%). 저장/기본 기준(HOLD_THRESHOLD)과는 별개
export const THRESH_MIN_PCT = 50;
export const THRESH_MAX_PCT = 95;
// 기준 %(소수 첫째 자리) → 코드 칸 비율 글자. 0.75·0.753처럼 둘째 자리까지는 늘 쓰고 셋째 자리는 0이 아닐 때만
export function thresholdRatioText(pct: number): string {
  const s = (Math.round(pct * 10) / 1000).toFixed(3);
  return s.endsWith("0") ? s.slice(0, -1) : s;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// F3·F4·F5 코드 셀 파싱(Python 문법) — sensor/page.tsx 의 checkEduSql 과 같은 엄격성
// (소문자·한 칸 띄어쓰기까지 정확해야 통과, 처음 어긋난 지점을 짚는다)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// F3 — 학습 설정 코드 셀(Python): config = {"epochs": 15, "learning_rate": 0.001}
//   train.py(lib/trainPy.ts)가 쓰는 두 값을 파이썬 딕셔너리 한 줄로 쓴다. 따옴표는 " 와 ' 둘 다 받되 두 키가 같아야 한다.
//   빈칸 약속은 PEP 8: 등호 양옆·콜론 뒤·콤마 뒤 한 칸, 중괄호 안쪽과 콜론 앞은 붙여 쓴다.
type ConfigParse =
  | { ok: true; epochs: number; learningRate: number; notice: string | null }
  | { ok: false; error: string };

// 파이썬 문장 끝 안내 — 자바스크립트 습관(const·세미콜론)을 짚는다(F3·F4·F5 공용)
const PY_UNFINISHED = { ko: "문장이 아직 끝나지 않았어요. 끝까지 마저 써요.", en: "The statement isn't finished yet. Write it all the way to the end." };
const PY_NO_CONST: [string, string] = ["파이썬은 const 없이 변수 이름부터 써요.", "Python has no const: start with the variable name."];
const PY_NO_SEMI: [string, string] = ["파이썬은 문장 끝에 세미콜론(;)을 쓰지 않아요.", "Python doesn't end statements with a semicolon (;)."];

// recommendedEpochs — 「___」 자리에 안내하는 권장값(모드마다 다르다: lib/leafModelConstants.ts TASK_DEFS[모드].reference.epochs)
export function parseConfigCell(input: string, lang: Lang, recommendedEpochs = 15): ConfigParse {
  const err = (error: string): ConfigParse => ({ ok: false, error });
  const m = (ko: string, en: string) => err(pick(lang, ko, en));
  const s = normalizeSpaces(input).trim();
  if (!s)
    return m("코드 셀에 config를 입력한 뒤 실행을 눌러요.", "Type the config into the code cell, then press Run.");
  if (s.includes("\n"))
    return m("문장은 줄바꿈 없이 한 줄로 이어 써요.", "Write it on one line, with no line breaks.");
  { const fw = fullwidthHint(s); if (fw) return m(fw[0], fw[1]); }

  const iRef = { i: 0 };
  const word = makeWord(s, iRef);
  const spaceAfter = makeSpaceAfter(s, iRef, lang, { unfinished: PY_UNFINISHED });
  const rest = () => s.slice(iRef.i);
  const unfinished = () => m(PY_UNFINISHED.ko, PY_UNFINISHED.en);

  // 1) config
  {
    const w = word();
    if (w === "const") return m(...PY_NO_CONST);
    if (w !== "config") {
      const bare = w.split("=")[0];
      if (bare === "config" && w.length > bare.length)
        return m(`등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${w}」`, `Put one space on each side of the equals sign (=). You typed: "${w}"`);
      const [tk, te] = gotClause(w);
      return m(`변수 이름 config로 시작해요. ${tk}`, `Start with the variable name config. ${te}`);
    }
    iRef.i += w.length;
  }
  { const e = spaceAfter("config"); if (e) return err(e); }

  // 2) =
  if (s[iRef.i] !== "=") {
    const [tk, te] = gotClause(word());
    return m(`config 다음에는 등호(=)가 와야 해요. ${tk}`, `An equals sign (=) should come after config. ${te}`);
  }
  iRef.i += 1;
  { const e = spaceAfter("="); if (e) return err(e); }

  // 3) { — 안쪽은 붙여 쓴다
  if (s[iRef.i] !== "{") {
    const [tk, te] = gotClause(word());
    return m(`여는 중괄호({)가 와야 해요. ${tk}`, `An opening brace ({) should come next. ${te}`);
  }
  iRef.i += 1;
  if (s[iRef.i] === " ")
    return m("여는 중괄호({) 바로 뒤에 빈칸 없이 붙여 써요.", "Write right after the opening brace ({), with no space.");

  // 4) 키 — "epochs" / "learning_rate". 따옴표는 첫 키에서 고른 것을 둘째 키도 쓴다
  let quote: string | null = null;
  const key = (name: string, wrong: string[]): ConfigParse | null => {
    const q = s[iRef.i];
    if (q !== '"' && q !== "'") {
      const w = word();
      const bare = w.replace(/[:,}]+$/, "");
      if (bare === name || wrong.includes(bare))
        return m(`딕셔너리 키는 따옴표로 감싸요: "${name}"`, `Wrap the dictionary key in quotes: "${name}"`);
      const [tk, te] = gotClause(w);
      return m(`따옴표로 감싼 키 "${name}"가 와야 해요. ${tk}`, `The quoted key "${name}" should come next. ${te}`);
    }
    if (quote && q !== quote)
      return m(`두 키의 따옴표를 같은 것(${quote})으로 맞춰요.`, `Use the same quote mark (${quote}) for both keys.`);
    const end = s.indexOf(q, iRef.i + 1);
    if (end < 0) return m(`키를 닫는 따옴표(${q})가 빠졌어요.`, `The closing quote (${q}) of the key is missing.`);
    const got = s.slice(iRef.i + 1, end);
    if (got !== name) {
      if (wrong.includes(got))
        return m(`파이썬에서는 ${name}처럼 소문자와 밑줄(_)로 이어 써요. 지금 입력: 「${got}」`, `In Python, write it in lowercase with underscores: ${name}. You typed: "${got}"`);
      return m(`키 이름은 ${name}예요. 지금 입력: 「${got}」`, `The key name is ${name}. You typed: "${got}"`);
    }
    quote = q;
    iRef.i = end + 1;
    // 콜론은 키에 붙여 쓰고, 뒤에 한 칸
    if (s[iRef.i] !== ":") {
      if (s[iRef.i] === " " && s[iRef.i + 1] === ":")
        return m("콜론(:)은 빈칸 없이 키 바로 뒤에 붙여 써요.", "Put the colon (:) right after the key, with no space.");
      return m(`키 다음에는 콜론(:)이 와야 해요: ${q}${name}${q}:`, `A colon (:) should come after the key: ${q}${name}${q}:`);
    }
    iRef.i += 1;
    const e = spaceAfter(":");
    return e ? err(e) : null;
  };
  { const e = key("epochs", ["epoch", "Epochs", "EPOCHS"]); if (e) return e; }

  // 5) epochs 값 — ___ 는 이 실습의 "빈칸" 표시. 학생이 직접 5~30 사이 숫자로 바꿔 써야 통과한다
  const epochsTok = (/^[^\s,}]+/.exec(rest()) ?? [""])[0];
  if (!/^-?(0|[1-9]\d*)$/.test(epochsTok)) {
    if (/^-?0\d+$/.test(epochsTok))
      return m(`파이썬 정수는 0으로 시작할 수 없어요. 지금 입력: 「${epochsTok}」`, `Python integers can't start with 0. You typed: "${epochsTok}"`);
    if (epochsTok === "___")
      return m(
        `___ 자리에 반복 횟수(5~30)를 직접 써 넣어요. 기본 권장은 ${numJosa(recommendedEpochs, "예요")}.`,
        `Type the number of training rounds (5-30) in place of ___. The default recommendation is ${recommendedEpochs}.`
      );
    const [tk, te] = gotClause(epochsTok);
    return m(`epochs는 정수로 써요 (예: 15). ${tk}`, `Write epochs as a whole number (e.g. 15). ${te}`);
  }
  iRef.i += epochsTok.length;
  const epochsRaw = parseInt(epochsTok, 10);

  // 6) , — 숫자에 붙이고 뒤에 한 칸
  if (s[iRef.i] !== ",") {
    if (/^\s+,/.test(rest()))
      return m("콤마(,)는 빈칸 없이 숫자 바로 뒤에 붙여 써요.", "Put the comma (,) right after the number, with no space.");
    if (iRef.i >= s.length) return unfinished();
    return m(`epochs 값 다음에는 콤마(,)가 와야 해요. 지금 입력: 「${s.slice(iRef.i, iRef.i + 8)}」`, `A comma (,) should come after the epochs value. You typed: "${s.slice(iRef.i, iRef.i + 8)}"`);
  }
  iRef.i += 1;
  { const e = spaceAfter(","); if (e) return err(e); }

  // 7) "learning_rate":
  { const e = key("learning_rate", ["learningRate", "learningrate", "LearningRate", "learning-rate", "lr"]); if (e) return e; }

  // 8) learning_rate 값
  const lrTok = (/^[^\s,}]+/.exec(rest()) ?? [""])[0];
  if (!/^\d*\.?\d+$/.test(lrTok)) {
    const [tk, te] = gotClause(lrTok);
    return m(`learning_rate는 숫자로 써요 (예: 0.001). ${tk}`, `Write learning_rate as a number (e.g. 0.001). ${te}`);
  }
  iRef.i += lrTok.length;
  const lrRaw = parseFloat(lrTok);

  // 9) } — 값에 붙여 쓴다
  if (s[iRef.i] !== "}") {
    if (iRef.i >= s.length) return m("닫는 중괄호(})로 끝내요.", "End with a closing brace (}).");
    if (s[iRef.i] === " " && s[iRef.i + 1] === "}")
      return m("닫는 중괄호(})는 빈칸 없이 값 바로 뒤에 붙여 써요.", "Put the closing brace (}) right after the value, with no space.");
    if (s[iRef.i] === ",")
      return m(`learning_rate 값 뒤에는 콤마(,) 없이 닫는 중괄호(})가 와요.`, `No comma after the learning_rate value: the closing brace (}) comes next.`);
    return m(`닫는 중괄호(})가 와야 해요. 지금 입력: 「${s.slice(iRef.i, iRef.i + 8)}」`, `A closing brace (}) should come next. You typed: "${s.slice(iRef.i, iRef.i + 8)}"`);
  }
  iRef.i += 1;

  // 10) 끝 — 세미콜론은 자바스크립트 습관
  if (iRef.i < s.length) {
    if (rest().trim() === ";") return m(...PY_NO_SEMI);
    return m("닫는 중괄호(}) 뒤에는 더 이상 아무것도 없어야 해요.", "Nothing should come after the closing brace (}).");
  }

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
        `learning_rate를 ${lrRaw} → ${numJosa(learningRate, "으로")} 조정했어요 (허용 범위 ${LR_MIN}~${LR_MAX}).`,
        `Adjusted learning_rate from ${lrRaw} to ${learningRate} (allowed range ${LR_MIN}-${LR_MAX}).`
      )
    );
  return { ok: true, epochs, learningRate, notice: notices.length ? notices.join(" · ") : null };
}

// F4(심화 · 전원 공통) — 지표 계산 코드 셀(Python): <이름> = <식>
//   정밀도 precision = tp / (tp + fp)
//   재현율 recall = tp / (tp + fn)
//   F1     f1 = 2 * precision * recall / (precision + recall)
//   tp·fp·fn 은 학생 자신의 실측 혼동행렬 값(주석으로 자동 주입) — 여기선 식의 형태만 검사한다.
//   검사 방식은 다른 셀들과 같다: 처음 어긋난 지점 하나만 짚고, 정답은 알려주지 않는다.
type PrecisionParse = { ok: true } | { ok: false; error: string };

// 식을 토큰 배열로 적어 둔다. gap=true 면 그 앞에 빈칸이 한 칸 있어야 한다.
//   여는 괄호 뒤·닫는 괄호 앞은 붙여 쓴다(gap=false).
type MetricTok = { t: string; gap: boolean };

function metricTokens(varName: string, expr: string): MetricTok[] {
  // expr 예: "tp / (tp + fn)" — 빈칸으로 끊고, 괄호는 이웃 토큰에 붙여 쓴다는 규칙을 적용
  const raw = expr.split(" ");
  const out: MetricTok[] = [
    { t: varName, gap: false },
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
  return out;
}

// 토큰별 안내 문구 — 기호는 이름으로 불러 준다(학생이 무엇을 칠지 알아야 한다)
const METRIC_TOK_KO: Record<string, string> = {
  "/": "나눗셈 기호(/)",
  "*": "곱셈 기호(*)",
  "+": "더하기 기호(+)",
  "(": "여는 괄호 「(」",
  ")": "닫는 괄호 「)」",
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

// 지표 셀의 "목표 수식"은 파이썬 문장과 모양이 같다(자바스크립트판에서 필요했던 const·세미콜론 안내 줄은 없앴다).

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
  const s = normalizeSpaces(input).trim();
  if (!s)
    return m(
      `${varName} 식을 입력한 뒤 실행을 눌러요.`,
      `Type the ${varName} expression, then press Run.`
    );
  if (s.includes("\n"))
    return m("문장은 줄바꿈 없이 한 줄로 이어 써요.", "Write it on one line, with no line breaks.");
  { const fw = fullwidthHint(s); if (fw) return m(fw[0], fw[1]); }

  const toks = metricTokens(varName, expr);
  const iRef = { i: 0 };
  const word = makeWord(s, iRef);

  for (let k = 0; k < toks.length; k++) {
    const { t, gap } = toks[k];
    const prev = k > 0 ? toks[k - 1].t : "";

    // 1) 앞 빈칸 — 한 칸만
    if (gap) {
      if (iRef.i >= s.length)
        return m(PY_UNFINISHED.ko, PY_UNFINISHED.en);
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
          `띄어쓰기는 한 칸만 써요. 「${prev}」 뒤에 빈칸이 두 개 이상이에요.`,
          `Use just one space. There are two or more spaces after "${prev}".`
        );
    } else if (s[iRef.i] === " ") {
      return m(
        `「${prev}」 뒤에는 빈칸 없이 붙여 써요.`,
        `Write it right after "${prev}", with no space.`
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
    if (iRef.i >= s.length) return m(PY_UNFINISHED.ko, PY_UNFINISHED.en);
    // 어긋난 자리에서 학생이 실제로 친 토큰을 잘라 보여 준다(기호는 한 글자만)
    let seen = isWord
      ? word().replace(/^[(]+/, "").replace(/[();]+$/, "")
      : s.slice(iRef.i, iRef.i + 1);
    // 다듬은 결과가 기대 토큰과 같아지면(예: 「(2」 → 「2」) "2가 와야 하는데 2를 썼다"는
    // 자기부정 문구가 된다 — 그럴 때는 학생이 실제로 친 원문을 그대로 보여 준다.
    if (seen === t) seen = word();
    const [tk, te] = gotClause(seen);
    if (k === 0 && seen === "const") return m(...PY_NO_CONST);
    if (k === 0) return m(`변수 이름은 ${varName}이에요. ${tk}`, `The variable name is ${varName}. ${te}`);
    if (METRIC_TOK_KO[t])
      return m(`${METRIC_TOK_KO[t]}가 와야 해요. ${tk}`, `${METRIC_TOK_EN[t]} should come next. ${te}`);
    return m(`${josaGa(t)} 와야 해요. ${tk}`, `${t} should come next. ${te}`);
  }

  if (iRef.i < s.length) {
    if (s.slice(iRef.i).trim() === ";") return m(...PY_NO_SEMI);
    return m("식이 끝난 뒤에는 더 이상 아무것도 없어야 해요.", "Nothing should come after the end of the expression.");
  }
  return { ok: true };
}

// F5(심화) — 임계값 코드 셀(Python): threshold = 0.75 (슬라이더와 같은 %로 환산해 재채점)
type ThresholdParse =
  | { ok: true; pct: number; notice: string | null }
  | { ok: false; error: string };

export function parseThresholdCell(input: string, lang: Lang): ThresholdParse {
  const err = (error: string): ThresholdParse => ({ ok: false, error });
  const m = (ko: string, en: string) => err(pick(lang, ko, en));
  const s = normalizeSpaces(input).trim();
  if (!s)
    return m("threshold 값을 입력한 뒤 실행을 눌러요.", "Type a threshold value, then press Run.");
  if (s.includes("\n"))
    return m("문장은 줄바꿈 없이 한 줄로 이어 써요.", "Write it on one line, with no line breaks.");
  { const fw = fullwidthHint(s); if (fw) return m(fw[0], fw[1]); }

  const iRef = { i: 0 };
  const word = makeWord(s, iRef);
  const spaceAfter = makeSpaceAfter(s, iRef, lang, { unfinished: PY_UNFINISHED });

  // 1) threshold
  {
    const w = word();
    if (w === "const") return m(...PY_NO_CONST);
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

  // 2) =
  if (s[iRef.i] !== "=") {
    const [tk, te] = gotClause(word());
    return m(`threshold 다음에는 등호(=)가 와야 해요. ${tk}`, `An equals sign (=) should come after threshold. ${te}`);
  }
  iRef.i += 1;
  { const e = spaceAfter("="); if (e) return err(e); }

  // 3) 값 — word()는 공백에서만 끊기므로, 바로 붙는 세미콜론(0.75;)은 떼어내고 검사한다(자바스크립트 습관 안내는 아래)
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
      `기준은 0~1 사이 비율로 써요. ${tok}%는 ${numJosa(thresholdRatioText(raw), "예요")}.`,
      `Write the threshold as a 0-1 ratio: ${tok}% is ${thresholdRatioText(raw)}.`
    );
  // 슬라이더가 0.1% 단위라 비율은 소수 셋째 자리까지만 받는다
  if ((tok.split(".")[1] ?? "").length > 3)
    return m(
      `기준은 소수 셋째 자리까지 써요 (예: ${thresholdRatioText(raw * 100)}).`,
      `Use up to three decimal places (e.g. ${thresholdRatioText(raw * 100)}).`
    );

  // 4) 숫자로 끝 — 세미콜론은 자바스크립트 습관
  if (iRef.i < s.length) {
    if (s.slice(iRef.i).trim() === ";") return m(...PY_NO_SEMI);
    return m(`숫자 뒤에는 더 이상 아무것도 없어야 해요. 지금 입력: 「${s.slice(iRef.i, iRef.i + 8)}」`, `Nothing should come after the number. You typed: "${s.slice(iRef.i, iRef.i + 8)}"`);
  }

  // 정수 천분율로 반올림한 뒤 10으로 나눠, 신뢰도(소수 1자리 %)와 같은 자릿수의 % 로 맞춘다
  const pctRaw = Math.round(raw * 1000) / 10;
  const pct = Math.min(THRESH_MAX_PCT, Math.max(THRESH_MIN_PCT, pctRaw));
  const notice =
    pct !== pctRaw
      ? pick(
          lang,
          `threshold를 ${raw} → ${numJosa(thresholdRatioText(pct), "으로")} 조정했어요 (허용 범위 ${THRESH_MIN_PCT / 100}~${THRESH_MAX_PCT / 100}).`,
          `Adjusted threshold from ${raw} to ${thresholdRatioText(pct)} (allowed range ${THRESH_MIN_PCT / 100}-${THRESH_MAX_PCT / 100}).`
        )
      : null;
  return { ok: true, pct, notice };
}

// ━━━ 시험·검증 사진 기본 자동 선택 개수 (학습 · 검증 · 시험 세 묶음) ━━━
//   ▸ base = 그 클래스의 견본 장수(견본이 없으면 전체 장수). ② 내 사진·⑨ 보충 사진은 늘 학습 쪽이라 개수 계산에 넣지 않는다.
//   ▸ 시험: 클래스당 25%(최소 2장), 검증: 15%(최소 1장), 나머지가 학습. 견본 100장이면 시험 25 · 검증 15 · 학습 60.
//   ▸ 학습 사진은 최소 TRAIN_MIN 장, 검증 사진도 최소 1장 남기도록 줄인다.
//   scripts/benchmark_models.mjs 가 같은 식을 쓴다 — 바꾸면 같이 고친다.
export function defaultHoldCount(base: number, len: number = base): number {
  if (base <= 0 || len <= 0) return 0;
  const raw = Math.min(Math.max(2, Math.floor(base * 0.25)), len - TRAIN_MIN - 1);
  return Math.max(1, Math.min(raw, len));
}
export function defaultValCount(base: number, remaining: number): number {
  if (base <= 0) return 0;
  return Math.max(0, Math.min(Math.max(1, Math.floor((base * 15) / 100)), remaining - TRAIN_MIN));
}
