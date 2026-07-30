"use client";

// ━━━ 내 스마트팜 앱 미리보기 (PC 화면 + 폰 사이즈 결과물) ━━━
//   실습은 PC 와이드로 하지만, 결과물(완성 앱)은 실제 모바일 앱 크기로 보여준다.
import { memo, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer } from "recharts";
import {
  useRoom,
  useRoomState,
  completedCount,
  addRule,
  removeRule,
  automationSourcesUsed,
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
} from "../shared";
import { parseRuleCell } from "./parseRuleCell";
import { Lang, pick, useLang } from "@/lib/lang";
import {
  eduConfigured,
  fetchRecentReadings,
  setDeviceLed,
  setDeviceFan,
  startDevicePump,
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
  Fan,
  Sprout,
  Droplet,
  Droplets,
  Bug,
  Leaf,
  Play,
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
const CONDITION_EN: Record<string, string> = {
  "비가 온다는 예보면": "If rain is forecast",
  "바깥 기온이 30°C를 넘으면": "If outdoor temp goes above 30°C",
  "병해가 의심되면": "If disease is suspected",
  "해충 흔적이 보이면": "If pest signs appear",
  "습도가 40% 아래로 내려가면(건조)": "If humidity drops below 40% (dry)",
  "습도가 80%를 넘으면(과습)": "If humidity goes above 80% (overwatered)",
  "센서 온도가 30°C를 넘으면": "If sensor temp goes above 30°C",
  "토양수분이 40% 아래로 내려가면(마름)": "If soil moisture drops below 40% (dry)",
  "열매가 감지되면": "If fruit is detected",
  "잎이 시들어 보이면": "If leaves look wilted",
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
function ruleToPython(condition: string, action: string, lang: Lang): string {
  const cond = CONDITION_PY[condition] ?? "condition";
  const call = ACTION_PY_CALL[action] ?? "do_action()";
  const comment = ACTION_PY_COMMENT[lang][action];
  return `if ${cond}:\n    ${comment ? `${call}   ${comment}` : call}`;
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
  "열매가 감지되면": (s) => s.fruit === true,
  "잎이 시들어 보이면": (s) => s.wilt === true,
};

function evalCondition(label: string, s: Sit): boolean {
  const fn = CONDITION_EVAL[label];
  return fn ? fn(s) : false;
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
    cellGuide: "변수와 행동 함수 이름은 판서(슬라이드 27·28)의 표를 보고 그대로 써요.",
    cellRun: "추가",
    cellAdded: "규칙을 추가했어요 — 아래 목록에서 확인해요.",
    builderToggle: "코드가 어려우면 버튼으로 만들기",
    condLabel: "만약 (조건)",
    condPlaceholder: "조건을 골라요",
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
    cellGuide: "Write variable and action function names exactly as on the board (slides 27 and 28).",
    cellRun: "Add",
    cellAdded: "Rule added — check the list below.",
    builderToggle: "If the code feels hard, build with buttons",
    condLabel: "If (condition)",
    condPlaceholder: "Pick a condition",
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
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={1}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          className="w-full resize-none bg-transparent font-mono text-[12.5px] max-sm:text-[11px] leading-relaxed text-[#fde68a] placeholder:text-[#7d97a6] focus:outline-none thin-scroll"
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

function RuleBuilder({ room, state }: { room: string; state: RoomState }) {
  const lang = useLang();
  const c = RULE_BUILDER_COPY[lang];
  const [condIdx, setCondIdx] = useState<number | "">("");
  const [action, setAction] = useState<string>("");
  // farm_rules.py 코드 셀(기본 입력) 상태 — 드롭다운 빌더와 같은 규칙 목록에 추가한다
  const [ruleCode, setRuleCode] = useState("");
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [ruleNotice, setRuleNotice] = useState<string | null>(null);

  const rules = state.automation_rules;
  const sources = automationSourcesUsed(state);
  // 같은 조건·행동 조합은 한 번만 — 목록이 같은 줄로 뒤덮이면 무엇을 만들었는지
  // 알아보기 어렵고, 실물 연동에서도 같은 명령을 두 번 보내는 셈이 된다.
  const duplicate =
    condIdx !== "" &&
    action !== "" &&
    rules.some((r) => r.condition === CONDITIONS[condIdx].label && r.action === action);
  const canAdd = condIdx !== "" && action !== "" && !duplicate;
  // 목표: 규칙 3개 이상 AND 서로 다른 데이터 3종 이상
  const goalMet = rules.length >= 3 && sources.length >= 3;

  const add = () => {
    if (!canAdd) return;
    const c = CONDITIONS[condIdx];
    addRule(room, { source: c.source, condition: c.label, action });
    setCondIdx("");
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
    const exists = rules.some((r) => r.condition === res.condition && r.action === res.action);
    if (exists) {
      setRuleError(c.duplicate);
      setRuleNotice(null);
      return;
    }
    addRule(room, { source: res.source, condition: res.condition, action: res.action });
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

      {/* 규칙 입력 기본: farm_rules.py 코드 셀 — 파이썬 한 줄 if를 직접 타이핑한다 */}
      <div className="mb-3">
        <p className="text-xs text-txt3 leading-relaxed mb-2">{c.cellGuide}</p>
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
      </div>

      {/* 접힘: 기존 드롭다운 빌더 — 코드가 어려운 학생을 위한 구제 경로 (기능 무변경) */}
      <details className="mb-6">
        <summary className="cursor-pointer select-none text-xs font-bold text-txt2 hover:text-txt py-1">
          {c.builderToggle}
        </summary>
        <div className="rounded-2xl bg-g5 p-4 sm:p-5 mt-2">
          <div className="grid sm:grid-cols-[1fr_auto_1fr_auto] gap-3 items-end">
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
                  <SourceBadge source={r.source} />
                  <p className="text-sm text-txt2 flex-1 min-w-0 leading-normal">
                    {c.then} <b className="text-txt">{condLabel(r.condition, lang)}</b> →{" "}
                    <b className="text-g1">{actionLabel(r.action, lang)}</b>
                  </p>
                  <button
                    onClick={() => removeRule(room, r.id)}
                    aria-label={c.deleteRule}
                    className="shrink-0 text-txt3 hover:text-red-500 px-1.5"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-2.5">
                  <CodeView parts={[ruleToPython(r.condition, r.action, lang)]} />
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
        <b className="text-g1">심화</b> — 사진과 센서를 함께 보면 &lsquo;원인&rsquo;까지 알 수 있어요.
        AI가 &lsquo;병 아님&rsquo;인데 습도가 높으면 → <b className="text-g1">과습</b>, 토양수분이
        낮으면 → <b className="text-g1">물부족</b>!
      </>
    ),
    addExamples: "＋ 예시 규칙 2개 넣어보기",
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
        <b className="text-g1">Deeper look</b> — combining photo and sensor tells you the
        &lsquo;cause&rsquo;. If the AI says &lsquo;no disease&rsquo; but humidity is high →{" "}
        <b className="text-g1">overwatered</b>; if soil moisture is low →{" "}
        <b className="text-g1">underwatered</b>!
      </>
    ),
    addExamples: "＋ Add 2 example rules",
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
  const firedCount = rules.filter((r) => evalCondition(r.condition, sit)).length;

  // 심화 예시 규칙 2개 넣기 (이미 같은 규칙이 있으면 중복 추가 방지)
  const exampleRules: { source: Station; condition: string; action: string }[] = [
    { source: "sensor", condition: "습도가 80%를 넘으면(과습)", action: "물 주기를 줄인다" },
    { source: "sensor", condition: "토양수분이 40% 아래로 내려가면(마름)", action: "물을 준다" },
  ];
  const addExampleRules = () => {
    exampleRules.forEach((w) => {
      const exists = rules.some((r) => r.condition === w.condition && r.action === w.action);
      if (!exists) addRule(room, w);
    });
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
              const fired = evalCondition(r.condition, sit);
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
                    {c.then} <b className={fired ? "text-g1" : "text-txt"}>{condLabel(r.condition, lang)}</b> →{" "}
                    <b className={fired ? "text-g1" : "text-txt2"}>{actionLabel(r.action, lang)}</b>
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* 심화 콜아웃: 사진+센서 결합으로 "원인"까지 (과습/물부족) */}
      <div className="mt-6 rounded-2xl bg-g5 p-4 sm:p-5">
        <p className="text-sm text-txt2 leading-relaxed mb-3">
          <Lightbulb className="inline w-4 h-4 align-[-0.15em] text-g1" /> {c.deepDiveBody}
        </p>
        <button
          onClick={addExampleRules}
          className="text-sm font-extrabold rounded-xl px-4 py-2.5 bg-g1 text-white transition active:scale-[0.98]"
        >
          {c.addExamples}
        </button>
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
const PUMP_COOLDOWN_MS = 60_000;

const REAL_BRIDGE_COPY = {
  ko: {
    title: "실물 연동 — 내 규칙이 진짜 기계를 움직여요",
    intro: (deviceId: string) => (
      <>
        행동이 <b className="text-g1">‘조명(LED)을 켠다’·‘환기팬을 켠다’·‘물을 준다’</b>인
        규칙을 <b>내 보드의 실제 최신 센서값</b>으로 평가해서, 발동하면 내 자리 보드(
        <span className="font-mono text-xs">{deviceId}</span>)의{" "}
        <b>실물 LED·환기팬·워터펌프가 진짜로 움직여요</b>. 연동을 켜면 10초마다 자동으로
        다시 평가해요. (날씨 조건은 STEP 1에서 받아온 날씨로 평가해요)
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
    fetchError: "보드·데이터베이스와 통신하지 못했어요. 인터넷 확인 후 다시 시도해 보세요.",
    footer: (
      <>
        연동 중에는 STEP 3 수동 스위치보다 <b>규칙이 우선</b>해요 — 규칙의 발동 상태가
        바뀌면 그 상태로 LED·팬을 맞춰요.{" "}
        보드는 명령을 받아 가는 데 보통 10초쯤 걸리니, 발동 후 기다리면 실물이 반응해요. <b>물 주기</b>는
        물넘침 방지를 위해 <b>한 번에 4초씩, 최소 60초 간격</b>으로만 실물 급수를 해요.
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
        get evaluated against <b>your board&apos;s real, latest sensor values</b> — when they
        fire, your seat&apos;s board (<span className="font-mono text-xs">{deviceId}</span>)
        makes the <b>real LED, vent fan, and water pump actually move</b>. While linked, it
        re-evaluates automatically every 10 seconds. (Weather conditions are evaluated with the
        weather fetched in STEP 1.)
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
    fetchError: "Couldn't reach the board or database. Check your internet and try again.",
    footer: (
      <>
        While linked, <b>rules take priority</b> over the STEP 3 manual switches — when a
        rule&apos;s fired state changes, the LED and fan follow it. The board usually takes about
        10 seconds to pick up a command, so give it a moment after firing. <b>Watering</b> is
        limited to <b>4 seconds at a time, at least 60 seconds apart</b> to prevent overflow.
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
  const [result, setResult] = useState<{
    at: string;
    reading: EduReading | null;
    firedIds: number[];
    ledOn: boolean | null; // null = LED 규칙이 없어서 건드리지 않음
    fanOn: boolean | null; // null = 환기팬 규칙이 없어서 건드리지 않음
    pump: "sent" | "cooldown" | "idle" | null; // null = 물 주기 규칙 없음
    cooldownLeft: number; // pump가 "cooldown"일 때 남은 초
  } | null>(null);

  // state는 렌더마다 새 파생값(actRules 등)을 만들므로 ref로 최신값만 들고 간다
  // — evaluate의 함수 정체성을 고정해 10초 인터벌이 렌더마다 리셋(연쇄 호출)되는 것을 막는다
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const busyRef = useRef(false); // 평가 중복 실행 방지
  const pumpLastAtRef = useRef(0); // 마지막 "실물 급수 성공" 시각 (0 = 아직 없음)
  // 직전에 "전송 성공한" LED·팬 값 — 변화가 있을 때만 PATCH 한다.
  // (10초마다 무조건 전송하면, 발동 규칙이 없을 때 STEP 3에서 수동으로 켠 LED를
  //  강제로 꺼버리는 문제가 있었다. null = 아직 전송한 적 없음)
  const lastSentRef = useRef<{ led: boolean | null; fan: boolean | null }>({
    led: null,
    fan: null,
  });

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
      const reading = rows[rows.length - 1] ?? null;
      // 시뮬레이터와 똑같은 판정 함수를 재사용하되, 센서 항목만 실제 값으로 덮어쓴다
      const sit = initSit(s);
      if (reading) {
        if (reading.temp != null) sit.temp = reading.temp;
        if (reading.hum != null) sit.hum = reading.hum;
        if (reading.soil != null) sit.soil = reading.soil;
      }
      const fired = rules.filter((r) => evalCondition(r.condition, sit));
      const firedOf = (kind: ActuatorKind) =>
        fired.filter((r) => actuatorKind(r.action) === kind);
      const hasKind = (kind: ActuatorKind) =>
        rules.some((r) => actuatorKind(r.action) === kind);

      // LED·팬: 해당 규칙이 있을 때만, 그리고 "직전 전송값에서 바뀌었을 때만" PATCH
      // (변화 없는데 매번 전송하면 STEP 3 수동 조작을 강제로 되돌려 버린다)
      const ops: Promise<unknown>[] = [];
      let ledOn: boolean | null = null;
      if (hasKind("led")) {
        ledOn = firedOf("led").length > 0;
        const want = ledOn;
        if (lastSentRef.current.led !== want) {
          ops.push(
            setDeviceLed(deviceId, want).then(() => {
              lastSentRef.current.led = want; // 전송 성공 시에만 기억 (실패 시 다음 평가에서 재시도)
            })
          );
        }
      }
      let fanOn: boolean | null = null;
      if (hasKind("fan")) {
        fanOn = firedOf("fan").length > 0;
        const want = fanOn;
        if (lastSentRef.current.fan !== want) {
          ops.push(
            setDeviceFan(deviceId, want).then(() => {
              lastSentRef.current.fan = want;
            })
          );
        }
      }
      await Promise.all(ops);

      // 펌프: 발동 시 1회 급수(보드가 4초 후 스스로 끔) — 단, 60초 쿨다운(물넘침 방지)
      let pump: "sent" | "cooldown" | "idle" | null = null;
      let cooldownLeft = 0;
      if (hasKind("pump")) {
        if (firedOf("pump").length > 0) {
          const since = Date.now() - pumpLastAtRef.current;
          if (since >= PUMP_COOLDOWN_MS) {
            await startDevicePump(deviceId);
            pumpLastAtRef.current = Date.now(); // 전송 성공 시에만 쿨다운 시작
            pump = "sent";
          } else {
            pump = "cooldown";
            cooldownLeft = Math.ceil((PUMP_COOLDOWN_MS - since) / 1000);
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
  }, [deviceId, c.fetchError]);

  // 연동 ON이면 즉시 1회 + 10초마다 자동 평가
  useEffect(() => {
    if (!linked) return;
    // 연동을 새로 켰을 때는 규칙 상태를 한 번 재확립한다 (그 사이 수동 조작이 있었을 수 있음)
    lastSentRef.current = { led: null, fan: null };
    const first = setTimeout(evaluate, 0); // 즉시 1회 (effect 본문 밖에서 setState)
    const t = setInterval(evaluate, 10_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [linked, evaluate]);

  // 규칙별 발동 배지 문구 (액추에이터 종류별)
  const firedLabel = (kind: ActuatorKind | null) =>
    kind === "led" ? c.firedLed : kind === "fan" ? c.firedFan : c.firedPump;

  return (
    <section className="mt-8 rounded-3xl bg-bg-card p-6 sm:p-8 shadow-sm">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Lightbulb className="w-5 h-5 text-g1" /> {c.title}
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-5">{c.intro(deviceId)}</p>

      {actRules.length === 0 ? (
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
                      : result.pump === "cooldown"
                        ? "bg-[#FFF8E7] text-[#B45309]"
                        : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  <Droplets className="w-3.5 h-3.5 shrink-0" />
                  {result.pump === "sent"
                    ? c.pumpSent
                    : result.pump === "cooldown"
                      ? c.pumpCooldown(result.cooldownLeft)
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
                    {c.then} <b className={fired ? "text-g1" : "text-txt"}>{condLabel(r.condition, lang)}</b> →{" "}
                    <b className={fired ? "text-g1" : "text-txt2"}>{actionLabel(r.action, lang)}</b>
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}

      {error && <p className="text-xs font-bold text-red mt-3">{error}</p>}

      <p className="text-xs text-txt3 leading-relaxed mt-4">{c.footer}</p>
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
                      {weather.region} {weather.temp}°C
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
                    {diag.crop} · {c.recentDiag(state.diagnoses.length)}
                  </p>
                </div>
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
