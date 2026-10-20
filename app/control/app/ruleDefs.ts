import type { Station, RoomState } from "@/lib/sim";
import type { Lang } from "@/lib/lang";

// ━━━ 캡스톤: 자동화 규칙 빌더용 상수 ━━━
// 각 조건은 어떤 데이터(source)에서 오는지 함께 저장한다 (데이터 조합 유도의 핵심).
//   ▸ 온도 조건은 출처가 둘이라 이름으로 구분한다 — "바깥 기온"은 STEP 1 날씨,
//     "센서 온도"는 STEP 3 내 보드. 예전에는 둘 다 센서 온도로 판정해 날씨 조건이
//     날씨를 보지 않았다(구 라벨은 lib/sim 의 LEGACY_CONDITION_LABELS 가 치환한다).
export const CONDITIONS: { source: Station; label: string }[] = [
  { source: "weather", label: "비가 온다는 예보면" },
  { source: "weather", label: "바깥 기온이 30°C를 넘으면" },
  { source: "yolo", label: "병해가 의심되면" },
  { source: "yolo", label: "해충 흔적이 보이면" },
  // STEP 2 를 딸기 익음(3단계) 모드로 한 반의 조건. 잎 모드에서는 늘 거짓이다
  { source: "yolo", label: "딸기가 다 익으면" },
  { source: "sensor", label: "습도가 40% 아래로 내려가면(건조)" },
  { source: "sensor", label: "습도가 80%를 넘으면(과습)" },
  { source: "sensor", label: "센서 온도가 30°C를 넘으면" },
  // 40%는 실제 스마트팜 서비스 결합 진단의 딸기 마름 경계(적정범위 하한)와 같은 값
  { source: "sensor", label: "토양수분이 40% 아래로 내려가면(마름)" },
  // 60%는 그 위쪽 경계 — 결합 판정("젖은 흙 + 병해 의심 = 과습")을 학생이 직접 만들 수 있게 한다
  { source: "sensor", label: "토양수분이 60%를 넘으면(젖음)" },
  { source: "camera", label: "열매가 감지되면" },
  { source: "camera", label: "잎이 시들어 보이면" },
];

export const ACTIONS: string[] = [
  "물을 준다",
  "물 주기를 줄인다",
  "조명(LED)을 켠다",
  "환기팬을 켠다",
  "농장주에게 알림을 보낸다",
  "차광 커튼을 친다",
  "기록을 남긴다",
];

// ━━━ CONDITIONS.label / ACTIONS 문자열은 저장 데이터이자 판정 키다(automation_rules에
//     저장되고 CONDITION_EVAL·actuatorKind가 이 문자열로 분기한다) — 절대 값을 바꾸지
//     않고, 표시 전용 en 맵만 따로 둔다. 맵에 없는 값은 원문(ko)으로 폴백한다. ━━━
//   ▸ 값에 "If"를 붙이지 않는다. 화면은 언제나 앞에 c.then("만약"/"If")을 따로 두고
//     결합 규칙은 "A and B"로 잇기 때문에, 값에 If가 있으면 "If If soil moisture …",
//     "… and If leaves look wilted" 처럼 두 번 붙는다(한국어 라벨에는 '만약'이 없어
//     같은 문제가 없었다). 드롭다운도 라벨이 "If (condition)"이라 조건절만 있으면 된다.
export const CONDITION_EN: Record<string, string> = {
  "비가 온다는 예보면": "rain is forecast",
  "바깥 기온이 30°C를 넘으면": "outdoor temp goes above 30°C",
  "병해가 의심되면": "disease is suspected",
  "해충 흔적이 보이면": "pest signs appear",
  "딸기가 다 익으면": "strawberries are fully ripe",
  "습도가 40% 아래로 내려가면(건조)": "humidity drops below 40% (dry)",
  "습도가 80%를 넘으면(과습)": "humidity goes above 80% (overwatered)",
  "센서 온도가 30°C를 넘으면": "sensor temp goes above 30°C",
  "토양수분이 40% 아래로 내려가면(마름)": "soil moisture drops below 40% (dry)",
  "토양수분이 60%를 넘으면(젖음)": "soil moisture goes above 60% (wet)",
  "열매가 감지되면": "fruit is detected",
  "잎이 시들어 보이면": "leaves look wilted",
};

