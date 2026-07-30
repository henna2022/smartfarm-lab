// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 규칙 코드 셀 파싱 — 파이썬 한 줄 if: "if 조건: 행동()"
//   yolo/page.tsx 의 parseConfigCell·sensor/page.tsx 의 checkEduSql 과 같은 엄격성
//   (소문자·띄어쓰기 한 칸까지 정확해야 통과, 처음 어긋난 지점을 짚는다).
//   단 여기는 파이썬이다 — 세미콜론을 붙이면 "자바스크립트와 달라요"라고 알려주고,
//   문장은 콜론(:)과 행동 함수 호출로 끝난다.
//
//   변수·행동 이름은 판서(슬라이드 27·28)에 고정된 것과 1:1 —
//   파싱에 성공하면 기존 규칙 객체의 조건 id(CONDITIONS.label)·행동 id(ACTIONS 문자열)로
//   매핑해 돌려준다. 엔진·시뮬레이터·실물 연동·중복 검사는 이 id 그대로 쓴다(무변경).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
import type { Station } from "@/lib/sim";
import { type Lang, pick } from "@/lib/lang";

export type RuleParse =
  | { ok: true; source: Station; condition: string; action: string }
  | { ok: false; error: string };

type NumericSpec = { op: "<" | ">"; value: number; source: Station; condition: string };

// 수치형 조건 5종 — 비교 연산자·기준값은 판서에 고정된 값 그대로 (그 조합이 조건 id를 결정한다)
const NUMERIC_CONDS: Record<string, NumericSpec[]> = {
  soil: [
    { op: "<", value: 40, source: "sensor", condition: "토양수분이 40% 아래로 내려가면(마름)" },
  ],
  hum: [
    { op: "<", value: 40, source: "sensor", condition: "습도가 40% 아래로 내려가면(건조)" },
    { op: ">", value: 80, source: "sensor", condition: "습도가 80%를 넘으면(과습)" },
  ],
  temp: [{ op: ">", value: 30, source: "sensor", condition: "센서 온도가 30°C를 넘으면" }],
  outside_temp: [
    { op: ">", value: 30, source: "weather", condition: "바깥 기온이 30°C를 넘으면" },
  ],
};

// 불리언형 조건 5종 — 변수 자체가 조건 (비교 없이 그대로 쓴다)
const BOOL_CONDS: Record<string, { source: Station; condition: string }> = {
  rain_forecast: { source: "weather", condition: "비가 온다는 예보면" },
  disease: { source: "yolo", condition: "병해가 의심되면" },
  pest: { source: "yolo", condition: "해충 흔적이 보이면" },
  fruit: { source: "camera", condition: "열매가 감지되면" },
  wilting: { source: "camera", condition: "잎이 시들어 보이면" },
};

// 행동 함수 7종 — 코드 뷰(ACTION_PY_CALL)와 정확히 같은 이름 ↔ 기존 행동 id
const ACTION_FNS: Record<string, string> = {
  give_water: "물을 준다",
  reduce_water: "물 주기를 줄인다",
  led_on: "조명(LED)을 켠다",
  fan_on: "환기팬을 켠다",
  notify: "농장주에게 알림을 보낸다",
  close_shade: "차광 커튼을 친다",
  log_event: "기록을 남긴다",
};

const SEMI_KO = "파이썬은 세미콜론을 붙이지 않아요 — 자바스크립트와 달라요.";
const SEMI_EN = "Python doesn't use semicolons — unlike JavaScript.";
const LOWER_KO = "파이썬은 소문자로 써요.";
const LOWER_EN = "Python is written in lowercase.";

