"use client";

// ━━━ 내 스마트팜 앱 미리보기 (PC 화면 + 폰 사이즈 결과물) ━━━
//   실습은 PC 와이드로 하지만, 결과물(완성 앱)은 실제 모바일 앱 크기로 보여준다.
import { useCallback, useEffect, useRef, useState } from "react";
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
import { LabShell, RoomBadge, fmtTime, useRequireRoom } from "../shared";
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

const STEP_LINKS: { key: Station; href: string; label: string }[] = [
  { key: "weather", href: "/control/weather", label: "STEP 1 · 공공데이터 날씨" },
  { key: "yolo", href: "/control/yolo", label: "STEP 2 · AI 비전 학습" },
  { key: "sensor", href: "/control/sensor", label: "STEP 3 · IoT 센서" },
  { key: "camera", href: "/control/camera", label: "STEP 4 · 카메라(영상)" },
];

// ━━━ 캡스톤: 자동화 규칙 빌더용 상수 ━━━
// 각 조건은 어떤 데이터(source)에서 오는지 함께 저장한다 (데이터 조합 유도의 핵심).
const CONDITIONS: { source: Station; label: string }[] = [
  { source: "weather", label: "비가 온다는 예보면" },
  { source: "weather", label: "기온이 30°C를 넘으면" },
  { source: "yolo", label: "병해가 의심되면" },
  { source: "yolo", label: "해충 흔적이 보이면" },
  { source: "sensor", label: "습도가 40% 아래로 내려가면(건조)" },
  { source: "sensor", label: "습도가 80%를 넘으면(과습)" },
  { source: "sensor", label: "온도가 30°C를 넘으면" },
  // 40%는 실제 닥터그린 앱 결합 진단의 딸기 '마름' 경계(적정범위 하한)와 같은 값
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

// ━━━ 실물 연동 대상 행동 분류 (ACTIONS의 실제 문자열 기준) ━━━
//   ▸ 조명 계열   "조명(LED)을 켠다" → devices.led_on  (켜기/끄기 토글)
//   ▸ 환기팬 계열 "환기팬을 켠다"    → devices.fan_on  (켜기/끄기 토글)
//   ▸ 물 주기 계열 "물을 준다"       → devices.pump_on (1회 급수 — 보드가 4초 후 스스로 끔)
//     ※ "물 주기를 줄인다"는 급수를 '줄이는' 행동이므로 실물 급수 대상이 아니다.
//   그 외(알림·차광 커튼·기록)는 가상으로만 동작한다.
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

// ━━━ 규칙 시뮬레이터: 가상 상황(situation) 타입 ━━━
//   학생이 만든 규칙이 "실제로 반응하는지" 확인하기 위한 가짜 현재 상태.
type Sit = {
  sky: "맑음" | "구름" | "비";
  temp: number;
  hum: number;
  soil: number; // 토양수분(%)
  aiLabel: "건강한 잎" | "병해 의심" | "해충 흔적";
  fruit: boolean; // 열매가 보임
  wilt: boolean; // 잎이 시듦
};

// 조건 label → 불리언 판정 함수. 매핑에 없는 label은 조용히 false.
const CONDITION_EVAL: Record<string, (s: Sit) => boolean> = {
  "비가 온다는 예보면": (s) => s.sky === "비",
  "기온이 30°C를 넘으면": (s) => s.temp > 30,
  "병해가 의심되면": (s) => s.aiLabel === "병해 의심",
  "해충 흔적이 보이면": (s) => s.aiLabel === "해충 흔적",
  "습도가 40% 아래로 내려가면(건조)": (s) => s.hum < 40,
  "습도가 80%를 넘으면(과습)": (s) => s.hum > 80,
  "온도가 30°C를 넘으면": (s) => s.temp > 30,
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
  const sky: Sit["sky"] =
    w && (w.sky === "맑음" || w.sky === "구름" || w.sky === "비") ? w.sky : "맑음";
  const aiLabel: Sit["aiLabel"] =
    dg && (dg.label === "병해 의심" || dg.label === "해충 흔적") ? dg.label : "건강한 잎";
  return {
    sky,
    temp: sr ? sr.temp : 24,
    hum: sr ? sr.hum : 60,
    soil: sr?.soil ?? 55,
    aiLabel,
    fruit: false,
    wilt: false,
  };
}

// Station별 라벨 + 배지 색 (프로젝트 톤에 맞춘 부드러운 파스텔)
const STATION_META: Record<Station, { label: string; bg: string; text: string }> = {
  weather: { label: "날씨", bg: "#E3F0FB", text: "#2B6CB0" },
  yolo: { label: "AI", bg: "#EEE6FB", text: "#7C3AED" },
  sensor: { label: "센서", bg: "#FEF3C7", text: "#B45309" },
  camera: { label: "카메라", bg: "#DCFCE7", text: "#15803D" },
};

// 4개 데이터 사용 현황 체크리스트의 표시 순서
const SOURCE_ORDER: Station[] = ["weather", "yolo", "sensor", "camera"];

function SourceBadge({ source }: { source: Station }) {
  const m = STATION_META[source];
  return (
    <span
      className="text-[11px] font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ background: m.bg, color: m.text }}
    >
      {m.label}
    </span>
  );
}

function Locked({ step, href, label }: { step: string; href: string; label: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2 bg-[#F4F4F1] border border-dashed border-brd rounded-2xl p-4 text-txt3"
    >
      <Lock className="w-5 h-5 shrink-0" />
      <p className="text-[12px] leading-snug">
        <b className="text-txt2">{step}</b>을 먼저 연결하면 {label}이 켜져요 ›
      </p>
    </Link>
  );
}

// ━━━ 캡스톤 활동: 스마트팜 자동화 규칙 만들기 ━━━
//   4개 데이터(날씨·AI·센서·카메라)를 "만약 ~이면 → ~한다" 규칙으로 조합해
//   사람 없이도 스스로 판단하는 스마트팜을 설계하게 하는 종합 활동.
function RuleBuilder({ room, state }: { room: string; state: RoomState }) {
  const [condIdx, setCondIdx] = useState<number | "">("");
  const [action, setAction] = useState<string>("");

  const rules = state.automation_rules;
  const sources = automationSourcesUsed(state);
  const canAdd = condIdx !== "" && action !== "";
  // 목표: 규칙 3개 이상 AND 서로 다른 데이터 3종 이상
  const goalMet = rules.length >= 3 && sources.length >= 3;

  const add = () => {
    if (condIdx === "" || action === "") return;
    const c = CONDITIONS[condIdx];
    addRule(room, { source: c.source, condition: c.label, action });
    setCondIdx("");
    setAction("");
  };

  return (
    <section className="mt-10 rounded-3xl bg-bg-card border border-brd p-6 sm:p-8">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Settings className="w-5 h-5 text-g1" /> 스마트팜 자동화 규칙 만들기
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-6">
        센서·AI·날씨·카메라 하나하나는 단순하지만,{" "}
        <b className="text-g1">‘만약 ~이면 → ~한다’ 규칙으로 조합</b>하면 사람 없이도 똑똑하게
        움직여요.
      </p>

      {/* 규칙 입력 (조건 + 행동 → 추가) */}
      <div className="rounded-2xl bg-g5 border border-g4 p-4 sm:p-5 mb-6">
        <div className="grid sm:grid-cols-[1fr_auto_1fr_auto] gap-3 items-end">
          <label className="block">
            <span className="text-xs font-bold text-g1 mb-1.5 block">만약 (조건)</span>
            <select
              value={condIdx}
              onChange={(e) => setCondIdx(e.target.value === "" ? "" : Number(e.target.value))}
              className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
            >
              <option value="">조건을 골라요</option>
              {SOURCE_ORDER.map((src) => (
                <optgroup key={src} label={STATION_META[src].label}>
                  {CONDITIONS.map((c, i) =>
                    c.source === src ? (
                      <option key={i} value={i}>
                        {c.label}
                      </option>
                    ) : null
                  )}
                </optgroup>
              ))}
            </select>
          </label>

          <span className="hidden sm:block pb-2.5 text-lg font-extrabold text-txt3">→</span>

          <label className="block">
            <span className="text-xs font-bold text-g1 mb-1.5 block">그러면 (행동)</span>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
            >
              <option value="">행동을 골라요</option>
              {ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>

          <button
            onClick={add}
            disabled={!canAdd}
            className="text-sm font-extrabold rounded-xl px-5 py-2.5 whitespace-nowrap transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed bg-g1 text-white"
          >
            ＋ 규칙 추가
          </button>
        </div>
        <p className="text-xs text-txt3 leading-relaxed mt-3">
          물 주기는 공기 습도가 아니라 흙(토양수분)으로 판단해요.
        </p>
      </div>

      {/* 만든 규칙 목록 */}
      <div className="space-y-2.5 mb-6">
        {rules.length === 0 ? (
          <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
            아직 규칙이 없어요. 위에서 조건과 행동을 골라 첫 규칙을 만들어 보세요.
          </p>
        ) : (
          rules.map((r) => (
            <div
              key={r.id}
              className="flex items-center gap-3 bg-bg-card border border-brd rounded-2xl px-4 py-3"
              style={{ animation: "fadeIn 0.3s" }}
            >
              <SourceBadge source={r.source} />
              <p className="text-sm text-txt2 flex-1 min-w-0 leading-snug">
                만약 <b className="text-txt">{r.condition}</b> →{" "}
                <b className="text-g1">{r.action}</b>
              </p>
              <button
                onClick={() => removeRule(room, r.id)}
                aria-label="규칙 삭제"
                className="shrink-0 text-txt3 hover:text-red-500 px-1.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>

      {/* 데이터 조합 유도: 4개 데이터 사용 현황 + 목표 안내 */}
      <div className="rounded-2xl bg-[#FAFAF7] border border-brd p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-extrabold text-g1">데이터 조합 현황</span>
          <span className="text-xs font-bold text-txt2">
            현재 <b className="text-g1">{sources.length}/4</b> 데이터 사용 중
          </span>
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
                  {m.label}
                </span>
                <span className={`ml-auto text-sm font-extrabold ${used ? "text-g1" : "text-txt3"}`}>
                  {used ? "✓" : "–"}
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-txt3 leading-relaxed">
          <Target className="inline w-3.5 h-3.5 align-[-0.15em] text-txt2" /> 목표:{" "}
          <b className="text-txt2">3개 이상의 규칙</b>을,{" "}
          <b className="text-txt2">서로 다른 데이터 3종 이상</b>으로 만들어보세요. (지금 규칙{" "}
          {rules.length}개 · 데이터 {sources.length}종)
        </p>
      </div>

      {/* 규칙 완성 축하 배너 (완성도 done===4 배너와는 별개) */}
      {goalMet && (
        <div
          className="mt-5 rounded-2xl bg-g1 text-white p-5"
          style={{ animation: "fadeIn 0.4s" }}
        >
          <PartyPopper className="w-6 h-6 mb-1" />
          <p className="text-sm font-bold leading-relaxed">
            데이터를 조합해 스스로 판단하는 스마트팜을 설계했어요! 이게 바로 진짜 스마트팜의
            핵심이에요.
          </p>
        </div>
      )}
    </section>
  );
}

// ━━━ 규칙 시뮬레이터: 만든 규칙이 가상 상황에 반응하는지 검증 ━━━
//   설계(RuleBuilder) → 검증(여기) → 수정 의 학습 루프를 완성한다.
function RuleSimulator({ room, state }: { room: string; state: RoomState }) {
  const [sit, setSit] = useState<Sit>(() => initSit(state));
  const set = <K extends keyof Sit>(k: K, v: Sit[K]) => setSit((s) => ({ ...s, [k]: v }));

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
    <section className="mt-8 rounded-3xl bg-bg-card border border-brd p-6 sm:p-8">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Settings className="w-5 h-5 text-g1" /> 규칙 시뮬레이터
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-6">
        상황을 바꿔보며 내 규칙이 <b className="text-g1">제대로 반응하는지</b> 확인해요. 안 되면
        규칙을 고쳐요. <span className="text-txt3">(설계 → 검증 → 수정)</span>
      </p>

      {/* 상황 조절 */}
      <div className="rounded-2xl bg-[#FAFAF7] border border-brd p-4 sm:p-5 mb-6">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="text-xs font-extrabold text-txt2">빠른 상황 프리셋</span>
          <button
            onClick={() => setSit((s) => ({ ...s, sky: "맑음", temp: 28, hum: 30, soil: 22 }))}
            className="inline-flex items-center gap-1 text-xs font-bold rounded-full border border-brd bg-bg-card px-3 py-1.5 hover:border-g3 transition active:scale-[0.98]"
          >
            <Sun className="w-3.5 h-3.5" /> 맑고 건조
          </button>
          <button
            onClick={() => setSit((s) => ({ ...s, sky: "비", temp: 22, hum: 92, soil: 85 }))}
            className="inline-flex items-center gap-1 text-xs font-bold rounded-full border border-brd bg-bg-card px-3 py-1.5 hover:border-g3 transition active:scale-[0.98]"
          >
            <CloudRain className="w-3.5 h-3.5" /> 폭우
          </button>
          <button
            onClick={() => setSit((s) => ({ ...s, aiLabel: "병해 의심" }))}
            className="inline-flex items-center gap-1 text-xs font-bold rounded-full border border-brd bg-bg-card px-3 py-1.5 hover:border-g3 transition active:scale-[0.98]"
          >
            <Bug className="w-3.5 h-3.5" /> 병해 발생
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="weather" /> 하늘
            </span>
            <select
              value={sit.sky}
              onChange={(e) => set("sky", e.target.value as Sit["sky"])}
              className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
            >
              <option value="맑음">맑음</option>
              <option value="구름">구름</option>
              <option value="비">비</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="yolo" /> AI 진단 라벨
            </span>
            <select
              value={sit.aiLabel}
              onChange={(e) => set("aiLabel", e.target.value as Sit["aiLabel"])}
              className="w-full text-sm font-bold bg-bg-card border border-brd rounded-xl px-3 py-2.5 focus:border-g3 focus:outline-none"
            >
              <option value="건강한 잎">건강한 잎</option>
              <option value="병해 의심">병해 의심</option>
              <option value="해충 흔적">해충 흔적</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="sensor" /> 온도{" "}
              <b className="text-g1">{sit.temp}°C</b>
            </span>
            <input
              type="range"
              min={0}
              max={45}
              value={sit.temp}
              onChange={(e) => set("temp", Number(e.target.value))}
              aria-label="온도"
              className="w-full accent-g1"
            />
          </label>

          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="sensor" /> 습도{" "}
              <b className="text-g1">{sit.hum}%</b>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={sit.hum}
              onChange={(e) => set("hum", Number(e.target.value))}
              aria-label="습도"
              className="w-full accent-g1"
            />
          </label>

          <label className="block">
            <span className="text-xs font-bold text-txt2 mb-1.5 flex items-center gap-1.5">
              <SourceBadge source="sensor" /> 토양수분{" "}
              <b className="text-g1">{sit.soil}%</b>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={sit.soil}
              onChange={(e) => set("soil", Number(e.target.value))}
              aria-label="토양수분"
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
            <Sprout className="w-3.5 h-3.5" /> 열매 보임 {sit.fruit ? "ON" : "OFF"}
          </button>
          <button
            onClick={() => set("wilt", !sit.wilt)}
            aria-pressed={sit.wilt}
            className={`inline-flex items-center gap-1 text-xs font-bold rounded-full px-3 py-1.5 border transition active:scale-[0.98] ${
              sit.wilt ? "bg-g1 text-white border-g1" : "bg-bg-card text-txt2 border-brd"
            }`}
          >
            <Leaf className="w-3.5 h-3.5" /> 잎 시듦 {sit.wilt ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      {/* 판정 결과 */}
      {rules.length === 0 ? (
        <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
          먼저 위에서 규칙을 만들어 보세요. 그러면 이 상황에서 규칙이 어떻게 반응하는지 볼 수
          있어요.
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-extrabold text-txt2">이 상황에서</span>
            <span className="text-xs font-bold text-txt2">
              규칙 <b className="text-g1">{firedCount}개</b>가 작동해요
            </span>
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
                    {fired ? (<><span className="inline-block w-2 h-2 rounded-full bg-red mr-1 align-middle" />작동!</>) : (<><span className="inline-block w-2 h-2 rounded-full border border-txt3 mr-1 align-middle" />대기</>)}
                  </span>
                  <p className="text-sm text-txt2 flex-1 min-w-0 leading-snug">
                    만약 <b className={fired ? "text-g1" : "text-txt"}>{r.condition}</b> →{" "}
                    <b className={fired ? "text-g1" : "text-txt2"}>{r.action}</b>
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* 심화 콜아웃: 사진+센서 결합으로 "원인"까지 (과습/물부족) */}
      <div className="mt-6 rounded-2xl bg-g5 border border-g4 p-4 sm:p-5">
        <p className="text-sm text-txt2 leading-relaxed mb-3">
          <Lightbulb className="inline w-4 h-4 align-[-0.15em] text-g1" />{" "}
          <b className="text-g1">심화</b> — 사진과 센서를 함께 보면 ‘원인’까지 알 수 있어요.
          AI가 ‘병 아님’인데 습도가 높으면 → <b className="text-g1">과습</b>, 토양수분이
          낮으면 → <b className="text-g1">물부족</b>!
        </p>
        <button
          onClick={addExampleRules}
          className="text-sm font-extrabold rounded-xl px-4 py-2.5 bg-g1 text-white transition active:scale-[0.98]"
        >
          ＋ 예시 규칙 2개 넣어보기
        </button>
      </div>
    </section>
  );
}

// ━━━ 캡스톤 실물 연동: 규칙을 진짜 보드의 액추에이터에 적용하는 데모 ━━━
//   교육용 Supabase 환경변수가 있을 때(실물 모드)만 렌더된다.
//   행동이 조명(LED)·환기팬·물 주기 계열인 규칙을 골라, 조건을 "실제 최신 센서값"으로
//   평가하고 발동 여부에 따라 devices.led_on/fan_on/pump_on을 진짜로 바꾼다.
//   가상 모드(시뮬레이터) 동작은 그대로.
//
//   ⚠ 펌프 안전장치: 실물 급수는 보드당 최소 60초 간격(쿨다운)으로만 보낸다.
//     10초 주기 자동 평가에서 조건이 계속 참이어도 연속 급수로 물이 넘치지 않게 하기
//     위한 장치다. 보드 전체 쿨다운이므로 "같은 규칙 재급수 최소 60초"도 자연히 보장된다.
const PUMP_COOLDOWN_MS = 60_000;

function RealActuatorBridge({ room, state }: { room: string; state: RoomState }) {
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
      // 가상 시뮬레이터와 똑같은 판정 함수를 재사용하되, 센서 항목만 실제 값으로 덮어쓴다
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
      setError("보드·데이터베이스와 통신하지 못했어요. 인터넷 확인 후 다시 시도해 보세요.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [deviceId]);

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
    kind === "led" ? "발동! → LED ON" : kind === "fan" ? "발동! → 팬 ON" : "발동! → 급수 1회";

  return (
    <section className="mt-8 rounded-3xl bg-bg-card border border-brd p-6 sm:p-8">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Lightbulb className="w-5 h-5 text-g1" /> 실물 연동 — 내 규칙이 진짜 기계를 움직여요
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-5">
        행동이 <b className="text-g1">‘조명(LED)을 켠다’·‘환기팬을 켠다’·‘물을 준다’</b>인
        규칙을 <b>내 보드의 실제 최신 센서값</b>으로 평가해서, 발동하면 내 자리 보드(
        <span className="font-mono text-xs">{deviceId}</span>)의{" "}
        <b>실물 LED·환기팬·워터펌프가 진짜로 움직여요</b>. 연동을 켜면 10초마다 자동으로
        다시 평가해요.
      </p>

      {actRules.length === 0 ? (
        <p className="text-sm text-txt3 text-center py-6 border border-dashed border-brd rounded-2xl">
          아직 실물로 움직일 규칙이 없어요. 위 규칙 만들기에서 행동을{" "}
          <b className="text-txt2">‘조명(LED)을 켠다’·‘환기팬을 켠다’·‘물을 준다’</b> 중
          하나로 골라 규칙을 만들면 여기서 실물로 시험할 수 있어요.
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
              {linked ? "실물 연동 끄기" : "실물 연동 켜기 (10초마다 자동)"}
            </button>
            <button
              onClick={evaluate}
              disabled={busy}
              className="text-sm font-extrabold rounded-xl px-5 py-2.5 bg-g3 text-g1 transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? "평가 중…" : "지금 바로 평가하기"}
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
                  {result.ledOn ? "실물 LED 켜짐" : "실물 LED 꺼짐"}
                </span>
              )}
              {result.fanOn !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1.5 rounded-full ${
                    result.fanOn ? "bg-[#E9F2FC] text-[#2B6CB0]" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  <Fan className="w-3.5 h-3.5 shrink-0" />
                  {result.fanOn ? "환기팬 켜짐" : "환기팬 꺼짐"}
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
                    ? "급수 1회 (4초) 보냄"
                    : result.pump === "cooldown"
                      ? `급수 대기 — 물넘침 방지 ${result.cooldownLeft}초 남음`
                      : "펌프 대기 (조건 미충족)"}
                </span>
              )}
              <span className="text-xs font-bold text-txt3">{fmtTime(result.at)} 평가</span>
            </div>
          )}

          {result?.reading ? (
            <p className="text-xs font-bold text-txt2 mb-3">
              실제 최신 센서값 —{" "}
              <span className="text-orange">온도 {result.reading.temp ?? "—"}°C</span> ·{" "}
              <span className="text-blue">습도 {result.reading.hum ?? "—"}%</span> ·{" "}
              <span className="text-g1">토양수분 {result.reading.soil ?? "—"}%</span>{" "}
              <span className="text-txt3">({fmtTime(result.reading.created_at)} 수신)</span>
            </p>
          ) : result ? (
            <p className="text-xs font-bold text-[#B45309] mb-3">
              내 보드의 측정값이 아직 없어요 — 보드 전원과 WiFi를 확인해 보세요. (센서 조건은
              시뮬레이터 값으로 평가했어요)
            </p>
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
                    {fired ? firedLabel(actuatorKind(r.action)) : "대기"}
                  </span>
                  <p className="text-sm text-txt2 flex-1 min-w-0 leading-snug">
                    만약 <b className={fired ? "text-g1" : "text-txt"}>{r.condition}</b> →{" "}
                    <b className={fired ? "text-g1" : "text-txt2"}>{r.action}</b>
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}

      {error && <p className="text-xs font-bold text-red mt-3">{error}</p>}

      <p className="text-xs text-txt3 leading-relaxed mt-4">
        연동 중에는 STEP 3 수동 스위치보다 <b>규칙이 우선</b>해요 — 규칙의 발동 상태가
        바뀌면 그 상태로 LED·팬을 맞춰요.{" "}
        보드는 약 2초마다 값을 확인하니, 발동 후 잠깐 기다리면 실물이 반응해요. <b>물 주기</b>는
        물넘침 방지를 위해 <b>한 번에 4초씩, 최소 60초 간격</b>으로만 실물 급수를 해요.
        (&lsquo;물 주기를 줄인다&rsquo;는 급수를 줄이는 행동이라 실물 연동 대상이 아니에요.)
        알림·차광 커튼·기록 같은 나머지 행동은 가상으로만 움직여요.
      </p>
    </section>
  );
}

// ━━━ 실제 앱 미리보기(다리): 실습 구조가 실제 서비스의 뼈대임을 연결 ━━━
function RealAppBridge() {
  return (
    <section className="mt-8 rounded-3xl bg-[#FAFAF7] border border-brd p-6 sm:p-8">
      <h2 className="text-xl font-extrabold mb-1.5 flex items-center gap-2">
        <Sprout className="w-5 h-5 text-g1" /> 진짜 닥터그린 앱은?
      </h2>
      <p className="text-sm text-txt2 leading-relaxed">
        네가 연결한 4가지(<b className="text-txt">날씨·AI·센서·카메라</b>)가 실제 앱에서도 똑같이
        작동해요. 실제 앱은 <b className="text-g1">진짜 기상청 API</b>·
        <b className="text-g1">진짜 AI 모델(HuggingFace)</b>·
        <b className="text-g1">진짜 ESP32 센서</b>를 써요. 여기서 배운 구조가 실제 서비스의
        뼈대예요.
      </p>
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
                {m.label}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function AppPreviewPage() {
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const done = completedCount(state);

  const weather = state.weather_cache[state.weather_cache.length - 1];
  const diag = state.diagnoses[state.diagnoses.length - 1];
  const sensor = state.sensor_readings[state.sensor_readings.length - 1];
  const camOn = state.stations.camera.active;
  const chart = state.sensor_readings.slice(-30).map((r) => ({
    time: fmtTime(r.created_at),
    온도: r.temp,
    습도: r.hum,
    토양수분: r.soil, // 예전 저장분(soil 없음)은 undefined → 그래프에서 자연히 빠짐
  }));

  return (
    <LabShell backHref="/control" right={<RoomBadge room={room} />}>
      <div className="grid lg:grid-cols-[1fr_minmax(0,420px)] gap-10 items-start">
        {/* 왼쪽: 성취 + 안내 */}
        <div>
          {done === 4 ? (
            <div className="rounded-3xl bg-g1 text-white p-7 mb-6" style={{ animation: "fadeIn 0.4s" }}>
              <PartyPopper className="w-9 h-9 mb-2" />
              <h1 className="text-2xl font-extrabold mb-1">내 스마트팜 앱 완성!</h1>
              <p className="text-sm text-g4">4개 기능을 모두 직접 연결했어요.</p>
            </div>
          ) : (
            <div className="rounded-3xl bg-bg-card border border-brd p-7 mb-6">
              <h1 className="text-2xl font-extrabold mb-1.5">내 스마트팜 앱</h1>
              <p className="text-sm text-txt2 leading-relaxed">
                연결한 기능만 살아나요. 지금 <b className="text-g1">{done}/4</b> 완성! 남은
                단계를 연결해 앱을 완성해 보세요.
              </p>
            </div>
          )}

          <div className="mb-6">
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <span className="text-g1">완성도</span>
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
                  className="flex items-center justify-between bg-bg-card border border-brd rounded-2xl px-4 py-3 hover:border-g3 transition"
                >
                  <span className="text-sm font-bold">{s.label}</span>
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                      on ? "bg-g3 text-g1" : "bg-[#F2F2EE] text-txt3"
                    }`}
                  >
                    {on ? "연결됨" : "미연결"}
                  </span>
                </Link>
              );
            })}
          </div>

          <p className="text-xs text-txt3 mt-6 leading-relaxed">
            오른쪽 화면이 실제 <b>모바일 앱</b>에서 보이는 모습이에요. 실습은 넓은 PC
            화면에서, 결과물은 앱 크기로 확인해요.
          </p>
        </div>

        {/* 오른쪽: 폰 사이즈 결과물 */}
        <div className="app-mock mx-auto lg:mx-0">
          <div className="flex items-center justify-center gap-1 bg-[#1f2933] text-white text-center text-[11px] py-1.5 font-bold">
            <Sprout className="w-3.5 h-3.5" /> 닥터 그린
          </div>
          <div className="p-3 space-y-3 max-h-[640px] overflow-y-auto thin-scroll">
            {/* 홈 · 날씨 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">홈 · 오늘 날씨</p>
              {weather ? (
                <div className="flex items-center gap-3 bg-bg-card border border-brd rounded-2xl p-4">
                  {skyIcon(weather.sky, "w-8 h-8 text-g1 shrink-0")}
                  <div>
                    <p className="text-base font-extrabold">
                      {weather.region} {weather.temp}°C
                    </p>
                    <p className="text-[12px] text-txt3">{weather.sky}</p>
                  </div>
                </div>
              ) : (
                <Locked step="STEP 1" href="/control/weather" label="날씨" />
              )}
            </div>

            {/* AI 진단 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">AI 진단</p>
              {diag ? (
                <div className="bg-bg-card border border-brd rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className="text-[12px] font-extrabold px-2 py-0.5 rounded-full text-white"
                      style={{ background: LABEL_COLOR[diag.label] ?? "#999" }}
                    >
                      {diag.label}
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
                    {diag.crop} · 최근 진단 {state.diagnoses.length}건
                  </p>
                </div>
              ) : (
                <Locked step="STEP 2" href="/control/yolo" label="AI 진단" />
              )}
            </div>

            {/* 실시간 분석 */}
            <div>
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">실시간 분석</p>
              {sensor && chart.length > 0 ? (
                <div className="bg-bg-card border border-brd rounded-2xl p-3">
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
              <p className="text-[11px] font-bold text-txt3 mb-1.5 px-1">실시간 카메라</p>
              {camOn ? (
                <div className="rounded-2xl overflow-hidden border border-brd bg-[#10241c] aspect-video relative flex items-center justify-center">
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

      {/* 검증: 만든 규칙이 가상 상황에 반응하는지 시뮬레이션 */}
      <RuleSimulator room={room} state={state} />

      {/* 실물 모드일 때만: 규칙을 진짜 보드의 액추에이터에 적용하는 데모 (가상 모드 동작은 그대로) */}
      {eduConfigured() && <RealActuatorBridge room={room} state={state} />}

      {/* 다리: 실습 구조가 실제 서비스의 뼈대임을 연결 */}
      <RealAppBridge />
    </LabShell>
  );
}