export const ACTION_EN: Record<string, string> = {
  "물을 준다": "Water the plants",
  "물 주기를 줄인다": "Reduce watering",
  "조명(LED)을 켠다": "Turn on the LED light",
  "환기팬을 켠다": "Turn on the vent fan",
  "농장주에게 알림을 보낸다": "Notify the farm owner",
  "차광 커튼을 친다": "Close the shade curtain",
  "기록을 남긴다": "Log the event",
};

export function condLabel(label: string, lang: Lang): string {
  return lang === "en" ? (CONDITION_EN[label] ?? label) : label;
}
export function actionLabel(action: string, lang: Lang): string {
  return lang === "en" ? (ACTION_EN[action] ?? action) : action;
}

// ━━━ 캡스톤 코드 뷰(U5-1): 규칙 → 파이썬 if문 번역 (표시 전용) ━━━
//   automation_rules에 저장되는 condition·action 문자열(위 CONDITIONS.label· ACTIONS)은
//   그대로 두고, 화면에서만 "파이썬으로 쓰면 이렇게" 두 줄을 보여준다. 변수·함수 이름은
//   조건·행동 각각의 id(값)에 1:1로 묶어 항상 같은 이름을 쓴다 — 그래야 규칙이 여러 개라도
//   같은 조건은 항상 같은 변수로 보인다. 변수 이름은 판서(슬라이드 27)·규칙 코드 셀
//   파서(parseRuleCell)와 완전히 같다 — 학생이 코드 셀에 친 문장이 코드 뷰에 그대로
//   다시 보여야(라운드트립) 헷갈리지 않는다. 불리언 변수는 비교 없이 그 자체로 조건.
export const CONDITION_PY: Record<string, string> = {
  "비가 온다는 예보면": "rain_forecast",
  "바깥 기온이 30°C를 넘으면": "outside_temp > 30", // 날씨(STEP 1)에서 온 기온
  "병해가 의심되면": "disease",
  "해충 흔적이 보이면": "pest",
  "딸기가 다 익으면": "ripe",
  "습도가 40% 아래로 내려가면(건조)": "hum < 40",
  "습도가 80%를 넘으면(과습)": "hum > 80",
  "센서 온도가 30°C를 넘으면": "temp > 30", // 내 보드(STEP 3)가 잰 온도
  "토양수분이 40% 아래로 내려가면(마름)": "soil < 40",
  "토양수분이 60%를 넘으면(젖음)": "soil > 60",
  "열매가 감지되면": "fruit",
  "잎이 시들어 보이면": "wilting",
};

// 함수 호출부는 언어와 무관(코드는 언어를 안 바꾼다) — 급수만 안전장치(4초)를 알려주는
// 주석이 붙으므로 그 주석만 ko/en 병기한다.
export const ACTION_PY_CALL: Record<string, string> = {
  "물을 준다": "give_water()",
  "물 주기를 줄인다": "reduce_water()",
  "조명(LED)을 켠다": "led_on()",
  "환기팬을 켠다": "fan_on()",
  "농장주에게 알림을 보낸다": "notify()",
  "차광 커튼을 친다": "close_shade()",
  "기록을 남긴다": "log_event()",
};
export const ACTION_PY_COMMENT: Record<Lang, Record<string, string>> = {
  ko: { "물을 준다": "# 펌프 4초" },
  en: { "물을 준다": "# pump 4s" },
};

// 규칙 한 건(condition·action 문자열)을 파이썬 if문 2줄로 번역한다. 매핑에 없는 값은
// (구 데이터 등) 조용히 자리표시자로 폴백 — 표시만 하는 기능이라 실패 경로가 없다.
// 결합 규칙의 조건절도 `if A and B:` 그대로라 학생이 코드 셀에 친 조건·행동이 그대로 보인다
// (다만 여기서는 파이썬 관례대로 행동을 들여쓴 둘째 줄에 두므로, 셀에 친 한 줄과 줄 수는 다르다).
export function ruleToPython(
  r: { condition: string; condition2?: string; action: string },
  lang: Lang
): string {
  const cond = CONDITION_PY[r.condition] ?? "condition";
  const cond2 = r.condition2 ? (CONDITION_PY[r.condition2] ?? "condition") : null;
  const call = ACTION_PY_CALL[r.action] ?? "do_action()";
  const comment = ACTION_PY_COMMENT[lang][r.action];
  return `if ${cond}${cond2 ? ` and ${cond2}` : ""}:\n    ${comment ? `${call}   ${comment}` : call}`;
}

