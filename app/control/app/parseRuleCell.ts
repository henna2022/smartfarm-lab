// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 규칙 코드 셀 파싱 — 파이썬 한 줄 if
//     기본:     if 조건: 행동()
//     결합(심화): if 조건 and 조건: 행동()      ← 두 조건이 모두 참일 때만 발동
//   yolo/page.tsx 의 parseConfigCell·sensor/page.tsx 의 checkEduSql 과 같은 엄격성
//   (소문자·띄어쓰기 한 칸까지 정확해야 통과, 처음 어긋난 지점을 짚는다).
//   단 여기는 파이썬이다 — 세미콜론을 붙이면 "자바스크립트와 달라요"라고 알려주고,
//   문장은 콜론(:)과 행동 함수 호출로 끝난다.
//
//   변수·행동 이름은 판서에 고정된 것과 1:1 — 파싱에 성공하면 기존 규칙 객체의
//   조건 id(CONDITIONS.label)·행동 id(ACTIONS 문자열)로 매핑해 돌려준다.
//   엔진·시뮬레이터·실물 연동·중복 검사는 이 id 그대로 쓴다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
import type { Station } from "@/lib/sim";
import { type Lang, pick } from "@/lib/lang";

export type RuleParse =
  | {
      ok: true;
      source: Station;
      condition: string;
      action: string;
      /** 결합 판정(심화) — "if A and B: 행동()" 의 둘째 조건. 둘 다 참일 때만 발동한다 */
      condition2?: string;
      source2?: Station;
    }
  | { ok: false; error: string };

type NumericSpec = { op: "<" | ">"; value: number; source: Station; condition: string };