export function parseRuleCell(input: string, lang: Lang): RuleParse {
  const err = (error: string): RuleParse => ({ ok: false, error });
  const m = (ko: string, en: string) => err(pick(lang, ko, en));
  const s = input.replace(/ /g, " ").trim();
  if (!s)
    return m(
      "코드 셀에 규칙을 입력한 뒤 추가를 눌러요.",
      "Type the rule into the code cell, then press Add."
    );
  if (s.includes("\n"))
    return m("규칙은 줄바꿈 없이 한 줄로 이어 써요.", "Write the rule on one line, with no line breaks.");

  const iRef = { i: 0 };
  const word = () => (/^[^\s]+/.exec(s.slice(iRef.i)) ?? [""])[0];
  // 다음 글자가 "정확히 한 칸"인지 — 문장이 끊겼으면 마저 쓰라고 안내 (여긴 세미콜론이 아니라 행동 함수가 끝이다)
  const spaceAfter = (label: string, labelEn: string = label): string | null => {
    if (iRef.i >= s.length)
      return pick(
        lang,
        "문장이 아직 끝나지 않았어요 — 행동 함수까지 마저 써요 (예: if soil < 40: give_water()).",
        "The statement isn't finished yet — write all the way to the action function (e.g. if soil < 40: give_water())."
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
  // 문장이 예상보다 일찍 끝나 캡처한 토큰이 빈 문자열이면 "지금 입력: 「」"(빈 따옴표)로
  // 보이는 대신, 뭐가 빠졌는지 알려준다 (yolo parseConfigCell의 gotClause 패턴)
  const gotClause = (w: string): [string, string] =>
    w.length > 0
      ? [`지금 입력: 「${w}」`, `You typed: "${w}"`]
      : ["여기에 와야 할 내용이 빠져 있어요.", "There's nothing here — something is missing."];

  // 1) if
  {
    const w = word();
    if (w !== "if") {
      if (w.toLowerCase() === "if")
        return m(`${LOWER_KO} 지금 입력: 「${w}」`, `${LOWER_EN} You typed: "${w}"`);
      const [tk, te] = gotClause(w);
      return m(`if로 시작해요. ${tk}`, `Start with if. ${te}`);
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("if");
    if (e) return err(e);
  }

  // 2) 조건 — 수치형(변수 비교) 또는 불리언형(변수 그대로)
  const condTok = word();
  const condBare = condTok.split(/[<>=:;!(]/)[0]; // 붙여 쓴 기호 앞의 변수 이름만
  let matched: { source: Station; condition: string };

  const numericSpecs = NUMERIC_CONDS[condTok];
  if (numericSpecs) {
    // 수치형: 변수 → 한 칸 → 연산자 → 한 칸 → 기준값에 콜론을 붙여서
    const varName = condTok;
    iRef.i += condTok.length;
    {
      const e = spaceAfter(varName);
      if (e) return err(e);
    }
    const opCh = s[iRef.i];
    if (opCh !== "<" && opCh !== ">") {
      const [tk, te] = gotClause(word());
      return m(
        `${varName} 다음에는 비교 연산자(<, >)가 와야 해요. ${tk}`,
        `A comparison operator (<, >) should come after ${varName}. ${te}`
      );
    }
    const spec = numericSpecs.find((x) => x.op === opCh);
    if (!spec) {
      const ex = numericSpecs[0];
      return m(
        `이 조건은 판서대로 ${varName} ${ex.op} ${ex.value} 로 써요. 지금 입력: 「${opCh}」`,
        `Write this condition as on the board: ${varName} ${ex.op} ${ex.value}. You typed: "${opCh}"`
      );
    }
    iRef.i += 1;
    if (s[iRef.i] === "=")
      return m(
        `비교 연산자는 ${opCh} 한 글자만 써요. 지금 입력: 「${opCh}=」`,
        `Use just ${opCh} for the comparison, nothing more. You typed: "${opCh}="`
      );
    {
      const e = spaceAfter(opCh);
      if (e) return err(e);
    }
    const valTok = word();
    const expected = `${spec.value}:`;
    if (valTok !== expected) {
      if (valTok === String(spec.value))
        return m(
          `${spec.value} 다음에는 콜론(:)을 붙여 써요(빈칸 없이): ${spec.value}:`,
          `Put a colon (:) right after ${spec.value}, no space before it: ${spec.value}:`
        );
      if (valTok.startsWith(expected))
        return m(
          `콜론(:) 뒤에 빈칸 한 칸이 필요해요. 지금 입력: 「${valTok}」`,
          `Add one space after the colon (:). You typed: "${valTok}"`
        );
      const [tk, te] = gotClause(valTok);
      return m(
        `기준값은 판서대로 써요: ${varName} ${spec.op} ${spec.value}. ${tk}`,
        `Use the threshold from the board: ${varName} ${spec.op} ${spec.value}. ${te}`
      );
    }
    iRef.i += valTok.length;
    matched = { source: spec.source, condition: spec.condition };
    {
      const e = spaceAfter(expected);
      if (e) return err(e);
    }
  } else if (condTok.endsWith(":") && BOOL_CONDS[condTok.slice(0, -1)]) {
    // 불리언형: 변수에 콜론을 붙여서 그대로 조건
    const def = BOOL_CONDS[condTok.slice(0, -1)];
    iRef.i += condTok.length;
    matched = { source: def.source, condition: def.condition };
    {
      const e = spaceAfter(condTok);
      if (e) return err(e);
    }
  } else if (condTok.includes(";")) {
    return m(`${SEMI_KO} 지금 입력: 「${condTok}」`, `${SEMI_EN} You typed: "${condTok}"`);
  } else if (BOOL_CONDS[condBare]) {
    if (condTok === condBare)
      return m(
        `${condBare} 다음에는 콜론(:)을 붙여 써요(빈칸 없이): ${condBare}:`,
        `Put a colon (:) right after ${condBare}, no space before it: ${condBare}:`
      );
    if (condTok.startsWith(`${condBare}:`))
      return m(
        `콜론(:) 뒤에 빈칸 한 칸이 필요해요. 지금 입력: 「${condTok}」`,
        `Add one space after the colon (:). You typed: "${condTok}"`
      );
    return m(
      `${condBare}는 불리언 변수라 비교 없이 그대로 조건이 돼요: if ${condBare}: 지금 입력: 「${condTok}」`,
      `${condBare} is a boolean variable — use it as the condition by itself: if ${condBare}: You typed: "${condTok}"`
    );
  } else if (NUMERIC_CONDS[condBare]) {
    const ex = NUMERIC_CONDS[condBare][0];
    if (/[<>]/.test(condTok))
      return m(
        `비교 연산자(<, >) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${condTok}」`,
        `Put one space on each side of the comparison operator (<, >). You typed: "${condTok}"`
      );
    return m(
      `${condBare}는 숫자 변수라 비교해서 써요 — 판서: ${condBare} ${ex.op} ${ex.value}. 지금 입력: 「${condTok}」`,
      `${condBare} is a number variable, so compare it — board: ${condBare} ${ex.op} ${ex.value}. You typed: "${condTok}"`
    );
  } else {
    const lowerBare = condBare.toLowerCase();
    if (condBare !== lowerBare && (NUMERIC_CONDS[lowerBare] || BOOL_CONDS[lowerBare]))
      return m(`${LOWER_KO} 지금 입력: 「${condTok}」`, `${LOWER_EN} You typed: "${condTok}"`);
    return m(
      `「${condBare || condTok}」는 오늘 배운 변수가 아니에요 — 판서(슬라이드 27)의 변수 표에서 골라요.`,
      `"${condBare || condTok}" isn't one of today's variables — pick one from the board (slide 27).`
    );
  }

  // 3) 행동 함수 호출 — 이름은 코드 뷰와 같은 7종, 괄호 필수·괄호 안은 비움
  const actTok = word();
  const actBare = actTok.split(/[(;)=:]/)[0];
  const actionId = ACTION_FNS[actBare];
  if (actionId === undefined) {
    if (ACTION_FNS[actBare.toLowerCase()] !== undefined)
      return m(`${LOWER_KO} 지금 입력: 「${actTok}」`, `${LOWER_EN} You typed: "${actTok}"`);
    return m(
      `「${actBare || actTok}」는 오늘 배운 행동 함수가 아니에요 — 판서(슬라이드 28)의 행동 표에서 골라요.`,
      `"${actBare || actTok}" isn't one of today's action functions — pick one from the board (slide 28).`
    );
  }
  if (actTok !== `${actBare}()`) {
    if (actTok === actBare)
      return m(
        `함수를 실행하려면 괄호를 붙여 써요(빈칸 없이): ${actBare}()`,
        `To call the function, put parentheses right after it, no space: ${actBare}()`
      );
    if (actTok.includes(";"))
      return m(`${SEMI_KO} 지금 입력: 「${actTok}」`, `${SEMI_EN} You typed: "${actTok}"`);
    if (actTok === `${actBare}(`)
      return m(`닫는 괄호())가 빠졌어요: ${actBare}()`, `The closing parenthesis ()) is missing: ${actBare}()`);
    return m(
      `괄호 안에는 아무것도 넣지 않아요: ${actBare}(). 지금 입력: 「${actTok}」`,
      `Leave the parentheses empty: ${actBare}(). You typed: "${actTok}"`
    );
  }
  iRef.i += actTok.length;

  // 4) 문장 끝 — 파이썬은 세미콜론 없이 여기서 끝난다
  if (iRef.i < s.length) {
    const rest = s.slice(iRef.i).trim();
    if (rest.startsWith(";")) return m(SEMI_KO, SEMI_EN);
    return m(
      `행동 함수 뒤에는 아무것도 더 쓰지 않아요. 지금 입력: 「${rest.slice(0, 20)}」`,
      `Nothing should come after the action function. You typed: "${rest.slice(0, 20)}"`
    );
  }

  return { ok: true, source: matched.source, condition: matched.condition, action: actionId };
}