// 결합 규칙의 앞 조건을 「~고」로 잇는다 — 「60%를 넘으면(젖음) 그리고 병해가 의심되면」은 어색해서
//   「토양수분이 60%를 넘고(젖음) 병해가 의심되면」으로 읽히게 한다(코드의 and 는 바로 아래 코드 뷰에 그대로 보인다).
//   조건 라벨은 모두 「…면」 또는 「…면(괄호)」로 끝난다. 「예보면」만 「예보이고」가 자연스럽다.
export function andForm(label: string): string {
  const m = /^(.*?)(\([^)]*\))?$/.exec(label)!;
  const core = m[1];
  const tail = m[2] ?? "";
  const joined = core.endsWith("예보면")
    ? `${core.slice(0, -1)}이고`
    : core.endsWith("으면")
    ? `${core.slice(0, -2)}고`
    : core.endsWith("면")
    ? `${core.slice(0, -1)}고`
    : core;
  return joined + tail;
}

// 규칙의 조건을 사람 말로 — 결합 규칙은 앞 조건을 「~고」로 이어 붙인다(영어는 "A and B").
export function ruleCondText(
  r: { condition: string; condition2?: string },
  lang: Lang
): string {
  const a = condLabel(r.condition, lang);
  if (!r.condition2) return a;
  const b = condLabel(r.condition2, lang);
  return lang === "en" ? `${a} and ${b}` : `${andForm(a)} ${b}`;
}

// ━━━ 실물 연동 대상 행동 분류 (ACTIONS의 실제 문자열 기준) ━━━
//   ▸ 조명 계열   "조명(LED)을 켠다" → devices.led_on  (켜기/끄기 토글)
//   ▸ 환기팬 계열 "환기팬을 켠다"    → devices.fan_on  (켜기/끄기 토글)
//   ▸ 물 주기 계열 "물을 준다"       → devices.pump_on (1회 급수 — 보드가 4초 후 스스로 끔)
//     ※ "물 주기를 줄인다"는 급수를 '줄이는' 행동이므로 실물 급수 대상이 아니다.
//   그 외(알림·차광 커튼·기록)는 화면 안에서만 동작한다.
export type ActuatorKind = "led" | "fan" | "pump";
export const isLedAction = (action: string) => /LED|조명/i.test(action);
export const isFanAction = (action: string) => /환기|팬/.test(action);
export const isPumpAction = (action: string) => action === "물을 준다";
export function actuatorKind(action: string): ActuatorKind | null {
  if (isLedAction(action)) return "led";
  if (isFanAction(action)) return "fan";
  if (isPumpAction(action)) return "pump";
  return null;
}

// ━━━ 규칙 시뮬레이터: 시뮬레이션 상황(situation) 타입 ━━━
//   학생이 만든 규칙이 "실제로 반응하는지" 확인하기 위한 가짜 현재 상태.
// 기상청이 돌려주는 하늘 상태 4종 — 겨울에 "눈"이 오면 예전에는 맑음으로 떨어졌다
export const SKY_OPTIONS = ["맑음", "구름", "비", "눈"] as const;
export const isSkyOption = (v: string): v is (typeof SKY_OPTIONS)[number] =>
  (SKY_OPTIONS as readonly string[]).includes(v);

export type Sit = {
  sky: (typeof SKY_OPTIONS)[number];
  airTemp: number; // 바깥 기온(°C) — STEP 1 공공데이터 날씨에서 온 값
  temp: number; // 센서 온도(°C) — STEP 3 내 보드가 잰 값
  hum: number;
  soil: number; // 토양수분(%)
  aiLabel: "건강한 잎" | "병해 의심" | "해충 흔적";
  fruit: boolean; // 열매가 보임
  wilt: boolean; // 잎이 시듦
  ripe: boolean; // 최근 익음 판정이 「다 익음」
};