// 수치형 조건 6종(soil 2·hum 2·temp·outside_temp) — 비교 연산자·기준값은 판서에 고정된 값 그대로 (그 조합이 조건 id를 결정한다)
const NUMERIC_CONDS: Record<string, NumericSpec[]> = {
  soil: [
    { op: "<", value: 40, source: "sensor", condition: "토양수분이 40% 아래로 내려가면(마름)" },
    // 결합 판정(심화) 전용 — 과습 쪽 경계. 잎 판정과 묶어 "젖은 흙 + 병해 의심 = 과습"을 만든다.
    { op: ">", value: 60, source: "sensor", condition: "토양수분이 60%를 넘으면(젖음)" },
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

type Matched = { source: Station; condition: string };

// 어떤 조건이 NUMERIC_CONDS의 어느 변수·spec에 해당하는지 역으로 찾는다.
function numericSpecOf(condition: string): { varName: string; spec: NumericSpec } | null {
  for (const [varName, specs] of Object.entries(NUMERIC_CONDS)) {
    const spec = specs.find((sp) => sp.condition === condition);
    if (spec) return { varName, spec };
  }
  return null;
}

// 두 조건을 and로 묶으면 어떤 값도 동시에 만족할 수 없는("죽은 규칙") 조합인지 검사.
// 같은 수치형 변수(soil·hum 등)의 서로 반대 방향(< / >) 경계를 묶으면 항상 이 경우다
// (예: soil < 40 그리고 soil > 60 — 한 값이 40 미만이면서 60 초과일 수 없다).
// 드롭다운 빌더(page.tsx)와 이 파일의 코드 셀 파서가 같은 판정을 쓰도록 여기서 export한다.
export function isDeadRulePair(conditionA: string, conditionB: string): boolean {
  const a = numericSpecOf(conditionA);
  const b = numericSpecOf(conditionB);
  return !!a && !!b && a.varName === b.varName && a.spec.op !== b.spec.op;
}

export function parseRuleCell(input: string, lang: Lang): RuleParse {
  const err = (error: string): RuleParse => ({ ok: false, error });
  const m = (ko: string, en: string) => err(pick(lang, ko, en));
  // 탭(U+0009)도 다른 유니코드 공백들과 함께 일반 공백으로 정규화한다. 표·코드에디터·
  // 엑셀에서 복사해 붙여넣을 때 and/or 앞뒤 구분자가 탭으로 들어오면, 이 정규화가 없을 때
  // andTypo·hasAnd·or 감지 정규식(전부 리터럴 ASCII 공백만 매칭)이 전부 실패해 조건이
  // 이미 있는데 하나 더 쓰라거나 콜론이 빠졌다는, 실제와 다른 안내로 샌다.
  const s = input.replace(/[\t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ").trim();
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

  /**
   * 조건 하나를 읽는다.
   * @param tail 이 조건 뒤에 붙어야 하는 것 — 마지막 조건이면 콜론(":"), `and` 앞이면 "".
   * @returns 성공하면 Matched, 실패하면 오류 문자열
   */
  const readCondition = (tail: ":" | ""): Matched | string => {
    const condTok = word();
    const condBare = condTok.split(/[<>=:;!(]/)[0]; // 붙여 쓴 기호 앞의 변수 이름만
    const numericSpecs = NUMERIC_CONDS[condTok];

    if (numericSpecs) {
      // 수치형: 변수 → 한 칸 → 연산자 → 한 칸 → 기준값(마지막 조건이면 콜론까지)
      const varName = condTok;
      iRef.i += condTok.length;
      const e1 = spaceAfter(varName);
      if (e1) return e1;
      const opCh = s[iRef.i];
      if (opCh !== "<" && opCh !== ">") {
        const [tk, te] = gotClause(word());
        return pick(
          lang,
          `${varName} 다음에는 비교 연산자(<, >)가 와야 해요. ${tk}`,
          `A comparison operator (<, >) should come after ${varName}. ${te}`
        );
      }
      const spec = numericSpecs.find((x) => x.op === opCh);
      if (!spec) {
        const ex = numericSpecs[0];
        return pick(
          lang,
          `이 조건은 판서대로 ${varName} ${ex.op} ${ex.value} 로 써요. 지금 입력: 「${opCh}」`,
          `Write this condition as on the board: ${varName} ${ex.op} ${ex.value}. You typed: "${opCh}"`
        );
      }
      iRef.i += 1;
      if (s[iRef.i] === "=")
        return pick(
          lang,
          `비교 연산자는 ${opCh} 한 글자만 써요. 지금 입력: 「${opCh}=」`,
          `Use just ${opCh} for the comparison, nothing more. You typed: "${opCh}="`
        );
      const e2 = spaceAfter(opCh);
      if (e2) return e2;

      const valTok = word();
      const expected = `${spec.value}${tail}`;
      if (valTok !== expected) {
        // 여러 기준값이 있는 변수(soil 40/60 등)는 다른 쪽 값이면 그 spec 으로 다시 본다
        const alt = numericSpecs.find((x) => x.op === opCh && valTok === `${x.value}${tail}`);
        if (alt) {
          iRef.i += valTok.length;
          const e4 = spaceAfter(expected);
          if (e4) return e4;
          return { source: alt.source, condition: alt.condition };
        }
        if (tail === ":" && valTok === String(spec.value)) {
          // 무엇이 빠졌는지에 따라 말이 달라야 한다. 예전에는 셋을 한 문장으로 뭉뚱그려,
          //   콜론을 아예 안 쓴 줄에도 「앞을 띄우지 않아요」라고 했고, and 를 쓰다 만 줄에는
          //   콜론을 붙이라고 했다가 다음 줄에서 붙이지 말라고 했다(정반대 안내).
          const rest = s.slice(iRef.i + valTok.length);
          if (/^\s*:/.test(rest))
            return pick(
              lang,
              `콜론(:)은 기준값에 붙여 써요 — 앞을 띄우지 않아요: ${spec.value}:`,
              `Put a colon (:) right after ${spec.value}, no space before it: ${spec.value}:`
            );
          if (/^\s*and\b/.test(rest))
            return pick(
              lang,
              "and 로 조건을 이으려면 뒤에 조건을 하나 더 써요 — 콜론(:)은 마지막 조건 뒤에 한 번만 붙여요: if 조건 and 조건: 행동()",
              "To join with and, write one more condition after it — the colon (:) goes once, after the last condition: if cond and cond: action()"
            );
          return pick(
            lang,
            `조건 뒤에 콜론(:)이 빠졌어요 — 기준값에 붙여 써요: ${spec.value}:`,
            `The colon (:) after the condition is missing — put it right after ${spec.value}: ${spec.value}:`
          );
        }
        if (tail === "" && valTok === `${spec.value}:`)
          return pick(
            lang,
            `조건이 아직 안 끝났어요 — and 앞의 조건에는 콜론(:)을 붙이지 않아요. 지금 입력: 「${valTok}」`,
            `The condition isn't over yet — don't put a colon (:) before "and". You typed: "${valTok}"`
          );
        if (valTok.startsWith(expected))
          return pick(
            lang,
            `${tail === ":" ? "콜론(:)" : "기준값"} 뒤에 빈칸 한 칸이 필요해요. 지금 입력: 「${valTok}」`,
            `Add one space after the ${tail === ":" ? "colon (:)" : "threshold"}. You typed: "${valTok}"`
          );
        // `60and` 처럼 숫자에 and 를 붙여 쓴 경우 — 기준값은 이미 맞다
        if (valTok.startsWith(String(spec.value)) && /^[A-Za-z]+$/.test(valTok.slice(String(spec.value).length)))
          return pick(
            lang,
            `숫자와 다음 낱말 사이에 빈칸 한 칸을 띄어요. 지금 입력: 「${valTok}」`,
            `Put one space between the number and the next word. You typed: "${valTok}"`
          );
        const [tk, te] = gotClause(valTok);
        return pick(
          lang,
          `기준값은 판서대로 써요: ${varName} ${spec.op} ${spec.value}. ${tk}`,
          `Use the threshold from the board: ${varName} ${spec.op} ${spec.value}. ${te}`
        );
      }
      iRef.i += valTok.length;
      const e3 = spaceAfter(expected);
      if (e3) return e3;
      return { source: spec.source, condition: spec.condition };
    }

    if (tail === ":" && condTok.endsWith(":") && BOOL_CONDS[condTok.slice(0, -1)]) {
      // 불리언형(마지막 조건): 변수에 콜론을 붙여서 그대로 조건
      const def = BOOL_CONDS[condTok.slice(0, -1)];
      iRef.i += condTok.length;
      const e = spaceAfter(condTok);
      if (e) return e;
      return { source: def.source, condition: def.condition };
    }

    if (tail === "" && BOOL_CONDS[condTok]) {
      // 불리언형(and 앞): 콜론 없이 변수만.
      //   단 뒤에 비교 기호가 붙으면(`disease == True and …`) 그대로 통과시키면 안 된다 —
      //   다음 토큰이 and 가 아니라 「==」라서 "조건 두 개는 and 로 묶어요"라는, 이미 and 를
      //   쓴 학생에게 하나 마나 한 안내가 나간다.
      if (/^\s+[<>=!]/.test(s.slice(iRef.i + condTok.length)))
        return pick(
          lang,
          `${condTok}는 참/거짓 값이라 비교하지 않고 그대로 조건이 돼요: if ${condTok} and …`,
          `${condTok} is a true/false value — use it as the condition by itself: if ${condTok} and …`
        );
      const def = BOOL_CONDS[condTok];
      iRef.i += condTok.length;
      const e = spaceAfter(condTok);
      if (e) return e;
      return { source: def.source, condition: def.condition };
    }

    if (condTok.includes(";"))
      return pick(lang, `${SEMI_KO} 지금 입력: 「${condTok}」`, `${SEMI_EN} You typed: "${condTok}"`);

    if (BOOL_CONDS[condBare]) {
      if (tail === "" && condTok === `${condBare}:`)
        return pick(
          lang,
          `and 앞의 조건에는 콜론(:)을 붙이지 않아요: if ${condBare} and …`,
          `Don't put a colon (:) before "and": if ${condBare} and …`
        );
      // 참/거짓 변수를 숫자처럼 비교한 줄 — word()가 빈칸에서 끊겨 condTok 이 변수 이름뿐이라
      // 그냥 두면 아래 "콜론을 붙여 써요"로 빠진다. 그런데 콜론은 이미 문장 끝에 있으니
      // 시킨 대로 고치면 오히려 더 틀린 문장이 된다. 비교 기호가 뒤따르면 여기서 잡는다.
      if (/^\s*[<>=!]/.test(s.slice(iRef.i + condTok.length)) || /[<>=!]/.test(condTok))
        return pick(
          lang,
          `${condBare}는 참/거짓 값이라 비교하지 않고 그대로 조건이 돼요: if ${condBare}: 지금 입력: 「${condTok}」`,
          `${condBare} is a true/false value — use it as the condition by itself, with no comparison: if ${condBare}: You typed: "${condTok}"`
        );
      if (condTok === condBare) {
        const rest = s.slice(iRef.i + condTok.length);
        if (/^\s*:/.test(rest))
          return pick(
            lang,
            `콜론(:)은 조건에 붙여 써요 — 앞을 띄우지 않아요: ${condBare}:`,
            `Put a colon (:) right after ${condBare}, no space before it: ${condBare}:`
          );
        if (/^\s*and\b/.test(rest))
          return pick(
            lang,
            "and 로 조건을 이으려면 뒤에 조건을 하나 더 써요 — 콜론(:)은 마지막 조건 뒤에 한 번만 붙여요: if 조건 and 조건: 행동()",
            "To join with and, write one more condition after it — the colon (:) goes once, after the last condition: if cond and cond: action()"
          );
        return pick(
          lang,
          `조건 뒤에 콜론(:)이 빠졌어요 — 조건에 붙여 써요: ${condBare}:`,
          `The colon (:) after the condition is missing — put it right after ${condBare}: ${condBare}:`
        );
      }
      if (condTok.startsWith(`${condBare}:`))
        return pick(
          lang,
          `콜론(:) 뒤에 빈칸 한 칸이 필요해요. 지금 입력: 「${condTok}」`,
          `Add one space after the colon (:). You typed: "${condTok}"`
        );
      return pick(
        lang,
        // 수업 자료는 "불리언"이 아니라 "참/거짓"으로 가르친다 — 화면도 같은 말을 쓴다
        `${condBare}는 참/거짓 값이라 비교 없이 그대로 조건이 돼요: if ${condBare}: 지금 입력: 「${condTok}」`,
        `${condBare} is a true/false value — use it as the condition by itself: if ${condBare}: You typed: "${condTok}"`
      );
    }

    if (NUMERIC_CONDS[condBare]) {
      const ex = NUMERIC_CONDS[condBare][0];
      if (/[<>]/.test(condTok))
        return pick(
          lang,
          `비교 연산자(<, >) 양옆에 빈칸을 한 칸씩 띄어요. 지금 입력: 「${condTok}」`,
          `Put one space on each side of the comparison operator (<, >). You typed: "${condTok}"`
        );
      return pick(
        lang,
        `${condBare}는 숫자 변수라 비교해서 써요 — 판서: ${condBare} ${ex.op} ${ex.value}. 지금 입력: 「${condTok}」`,
        `${condBare} is a number variable, so compare it — board: ${condBare} ${ex.op} ${ex.value}. You typed: "${condTok}"`
      );
    }

    const lowerBare = condBare.toLowerCase();
    if (condBare !== lowerBare && (NUMERIC_CONDS[lowerBare] || BOOL_CONDS[lowerBare]))
      return pick(lang, `${LOWER_KO} 지금 입력: 「${condTok}」`, `${LOWER_EN} You typed: "${condTok}"`);
    return pick(
      lang,
      `「${condBare || condTok}」는 오늘 배운 변수가 아니에요 — 판서의 변수 표에서 골라요.`,
      `"${condBare || condTok}" isn't one of today's variables — pick one from the board.`
    );
  };

  // 1) if
  {
    const w = word();
    if (w !== "if") {
      if (w.toLowerCase() === "if")
        return m(`${LOWER_KO} 지금 입력: 「${w}」`, `${LOWER_EN} You typed: "${w}"`);
      if (/^if[^A-Za-z0-9_]/.test(w))
        return m(
          "파이썬은 if 뒤에 괄호를 쓰지 않아요 — 빈칸 한 칸을 띄고 조건을 바로 써요: if soil < 40: …",
          "Python doesn't put parentheses after if — leave one space and write the condition: if soil < 40: …"
        );
      const [tk, te] = gotClause(w);
      return m(`if로 시작해요. ${tk}`, `Start with if. ${te}`);
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("if");
    if (e) return err(e);
  }

  // 2) 조건 — 하나만 쓰거나, `and` 로 두 개를 묶는다(결합 판정).
  //   먼저 "조건 and" 형태인지 앞을 훑어본다. and 가 보이면 첫 조건은 콜론 없이 읽는다.
  //   `&&`·대문자 AND 도 and 자리로 받아 각각 맞는 안내를 준다 (여기서 못 받으면
  //   "콜론이 빠졌다" 같은 엉뚱한 곳을 짚게 된다).
  const rest = s.slice(iRef.i);
  // 첫 조건 뒤 콜론을 and 앞에 빈칸 없이 바로 붙이면(예: "40:and", "disease:and") 아래
  // colonAt 이 이 콜론을 "마지막 조건의 콜론"으로 오인해 hasAnd 를 false 로 잘못 판정한다.
  // 그러면 이어지는 안내가 "콜론 뒤에 빈칸을 넣어라"(공백만 추가하라는 뜻)로 나가고,
  // 시킨 대로 공백만 넣으면 이번엔 "and 앞엔 콜론을 붙이지 않는다"는 정반대 안내가
  // 나가 두 메시지 사이를 무한히 오가게 된다. 콜론은 항상 마지막 조건 뒤 한 번뿐이라
  // "콜론+and 가 붙어 있다"는 조합 자체가 늘 오류다 — 여기서 먼저 잡아 진짜 원인을 짚는다.
  // (공백을 이미 넣은 변형 "60: and disease: notify()"는 아래 hasAnd 로직이 정상 처리한다.)
  //
  // 단, 이 검사는 "문장의 **첫** 콜론"이 and/&&에 바로 붙어 있을 때만 조건 오류로
  // 본다. 조건이 이미 정상 콜론으로 끝난 뒤, 행동 호출부 안에(예: 두 번째 행동을
  // 실수로 이어 붙이려다) 콜론+and 가 나오는 경우(예: "if disease: notify():and()")는
  // 조건을 and 로 묶으려 한 게 아니라 행동 쪽 실수라 이 메시지가 원인과 맞지 않는다
  // — 그런 경우는 걸러내고 아래 일반 파싱(행동 함수 검사)이 실제 원인을 짚게 둔다.
  const firstColonIdx = rest.indexOf(":");
  const colonAndMatch = /:(?:and|&&)\b/i.exec(rest);
  if (colonAndMatch && colonAndMatch.index === firstColonIdx)
    return m(
      "콜론(:)은 조건을 다 쓴 뒤 맨 마지막에 한 번만 붙여요 — and로 이어 쓸 때는 첫 조건 뒤에 콜론을 넣지 않아요: if 조건 and 조건: 행동()",
      'The colon (:) goes only once, after all the conditions are written — don\'t put one before joining with "and": if A and B: action()'
    );
  // and 는 **콜론 앞(조건 자리)** 에서만 찾는다. 문장 전체를 훑으면
  // "if soil < 40: give_water() and led_on()"(행동 두 개) 같은 실수에서 결합 규칙으로
  // 오인해, 멀쩡한 콜론을 지우라고 엉뚱한 곳을 짚게 된다.
  const colonAt = rest.indexOf(":");
  const condPart = colonAt >= 0 ? rest.slice(0, colonAt) : rest;
  // and 를 한 글자 틀리면(adn·nad·nd…) 아래 스캔에 안 걸려 "콜론을 붙여 써요"로 엉뚱한
  // 곳을 짚고, 시킨 대로 고치면 더 틀려진다. 철자만 뒤섞인 토큰을 먼저 잡아 준다.
  const andTypo = / ([A-Za-z]{2,4}) /.exec(condPart);
  if (
    andTypo &&
    andTypo[1].toLowerCase() !== "and" &&
    [...andTypo[1].toLowerCase()].sort().join("") === [...andTypo[1].toLowerCase()].filter((c) => "and".includes(c)).sort().join("") &&
    andTypo[1].length >= 2 &&
    !NUMERIC_CONDS[andTypo[1]] &&
    !BOOL_CONDS[andTypo[1]]
  )
    return m(
      `조건 두 개는 and 로 묶어요 — 철자를 확인해요. 지금 입력: 「${andTypo[1]}」`,
      `Join two conditions with "and" — check the spelling. You typed: "${andTypo[1]}"`
    );
  const andHits = condPart.match(/ (?:and|&&) /gi) ?? [];
  const hasAnd = andHits.length > 0;
  if (andHits.length > 1)
    return m(
      "조건은 두 개까지 묶어요 — and 는 한 번만 써요.",
      'Join at most two conditions — use "and" only once.'
    );
  // or 는 오늘 범위 밖이다. 여기서 안 받으면 "콜론을 붙여 써요" 같은 엉뚱한 안내가 나간다.
  if (/ (?:or|\|\|) /i.test(condPart))
    return m(
      "오늘은 and 만 써요 — and 는 둘 다 참일 때만 발동해요. (or 는 둘 중 하나만 참이어도 발동하는 말이에요)",
      'Today we only use "and" — it fires only when both are true. ("or" fires when either one is true.)'
    );

  let matched: Matched;
  let matched2: Matched | undefined;

  if (hasAnd) {
    const first = readCondition("");
    if (typeof first === "string") return err(first);
    matched = first;

    const andTok = word();
    if (andTok !== "and") {
      if (andTok.toLowerCase() === "and")
        return m(`${LOWER_KO} 지금 입력: 「${andTok}」`, `${LOWER_EN} You typed: "${andTok}"`);
      if (andTok === "&&")
        return m(
          "파이썬에서는 and 라고 써요 — && 는 자바스크립트예요.",
          'In Python you write "and" — "&&" is JavaScript.'
        );
      const [tk, te] = gotClause(andTok);
      return m(
        `조건 두 개는 and 로 묶어요 — if 조건 and 조건: 행동(). ${tk}`,
        `Join two conditions with "and" — if A and B: action(). ${te}`
      );
    }
    iRef.i += andTok.length;
    {
      const e = spaceAfter("and");
      if (e) return err(e);
    }

    const second = readCondition(":");
    if (typeof second === "string") return err(second);
    matched2 = second;

    if (matched.condition === matched2.condition)
      return m(
        "and 양쪽에 같은 조건을 두 번 쓰면 의미가 없어요 — 서로 다른 조건을 묶어요.",
        "Joining the same condition twice with \"and\" changes nothing — join two different conditions."
      );

    if (isDeadRulePair(matched.condition, matched2.condition))
      return m(
        `한 값이 「${matched.condition}」이면서 동시에 「${matched2.condition}」일 수는 없어요 — 이렇게 묶으면 규칙이 절대 발동하지 않아요. 서로 다른 변수를 묶어 보세요.`,
        `A value can't be both "${matched.condition}" and "${matched2.condition}" at the same time — combined this way, the rule can never fire. Combine conditions on different variables instead.`
      );
  } else {
    const only = readCondition(":");
    if (typeof only === "string") return err(only);
    matched = only;
  }

  // 3) 행동 함수 호출 — 이름은 코드 뷰와 같은 7종, 괄호 필수·괄호 안은 비움
  const actTok = word();
  const actBare = actTok.split(/[(;)=:]/)[0];
  const actionId = ACTION_FNS[actBare];
  if (actionId === undefined) {
    // `if soil > 60: and disease: notify()` — and 앞 조건에 콜론을 붙인 실수. 콜론에서
    // 조건이 끝난 것으로 읽혀 and 가 행동 자리에 오고, "행동 함수가 아니에요"로 엉뚱한
    // 곳을 짚는다(정작 이 실수를 위한 문구는 콜론 때문에 도달하지 못한다).
    if (/^(and|&&)$/i.test(actBare))
      return m(
        "and 앞의 조건에는 콜론(:)을 붙이지 않아요 — 콜론은 조건을 다 쓴 뒤 한 번만 써요: if 조건 and 조건: 행동()",
        'Don\'t put a colon (:) before "and" — the colon comes once, after both conditions: if A and B: action()'
      );
    if (ACTION_FNS[actBare.toLowerCase()] !== undefined)
      return m(`${LOWER_KO} 지금 입력: 「${actTok}」`, `${LOWER_EN} You typed: "${actTok}"`);
    return m(
      `「${actBare || actTok}」는 오늘 배운 행동 함수가 아니에요 — 판서의 행동 표에서 골라요.`,
      `"${actBare || actTok}" isn't one of today's action functions — pick one from the board.`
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
    if (actTok === `${actBare}(`) {
      // word()는 빈칸에서 끊기므로 "give_water( )" 도 여기로 온다 — 닫는 괄호는 화면에
      // 멀쩡히 보이는데 "빠졌다"고 하면 학생이 고칠 곳을 못 찾는다. 괄호 안 빈칸을 따로 짚는다.
      if (/^\s+\)/.test(s.slice(iRef.i + actTok.length)))
        return m(
          `괄호 안에는 빈칸도 넣지 않아요 — 붙여 써요: ${actBare}()`,
          `Don't put a space inside the parentheses either — write ${actBare}()`
        );
      return m(`닫는 괄호())가 빠졌어요: ${actBare}()`, `The closing parenthesis ()) is missing: ${actBare}()`);
    }
    if (actTok === `${actBare})`)
      return m(
        `여는 괄호(()가 빠졌어요: ${actBare}()`,
        `The opening parenthesis (() is missing: ${actBare}()`
      );
    return m(
      `괄호 안에는 아무것도 넣지 않아요: ${actBare}(). 지금 입력: 「${actTok}」`,
      `Leave the parentheses empty: ${actBare}(). You typed: "${actTok}"`
    );
  }
  iRef.i += actTok.length;

  // 4) 문장 끝 — 파이썬은 세미콜론 없이 여기서 끝난다
  if (iRef.i < s.length) {
    const rest2 = s.slice(iRef.i).trim();
    if (rest2.startsWith(";")) return m(SEMI_KO, SEMI_EN);
    // 행동을 and 로 이어 붙이는 실수 — 조건은 묶을 수 있어도 행동은 규칙당 하나다
    if (/^(and|&&)\b/i.test(rest2))
      return m(
        "and 로 묶는 건 조건이에요 — 행동은 규칙 하나에 하나씩이에요. 규칙을 두 개로 나눠 만들어요.",
        '"and" joins conditions, not actions — one action per rule. Make it two separate rules.'
      );
    return m(
      `행동 함수 뒤에는 아무것도 더 쓰지 않아요. 지금 입력: 「${rest2.slice(0, 20)}」`,
      `Nothing should come after the action function. You typed: "${rest2.slice(0, 20)}"`
    );
  }

  return matched2
    ? {
        ok: true,
        source: matched.source,
        condition: matched.condition,
        source2: matched2.source,
        condition2: matched2.condition,
        action: actionId,
      }
    : { ok: true, source: matched.source, condition: matched.condition, action: actionId };
}
