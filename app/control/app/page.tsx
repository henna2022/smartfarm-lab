"use client";

// ━━━ 내 스마트팜 앱 미리보기 (PC 화면 + 폰 사이즈 결과물) ━━━
//   실습은 PC 와이드로 하지만, 결과물(완성 앱)은 실제 모바일 앱 크기로 보여준다.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer } from "recharts";
import {
  useRoom,
  useRoomState,
  completedCount,
  addRule,
  removeRule,
  automationSourcesUsed,
  safeGet,
  safeSet,
  safeRemove,
  Station,
  RoomState,
} from "@/lib/sim";
import {
  LabShell,
  RoomBadge,
  ProgressBadge,
  TeacherCheckButton,
  CodeView,
  fmtTime,
  josa,
  useRequireRoom,
  useAutoGrowTextarea,
} from "../shared";
import { parseRuleCell, isDeadRulePair } from "./parseRuleCell";
import { FARM_VARS, checkVarName } from "./farmVars";
import { checkHysteresis } from "./checkHysteresis";
import { Lang, pick, useLang } from "@/lib/lang";
import { markPumpSent, pumpWaitLeftMs } from "@/lib/pumpClock";
import {
  eduConfigured,
  fetchRecentReadings,
  hasFreshReading,
  setDeviceLed,
  setDeviceFan,
  startDevicePump,
  DeviceApiError,
  EduReading,
} from "@/lib/eduSupabase";
import {
  Sun,
  Cloud,
  CloudRain,
  Snowflake,
  Thermometer,
  Lock,
  Settings,
  X,
  Target,
  PartyPopper,
  Lightbulb,
  CheckCircle2,
  Fan,
  Sprout,
  Droplet,
  Droplets,
  Bug,
  Leaf,
  Play,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";

// 하늘 상태 → lucide 아이콘 (기존 SKY_EMOJI 맵 대체)
function skyIcon(sky: string, className: string) {
  switch (sky) {
    case "맑음":
      return <Sun className={className} />;
    case "구름":
      return <Cloud className={className} />;
    case "비":
      return <CloudRain className={className} />;
    case "눈":
      return <Snowflake className={className} />;
    default:
      return <Thermometer className={className} />;
  }
}
// 흰 글자 배지 배경으로 쓰이므로 4.5:1 이상 대비를 내는 진한 톤 (axe color-contrast)
const LABEL_COLOR: Record<string, string> = {
  "건강한 잎": "#2D7A5F",
  "병해 의심": "#C0392B",
  "해충 흔적": "#B45309",
  판단보류: "#5F6B76", // 신뢰도 75% 미만 — 단정하지 않고 보류
};

// AI 진단 라벨(diag.label·aiLabel) 표시 전용 en 맵 — 값 자체(데이터 키)는 그대로 두고 화면 표시만 바꾼다
const AI_LABEL_EN: Record<string, string> = {
  "건강한 잎": "Healthy leaf",
  "병해 의심": "Possible disease",
  "해충 흔적": "Pest signs",
  판단보류: "Hold judgment",
};

// 기상청 하늘 상태(Sit.sky·weather.sky) 표시 전용 en 맵
// 지역명·작물명도 저장값은 한국어 고정이고 화면 표시만 바꾼다 (STEP 1 REGION_EN 과 같은 원리)
const REGION_EN: Record<string, string> = {
  서울: "Seoul",
  양평: "Yangpyeong",
  광주: "Gwangju",
  부산: "Busan",
  제주: "Jeju",
  "내 위치": "My location",
};
const CROP_EN: Record<string, string> = { 딸기: "Strawberry" };

const SKY_EN: Record<string, string> = {
  맑음: "Sunny",
  구름: "Cloudy",
  비: "Rain",
  눈: "Snow",
};

const STEP_LINKS: { key: Station; href: string; label: string; labelEn: string }[] = [
  {
    key: "weather",
    href: "/control/weather",
    label: "STEP 1 · 공공데이터 날씨",
    labelEn: "STEP 1 · Public data weather",
  },
  {
    key: "yolo",
    href: "/control/yolo",
    label: "STEP 2 · AI 비전 학습",
    labelEn: "STEP 2 · AI vision training",
  },
  {
    key: "sensor",
    href: "/control/sensor",
    label: "STEP 3 · IoT 센서",
    labelEn: "STEP 3 · IoT sensor",
  },
  {
    key: "camera",
    href: "/control/camera",
    label: "STEP 4 · 카메라(영상)",
    labelEn: "STEP 4 · Camera (video)",
  },
];

// ━━━ 캡스톤: 자동화 규칙 빌더용 상수 ━━━
// 각 조건은 어떤 데이터(source)에서 오는지 함께 저장한다 (데이터 조합 유도의 핵심).
//   ▸ 온도 조건은 출처가 둘이라 이름으로 구분한다 — "바깥 기온"은 STEP 1 날씨,
//     "센서 온도"는 STEP 3 내 보드. 예전에는 둘 다 센서 온도로 판정해 날씨 조건이
//     날씨를 보지 않았다(구 라벨은 lib/sim 의 LEGACY_CONDITION_LABELS 가 치환한다).
const CONDITIONS: { source: Station; label: string }[] = [
  { source: "weather", label: "비가 온다는 예보면" },
  { source: "weather", label: "바깥 기온이 30°C를 넘으면" },
  { source: "yolo", label: "병해가 의심되면" },
  { source: "yolo", label: "해충 흔적이 보이면" },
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

const ACTIONS: string[] = [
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
const CONDITION_EN: Record<string, string> = {
  "비가 온다는 예보면": "rain is forecast",
  "바깥 기온이 30°C를 넘으면": "outdoor temp goes above 30°C",
  "병해가 의심되면": "disease is suspected",
  "해충 흔적이 보이면": "pest signs appear",
  "습도가 40% 아래로 내려가면(건조)": "humidity drops below 40% (dry)",
  "습도가 80%를 넘으면(과습)": "humidity goes above 80% (overwatered)",
  "센서 온도가 30°C를 넘으면": "sensor temp goes above 30°C",
  "토양수분이 40% 아래로 내려가면(마름)": "soil moisture drops below 40% (dry)",
  "토양수분이 60%를 넘으면(젖음)": "soil moisture goes above 60% (wet)",
  "열매가 감지되면": "fruit is detected",
  "잎이 시들어 보이면": "leaves look wilted",
};

const ACTION_EN: Record<string, string> = {
  "물을 준다": "Water the plants",
  "물 주기를 줄인다": "Reduce watering",
  "조명(LED)을 켠다": "Turn on the LED light",
  "환기팬을 켠다": "Turn on the vent fan",
  "농장주에게 알림을 보낸다": "Notify the farm owner",
  "차광 커튼을 친다": "Close the shade curtain",
  "기록을 남긴다": "Log the event",
};

function condLabel(label: string, lang: Lang): string {
  return lang === "en" ? (CONDITION_EN[label] ?? label) : label;
}
function actionLabel(action: string, lang: Lang): string {
  return lang === "en" ? (ACTION_EN[action] ?? action) : action;
}

// ━━━ 캡스톤 코드 뷰(U5-1): 규칙 → 파이썬 if문 번역 (표시 전용) ━━━
//   automation_rules에 저장되는 condition·action 문자열(위 CONDITIONS.label· ACTIONS)은
//   그대로 두고, 화면에서만 "파이썬으로 쓰면 이렇게" 두 줄을 보여준다. 변수·함수 이름은
//   조건·행동 각각의 id(값)에 1:1로 묶어 항상 같은 이름을 쓴다 — 그래야 규칙이 여러 개라도
//   같은 조건은 항상 같은 변수로 보인다. 변수 이름은 판서(슬라이드 27)·규칙 코드 셀
//   파서(parseRuleCell)와 완전히 같다 — 학생이 코드 셀에 친 문장이 코드 뷰에 그대로
//   다시 보여야(라운드트립) 헷갈리지 않는다. 불리언 변수는 비교 없이 그 자체로 조건.
const CONDITION_PY: Record<string, string> = {
  "비가 온다는 예보면": "rain_forecast",
  "바깥 기온이 30°C를 넘으면": "outside_temp > 30", // 날씨(STEP 1)에서 온 기온
  "병해가 의심되면": "disease",
  "해충 흔적이 보이면": "pest",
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
const ACTION_PY_CALL: Record<string, string> = {
  "물을 준다": "give_water()",
  "물 주기를 줄인다": "reduce_water()",
  "조명(LED)을 켠다": "led_on()",
  "환기팬을 켠다": "fan_on()",
  "농장주에게 알림을 보낸다": "notify()",
  "차광 커튼을 친다": "close_shade()",
  "기록을 남긴다": "log_event()",
};
const ACTION_PY_COMMENT: Record<Lang, Record<string, string>> = {
  ko: { "물을 준다": "# 펌프 4초" },
  en: { "물을 준다": "# pump 4s" },
};

// 규칙 한 건(condition·action 문자열)을 파이썬 if문 2줄로 번역한다. 매핑에 없는 값은
// (구 데이터 등) 조용히 자리표시자로 폴백 — 표시만 하는 기능이라 실패 경로가 없다.
// 결합 규칙의 조건절도 `if A and B:` 그대로라 학생이 코드 셀에 친 조건·행동이 그대로 보인다
// (다만 여기서는 파이썬 관례대로 행동을 들여쓴 둘째 줄에 두므로, 셀에 친 한 줄과 줄 수는 다르다).
function ruleToPython(
  r: { condition: string; condition2?: string; action: string },
  lang: Lang
): string {
  const cond = CONDITION_PY[r.condition] ?? "condition";
  const cond2 = r.condition2 ? (CONDITION_PY[r.condition2] ?? "condition") : null;
  const call = ACTION_PY_CALL[r.action] ?? "do_action()";
  const comment = ACTION_PY_COMMENT[lang][r.action];
  return `if ${cond}${cond2 ? ` and ${cond2}` : ""}:\n    ${comment ? `${call}   ${comment}` : call}`;
}

// 규칙의 조건을 사람 말로 — 결합 규칙은 "A 그리고 B" 로 이어 붙인다.
//   "그리고"는 코드의 and 와 같은 말이라는 것을 화면에서 눈으로 잇게 하는 장치다.
function ruleCondText(
  r: { condition: string; condition2?: string },
  lang: Lang
): string {
  const a = condLabel(r.condition, lang);
  if (!r.condition2) return a;
  const b = condLabel(r.condition2, lang);
  return lang === "en" ? `${a} and ${b}` : `${a} 그리고 ${b}`;
}

// ━━━ 실물 연동 대상 행동 분류 (ACTIONS의 실제 문자열 기준) ━━━
//   ▸ 조명 계열   "조명(LED)을 켠다" → devices.led_on  (켜기/끄기 토글)
//   ▸ 환기팬 계열 "환기팬을 켠다"    → devices.fan_on  (켜기/끄기 토글)
//   ▸ 물 주기 계열 "물을 준다"       → devices.pump_on (1회 급수 — 보드가 4초 후 스스로 끔)
//     ※ "물 주기를 줄인다"는 급수를 '줄이는' 행동이므로 실물 급수 대상이 아니다.
//   그 외(알림·차광 커튼·기록)는 화면 안에서만 동작한다.
type ActuatorKind = "led" | "fan" | "pump";
const isLedAction = (action: string) => /LED|조명/i.test(action);
const isFanAction = (action: string) => /환기|팬/.test(action);
const isPumpAction = (action: string) => action === "물을 준다";
function actuatorKind(action: string): ActuatorKind | null {
  if (isLedAction(action)) return "led";
  if (isFanAction(action)) return "fan";
  if (isPumpAction(action)) return "pump";
  return null;
}

// ━━━ 규칙 시뮬레이터: 시뮬레이션 상황(situation) 타입 ━━━
//   학생이 만든 규칙이 "실제로 반응하는지" 확인하기 위한 가짜 현재 상태.
// 기상청이 돌려주는 하늘 상태 4종 — 겨울에 "눈"이 오면 예전에는 맑음으로 떨어졌다
const SKY_OPTIONS = ["맑음", "구름", "비", "눈"] as const;
const isSkyOption = (v: string): v is (typeof SKY_OPTIONS)[number] =>
  (SKY_OPTIONS as readonly string[]).includes(v);

type Sit = {
  sky: (typeof SKY_OPTIONS)[number];
  airTemp: number; // 바깥 기온(°C) — STEP 1 공공데이터 날씨에서 온 값
  temp: number; // 센서 온도(°C) — STEP 3 내 보드가 잰 값
  hum: number;
  soil: number; // 토양수분(%)
  aiLabel: "건강한 잎" | "병해 의심" | "해충 흔적";
  fruit: boolean; // 열매가 보임
  wilt: boolean; // 잎이 시듦
};

// 조건 label → 불리언 판정 함수. 매핑에 없는 label은 조용히 false.
const CONDITION_EVAL: Record<string, (s: Sit) => boolean> = {
  "비가 온다는 예보면": (s) => s.sky === "비",
  "바깥 기온이 30°C를 넘으면": (s) => s.airTemp > 30, // 날씨(STEP 1)에서 온 기온
  "병해가 의심되면": (s) => s.aiLabel === "병해 의심",
  "해충 흔적이 보이면": (s) => s.aiLabel === "해충 흔적",
  "습도가 40% 아래로 내려가면(건조)": (s) => s.hum < 40,
  "습도가 80%를 넘으면(과습)": (s) => s.hum > 80,
  "센서 온도가 30°C를 넘으면": (s) => s.temp > 30, // 내 보드(STEP 3)가 잰 온도
  "토양수분이 40% 아래로 내려가면(마름)": (s) => s.soil < 40, // 딸기 '마름' 경계 40%와 정합
  "토양수분이 60%를 넘으면(젖음)": (s) => s.soil > 60, // 결합 판정의 '젖음' 쪽 경계
  "열매가 감지되면": (s) => s.fruit === true,
  "잎이 시들어 보이면": (s) => s.wilt === true,
};

function evalCondition(label: string, s: Sit): boolean {
  const fn = CONDITION_EVAL[label];
  return fn ? fn(s) : false;
}

// 규칙 한 건의 판정 — 결합 규칙(and)은 두 조건이 **모두** 참일 때만 발동한다.
// condition2가 없으면 조건 하나짜리(기존 저장분 포함)와 똑같이 동작한다.
function evalRule(r: { condition: string; condition2?: string }, s: Sit): boolean {
  return evalCondition(r.condition, s) && (r.condition2 ? evalCondition(r.condition2, s) : true);
}

// 방의 최신 데이터에서 시뮬레이터 초기 상황을 채운다 (없으면 기본값).
function initSit(state: RoomState): Sit {
  const w = state.weather_cache[state.weather_cache.length - 1];
  const sr = state.sensor_readings[state.sensor_readings.length - 1];
  const dg = state.diagnoses[state.diagnoses.length - 1];
  const sky: Sit["sky"] = w && isSkyOption(w.sky) ? w.sky : "맑음";
  const aiLabel: Sit["aiLabel"] =
    dg && (dg.label === "병해 의심" || dg.label === "해충 흔적") ? dg.label : "건강한 잎";
  return {
    sky,
    airTemp: w ? w.temp : 24, // 아직 날씨를 안 받아왔으면 조건이 걸리지 않는 평범한 값
    temp: sr ? sr.temp : 24,
    hum: sr ? sr.hum : 60,
    soil: sr?.soil ?? 55,
    aiLabel,
    fruit: false,
    wilt: false,
  };
}

// Station별 라벨 + 배지 색 (프로젝트 톤에 맞춘 부드러운 파스텔)
const STATION_META: Record<Station, { label: Record<Lang, string>; bg: string; text: string }> = {
  weather: { label: { ko: "날씨", en: "Weather" }, bg: "#E3F0FB", text: "#2B6CB0" },
  yolo: { label: { ko: "AI", en: "AI" }, bg: "#EEE6FB", text: "#7C3AED" },
  sensor: { label: { ko: "센서", en: "Sensor" }, bg: "#FEF3C7", text: "#B45309" },
  camera: { label: { ko: "카메라", en: "Camera" }, bg: "#DCFCE7", text: "#15803D" },
};

// 4개 데이터 사용 현황 체크리스트의 표시 순서
const SOURCE_ORDER: Station[] = ["weather", "yolo", "sensor", "camera"];

function SourceBadge({ source }: { source: Station }) {
  const lang = useLang();
  const m = STATION_META[source];
  return (
    <span
      className="text-[11px] font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ background: m.bg, color: m.text }}
    >
      {m.label[lang]}
    </span>
  );
}

// Locked의 label prop(예: "날씨"·"AI 진단")은 화면 표시 전용 문구라 en 템플릿에 쓸 말을
// 따로 둔다 — josa()는 한국어 전용이라 en 문장은 자체 템플릿으로 조립한다.
const LOCK_LABEL_EN: Record<string, string> = {
  날씨: "weather",
  "AI 진단": "AI diagnosis",
  "실시간 그래프": "the live graph",
  "실시간 카메라": "the live camera",
};

function Locked({ step, href, label }: { step: string; href: string; label: string }) {
  const lang = useLang();
  return (
    <Link
      href={href}
      className="flex items-center gap-2 bg-[#F4F4F1] border border-dashed border-brd rounded-2xl p-4 text-txt3"
    >
      <Lock className="w-5 h-5 shrink-0" />
      {lang === "en" ? (
        <p className="text-[12px] leading-normal">
          Connect <b className="text-txt2">{step}</b> first to unlock{" "}
          {LOCK_LABEL_EN[label] ?? label} ›
        </p>
      ) : (
        // 조사는 앞말에 따라 달라진다 — "STEP 2를"/"STEP 3을", "날씨가"/"AI 진단이"
        <p className="text-[12px] leading-normal">
          <b className="text-txt2">{step}</b>
          {josa(step, "을/를")} 먼저 연결하면 {label}
          {josa(label, "이/가")} 켜져요 ›
        </p>
      )}
    </Link>
  );
}

// ━━━ 캡스톤 활동: 스마트팜 자동화 규칙 만들기 ━━━
//   4개 데이터(날씨·AI·센서·카메라)를 "만약 ~이면 → ~한다" 규칙으로 조합해
//   사람 없이도 스스로 판단하는 스마트팜을 설계하게 하는 종합 활동.
const RULE_BUILDER_COPY = {
  ko: {
    title: "스마트팜 자동화 규칙 만들기",
    intro: (
      <>
        센서·AI·날씨·카메라 하나하나는 단순하지만,{" "}
        <b className="text-g1">‘만약 ~이면 → ~한다’ 규칙으로 조합</b>하면 사람 없이도 똑똑하게
        움직여요.
      </>
    ),
    cellGuide:
      "변수와 행동 함수 이름은 판서의 표를 보고 그대로 써요. 조건 두 개를 and 로 묶으면 둘 다 참일 때만 움직여요 — 판서의 예: if hum > 80 and temp > 30: fan_on()",
    cellRun: "추가",
    cellAdded: "규칙을 추가했어요 — 아래 목록에서 확인해요.",
    builderToggle: "코드가 어려우면 버튼으로 만들기",
    varTitle: "① 오늘 만든 데이터에 이름 붙이기",
    varGuide:
      "규칙을 쓰기 전에, 오늘 여러분이 만든 값 아홉 개에 이름을 붙여요. 값은 이미 들어와 있어요 — 왼쪽 빈칸에 이름만 직접 써요. 이름은 스스로 짓는 게 아니라, 판서의 변수 표에서 이 뜻에 붙은 이름을 찾아 그대로 옮겨 써요.",
    varRule: "판서의 변수 표에서 찾아 그대로 — 전부 소문자, 뜻이 보이게(s 말고 soil), 두 단어는 _로 이어요.",
    varProgress: (n: number, total: number) => `이름 붙인 값 ${n}/${total}`,
    varDone: "아홉 개 모두 이름을 붙였어요. 이제 이 이름들로 규칙을 씁니다.",
    ruleTitle: "② 내 규칙 쓰기",
    ruleLocked:
      "아홉 개 이름을 모두 붙이면 이 코드 셀이 열려요 — 그 이름이 규칙의 조건이 돼요. (아래 버튼으로 만들기는 지금도 쓸 수 있어요)",
    ruleLockedShort: "이름 아홉 개를 붙이면 열려요",
    condLabel: "만약 (조건)",
    condPlaceholder: "조건을 골라요",
    cond2Label: "그리고 (조건 2 · and)",
    cond2Placeholder: "안 써도 돼요",
    sameCond: "and 양쪽에 같은 조건을 두 번 쓰면 의미가 없어요 — 서로 다른 조건을 묶어요.",
    deadRule:
      "이 두 조건은 한 값이 동시에 만족할 수 없어요 — 이렇게 묶으면 규칙이 절대 발동하지 않아요. 서로 다른 변수를 묶어 보세요.",
    actionLabel: "그러면 (행동)",
    actionPlaceholder: "행동을 골라요",
    addBtn: "＋ 규칙 추가",
    duplicate: "이미 같은 규칙을 만들었어요 — 조건이나 행동을 바꿔 보세요.",
    hint: (
      <>
        물 주기는 공기 습도가 아니라 흙(토양수분)으로 판단해요. 온도 조건은 두
        가지예요 — <b className="text-txt2">바깥 기온</b>은 STEP 1 날씨에서,{" "}
        <b className="text-txt2">센서 온도</b>는 STEP 3 내 보드에서 와요.
      </>
    ),
    noRules: "아직 규칙이 없어요. 위 코드 셀에 첫 규칙을 써 보세요.",
    codeIntro: "방금 만든 규칙은 코드로 이렇게 써요. 파이썬 시간에 배운 if문이에요.",
    deleteRule: "규칙 삭제",
    dataStatus: "데이터 조합 현황",
    dataUsing: (n: number) => (
      <>
        현재 <b className="text-g1">{n}/4</b> 데이터 사용 중
      </>
    ),
    goal: (rulesN: number, sourcesN: number) => (
      <>
        <Target className="inline w-3.5 h-3.5 align-[-0.15em] text-txt2" /> 목표:{" "}
        <b className="text-txt2">3개 이상의 규칙</b>을,{" "}
        <b className="text-txt2">서로 다른 데이터 3종 이상</b>으로 만들어보세요. (지금 규칙{" "}
        {rulesN}개 · 데이터 {sourcesN}종)
      </>
    ),
    goalMet:
      "데이터를 조합해 스스로 판단하는 스마트팜을 설계했어요! 이게 바로 진짜 스마트팜의 핵심이에요.",
    then: "만약",
  },
  en: {
    title: "Build smart-farm automation rules",
    intro: (
      <>
        Sensors, AI, weather, and camera are simple on their own, but{" "}
        <b className="text-g1">combine them into &lsquo;if ~ then ~&rsquo; rules</b> and the farm
        starts thinking for itself.
      </>
    ),
    cellGuide:
      "Write variable and action function names exactly as shown on the board. Join two conditions with and, and the rule fires only when both are true — the board example: if hum > 80 and temp > 30: fan_on()",
    cellRun: "Add",
    cellAdded: "Rule added — check the list below.",
    builderToggle: "If the code feels hard, build with buttons",
    varTitle: "① Name the data you made today",
    varGuide:
      "Before writing rules, name the nine values you produced today. The values are already here — you just type the names on the left. Don't invent the names: find each meaning in the variable table on the board and copy the name exactly.",
    varRule: "Copy the names from the variable table on the board — all lowercase, meaning visible (soil, not s), words joined with _.",
    varProgress: (n: number, total: number) => `Named ${n}/${total}`,
    varDone: "All nine are named. Now you'll write rules with those names.",
    ruleTitle: "② Write your rule",
    ruleLocked:
      "Name all nine values above and this code cell opens — those names become your rule conditions. (The button builder below already works.)",
    ruleLockedShort: "opens once all nine names are in",
    condLabel: "If (condition)",
    condPlaceholder: "Pick a condition",
    cond2Label: "And (condition 2 · and)",
    cond2Placeholder: "Optional",
    sameCond: "Joining the same condition twice with \"and\" changes nothing — join two different conditions.",
    deadRule:
      "A value can't satisfy both of these conditions at once — combined this way, the rule can never fire. Combine conditions on different variables instead.",
    actionLabel: "Then (action)",
    actionPlaceholder: "Pick an action",
    addBtn: "＋ Add rule",
    duplicate: "You already made this exact rule — try a different condition or action.",
    hint: (
      <>
        Watering is decided by soil moisture, not air humidity. There are two temperature
        conditions — <b className="text-txt2">outdoor temp</b> comes from STEP 1 weather, and{" "}
        <b className="text-txt2">sensor temp</b> comes from your STEP 3 board.
      </>
    ),
    noRules: "No rules yet. Type your first rule in the code cell above.",
    codeIntro: "Here's the rule you just made, written as code — the if-statement you learned in Python class.",
    deleteRule: "Delete rule",
    dataStatus: "Data combination status",
    dataUsing: (n: number) => (
      <>
        Using <b className="text-g1">{n}/4</b> data sources
      </>
    ),
    goal: (rulesN: number, sourcesN: number) => (
      <>
        <Target className="inline w-3.5 h-3.5 align-[-0.15em] text-txt2" /> Goal:{" "}
        <b className="text-txt2">3+ rules</b> using{" "}
        <b className="text-txt2">3+ different data sources</b>. (Now {rulesN} rule
        {rulesN === 1 ? "" : "s"} · {sourcesN} source{sourcesN === 1 ? "" : "s"})
      </>
    ),
    goalMet:
      "You combined data sources to design a farm that judges for itself — that's the heart of a real smart farm!",
    then: "If",
  },
} as const;

// ━━━ farm_rules.py 코드 셀 — yolo/page.tsx 의 CodeCell 과 같은 시각 언어 ━━━
//   (다크 창 + 타이틀 바 점 3개 + 오류/안내 배너 + 실행 바). 규칙을 파이썬 한 줄 if로
//   직접 타이핑하는 캡스톤 기본 입력. props(에러/성공)로 갈아끼우는 순수 표시 컴포넌트라
//   memo — 방 상태 변경에 따른 잦은 리렌더에 안 흔들린다.
const RuleCodeCell = memo(function RuleCodeCell({
  id,
  filename,
  value,
  onChange,
  onRun,
  error,
  notice,
  runLabel,
  placeholder,
}: {
  id: string;
  filename: string;
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  error?: string | null;
  notice?: string | null;
  runLabel: string;
  placeholder?: string;
}) {
  const taRef = useAutoGrowTextarea(value);
  return (
    <div className="rounded-xl overflow-hidden border border-[#334155] bg-[#0f172a]">
      <div className="flex items-center px-3.5 py-2 bg-[#1e293b] border-b border-[#334155]">
        <span aria-hidden="true" className="flex items-center gap-1.5 shrink-0">
          <span className="w-3 h-3 rounded-full bg-[#f87171]" />
          <span className="w-3 h-3 rounded-full bg-[#fbbf24]" />
          <span className="w-3 h-3 rounded-full bg-[#34d399]" />
        </span>
        <span className="ml-3 bg-[#0f172a] text-[#e2e8f0] text-[11px] font-mono font-bold px-3 py-1.5 rounded-md">
          {filename}
        </span>
      </div>
      <div className="py-3 px-3.5">
        <label htmlFor={id} className="sr-only">
          {filename}
        </label>
        <textarea
          ref={taRef}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={1}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          className="w-full resize-none bg-transparent font-mono text-[12.5px] max-sm:text-[11px] leading-relaxed text-[#fde68a] placeholder:text-[#7d97a6] focus:outline-none code-focus thin-scroll"
        />
      </div>
      {error && (
        <div
          role="alert"
          className="px-3.5 py-2.5 bg-[#2a1215] border-t border-[#7f1d1d] font-mono text-[11.5px] leading-relaxed text-[#fca5a5]"
          style={{ animation: "fadeIn 0.2s ease-out" }}
        >
          ERROR: {error}
        </div>
      )}
      {!error && notice && (
        <div
          role="status"
          className="px-3.5 py-2.5 bg-[#2a2411] border-t border-[#7f6a1d] font-mono text-[11.5px] leading-relaxed text-[#fde68a]"
          style={{ animation: "fadeIn 0.2s ease-out" }}
        >
          {notice}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 bg-[#1e293b] border-t border-[#334155]">
        <button
          type="button"
          onClick={onRun}
          className="inline-flex items-center gap-1.5 bg-g1 text-white font-extrabold text-sm px-4 py-2 rounded-lg active:scale-[0.98] transition shrink-0"
        >
          <Play className="w-3.5 h-3.5 shrink-0" /> {runLabel}
        </button>
      </div>
    </div>
  );
});

// ━━━ farm_data.py — 변수 이름 붙이기 셀 (캡스톤 ①) ━━━
//   오늘 STEP 1~4에서 학생이 만든 값 아홉 개가 오른쪽에 이미 들어와 있고, 학생은 왼쪽
//   빈칸에 '이름'만 직접 타이핑한다. 여기서 손으로 쓴 이름이 곧 ② 규칙 셀의 조건이 된다.
//   ▸ 통과한 줄은 초록으로 잠기고, 아홉 줄을 다 채워야 ② 규칙 셀이 열린다.
//   ▸ 진행은 방별 localStorage에 저장 — 새로고침해도 하던 자리에서 이어진다.
const varsStorage = (room: string) => `dg_farmvars:${room}`;

/** Sit(방의 최신 데이터)에서 아홉 변수의 현재 값을 뽑아 화면 표기 문자열로 만든다 */
function farmVarValue(name: string, s: Sit): string {
  switch (name) {
    case "soil":
      return `${Math.round(s.soil)}`;
    case "hum":
      return `${Math.round(s.hum)}`;
    case "temp":
      return `${s.temp.toFixed(1)}`;
    case "outside_temp":
      return `${s.airTemp.toFixed(1)}`;
    case "rain_forecast":
      return s.sky === "비" ? "True" : "False";
    case "disease":
      return s.aiLabel === "병해 의심" ? "True" : "False";
    case "pest":
      return s.aiLabel === "해충 흔적" ? "True" : "False";
    case "fruit":
      return s.fruit ? "True" : "False";
    case "wilting":
      return s.wilt ? "True" : "False";
    default:
      return "";
  }
}

function FarmDataCell({
  room,
  sit,
  onDoneChange,
}: {
  room: string;
  sit: Sit;
  onDoneChange: (done: boolean) => void;
}) {
  const lang = useLang();
  const c = RULE_BUILDER_COPY[lang];
  // 통과한 줄만 저장한다 (오답은 남기지 않는다 — 새로고침이 곧 새 시도)
  const [solved, setSolved] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  // 제출 성공 시 그 줄의 입력칸이 <span>으로 바뀌며 포커스가 body 로 떨어진다 —
  // 다음 미완료 줄로, 다 끝났으면 완료 문구로 포커스를 직접 옮겨 준다.
  //   ▸ submit() 안에서 곧바로 requestAnimationFrame으로 옮기면 안 된다 — setSolved는
  //     React 이벤트 핸들러 안에서 호출돼도 커밋(=input이 실제로 span으로 바뀌는 시점)이
  //     동기로 보장되지 않아, rAF가 먼저 실행되면 대상이 아직 DOM에 없어 포커스가 조용히
  //     실패하고 body에 남는다(실측으로 확인). 커밋 이후 실행이 보장되는 useEffect에서 옮긴다.
  const doneMsgRef = useRef<HTMLParagraphElement | null>(null);
  const pendingFocusRef = useRef<string | null>(null); // farmvar id, 또는 완료 문구면 "__done__"

  // 방이 바뀌면 그 방의 진행을 다시 읽는다
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 외부 저장소에서 진행을 다시 읽는 의도된 1회 동기화
    setSolved(() => {
      try {
        const raw = safeGet(varsStorage(room));
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (!parsed || typeof parsed !== "object") return {};
        const out: Record<string, boolean> = {};
        for (const v of FARM_VARS) {
          if ((parsed as Record<string, unknown>)[v.name] === true) out[v.name] = true;
        }
        return out;
      } catch {
        return {};
      }
    });
    setDrafts({});
    setErrors({});
  }, [room]);

  const doneCount = FARM_VARS.filter((v) => solved[v.name]).length;
  const allDone = doneCount === FARM_VARS.length;

  useEffect(() => {
    onDoneChange(allDone);
  }, [allDone, onDoneChange]);

  // solved가 실제로 리렌더에 반영된 뒤(=input이 span으로 바뀐 뒤)에만 포커스를 옮긴다.
  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;
    if (target === "__done__") doneMsgRef.current?.focus();
    else document.getElementById(target)?.focus();
  }, [solved]);

  const submit = (spec: (typeof FARM_VARS)[number]) => {
    const res = checkVarName(spec, drafts[spec.name] ?? "", lang);
    if (!res.ok) {
      setErrors((e) => ({ ...e, [spec.name]: res.error }));
      return;
    }
    setErrors((e) => {
      const rest = { ...e };
      delete rest[spec.name];
      return rest;
    });
    setSolved((s) => {
      const next = { ...s, [spec.name]: true };
      safeSet(varsStorage(room), JSON.stringify(next));
      return next;
    });
    // 다음 미완료 줄(순서상 아래쪽 우선, 없으면 처음부터)로 포커스를 옮긴다.
    // 없으면(=이번이 마지막) 완료 문구로 옮긴다. 위 useEffect가 solved 커밋 이후에 실행한다.
    const idx = FARM_VARS.findIndex((f) => f.name === spec.name);
    const remaining = FARM_VARS.filter((f) => f.name !== spec.name && !solved[f.name]);
    const next = remaining.find((f) => FARM_VARS.indexOf(f) > idx) ?? remaining[0];
    pendingFocusRef.current = next ? `farmvar-${next.name}` : "__done__";
  };

  return (
    <div className="rounded-xl overflow-hidden border border-[#334155] bg-[#0f172a]">
      <div className="flex items-center px-3.5 py-2 bg-[#1e293b] border-b border-[#334155]">
        <span aria-hidden="true" className="flex items-center gap-1.5 shrink-0">
          <span className="w-3 h-3 rounded-full bg-[#f87171]" />
          <span className="w-3 h-3 rounded-full bg-[#fbbf24]" />
          <span className="w-3 h-3 rounded-full bg-[#34d399]" />
        </span>
        <span className="ml-3 bg-[#0f172a] text-[#e2e8f0] text-[11px] font-mono font-bold px-3 py-1.5 rounded-md">
          farm_data.py
        </span>
        <span
          className={`ml-auto text-[11px] font-bold shrink-0 ${
            allDone ? "text-[#7ee2b8]" : "text-[#94a3b8]"
          }`}
          role="status"
        >
          {c.varProgress(doneCount, FARM_VARS.length)}
        </span>
      </div>

      <div className="py-3 font-mono text-[12.5px] max-sm:text-[11px] leading-relaxed overflow-x-auto thin-scroll">
        {FARM_VARS.map((v, i) => {
          const ok = !!solved[v.name];
          const err = errors[v.name];
          return (
            <div key={v.name} className="px-3.5">
              <div className="flex items-baseline gap-2 min-w-max py-0.5">
                <span aria-hidden="true" className="w-6 shrink-0 text-right text-[#94a3b8] select-none">
                  {i + 1}
                </span>
                {ok ? (
                  <span className="text-[#7ee2b8] font-bold w-[15ch] shrink-0">{v.name}</span>
                ) : (
                  <>
                    <label htmlFor={`farmvar-${v.name}`} className="sr-only">
                      {v.meaning[lang]}
                    </label>
                    <input
                      id={`farmvar-${v.name}`}
                      value={drafts[v.name] ?? ""}
                      onChange={(e) => setDrafts((d) => ({ ...d, [v.name]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing) submit(v);
                      }}
                      autoComplete="off"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder={pick(lang, "이름", "name")}
                      className={`w-[15ch] shrink-0 bg-transparent font-mono text-[12.5px] max-sm:text-[11px] max-sm:py-2 text-[#fde68a] placeholder:text-[#7d97a6] border-b border-dashed focus:outline-none code-focus px-1 ${
                        err ? "border-[#fca5a5]" : "border-[#94a3b8] focus:border-[#7ee2b8]"
                      }`}
                    />
                  </>
                )}
                <span className="text-[#e2e8f0] shrink-0">= {farmVarValue(v.name, sit)}</span>
                <span className="text-[#94a3b8] shrink-0">
                  # {v.meaning[lang]} · {v.origin[lang]}
                </span>
                {!ok && (
                  <button
                    type="button"
                    onClick={() => submit(v)}
                    className="ml-2 shrink-0 text-[11px] font-bold text-[#0f172a] bg-[#7ee2b8] rounded-md px-2.5 py-0.5 max-sm:px-3 max-sm:py-2 active:scale-[0.98] transition"
                  >
                    {pick(lang, "확인", "Check")}
                  </button>
                )}
              </div>
              {err && (
                <p
                  role="alert"
                  className="ml-8 mb-1 text-[11.5px] text-[#fca5a5] whitespace-normal max-w-[60ch]"
                >
                  ERROR: {err}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="px-3.5 py-2.5 bg-[#1e293b] border-t border-[#334155]">
        <p
          ref={doneMsgRef}
          tabIndex={-1}
          className={`text-[11px] font-mono focus:outline-none code-focus ${allDone ? "text-[#7ee2b8]" : "text-[#94a3b8]"}`}
        >
          {allDone ? c.varDone : c.varRule}
        </p>
      </div>
    </div>
  );
}

function RuleBuilder({ room, state }: { room: string; state: RoomState }) {
  const lang = useLang();
  const c = RULE_BUILDER_COPY[lang];
  const [condIdx, setCondIdx] = useState<number | "">("");
  // 결합 규칙(and)의 둘째 조건 — 비워 두면 조건 하나짜리 규칙이 된다
  const [cond2Idx, setCond2Idx] = useState<number | "">("");
  const [action, setAction] = useState<string>("");
  // ① 변수 이름 붙이기 완료 여부 — ② 규칙 셀의 잠금을 푼다
  const [varsDone, setVarsDone] = useState(false);
  const varSit = useMemo(() => initSit(state), [state]);
  // farm_rules.py 코드 셀(기본 입력) 상태 — 드롭다운 빌더와 같은 규칙 목록에 추가한다
  const [ruleCode, setRuleCode] = useState("");
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [ruleNotice, setRuleNotice] = useState<string | null>(null);

  const rules = state.automation_rules;
  const sources = automationSourcesUsed(state);
  // 같은 조건·행동 조합은 한 번만 — 목록이 같은 줄로 뒤덮이면 무엇을 만들었는지
  // 알아보기 어렵고, 실물 연동에서도 같은 명령을 두 번 보내는 셈이 된다.
  // 결합 규칙은 조건 두 개가 모두 같아야 같은 규칙 — 순서만 바꾼 것도 같은 규칙으로 본다
  const ruleKey = (r: { condition: string; condition2?: string; action: string }) =>
    `${[r.condition, r.condition2 ?? ""].sort().join("|")}→${r.action}`;
  const draft =
    condIdx === "" || action === ""
      ? null
      : {
          condition: CONDITIONS[condIdx].label,
          condition2: cond2Idx === "" ? undefined : CONDITIONS[cond2Idx].label,
          action,
        };
  const duplicate = draft !== null && rules.some((r) => ruleKey(r) === ruleKey(draft));
  // 같은 조건을 and 양쪽에 두면 조건 하나짜리와 같아진다 — 코드 셀 파서와 같은 규칙
  const sameCond = draft !== null && draft.condition2 === draft.condition;
  // 같은 변수의 서로 반대쪽 경계를 and로 묶으면(예: 토양수분<40 그리고 >60) 어떤 값도
  // 두 조건을 동시에 만족할 수 없어 규칙이 절대 발동하지 않는다 — 코드 셀 파서(parseRuleCell)
  // 와 같은 판정을 공유한다.
  const deadRule =
    draft !== null && draft.condition2 != null && isDeadRulePair(draft.condition, draft.condition2);
  const canAdd = draft !== null && !duplicate && !sameCond && !deadRule;
  // 목표: 규칙 3개 이상 AND 서로 다른 데이터 3종 이상
  const goalMet = rules.length >= 3 && sources.length >= 3;

  const add = () => {
    if (!canAdd || condIdx === "") return;
    const cond = CONDITIONS[condIdx];
    const cond2 = cond2Idx === "" ? null : CONDITIONS[cond2Idx];
    addRule(room, {
      source: cond.source,
      condition: cond.label,
      action,
      ...(cond2 ? { condition2: cond2.label, source2: cond2.source } : {}),
    });
    setCondIdx("");
    setCond2Idx("");
    setAction("");
  };

  // farm_rules.py 코드 셀 실행 — 파싱 성공 시 드롭다운 빌더와 똑같은 규칙 객체를 추가한다.
  // 중복 검사는 기존 것 재사용(문구도 기존 duplicate 그대로).
  const runRuleCell = () => {
    const res = parseRuleCell(ruleCode, lang);
    if (!res.ok) {
      setRuleError(res.error);
      setRuleNotice(null);
      return;
    }
    // 결합 규칙은 조건 두 개가 모두 같아야 같은 규칙이다 (순서만 바꾼 것도 같은 규칙으로 본다)
    const key = (r: { condition: string; condition2?: string; action: string }) =>
      `${[r.condition, r.condition2 ?? ""].sort().join("|")}→${r.action}`;
    const exists = rules.some((r) => key(r) === key(res));
    if (exists) {
      setRuleError(c.duplicate);
      setRuleNotice(null);
      return;
    }
    addRule(room, {
      source: res.source,
      condition: res.condition,
      action: res.action,
      ...(res.condition2 && res.source2
        ? { condition2: res.condition2, source2: res.source2 }
        : {}),
    });
    setRuleError(null);
    setRuleNotice(c.cellAdded);
    setRuleCode("");
  };

  return (
    <section className="mt-10 rounded-3xl bg-bg-card p-6 sm:p-8 shadow-sm">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Settings className="w-5 h-5 text-g1" /> {c.title}
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-6">{c.intro}</p>

      {/* ① 변수 이름 붙이기 — 오늘 만든 값 아홉 개에 학생이 직접 이름을 쓴다 */}
      <div className="mb-6">
        <h3 className="text-sm font-extrabold text-txt mb-1">{c.varTitle}</h3>
        <p className="text-xs text-txt3 leading-relaxed mb-2">{c.varGuide}</p>
        <FarmDataCell room={room} sit={varSit} onDoneChange={setVarsDone} />
      </div>

      {/* ② 규칙 입력 기본: farm_rules.py 코드 셀 — 파이썬 한 줄 if를 직접 타이핑한다.
          ①을 마치기 전에는 셀 자체를 내보내지 않는다 — 흐리게만 덮으면 대비가 무너지고
          (색 대비 위반) 쓸 수 있는 칸처럼 보여 오히려 헷갈린다. */}
      <div className="mb-3">
        <h3 className="text-sm font-extrabold text-txt mb-1">{c.ruleTitle}</h3>
        <p className="text-xs text-txt3 leading-relaxed mb-2">
          {varsDone ? c.cellGuide : c.ruleLocked}
        </p>
        {varsDone ? (
          <RuleCodeCell
            id="rule-code-cell"
            filename="farm_rules.py"
            value={ruleCode}
            onChange={setRuleCode}
            onRun={runRuleCell}
            error={ruleError}
            notice={ruleNotice}
            runLabel={c.cellRun}
            placeholder="if soil < 40: give_water()"
          />
        ) : (
          <div
            className="rounded-xl border-2 border-dashed border-brd bg-bg-main px-5 py-6 flex items-center gap-3"
            role="status"
          >
            <Lock className="w-5 h-5 text-txt3 shrink-0" />
            {/* 같은 문장을 바로 위 안내문(904행)과 두 번 말하지 않는다 — 여기는 자물쇠 라벨만 */}
            <p className="text-sm font-bold text-txt2">
              farm_rules.py
              <span className="ml-2 font-normal text-txt3">{c.ruleLockedShort}</span>
            </p>
          </div>
        )}
      </div>

      {/* 접힘: 기존 드롭다운 빌더 — 코드가 어려운 학생을 위한 구제 경로 (기능 무변경) */}
      <details className="mb-6">
        <summary className="cursor-pointer select-none text-xs font-bold text-txt2 hover:text-txt py-1">
          {c.builderToggle}
        </summary>
        <div className="rounded-2xl bg-g5 p-4 sm:p-5 mt-2">
          <div className="grid sm:grid-cols-[1fr_auto_1fr_auto] gap-3 items-end">
          <div className="space-y-2">
            <label className="block">
              <span className="text-xs font-bold text-g1 mb-1.5 block">{c.condLabel}</span>
              <select
                value={condIdx}
                onChange={(e) => setCondIdx(e.target.value === "" ? "" : Number(e.target.value))}
                className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
              >
                <option value="">{c.condPlaceholder}</option>
                {SOURCE_ORDER.map((src) => (
                  <optgroup key={src} label={STATION_META[src].label[lang]}>
                    {CONDITIONS.map((cond, i) =>
                      cond.source === src ? (
                        <option key={i} value={i}>
                          {condLabel(cond.label, lang)}
                        </option>
                      ) : null
                    )}
                  </optgroup>
                ))}
              </select>
            </label>
            {/* 결합 규칙 — 코드 셀의 and 와 같은 것을 버튼으로도 만들 수 있게 둔다 */}
            <label className="block">
              <span className="text-xs font-bold text-g1 mb-1.5 block">{c.cond2Label}</span>
              <select
                value={cond2Idx}
                onChange={(e) => setCond2Idx(e.target.value === "" ? "" : Number(e.target.value))}
                className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
              >
                <option value="">{c.cond2Placeholder}</option>
                {SOURCE_ORDER.map((src) => (
                  <optgroup key={src} label={STATION_META[src].label[lang]}>
                    {CONDITIONS.map((cond, i) =>
                      cond.source === src ? (
                        <option key={i} value={i}>
                          {condLabel(cond.label, lang)}
                        </option>
                      ) : null
                    )}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>

          <span className="hidden sm:block pb-2.5 text-lg font-extrabold text-txt3">→</span>

          <label className="block">
            <span className="text-xs font-bold text-g1 mb-1.5 block">{c.actionLabel}</span>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
            >
              <option value="">{c.actionPlaceholder}</option>
              {ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {actionLabel(a, lang)}
                </option>
              ))}
            </select>
          </label>

          <button
            onClick={add}
            disabled={!canAdd}
            className="text-sm font-extrabold rounded-xl px-5 py-2.5 whitespace-nowrap transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed bg-g1 text-white"
          >
            {c.addBtn}
          </button>
        </div>
          {duplicate && <p className="text-xs font-bold text-[#B45309] mt-3">{c.duplicate}</p>}
          {sameCond && <p className="text-xs font-bold text-[#B45309] mt-3">{c.sameCond}</p>}
          {deadRule && <p className="text-xs font-bold text-[#B45309] mt-3">{c.deadRule}</p>}
          <p className="text-xs text-txt3 leading-relaxed mt-3">{c.hint}</p>
        </div>
      </details>

      {/* 만든 규칙 목록 (+ 규칙마다 파이썬 if문 번역 코드 뷰, 표시 전용 — U5-1) */}
      <div className="space-y-2.5 mb-6">
        {rules.length === 0 ? (
          <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
            {c.noRules}
          </p>
        ) : (
          <>
            <p className="text-xs text-txt3 leading-relaxed">{c.codeIntro}</p>
            {rules.map((r) => (
              <div
                key={r.id}
                className="bg-bg-card border border-brd rounded-2xl px-4 py-3"
                style={{ animation: "fadeIn 0.3s" }}
              >
                <div className="flex items-center gap-3">
                  {/* 결합 규칙은 데이터 두 종을 쓴다 — 배지도 둘 다 붙여야 아래 「데이터 조합 현황」과 맞는다 */}
                  <span className="flex items-center gap-1 shrink-0">
                    <SourceBadge source={r.source} />
                    {r.source2 && r.source2 !== r.source && <SourceBadge source={r.source2} />}
                  </span>
                  <p className="text-sm text-txt2 flex-1 min-w-0 leading-normal">
                    {c.then} <b className="text-txt">{ruleCondText(r, lang)}</b> →{" "}
                    <b className="text-g1">{actionLabel(r.action, lang)}</b>
                  </p>
                  {/* 확인 없이 즉시 지우는 동작이라 오조작이 곧 손실이다 —
                      최소 44×44 를 확보한다(예전 실측 28×16px). */}
                  <button
                    onClick={() => removeRule(room, r.id)}
                    aria-label={c.deleteRule}
                    className="shrink-0 text-txt3 hover:text-red-500 inline-flex items-center justify-center w-11 h-11 -my-2 rounded-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-2.5">
                  <CodeView parts={[ruleToPython(r, lang)]} />
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {/* 데이터 조합 유도: 4개 데이터 사용 현황 + 목표 안내 */}
      <div className="rounded-2xl bg-[#FAFAF7] p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-extrabold text-g1">{c.dataStatus}</span>
          <span className="text-xs font-bold text-txt2">{c.dataUsing(sources.length)}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-3">
          {SOURCE_ORDER.map((src) => {
            const used = sources.includes(src);
            const m = STATION_META[src];
            return (
              <div
                key={src}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 ${
                  used ? "border-g3 bg-g5" : "border-brd bg-bg-card"
                }`}
              >
                <span
                  className="text-xs font-extrabold px-2 py-0.5 rounded-full"
                  style={{ background: m.bg, color: m.text }}
                >
                  {m.label[lang]}
                </span>
                <span className={`ml-auto text-sm font-extrabold ${used ? "text-g1" : "text-txt3"}`}>
                  {used ? "✓" : "–"}
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-txt3 leading-relaxed">{c.goal(rules.length, sources.length)}</p>
      </div>

      {/* 규칙 완성 축하 배너 (완성도 done===4 배너와는 별개) */}
      {goalMet && (
        <div
          className="mt-5 rounded-2xl bg-g1 text-white p-5"
          style={{ animation: "fadeIn 0.4s" }}
        >
          <PartyPopper className="w-6 h-6 mb-1" />
          <p className="text-sm font-bold leading-relaxed">{c.goalMet}</p>
        </div>
      )}
    </section>
  );
}

// ━━━ 규칙 시뮬레이터: 만든 규칙이 시뮬레이션 상황에 반응하는지 검증 ━━━
//   설계(RuleBuilder) → 검증(여기) → 수정 의 학습 루프를 완성한다.
// ━━━ 심화(결합 진단) 미션 ━━━
//   슬라이드 35~39의 결합 판정 — 같은 잎 사진이라도 흙 상태가 다르면 결론이 달라진다 —
//   을 교사 설명이 아니라 학생이 직접 만드는 규칙으로 옮긴 것.
//   ▸ 미션 문장은 우리말 상황만 준다. 코드(soil > 60 and disease)는 적지 않는다 —
//     판서의 변수 표를 보고 학생이 옮겨 써야 실습이 되기 때문이다.
//   ▸ 조건 쌍만 본다(순서 무관). 행동은 학생이 고른 것을 그대로 인정한다.
const COMBO_MISSIONS = [
  {
    id: "wet-disease",
    a: "토양수분이 60%를 넘으면(젖음)",
    b: "병해가 의심되면",
    text: {
      ko: "흙이 젖었는데 AI가 병해를 의심하면 → 과습을 의심한다",
      en: "Soil is wet and the AI suspects disease → suspect overwatering",
    },
  },
  {
    id: "dry-wilt",
    a: "토양수분이 40% 아래로 내려가면(마름)",
    b: "잎이 시들어 보이면",
    text: {
      ko: "흙이 말랐는데 잎도 시들어 보이면 → 물부족으로 본다",
      en: "Soil is dry and the leaves look wilted → treat it as underwatering",
    },
  },
] as const;

const RULE_SIM_COPY = {
  ko: {
    title: "규칙 시뮬레이터",
    intro: (
      <>
        상황을 바꿔보며 내 규칙이 <b className="text-g1">제대로 반응하는지</b> 확인해요. 안 되면
        규칙을 고쳐요. <span className="text-txt3">(설계 → 검증 → 수정)</span>
      </>
    ),
    presets: "빠른 상황 프리셋",
    presetDry: "맑고 건조",
    presetRain: "폭우",
    presetDisease: "병해 발생",
    sky: "하늘",
    outdoorTemp: "바깥 기온",
    aiLabel: "AI 진단 라벨",
    sensorTemp: "센서 온도",
    hum: "습도",
    soil: "토양수분",
    fruitOn: "열매 보임",
    wiltOn: "잎 시듦",
    noRules: "먼저 위에서 규칙을 만들어 보세요. 그러면 이 상황에서 규칙이 어떻게 반응하는지 볼 수 있어요.",
    inSituation: "이 상황에서",
    firedCount: (n: number) => (
      <>
        규칙 <b className="text-g1">{n}개</b>가 작동해요
      </>
    ),
    fired: "작동!",
    idle: "대기",
    then: "만약",
    deepDive: "심화",
    deepDiveBody: (
      <>
        <b className="text-g1">심화 — 결합 진단</b>
        {" · "}잎 사진 한 장으로는 &lsquo;노랗다&rsquo;까지만
        알아요. 흙 상태를 <b className="text-g1">함께</b>{" "}봐야 &lsquo;왜&rsquo;가 나옵니다. 위 코드
        셀에서 조건 두 개를 <b className="text-g1">and</b>로 묶어 아래 두 규칙을 직접 만들어요 —
        행동은 스스로 골라요.
      </>
    ),
    comboProgress: (n: number, total: number) => `결합 규칙 ${n}/${total}`,
    comboDone: "결합 규칙 두 개를 직접 만들었어요. 같은 잎 사진이라도 흙이 다르면 결론이 달라져요.",
    comboMissionLabel: "미션",
    comboMade: "완성",
    comboTodo: "아직",
    hystTitle: "한 걸음 더 — 채터링과 이중 경계 (심화 · 전원)",
    hystBody: (
      <>
        토양수분이 <b className="text-txt2">40% 근처</b>에서 오르내리면 규칙이 켜졌다 꺼졌다를
        반복해요 — 이걸 <b className="text-g1">채터링</b>이라고 해요. 펌프에는 좋지 않죠. 켜는
        경계와 끄는 경계를 <b className="text-g1">다르게</b> 두면 그 사이가 완충 구간이 돼요.
        내 경계 두 개를 직접 정해 봐요.
      </>
    ),
    hystOn: "켜는 경계 (%)",
    hystOff: "끄는 경계 (%)",
    hystCheck: "확인",
    hystRedo: "다시 정하기",
    hystOk: (on: number, off: number) =>
      // 소수를 그대로 빼면 39.5/45.2 에서 5.700000000000003 이 나온다 — 검사기 문구와 같이 반올림한다
      `${on}%에 켜고 ${off}%에 꺼요 — 그 사이 ${Math.round((off - on) * 10) / 10}%p가 완충 구간이에요. 보일러 온도조절기가 쓰는 방법이에요.`,
  },
  en: {
    title: "Rule simulator",
    intro: (
      <>
        Change the situation and check whether your rules{" "}
        <b className="text-g1">actually respond</b>. If not, fix the rule.{" "}
        <span className="text-txt3">(design → verify → fix)</span>
      </>
    ),
    presets: "Quick situation presets",
    presetDry: "Sunny & dry",
    presetRain: "Heavy rain",
    presetDisease: "Disease outbreak",
    sky: "Sky",
    outdoorTemp: "Outdoor temp",
    aiLabel: "AI diagnosis label",
    sensorTemp: "Sensor temp",
    hum: "Humidity",
    soil: "Soil moisture",
    fruitOn: "Fruit visible",
    wiltOn: "Leaves wilted",
    noRules: "Build a rule above first, then you can see how it responds in this situation.",
    inSituation: "In this situation",
    firedCount: (n: number) => (
      <>
        <b className="text-g1">{n}</b> rule{n === 1 ? "" : "s"} fired
      </>
    ),
    fired: "Fired!",
    idle: "Idle",
    then: "If",
    deepDive: "Deeper look",
    deepDiveBody: (
      <>
        <b className="text-g1">Deeper look — combined diagnosis</b> · A leaf photo alone only tells
        you it looks yellow. You need the soil <b className="text-g1">together with</b>{" "}it to get
        the &lsquo;why&rsquo;. In the code cell above, join two conditions with{" "}
        <b className="text-g1">and</b> to build the two rules below — pick the action yourself.
      </>
    ),
    comboProgress: (n: number, total: number) => `Combined rules ${n}/${total}`,
    comboDone:
      "You built both combined rules yourself. The same leaf photo means something different when the soil differs.",
    comboMissionLabel: "Mission",
    comboMade: "Done",
    comboTodo: "Not yet",
    hystTitle: "One step further — chattering and two thresholds (advanced · everyone)",
    hystBody: (
      <>
        When soil moisture wobbles <b className="text-txt2">around 40%</b>, the rule switches on and
        off over and over — that&apos;s called <b className="text-g1">chattering</b>, and pumps
        don&apos;t like it. Set the on-threshold and the off-threshold{" "}
        <b className="text-g1">differently</b> and the gap between them becomes a buffer. Choose
        your own two thresholds.
      </>
    ),
    hystOn: "On threshold (%)",
    hystOff: "Off threshold (%)",
    hystCheck: "Check",
    hystRedo: "Choose again",
    hystOk: (on: number, off: number) =>
      `On at ${on}%, off at ${off}% — the ${Math.round((off - on) * 10) / 10}pp in between is your buffer. It's what a boiler thermostat does.`,
  },
} as const;

function RuleSimulator({ room, state }: { room: string; state: RoomState }) {
  const lang = useLang();
  const c = RULE_SIM_COPY[lang];
  const [sit, setSit] = useState<Sit>(() => initSit(state));
  const set = <K extends keyof Sit>(k: K, v: Sit[K]) => setSit((s) => ({ ...s, [k]: v }));

  // 하이드레이션 첫 렌더에서 useRoomState 는 서버 스냅샷(빈 상태)을 준다 → 위 초기값이
  // 방 데이터가 아니라 기본값으로 잡힌다. 방 데이터가 실제로 도착하면 한 번만 다시 채운다.
  // (한 번뿐이라 그 뒤 학생이 움직인 조절 막대를 덮어쓰지 않는다)
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    const hasRoomData =
      state.weather_cache.length > 0 ||
      state.sensor_readings.length > 0 ||
      state.diagnoses.length > 0;
    if (!hasRoomData) return; // 아직 아무 데이터도 없으면 기본값이 곧 정답이다
    seeded.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 하이드레이션 이후에만 신뢰할 수 있는 방 데이터로 초기 상황을 1회 채우는 게 설계 의도
    setSit(initSit(state));
  }, [state]);

  const rules = state.automation_rules;
  const firedCount = rules.filter((r) => evalRule(r, sit)).length;

  // 심화(결합 진단) 미션 달성 여부 — 학생이 만든 규칙 목록에서 조건 쌍을 찾는다.
  //   행동은 자유다: 여기서 배우는 것은 "두 데이터를 묶어야 원인이 나온다"이지 특정 행동이 아니다.
  const comboDone = COMBO_MISSIONS.map((mi) =>
    rules.some(
      (r) =>
        r.condition2 !== undefined &&
        [r.condition, r.condition2].sort().join("|") === [mi.a, mi.b].sort().join("|")
    )
  );
  const comboCount = comboDone.filter(Boolean).length;

  // 심화(E-4 ②) — 이중 경계 설계. 통과한 값은 방별로 남겨 새로고침해도 유지한다.
  const hystKey = `dg_hysteresis:${room}`;
  const [hystOn, setHystOn] = useState("");
  const [hystOff, setHystOff] = useState("");
  const [hystError, setHystError] = useState<string | null>(null);
  const [hyst, setHyst] = useState<{ on: number; off: number } | null>(null);
  // 확인 성공 시 두 입력칸이 사라지며 포커스가 body 로 떨어진다 — 결과 카드의
  // 유일한 컨트롤(「다시」)로 옮겨 준다. hyst 커밋 이후 실행이 보장되는 useEffect에서
  // 옮기되, 방 전환 시 저장분을 복원할 때는(사용자가 방금 누른 게 아니므로) 건드리지
  // 않도록 pending 플래그로 "방금 성공했다"만 구분한다.
  const hystRedoRef = useRef<HTMLButtonElement | null>(null);
  const pendingHystFocusRef = useRef(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setHyst(() => {
      try {
        const raw = safeGet(hystKey);
        const v: unknown = raw ? JSON.parse(raw) : null;
        return v && typeof v === "object" && "on" in v && "off" in v
          ? (v as { on: number; off: number })
          : null;
      } catch {
        return null;
      }
    });
    setHystOn("");
    setHystOff("");
    setHystError(null);
  }, [hystKey]);
  // hyst가 실제로 리렌더에 반영된 뒤(=입력칸이 결과 카드로 바뀐 뒤)에만, 그리고 방금
  // 사용자가 확인을 눌러 성공했을 때만(방 전환 복원이 아니라) 포커스를 옮긴다.
  useEffect(() => {
    if (!pendingHystFocusRef.current || !hyst) return;
    pendingHystFocusRef.current = false;
    hystRedoRef.current?.focus();
  }, [hyst]);
  const runHyst = () => {
    const res = checkHysteresis(hystOn, hystOff, lang);
    if (!res.ok) {
      setHystError(res.error);
      return;
    }
    setHystError(null);
    pendingHystFocusRef.current = true;
    setHyst({ on: res.on, off: res.off });
    safeSet(hystKey, JSON.stringify({ on: res.on, off: res.off }));
  };

  return (
    <section className="mt-8 rounded-3xl bg-bg-card p-6 sm:p-8 shadow-sm">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Settings className="w-5 h-5 text-g1" /> {c.title}
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-6">{c.intro}</p>

      {/* 상황 조절 */}
      <div className="rounded-2xl bg-[#FAFAF7] p-4 sm:p-5 mb-6">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="text-xs font-extrabold text-txt2">{c.presets}</span>
          <button
            onClick={() =>
              setSit((s) => ({ ...s, sky: "맑음", airTemp: 33, temp: 28, hum: 30, soil: 22 }))
            }
            className="inline-flex items-center gap-1 text-xs font-bold rounded-full border border-brd bg-bg-card px-3 py-1.5 hover:border-g3 transition active:scale-[0.98]"
          >
            <Sun className="w-3.5 h-3.5" /> {c.presetDry}
          </button>
          <button
            onClick={() =>
              setSit((s) => ({ ...s, sky: "비", airTemp: 21, temp: 22, hum: 92, soil: 85 }))
            }
            className="inline-flex items-center gap-1 text-xs font-bold rounded-full border border-brd bg-bg-card px-3 py-1.5 hover:border-g3 transition active:scale-[0.98]"
          >
            <CloudRain className="w-3.5 h-3.5" /> {c.presetRain}
          </button>
          <button
            onClick={() => setSit((s) => ({ ...s, aiLabel: "병해 의심" }))}
            className="inline-flex items-center gap-1 text-xs font-bold rounded-full border border-brd bg-bg-card px-3 py-1.5 hover:border-g3 transition active:scale-[0.98]"
          >
            <Bug className="w-3.5 h-3.5" /> {c.presetDisease}
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="weather" /> {c.sky}
            </span>
            <select
              value={sit.sky}
              onChange={(e) => set("sky", e.target.value as Sit["sky"])}
              className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
            >
              {SKY_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {pick(lang, s, SKY_EN[s] ?? s)}
                </option>
              ))}
            </select>
          </label>

          {/* 바깥 기온 — 날씨에서 오는 값. 아래 센서 온도와 출처가 다르다 */}
          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="weather" /> {c.outdoorTemp}{" "}
              <b className="text-g1">{sit.airTemp}°C</b>
            </span>
            <input
              type="range"
              min={-10}
              max={45}
              value={sit.airTemp}
              onChange={(e) => set("airTemp", Number(e.target.value))}
              aria-label={c.outdoorTemp}
              className="w-full accent-g1"
            />
          </label>

          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="yolo" /> {c.aiLabel}
            </span>
            <select
              value={sit.aiLabel}
              onChange={(e) => set("aiLabel", e.target.value as Sit["aiLabel"])}
              className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
            >
              <option value="건강한 잎">{pick(lang, "건강한 잎", AI_LABEL_EN["건강한 잎"])}</option>
              <option value="병해 의심">{pick(lang, "병해 의심", AI_LABEL_EN["병해 의심"])}</option>
              <option value="해충 흔적">{pick(lang, "해충 흔적", AI_LABEL_EN["해충 흔적"])}</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="sensor" /> {c.sensorTemp}{" "}
              <b className="text-g1">{sit.temp}°C</b>
            </span>
            <input
              type="range"
              min={0}
              max={45}
              value={sit.temp}
              onChange={(e) => set("temp", Number(e.target.value))}
              aria-label={c.sensorTemp}
              className="w-full accent-g1"
            />
          </label>

          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="sensor" /> {c.hum}{" "}
              <b className="text-g1">{sit.hum}%</b>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={sit.hum}
              onChange={(e) => set("hum", Number(e.target.value))}
              aria-label={c.hum}
              className="w-full accent-g1"
            />
          </label>

          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="sensor" /> {c.soil}{" "}
              <b className="text-g1">{sit.soil}%</b>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={sit.soil}
              onChange={(e) => set("soil", Number(e.target.value))}
              aria-label={c.soil}
              className="w-full accent-g1"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2 mt-4">
          <button
            onClick={() => set("fruit", !sit.fruit)}
            aria-pressed={sit.fruit}
            className={`inline-flex items-center gap-1 text-xs font-bold rounded-full px-3 py-1.5 border transition active:scale-[0.98] ${
              sit.fruit ? "bg-g1 text-white border-g1" : "bg-bg-card text-txt2 border-brd"
            }`}
          >
            <Sprout className="w-3.5 h-3.5" /> {c.fruitOn} {sit.fruit ? "ON" : "OFF"}
          </button>
          <button
            onClick={() => set("wilt", !sit.wilt)}
            aria-pressed={sit.wilt}
            className={`inline-flex items-center gap-1 text-xs font-bold rounded-full px-3 py-1.5 border transition active:scale-[0.98] ${
              sit.wilt ? "bg-g1 text-white border-g1" : "bg-bg-card text-txt2 border-brd"
            }`}
          >
            <Leaf className="w-3.5 h-3.5" /> {c.wiltOn} {sit.wilt ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      {/* 판정 결과 */}
      {rules.length === 0 ? (
        <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
          {c.noRules}
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-extrabold text-txt2">{c.inSituation}</span>
            <span className="text-xs font-bold text-txt2">{c.firedCount(firedCount)}</span>
          </div>
          <div className="space-y-2.5">
            {rules.map((r) => {
              const fired = evalRule(r, sit);
              return (
                <div
                  key={r.id}
                  className={`flex items-center gap-3 rounded-2xl px-4 py-3 border transition ${
                    fired ? "bg-g5 border-g3" : "bg-bg-card border-brd"
                  }`}
                >
                  <span
                    className={`text-xs font-extrabold px-2.5 py-1 rounded-full whitespace-nowrap ${
                      fired ? "bg-g1 text-white" : "bg-[#F2F2EE] text-txt3"
                    }`}
                  >
                    {fired ? (<><span className="inline-block w-2 h-2 rounded-full bg-red mr-1 align-middle" />{c.fired}</>) : (<><span className="inline-block w-2 h-2 rounded-full border border-txt3 mr-1 align-middle" />{c.idle}</>)}
                  </span>
                  <p className="text-sm text-txt2 flex-1 min-w-0 leading-normal">
                    {c.then} <b className={fired ? "text-g1" : "text-txt"}>{ruleCondText(r, lang)}</b> →{" "}
                    <b className={fired ? "text-g1" : "text-txt2"}>{actionLabel(r.action, lang)}</b>
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* 심화(결합 진단) 미션 — 슬라이드 35~39를 학생이 직접 만들어 보는 자리다.
          정답 코드는 적어 두지 않는다: 판서의 변수 표를 보고 스스로 옮겨 써야 실습이 된다. */}
      <div className="mt-6 rounded-2xl bg-g5 p-4 sm:p-5">
        <p className="text-sm text-txt2 leading-relaxed mb-3">
          <Lightbulb className="inline w-4 h-4 align-[-0.15em] text-g1" /> {c.deepDiveBody}
        </p>
        <ul className="space-y-2">
          {COMBO_MISSIONS.map((mi, i) => (
            <li
              key={mi.id}
              className={`flex items-start gap-3 rounded-xl px-3.5 py-2.5 border ${
                comboDone[i] ? "bg-g1 border-g1" : "bg-bg-card border-brd"
              }`}
            >
              <span
                className={`text-xs font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap mt-0.5 ${
                  comboDone[i] ? "bg-white text-g1" : "bg-[#F2F2EE] text-txt3"
                }`}
              >
                {comboDone[i] ? c.comboMade : c.comboTodo}
              </span>
              <p
                className={`text-sm leading-normal ${
                  comboDone[i] ? "text-white font-bold" : "text-txt2"
                }`}
              >
                {c.comboMissionLabel} {i + 1} — {mi.text[lang]}
              </p>
            </li>
          ))}
        </ul>
        <p className="text-xs font-bold text-txt2 mt-3">
          {c.comboProgress(comboCount, COMBO_MISSIONS.length)}
          {comboCount === COMBO_MISSIONS.length && (
            <span className="ml-2 font-normal text-g1">{c.comboDone}</span>
          )}
        </p>
      </div>

      {/* 심화(E-4 ②) — 채터링과 이중 경계: 경계 두 개를 학생이 직접 정한다 */}
      <div className="mt-4 rounded-2xl bg-g5 p-4 sm:p-5">
        <h3 className="text-sm font-extrabold mb-1.5 flex items-center gap-1.5">
          <Lightbulb className="w-4 h-4 text-g1 shrink-0" /> {c.hystTitle}
        </h3>
        <p className="text-sm text-txt2 leading-relaxed mb-3">{c.hystBody}</p>
        {hyst ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-bold text-g1 flex items-start gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{c.hystOk(hyst.on, hyst.off)}</span>
            </p>
            <button
              ref={hystRedoRef}
              onClick={() => {
                setHyst(null);
                safeRemove(hystKey);
              }}
              className="text-xs font-bold text-txt3 border border-brd rounded-lg px-3 py-1.5 hover:border-g3"
            >
              {c.hystRedo}
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="text-xs font-bold text-g1 mb-1.5 block">{c.hystOn}</span>
                <input
                  id="hyst-on"
                  value={hystOn}
                  onChange={(e) => setHystOn(e.target.value)}
                  inputMode="decimal"
                  autoComplete="off"
                  className="w-28 text-sm font-mono font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-g1 mb-1.5 block">{c.hystOff}</span>
                <input
                  id="hyst-off"
                  value={hystOff}
                  onChange={(e) => setHystOff(e.target.value)}
                  inputMode="decimal"
                  autoComplete="off"
                  className="w-28 text-sm font-mono font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
                />
              </label>
              <button
                onClick={runHyst}
                className="text-sm font-extrabold rounded-xl px-4 py-2.5 bg-g1 text-white transition active:scale-[0.98]"
              >
                {c.hystCheck}
              </button>
            </div>
            {hystError && (
              <p role="alert" className="text-xs font-bold text-red mt-2.5">
                {hystError}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

// ━━━ 캡스톤 실물 연동: 규칙을 진짜 보드의 액추에이터에 적용하는 데모 ━━━
//   교육용 Supabase 환경변수가 있을 때(실물 모드)만 렌더된다.
//   행동이 조명(LED)·환기팬·물 주기 계열인 규칙을 골라, 조건을 "실제 최신 센서값"으로
//   평가하고 발동 여부에 따라 devices.led_on/fan_on/pump_on을 진짜로 바꾼다.
//   체험 모드(시뮬레이터) 동작은 그대로.
//
//   ⚠ 펌프 안전장치: 실물 급수는 보드당 최소 60초 간격(쿨다운)으로만 보낸다.
//     10초 주기 자동 평가에서 조건이 계속 참이어도 연속 급수로 물이 넘치지 않게 하기
//     위한 장치다. 보드 전체 쿨다운이므로 "같은 규칙 재급수 최소 60초"도 자연히 보장된다.
//     이 60초는 **앱이 명령을 보낸 순간**부터 세는 값이고, 그 시각은 화면 밖(lib/pumpClock,
//     `dg_pumpat:<방>`)에 둔다 — STEP 3 의 「물 주기」·23번 탐구와 같은 시계를 봐야
//     새로고침·화면 이동 뒤에도 보드 쿨다운(55초) 안에 헛명령을 보내지 않는다.
const PUMP_COOLDOWN_MS = 60_000;
//   ⚠ 쿨다운은 **속도**만 막고 **총량**은 안 막는다. 토양수분이 계속 40% 아래면(프로브가
//     흙에 덜 꽂힌 자리는 0% 로 들어온다) 연동을 켜 둔 채 두는 것만으로 60초마다 급수가
//     무기한 나간다 — 심화 20분이면 18회다. 화분이 작으면 '조금씩 계속'이 진짜 물넘침이다.
//     그래서 **연동 한 번당 급수 횟수**에도 상한을 둔다. 시연은 7분이라 5회면 넉넉하고,
//     연동을 껐다 켜면 다시 시작한다(교사가 의도적으로 더 보여 줄 길은 남긴다).
const PUMP_MAX_PER_LINK = 5;
//   ⚠ LED·환기팬 채터링 방지: evalRule은 이전 평가를 기억하지 않는 단일 경계 비교라,
//     센서값이 경계 근처(예: 토양수분 40%)에서 흔들리면 10초 평가마다 on/off가 뒤집힐 수
//     있다. 펌프처럼 1회성 물리 동작은 아니라도, 실물 LED·팬이 몇 초마다 계속 깜빡이는
//     것은 배선·릴레이 수명에도 나쁘고 학습 경험도 해친다. 값이 바뀐 뒤에도 이 시간 동안은
//     같은 방향으로 다시 뒤집지 않는다(시간축 완충 — "얼마나 자주"만 막고, 진짜 값 기반
//     히스테리시스(위 학습 위젯)는 여전히 학생이 직접 익힌다).
const ACT_MIN_TOGGLE_MS = 30_000;

const REAL_BRIDGE_COPY = {
  ko: {
    title: "실물 연동 — 내 규칙이 진짜 기계를 움직여요",
    intro: (deviceId: string) => (
      <>
        행동이 <b className="text-g1">‘조명(LED)을 켠다’·‘환기팬을 켠다’·‘물을 준다’</b>인
        규칙을 <b>내 보드의 실제 최신 센서값</b>으로 평가해서, 발동하면 내 자리 보드(
        <span className="font-mono text-xs">{deviceId}</span>)의{" "}
        <b>실물 LED·환기팬·워터펌프가 진짜로 움직여요</b>. 연동을 켜면 10초마다 자동으로
        다시 평가해요. 온도·습도·토양수분은 보드가 방금 보낸 값으로, 날씨 조건은 STEP 1에서
        받아온 날씨로, AI 조건은 STEP 2·4의 마지막 진단으로 평가해요. 다만{" "}
        <b className="text-txt2">‘열매가 감지되면’·‘잎이 시들어 보이면’</b>은 실물로 재는
        장치가 없어 여기서는 늘 거짓이에요 — 그 조건이 든 규칙은 위 <b>규칙 시뮬레이터</b>에서
        확인해요.
      </>
    ),
    noActRules: (
      <>
        아직 실물로 움직일 규칙이 없어요. 위 규칙 만들기에서 행동을{" "}
        <b className="text-txt2">‘조명(LED)을 켠다’·‘환기팬을 켠다’·‘물을 준다’</b> 중
        하나로 골라 규칙을 만들면 여기서 실물로 시험할 수 있어요.
      </>
    ),
    linkOff: "실물 연동 끄기",
    linkOn: "실물 연동 켜기 (10초마다 자동)",
    evaluating: "평가 중…",
    evaluateNow: "지금 바로 평가하기",
    ledOn: "실물 LED 켜짐",
    ledOff: "실물 LED 꺼짐",
    fanOn: "환기팬 켜짐",
    fanOff: "환기팬 꺼짐",
    pumpSent: "급수 1회 (4초) 보냄",
    pumpCooldown: (n: number) => `급수 대기 — 물넘침 방지 ${n}초 남음`,
    pumpIdle: "펌프 대기 (조건 미충족)",
    pumpCapped: (n: number) => `급수 ${n}회를 다 썼어요 — 연동을 껐다 켜면 다시 시작해요`,
    evaluatedAt: (t: string) => `${t} 평가`,
    liveReading: (r: { temp: number | null; hum: number | null; soil: number | null; at: string }) => (
      <>
        실제 최신 센서값 —{" "}
        <span className="text-orange">온도 {r.temp ?? "—"}°C</span> ·{" "}
        <span className="text-blue">습도 {r.hum ?? "—"}%</span> ·{" "}
        <span className="text-g1">토양수분 {r.soil ?? "—"}%</span>{" "}
        <span className="text-txt3">({r.at} 수신)</span>
      </>
    ),
    noReading:
      "내 보드의 측정값이 아직 없어요 — 보드 전원과 WiFi를 확인해 보세요. (센서 조건은 시뮬레이터 값으로 평가했어요)",
    idle: "대기",
    then: "만약",
    firedLed: "발동! → LED ON",
    firedFan: "발동! → 팬 ON",
    firedPump: "발동! → 급수 1회",
    firedPumpHeld: "발동 — 급수는 대기 중",
    fetchError: "보드·데이터베이스와 통신하지 못했어요. 인터넷 확인 후 다시 시도해 보세요.",
    // 보드가 응답하지 않는 방 — STEP 3 과 같은 신선도 판정(hasFreshReading)을 쓴다
    introNoBoard: (deviceId: string) => (
      <>
        내 자리 보드(<span className="font-mono text-xs">{deviceId}</span>)가 지금{" "}
        <b>응답하지 않아요</b> — 그래서 규칙이 실물을 움직이는 건 지금은 할 수 없어요. 만든
        규칙은 그대로 살아 있으니 위 <b>규칙 시뮬레이터</b>에서 조건을 바꿔 가며 확인해요.
        보드 전원과 WiFi를 확인한 뒤 아래 <b>보드 다시 찾기</b>를 누르면 여기서 이어서 할 수
        있어요.
      </>
    ),
    checkingBoard: "내 보드를 찾는 중…",
    retryBoard: "보드 다시 찾기",
    noBoardBadge: "보드 응답 없음",
    footer: (
      <>
        연동 중에는 STEP 3 수동 스위치보다 <b>규칙이 우선</b>해요 — 규칙의 발동 상태가
        바뀌면 그 상태로 LED·팬을 맞춰요.{" "}
        보드는 명령을 받아 가는 데 보통 10초쯤 걸리니, 발동 후 기다리면 실물이 반응해요. <b>물 주기</b>는
        물넘침 방지를 위해 <b>한 번에 4초씩, 최소 60초 간격</b>으로만 실물 급수를 하고,{" "}
        <b>연동 한 번에 {PUMP_MAX_PER_LINK}회까지</b>만 보내요. 더 보여 줄 일이 있으면
        연동을 껐다 켜면 횟수가 다시 시작돼요.
        (&lsquo;물 주기를 줄인다&rsquo;는 급수를 줄이는 행동이라 실물 연동 대상이 아니에요.)
        알림·차광 커튼·기록 같은 나머지 행동은 화면 안에서만 움직여요.
      </>
    ),
  },
  en: {
    title: "Real hardware link — your rules move real machines",
    intro: (deviceId: string) => (
      <>
        Rules whose action is{" "}
        <b className="text-g1">
          &lsquo;Turn on the LED light&rsquo;, &lsquo;Turn on the vent fan&rsquo;, or
          &lsquo;Water the plants&rsquo;
        </b>{" "}
        get evaluated against <b>your board&apos;s real, latest sensor values</b>{" "}— when they
        fire, your seat&apos;s board (<span className="font-mono text-xs">{deviceId}</span>)
        makes the <b>real LED, vent fan, and water pump actually move</b>. While linked, it
        re-evaluates automatically every 10 seconds. Temperature, humidity and soil come from the
        board&apos;s latest reading, weather conditions from the forecast fetched in STEP 1, and AI
        conditions from your last STEP 2/4 diagnosis. But{" "}
        <b className="text-txt2">&lsquo;fruit is detected&rsquo; and &lsquo;leaves look wilted&rsquo;</b>{" "}
        have no real sensor behind them, so here they are always false — check rules that use them
        in the <b>rule simulator</b> above.
      </>
    ),
    noActRules: (
      <>
        No rules to move real hardware yet. Go build a rule above with the action{" "}
        <b className="text-txt2">
          &lsquo;Turn on the LED light&rsquo;, &lsquo;Turn on the vent fan&rsquo;, or
          &lsquo;Water the plants&rsquo;
        </b>{" "}
        to try it on real hardware here.
      </>
    ),
    linkOff: "Turn off hardware link",
    linkOn: "Turn on hardware link (auto every 10s)",
    evaluating: "Evaluating…",
    evaluateNow: "Evaluate now",
    ledOn: "Real LED on",
    ledOff: "Real LED off",
    fanOn: "Vent fan on",
    fanOff: "Vent fan off",
    pumpSent: "Sent 1 watering (4s)",
    pumpCooldown: (n: number) => `Watering on hold — anti-overflow cooldown, ${n}s left`,
    pumpIdle: "Pump idle (condition not met)",
    pumpCapped: (n: number) =>
      `All ${n} waterings for this link are used — turn the link off and on to start over`,
    evaluatedAt: (t: string) => `Evaluated ${t}`,
    liveReading: (r: { temp: number | null; hum: number | null; soil: number | null; at: string }) => (
      <>
        Latest real sensor values —{" "}
        <span className="text-orange">temp {r.temp ?? "—"}°C</span> ·{" "}
        <span className="text-blue">humidity {r.hum ?? "—"}%</span> ·{" "}
        <span className="text-g1">soil moisture {r.soil ?? "—"}%</span>{" "}
        <span className="text-txt3">(received {r.at})</span>
      </>
    ),
    noReading:
      "No reading from your board yet — check its power and WiFi. (Sensor conditions were evaluated with the simulator values.)",
    idle: "Idle",
    then: "If",
    firedLed: "Fired! → LED ON",
    firedFan: "Fired! → Fan ON",
    firedPump: "Fired! → 1 watering",
    firedPumpHeld: "Fired — watering on hold",
    fetchError: "Couldn't reach the board or database. Check your internet and try again.",
    introNoBoard: (deviceId: string) => (
      <>
        Your seat&apos;s board (<span className="font-mono text-xs">{deviceId}</span>) is{" "}
        <b>not responding</b>{" "}
        right now, so rules can&apos;t move real hardware yet. The rules you made are still there
        — try them in the <b>rule simulator</b>{" "}
        above by changing the situation. Check the board&apos;s power and Wi-Fi, then press{" "}
        <b>Look for the board again</b> below to carry on here.
      </>
    ),
    checkingBoard: "Looking for your board…",
    retryBoard: "Look for the board again",
    noBoardBadge: "Board not responding",
    footer: (
      <>
        While linked, <b>rules take priority</b>{" "}over the STEP 3 manual switches — when a
        rule&apos;s fired state changes, the LED and fan follow it. The board usually takes about
        10 seconds to pick up a command, so give it a moment after firing. <b>Watering</b> is
        limited to <b>4 seconds at a time, at least 60 seconds apart</b>{" "}to prevent overflow,
        and to <b>{PUMP_MAX_PER_LINK} waterings per link</b>. Turn the link off and on to start
        that count over.
        (&lsquo;Reduce watering&rsquo; reduces watering, so it isn&apos;t a real hardware
        target.) The remaining actions — notify, shade curtain, log — only run on screen.
      </>
    ),
  },
} as const;

function RealActuatorBridge({ room, state }: { room: string; state: RoomState }) {
  const lang = useLang();
  const c = REAL_BRIDGE_COPY[lang];
  const deviceId = `esp32-${room.padStart(2, "0")}`;
  const actRules = state.automation_rules.filter((r) => actuatorKind(r.action) !== null);

  const [linked, setLinked] = useState(false); // "실물 연동" 토글 (10초 주기 자동 평가)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 내 보드가 살아 있는가 — STEP 3 과 **같은 판정**(hasFreshReading, 120초 창)을 쓴다.
  //   이 검사가 없던 동안, 보드가 없는 방(체험 모드로 STEP 3 을 한 자리)에서도 이 카드가
  //   "내 자리 보드의 실물 LED·환기팬·워터펌프가 진짜로 움직여요"라고 약속했다. 학생이
  //   시킨 대로 눌러도 아무 일이 없고, 화면은 그 이유를 말하지 않았다.
  const [board, setBoard] = useState<"checking" | "live" | "down">("checking");
  const [result, setResult] = useState<{
    at: string;
    reading: EduReading | null;
    firedIds: number[];
    ledOn: boolean | null; // null = LED 규칙이 없어서 건드리지 않음
    fanOn: boolean | null; // null = 환기팬 규칙이 없어서 건드리지 않음
    pump: "sent" | "cooldown" | "capped" | "idle" | null; // null = 물 주기 규칙 없음
    cooldownLeft: number; // pump가 "cooldown"일 때 남은 초
  } | null>(null);

  // state는 렌더마다 새 파생값(actRules 등)을 만들므로 ref로 최신값만 들고 간다
  // — evaluate의 함수 정체성을 고정해 10초 인터벌이 렌더마다 리셋(연쇄 호출)되는 것을 막는다
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const busyRef = useRef(false); // 평가 중복 실행 방지
  const pumpCountRef = useRef(0); // 이번 연동에서 보낸 급수 횟수 (총량 상한)
  // 직전에 "전송 성공한" LED·팬 값 — 변화가 있을 때만 PATCH 한다.
  // (10초마다 무조건 전송하면, 발동 규칙이 없을 때 STEP 3에서 수동으로 켠 LED를
  //  강제로 꺼버리는 문제가 있었다. null = 아직 전송한 적 없음)
  const lastSentRef = useRef<{ led: boolean | null; fan: boolean | null }>({
    led: null,
    fan: null,
  });
  // 각 액추에이터를 마지막으로 "실제로 전송"한 시각 — ACT_MIN_TOGGLE_MS 안에는 값이
  // 바뀌어도 재전송하지 않는다(채터링 방지). 0 이면 아직 한 번도 안 보낸 것이라
  // 첫 발동은 지연 없이 바로 나간다.
  const lastToggleAtRef = useRef<{ led: number; fan: number }>({ led: 0, fan: 0 });

  // 규칙 조건을 실제 최신 센서값으로 평가 → 발동 여부를 실물 액추에이터에 반영
  const evaluate = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const s = stateRef.current;
      const rules = s.automation_rules.filter((r) => actuatorKind(r.action) !== null);
      const rows = await fetchRecentReadings(deviceId, 1);
      // 보드가 아직 살아 있는가 — 마운트 프로브(probeBoard)와 **같은 판정**을 매 평가마다 한다.
      //   이 검사가 없던 동안, 연동을 켠 뒤 보드가 죽으면(전원·WiFi) 10초마다 헛평가가 계속됐다.
      //   화면은 세 시간 전 값을 「실제 최신 센서값」으로 제시하고 「발동! → 급수 1회」를 단정하며
      //   실제로 pump_on 을 계속 내보냈다 — 그 명령을 가져갈 보드가 없는데도.
      //   여기서 board 를 내려 두면 아래 useEffect 의 board !== "live" 가드가 평가를 멈추고,
      //   기존 「보드 응답 없음」 카드와 「보드 다시 찾기」가 그대로 살아난다.
      if (!hasFreshReading(rows)) {
        setBoard("down");
        setResult(null);
        return;
      }
      const reading = rows[rows.length - 1] ?? null;
      // 시뮬레이터와 똑같은 판정 함수를 재사용하되, 센서 항목만 실제 값으로 덮어쓴다
      const sit = initSit(s);
      if (reading) {
        if (reading.temp != null) sit.temp = reading.temp;
        if (reading.hum != null) sit.hum = reading.hum;
        if (reading.soil != null) sit.soil = reading.soil;
      }
      const fired = rules.filter((r) => evalRule(r, sit));
      const firedOf = (kind: ActuatorKind) =>
        fired.filter((r) => actuatorKind(r.action) === kind);
      const hasKind = (kind: ActuatorKind) =>
        rules.some((r) => actuatorKind(r.action) === kind);

      // LED·팬: 해당 규칙이 있을 때만, 그리고 "직전 전송값에서 바뀌었을 때만" PATCH
      // (변화 없는데 매번 전송하면 STEP 3 수동 조작을 강제로 되돌려 버린다)
      const ops: Promise<unknown>[] = [];
      const now = Date.now();
      let ledOn: boolean | null = null;
      if (hasKind("led")) {
        const want = firedOf("led").length > 0;
        if (
          lastSentRef.current.led !== want &&
          now - lastToggleAtRef.current.led >= ACT_MIN_TOGGLE_MS
        ) {
          ops.push(
            setDeviceLed(deviceId, want).then(() => {
              lastSentRef.current.led = want; // 전송 성공 시에만 기억 (실패 시 다음 평가에서 재시도)
              lastToggleAtRef.current.led = now;
            })
          );
        }
        // 최소 간격 안이면 이번 사이클은 건너뛴다 — 화면엔 실제 장치 상태(마지막 전송값)를 보여준다
        ledOn = lastSentRef.current.led ?? want;
      }
      let fanOn: boolean | null = null;
      if (hasKind("fan")) {
        const want = firedOf("fan").length > 0;
        if (
          lastSentRef.current.fan !== want &&
          now - lastToggleAtRef.current.fan >= ACT_MIN_TOGGLE_MS
        ) {
          ops.push(
            setDeviceFan(deviceId, want).then(() => {
              lastSentRef.current.fan = want;
              lastToggleAtRef.current.fan = now;
            })
          );
        }
        fanOn = lastSentRef.current.fan ?? want;
      }
      await Promise.all(ops);

      // 펌프: 발동 시 1회 급수(보드가 4초 후 스스로 끔) — 단, 60초 쿨다운(물넘침 방지)
      //   + 연동 한 번당 PUMP_MAX_PER_LINK 회까지만 (총량 상한 — 방치 급수 차단)
      let pump: "sent" | "cooldown" | "capped" | "idle" | null = null;
      let cooldownLeft = 0;
      if (hasKind("pump")) {
        if (firedOf("pump").length > 0) {
          // 마지막 급수 시각은 화면 밖(방 스코프 저장소)에 둔다 — useRef 로 들고 있으면
          //   새로고침·화면 이동으로 0 이 되고, STEP 3 에서 방금 준 물도 모른다.
          //   그 상태로 보내면 보드는 쿨다운이라 조용히 건너뛰는데 화면은 「급수 1회 보냄」이다.
          const leftMs = pumpWaitLeftMs(room, PUMP_COOLDOWN_MS);
          if (pumpCountRef.current >= PUMP_MAX_PER_LINK) {
            pump = "capped";
          } else if (leftMs === 0) {
            try {
              await startDevicePump(deviceId);
              markPumpSent(room); // 전송 성공 시에만 쿨다운 시작 (STEP 3 가드도 이 값을 본다)
              pumpCountRef.current += 1;
              pump = "sent";
            } catch (e) {
              // 서버가 펌프 쿨다운으로 거절한 경우(PUMP_COOLDOWN) — 다른 PC·STEP 3 화면에서
              // 방금 눌러 이 화면의 로컬 쿨다운 기록(위 leftMs 가드)이 못 잡은 상황이다.
              // sensor/page.tsx의 같은 처리와 같은 결로, "인터넷 확인"이라는 무관한 오류로
              // 뭉개지 않고 서버가 알려준 남은 시간을 이번 사이클의 결과로 보여준다 — 그래야
              // 아래 setResult가 이번 사이클에 이미 성공한 LED·팬 결과까지 함께 남긴다
              // (여기서 바깥 catch로 던지면 그 결과까지 통째로 사라지고 setResult 자체가
              // 건너뛰어진다).
              if (e instanceof DeviceApiError && e.code === "PUMP_COOLDOWN") {
                pump = "cooldown";
                cooldownLeft = Math.ceil((e.waitMs ?? PUMP_COOLDOWN_MS) / 1000);
              } else {
                throw e;
              }
            }
          } else {
            pump = "cooldown";
            cooldownLeft = Math.ceil(leftMs / 1000);
          }
        } else {
          pump = "idle";
        }
      }

      setResult({
        at: new Date().toISOString(),
        reading,
        firedIds: fired.map((r) => r.id),
        ledOn,
        fanOn,
        pump,
        cooldownLeft,
      });
    } catch {
      setError(c.fetchError);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [deviceId, room, c.fetchError]);

  // 연동을 껐다 켜면(=linked 자체가 바뀌면) 규칙 상태를 재확립한다 — 급수 총량 상한도
  // 이때만 다시 센다. board 는 여기 의존성에 넣지 않는다: 넣으면 "연동은 계속 켠 채로
  // 와이파이 순단 등으로 board 가 잠깐 down 됐다가 다시 live 로 돌아오기만 해도" 이
  // effect 가 재실행돼 pumpCountRef 가 조용히 0으로 리셋된다 — 학생이 연동 토글을 한
  // 번도 안 건드렸는데(오히려 board!=="live" 인 동안은 토글 자체가 안 보인다) 급수
  // 총량 상한이 무력화되는 경로가 생긴다.
  useEffect(() => {
    if (!linked) return;
    lastSentRef.current = { led: null, fan: null };
    pumpCountRef.current = 0; // 급수 총량 상한도 연동 단위로 다시 센다
  }, [linked]);

  // 연동 ON이면 즉시 1회 + 10초마다 자동 평가.
  //   보드가 응답하지 않는 동안에는 돌리지 않는다 — 켜 둔 채 두면 10초마다 헛평가만 하고
  //   화면은 "발동! → LED ON"이라고 단정한다(아무도 그 명령을 가져가지 않는데도).
  useEffect(() => {
    if (!linked || board !== "live") return;
    const first = setTimeout(evaluate, 0); // 즉시 1회 (effect 본문 밖에서 setState)
    const t = setInterval(evaluate, 10_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [linked, board, evaluate]);

  // 보드 생존 프로브 — 진입 시 1회, 「보드 다시 찾기」로 재시도.
  //   연동이 켜져 있는 동안은 evaluate 가 매번 신선도를 다시 보므로 여기서 폴링하지 않는다.
  const probeBoard = useCallback(async () => {
    setBoard("checking");
    try {
      const rows = await fetchRecentReadings(deviceId, 5);
      setBoard(hasFreshReading(rows) ? "live" : "down");
    } catch {
      setBoard("down"); // 네트워크·설정 문제 — 실물을 약속하지 않는 쪽이 안전하다
    }
  }, [deviceId]);

  useEffect(() => {
    const t = setTimeout(probeBoard, 0); // effect 본문에서 직접 setState 하지 않기 위한 킥오프
    return () => clearTimeout(t);
  }, [probeBoard]);

  // 규칙별 발동 배지 문구 (액추에이터 종류별)
  //   펌프는 발동했다고 늘 물이 나가는 게 아니다 — 쿨다운(60초)이나 연동당 상한에 걸리면
  //   명령을 보내지 않는다. 그때도 「발동! → 급수 1회」라고 하면 같은 카드 안에서
  //   「급수 대기 — 58초 남음」과 정면으로 어긋나, 학생이 물이 나간 줄 안다.
  const firedLabel = (kind: ActuatorKind | null) =>
    kind === "led"
      ? c.firedLed
      : kind === "fan"
        ? c.firedFan
        : result?.pump === "cooldown" || result?.pump === "capped"
          ? c.firedPumpHeld
          : c.firedPump;

  return (
    <section className="mt-8 rounded-3xl bg-bg-card p-6 sm:p-8 shadow-sm">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Lightbulb className="w-5 h-5 text-g1" /> {c.title}
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-5">
        {board === "down" ? c.introNoBoard(deviceId) : c.intro(deviceId)}
      </p>

      {/* 보드가 응답하지 않는 방 — 실물을 약속하지 않고, 다시 찾을 길만 준다 */}
      {board === "down" ? (
        <div
          role="alert"
          className="rounded-2xl bg-[#fffbeb] border border-[#fde68a] p-4 flex flex-wrap items-center gap-x-3 gap-y-2"
        >
          <p className="text-sm font-extrabold text-[#B45309] flex items-center gap-2 flex-1 min-w-[200px]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {c.noBoardBadge}
          </p>
          <button
            onClick={probeBoard}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-txt2 border border-brd bg-bg-card rounded-lg px-3 py-1.5 hover:border-g3"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" /> {c.retryBoard}
          </button>
        </div>
      ) : board === "checking" ? (
        <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
          {c.checkingBoard}
        </p>
      ) : actRules.length === 0 ? (
        <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
          {c.noActRules}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <button
              onClick={() => setLinked((v) => !v)}
              aria-pressed={linked}
              className={`text-sm font-extrabold rounded-xl px-5 py-2.5 transition active:scale-[0.98] ${
                linked ? "bg-red text-white" : "bg-g1 text-white"
              }`}
            >
              {linked ? c.linkOff : c.linkOn}
            </button>
            <button
              onClick={evaluate}
              disabled={busy}
              className="text-sm font-extrabold rounded-xl px-5 py-2.5 bg-g3 text-g1 transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? c.evaluating : c.evaluateNow}
            </button>
          </div>

          {result && (
            <div className="flex flex-wrap items-center gap-2 mb-4">
              {result.ledOn !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    result.ledOn ? "bg-[#FFF3C4] text-[#B45309]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                  {result.ledOn ? c.ledOn : c.ledOff}
                </span>
              )}
              {result.fanOn !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    result.fanOn ? "bg-[#E9F2FC] text-[#2B6CB0]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  <Fan className="w-3.5 h-3.5 shrink-0" />
                  {result.fanOn ? c.fanOn : c.fanOff}
                </span>
              )}
              {result.pump !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    result.pump === "sent"
                      ? "bg-[#E9F2FC] text-[#2B6CB0]"
                      : result.pump === "cooldown" || result.pump === "capped"
                        ? "bg-[#FFF8E7] text-[#B45309]"
                        : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  <Droplets className="w-3.5 h-3.5 shrink-0" />
                  {result.pump === "sent"
                    ? c.pumpSent
                    : result.pump === "cooldown"
                      ? c.pumpCooldown(result.cooldownLeft)
                      : result.pump === "capped"
                        ? c.pumpCapped(PUMP_MAX_PER_LINK)
                        : c.pumpIdle}
                </span>
              )}
              <span className="text-xs font-bold text-txt3">{c.evaluatedAt(fmtTime(result.at, lang))}</span>
            </div>
          )}

          {result?.reading ? (
            <p className="text-xs font-bold text-txt2 mb-3">
              {c.liveReading({
                temp: result.reading.temp,
                hum: result.reading.hum,
                soil: result.reading.soil,
                at: fmtTime(result.reading.created_at, lang),
              })}
            </p>
          ) : result ? (
            <p className="text-xs font-bold text-[#B45309] mb-3">{c.noReading}</p>
          ) : null}

          <div className="space-y-2.5">
            {actRules.map((r) => {
              const fired = result?.firedIds.includes(r.id) ?? false;
              return (
                <div
                  key={r.id}
                  className={`flex items-center gap-3 rounded-2xl px-4 py-3 border transition ${
                    fired ? "bg-g5 border-g3" : "bg-bg-card border-brd"
                  }`}
                >
                  <span
                    className={`text-xs font-extrabold px-2.5 py-1 rounded-full whitespace-nowrap ${
                      fired ? "bg-g1 text-white" : "bg-[#F2F2EE] text-txt3"
                    }`}
                  >
                    {fired ? firedLabel(actuatorKind(r.action)) : c.idle}
                  </span>
                  <p className="text-sm text-txt2 flex-1 min-w-0 leading-normal">
                    {c.then} <b className={fired ? "text-g1" : "text-txt"}>{ruleCondText(r, lang)}</b> →{" "}
                    <b className={fired ? "text-g1" : "text-txt2"}>{actionLabel(r.action, lang)}</b>
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}

      {error && <p className="text-xs font-bold text-red mt-3">{error}</p>}

      {/* 실물 동작 설명 — 보드가 응답하지 않는 방에서는 지킬 수 없는 약속이라 감춘다 */}
      {board === "live" && (
        <p className="text-xs text-txt3 leading-relaxed mt-4">{c.footer}</p>
      )}
    </section>
  );
}

// ━━━ 실제 앱 미리보기(다리): 실습 구조가 실제 서비스의 뼈대임을 연결 ━━━
const REAL_APP_BRIDGE_COPY = {
  ko: {
    title: "실제 스마트팜 서비스는?",
    body: (
      <>
        네가 연결한 4가지(<b className="text-txt">날씨·AI·센서·카메라</b>)가 실제 앱에서도 똑같이
        작동해요. 실제 앱은 <b className="text-g1">진짜 기상청 API</b>·
        <b className="text-g1">진짜 AI 모델(HuggingFace)</b>·
        <b className="text-g1">진짜 ESP32 센서</b>를 써요. 여기서 배운 구조가 실제 서비스의
        뼈대예요.
      </>
    ),
  },
  en: {
    title: "What does a real smart-farm service look like?",
    body: (
      <>
        The 4 things you connected (<b className="text-txt">weather, AI, sensor, camera</b>) work
        exactly the same way in the real app. The real app uses a{" "}
        <b className="text-g1">real Korea Meteorological Administration API</b>, a{" "}
        <b className="text-g1">real AI model (HuggingFace)</b>, and{" "}
        <b className="text-g1">real ESP32 sensors</b>. The structure you learned here is the
        backbone of the real service.
      </>
    ),
  },
} as const;

function RealAppBridge() {
  const lang = useLang();
  const c = REAL_APP_BRIDGE_COPY[lang];
  return (
    <section className="mt-8 rounded-3xl bg-bg-card p-6 sm:p-8 shadow-sm">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Sprout className="w-5 h-5 text-g1" /> {c.title}
      </h2>
      <p className="text-sm text-txt2 leading-relaxed">{c.body}</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-5">
        {SOURCE_ORDER.map((src) => {
          const m = STATION_META[src];
          return (
            <div
              key={src}
              className="flex items-center gap-2 rounded-xl border border-brd bg-bg-card px-3 py-2.5"
            >
              <span
                className="text-xs font-extrabold px-2 py-0.5 rounded-full"
                style={{ background: m.bg, color: m.text }}
              >
                {m.label[lang]}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const APP_PAGE_COPY = {
  ko: {
    doneTitle: "내 스마트팜 앱 완성!",
    doneSub: "4개 기능을 모두 직접 연결했어요.",
    title: "내 스마트팜 앱",
    sub: (done: number) => (
      <>
        연결한 기능만 살아나요. 지금 <b className="text-g1">{done}/4</b> 완성! 남은
        단계를 연결해 앱을 완성해 보세요.
      </>
    ),
    completion: "완성도",
    connected: "연결됨",
    notConnected: "미연결",
    mobileNote: (
      <>
        오른쪽 화면이 실제 <b>모바일 앱</b>에서 보이는 모습이에요. 실습은 넓은 PC
        화면에서, 결과물은 앱 크기로 확인해요.
      </>
    ),
    mockHeader: "내 스마트팜",
    homeWeather: "홈 · 오늘 날씨",
    aiDiagnosis: "AI 진단",
    liveAnalysis: "실시간 분석",
    liveCamera: "실시간 카메라",
    recentDiag: (n: number) => `최근 진단 ${n}건`,
    // STEP 2 는 끝냈는데(⑤ 홀드아웃 평가) ⑧ 진단을 아직 안 한 자리 —
    //   예전에는 데이터 유무로만 갈라 "STEP 2를 먼저 연결하면"이라고 했다(이미 연결했는데).
    diagPending: "STEP 2 ⑧에서 진단을 한 번 하면 최근 결과가 여기에 떠요",
  },
  en: {
    doneTitle: "My smart farm app is complete!",
    doneSub: "You connected all 4 features yourself.",
    title: "My smart farm app",
    sub: (done: number) => (
      <>
        Only connected features come alive. Right now <b className="text-g1">{done}/4</b> done!
        Connect the rest to finish the app.
      </>
    ),
    completion: "Completion",
    connected: "Connected",
    notConnected: "Not connected",
    mobileNote: (
      <>
        The screen on the right shows what the real <b>mobile app</b> looks like. You practice on
        a wide PC screen, but the result is shown at app size.
      </>
    ),
    mockHeader: "My smart farm",
    homeWeather: "Home · Today's weather",
    aiDiagnosis: "AI diagnosis",
    liveAnalysis: "Live analysis",
    liveCamera: "Live camera",
    recentDiag: (n: number) => `${n} recent diagnoses`,
    diagPending: "Run one diagnosis in STEP 2 ⑧ and the latest result shows up here",
  },
} as const;

export default function AppPreviewPage() {
  const lang = useLang();
  const c = APP_PAGE_COPY[lang];
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const done = completedCount(state);

  const weather = state.weather_cache[state.weather_cache.length - 1];
  const diag = state.diagnoses[state.diagnoses.length - 1];
  const sensor = state.sensor_readings[state.sensor_readings.length - 1];
  const camOn = state.stations.camera.active;
  const chart = state.sensor_readings.slice(-30).map((r) => ({
    time: fmtTime(r.created_at, lang),
    온도: r.temp,
    습도: r.hum,
    토양수분: r.soil, // 예전 저장분(soil 없음)은 undefined → 그래프에서 자연히 빠짐
  }));

  return (
    <LabShell
      backHref="/control"
      right={
        <>
          <RoomBadge room={room} />
          <TeacherCheckButton room={room} state={state} />
        </>
      }
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      {/* 기본 1열은 minmax(0,1fr) — 자동 트랙이면 폰 목업(390px)이 트랙을 밀어 좁은
          화면에서 가로 스크롤이 생긴다 */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_minmax(0,420px)] gap-10 items-start">
        {/* 왼쪽: 성취 + 안내 */}
        <div>
          {done === 4 ? (
            <div className="rounded-3xl bg-g1 text-white p-7 mb-6" style={{ animation: "fadeIn 0.4s" }}>
              <PartyPopper className="w-9 h-9 mb-2" />
              <h1 className="text-2xl font-extrabold mb-1">{c.doneTitle}</h1>
              <p className="text-sm text-g4">{c.doneSub}</p>
            </div>
          ) : (
            <div className="rounded-3xl bg-bg-card p-7 mb-6 shadow-sm">
              <h1 className="text-2xl font-extrabold mb-1.5">{c.title}</h1>
              <p className="text-sm text-txt2 leading-relaxed">{c.sub(done)}</p>
            </div>
          )}

          <div className="mb-6">
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <span className="text-g1">{c.completion}</span>
              <span className="text-txt2">{done} / 4</span>
            </div>
            <div className="h-2.5 rounded-full bg-g5 overflow-hidden">
              <div
                className="h-full bg-g3 transition-all duration-500"
                style={{ width: `${(done / 4) * 100}%` }}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            {STEP_LINKS.map((s) => {
              const on = state.stations[s.key].active;
              return (
                <Link
                  key={s.key}
                  href={s.href}
                  className="flex items-center justify-between bg-bg-card rounded-2xl px-4 py-3 shadow-sm hover:shadow-md transition"
                >
                  <span className="text-sm font-bold">{pick(lang, s.label, s.labelEn)}</span>
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                      on ? "bg-g3 text-g1" : "bg-[#F2F2EE] text-txt3"
                    }`}
                  >
                    {on ? c.connected : c.notConnected}
                  </span>
                </Link>
              );
            })}
          </div>

          <p className="text-xs text-txt3 mt-6 leading-relaxed">{c.mobileNote}</p>
        </div>

        {/* 오른쪽: 폰 사이즈 결과물 */}
        <div className="app-mock mx-auto lg:mx-0">
          <div className="flex items-center justify-center gap-1 bg-[#1f2933] text-white text-center text-[11px] py-1.5 font-bold">
            <Sprout className="w-3.5 h-3.5" /> {c.mockHeader}
          </div>
          <div className="p-3 space-y-3 max-h-[640px] overflow-y-auto thin-scroll">
            {/* 홈 · 날씨 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">{c.homeWeather}</p>
              {weather ? (
                <div className="flex items-center gap-3 bg-bg-card rounded-2xl p-4 shadow-sm">
                  {skyIcon(weather.sky, "w-8 h-8 text-g1 shrink-0")}
                  <div>
                    <p className="text-base font-extrabold">
                      {pick(lang, weather.region, REGION_EN[weather.region] ?? weather.region)}{" "}
                      {weather.temp}°C
                    </p>
                    <p className="text-[12px] text-txt3">{pick(lang, weather.sky, SKY_EN[weather.sky] ?? weather.sky)}</p>
                  </div>
                </div>
              ) : (
                <Locked step="STEP 1" href="/control/weather" label="날씨" />
              )}
            </div>

            {/* AI 진단 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">{c.aiDiagnosis}</p>
              {diag ? (
                <div className="bg-bg-card rounded-2xl p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className="text-[12px] font-extrabold px-2 py-0.5 rounded-full text-white"
                      style={{ background: LABEL_COLOR[diag.label] ?? "#999" }}
                    >
                      {pick(lang, diag.label, AI_LABEL_EN[diag.label] ?? diag.label)}
                    </span>
                    {/* 판단보류일 때는 신뢰도를 저채도로 — STEP 2 결과 카드와 톤 일치 */}
                    <span
                      className={`text-sm font-extrabold ${
                        diag.label === "판단보류" ? "text-txt3" : "text-g1"
                      }`}
                    >
                      {diag.confidence}%
                    </span>
                  </div>
                  <p className="text-[12px] text-txt2">
                    {pick(lang, diag.crop, CROP_EN[diag.crop] ?? diag.crop)} ·{" "}
                    {c.recentDiag(state.diagnoses.length)}
                  </p>
                </div>
              ) : state.stations.yolo.active ? (
                /* 연결은 됐고 진단만 아직 — 잠금이 아니라 안내다 */
                <Link
                  href="/control/yolo"
                  className="flex items-center gap-2 bg-[#F4F4F1] border border-dashed border-brd rounded-2xl p-4 text-txt3"
                >
                  <Lock className="w-5 h-5 shrink-0" />
                  <p className="text-[12px] leading-normal">{c.diagPending} ›</p>
                </Link>
              ) : (
                <Locked step="STEP 2" href="/control/yolo" label="AI 진단" />
              )}
            </div>

            {/* 실시간 분석 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">{c.liveAnalysis}</p>
              {sensor && chart.length > 0 ? (
                <div className="bg-bg-card rounded-2xl p-3 shadow-sm">
                  <div className="flex gap-2 mb-2">
                    <span className="inline-flex items-center gap-1 text-[12px] font-bold text-orange">
                      <Thermometer className="w-3.5 h-3.5" /> {sensor.temp}°C
                    </span>
                    <span className="inline-flex items-center gap-1 text-[12px] font-bold text-blue">
                      <Droplet className="w-3.5 h-3.5" /> {sensor.hum}%
                    </span>
                    <span className="inline-flex items-center gap-1 text-[12px] font-bold text-g1">
                      <Droplets className="w-3.5 h-3.5" /> {sensor.soil != null ? `${sensor.soil}%` : "—"}
                    </span>
                  </div>
                  <ResponsiveContainer width="100%" height={90}>
                    <LineChart data={chart}>
                      <XAxis dataKey="time" hide />
                      <YAxis hide domain={[0, 100]} />
                      <Line type="monotone" dataKey="온도" stroke="#FFA500" strokeWidth={2} dot={false} isAnimationActive={false} />
                      <Line type="monotone" dataKey="습도" stroke="#4A90E2" strokeWidth={2} dot={false} isAnimationActive={false} />
                      {/* 색약 대응: 토양수분은 점선 — soil 없는 구 데이터 구간은 자동 생략 */}
                      <Line type="monotone" dataKey="토양수분" stroke="#8B5A2B" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <Locked step="STEP 3" href="/control/sensor" label="실시간 그래프" />
              )}
            </div>

            {/* 실시간 카메라 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">{c.liveCamera}</p>
              {camOn ? (
                <div className="rounded-2xl overflow-hidden bg-[#10241c] aspect-video relative flex items-center justify-center">
                  <Sprout className="w-9 h-9 text-g3" style={{ animation: "simPulse 2s infinite" }} />
                  <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/60 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" style={{ animation: "simPulse 1.2s infinite" }} />
                    LIVE
                  </div>
                </div>
              ) : (
                <Locked step="STEP 4" href="/control/camera" label="실시간 카메라" />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 캡스톤 종합 활동: 4개 데이터를 규칙으로 조합하기 */}
      <RuleBuilder room={room} state={state} />

      {/* 검증: 만든 규칙이 시뮬레이션 상황에 반응하는지 확인 */}
      <RuleSimulator room={room} state={state} />

      {/* 실물 모드일 때만: 규칙을 진짜 보드의 액추에이터에 적용하는 데모 (체험 모드 동작은 그대로) */}
      {eduConfigured() && <RealActuatorBridge room={room} state={state} />}

      {/* 다리: 실습 구조가 실제 서비스의 뼈대임을 연결 */}
      <RealAppBridge />
    </LabShell>
  );
}