// 조건 label → 불리언 판정 함수. 매핑에 없는 label은 조용히 false.
export const CONDITION_EVAL: Record<string, (s: Sit) => boolean> = {
  "비가 온다는 예보면": (s) => s.sky === "비",
  "바깥 기온이 30°C를 넘으면": (s) => s.airTemp > 30, // 날씨(STEP 1)에서 온 기온
  "병해가 의심되면": (s) => s.aiLabel === "병해 의심",
  "해충 흔적이 보이면": (s) => s.aiLabel === "해충 흔적",
  "딸기가 다 익으면": (s) => s.ripe === true,
  "습도가 40% 아래로 내려가면(건조)": (s) => s.hum < 40,
  "습도가 80%를 넘으면(과습)": (s) => s.hum > 80,
  "센서 온도가 30°C를 넘으면": (s) => s.temp > 30, // 내 보드(STEP 3)가 잰 온도
  "토양수분이 40% 아래로 내려가면(마름)": (s) => s.soil < 40, // 딸기 '마름' 경계 40%와 정합
  "토양수분이 60%를 넘으면(젖음)": (s) => s.soil > 60, // 결합 판정의 '젖음' 쪽 경계
  "열매가 감지되면": (s) => s.fruit === true,
  "잎이 시들어 보이면": (s) => s.wilt === true,
};

export function evalCondition(label: string, s: Sit): boolean {
  const fn = Object.hasOwn(CONDITION_EVAL, label) ? CONDITION_EVAL[label] : undefined; // 「constructor」 같은 상속 키는 조건이 아니다
  return fn ? fn(s) : false;
}

// 규칙 한 건의 판정 — 결합 규칙(and)은 두 조건이 **모두** 참일 때만 발동한다.
// condition2가 없으면 조건 하나짜리(기존 저장분 포함)와 똑같이 동작한다.
export function evalRule(r: { condition: string; condition2?: string }, s: Sit): boolean {
  return evalCondition(r.condition, s) && (r.condition2 ? evalCondition(r.condition2, s) : true);
}

const AI_JUDGEMENT = /^(건강한 잎|병해 의심|병해 잎|해충 흔적|덜 익음|반쯤 익음|다 익음|판단보류)/;
const LEAF_JUDGEMENT = /^(건강한 잎|병해 의심|병해 잎|해충 흔적)/;
const RIPE_JUDGEMENT = /^(덜 익음|반쯤 익음|다 익음)/;

// 방의 최신 데이터에서 시뮬레이터 초기 상황을 채운다 (없으면 기본값).
//   ripeness: 이 방의 지금 STEP 2 모드(roomUsesRipeness). 3시간판에서 모드를 바꾼 방은 옛 모드의
//   마지막 판정(「병해 의심」 등)이 최신으로 남아 실물 연동을 움직이지 않게, 다른 모드의 판정은 건너뛴다.
export function initSit(state: RoomState, ripeness: boolean): Sit {
  const w = state.weather_cache[state.weather_cache.length - 1];
  const sr = state.sensor_readings[state.sensor_readings.length - 1];
  const sky: Sit["sky"] = w && isSkyOption(w.sky) ? w.sky : "맑음";
  // AI의 가장 최근 판정: STEP 2 진단 label(「병해 의심」「다 익음 · 익음 정도 92%」)과 STEP 4 카메라
  // note(「병해 잎 96.4%」「다 익음 96.4% · 익음 정도 92%」) 중 더 늦은 것. 체험 모드 장면 note
  // (「열매 감지」 등)는 판정이 아니라 뺀다. 최근 판정이 판단보류면 그 앞 기록으로 돌아가지 않고
  // 병해도 다 익음도 아닌 것으로 본다(예전에는 판단보류를 건너뛰어 옛 「다 익음」이 계속 참이었다).
  // 구간 판정(「반쯤 익음~다 익음 사이 · 익음 정도 72%」)도 판정으로 세고, 「다 익음 」으로 시작하지 않아 ripe 는 거짓이다.
  const latest = [
    ...state.diagnoses.map((d) => ({ at: d.created_at, text: d.label })),
    ...state.camera_frames.map((f) => ({ at: f.created_at, text: f.note })),
  ]
    .filter((r) => AI_JUDGEMENT.test(r.text) && !(ripeness ? LEAF_JUDGEMENT : RIPE_JUDGEMENT).test(r.text))
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1)?.text ?? "";
  const aiLabel: Sit["aiLabel"] = /^(병해 의심|병해 잎)/.test(latest)
    ? "병해 의심"
    : latest.startsWith("해충 흔적")
    ? "해충 흔적"
    : "건강한 잎";
  return {
    sky,
    airTemp: w ? w.temp : 24, // 아직 날씨를 안 받아왔으면 조건이 걸리지 않는 평범한 값
    temp: sr ? sr.temp : 24,
    hum: sr ? sr.hum : 60,
    soil: sr?.soil ?? 55,
    aiLabel,
    fruit: false,
    wilt: false,
    ripe: latest.startsWith("다 익음 "),
  };
}
