"use client";

// ━━━ 내 스마트팜 앱 미리보기 (PC 화면 + 폰 사이즈 결과물) ━━━
//   실습은 PC 와이드로 하지만, 결과물(완성 앱)은 실제 모바일 앱 크기로 보여준다.
import { memo, useEffect, useMemo, useRef, useState } from "react";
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
import { CodeView, useRequireRoom, useAutoGrowTextarea } from "../shared";
import { StationShell } from "../stationShell";
import { REGION_EN, SKY_EN, SkyIcon, AI_LABEL_EN } from "../displayMaps";
import { parseRuleCell, isDeadRulePair } from "./parseRuleCell";
import { FARM_VARS, checkVarName } from "./farmVars";
import { checkHysteresis } from "./checkHysteresis";
import {
  CONDITIONS,
  ACTIONS,
  condLabel,
  actionLabel,
  ruleToPython,
  ruleCondText,
  SKY_OPTIONS,
  Sit,
  evalRule,
  initSit,
} from "./ruleDefs";
import { RealActuatorBridge } from "./RealActuatorBridge";
import { Lang, pick, useLang, josa, fmtTime } from "@/lib/lang";
import { eduConfigured } from "@/lib/eduSupabase";
import {
  Sun,
  CloudRain,
  Thermometer,
  Lock,
  Settings,
  X,
  Target,
  PartyPopper,
  Lightbulb,
  CheckCircle2,
  Sprout,
  Droplet,
  Droplets,
  Bug,
  Leaf,
  Play,
} from "lucide-react";

// 흰 글자 배지 배경으로 쓰이므로 4.5:1 이상 대비를 내는 진한 톤 (axe color-contrast)
const LABEL_COLOR: Record<string, string> = {
  "건강한 잎": "#2D7A5F",
  "병해 의심": "#C0392B",
  "해충 흔적": "#B45309",
  판단보류: "#5F6B76", // 신뢰도 75% 미만 — 단정하지 않고 보류
};

const CROP_EN: Record<string, string> = { 딸기: "Strawberry" };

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
    <StationShell room={room} state={state}>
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
                  <SkyIcon sky={weather.sky} className="w-8 h-8 text-g1 shrink-0" />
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
    </StationShell>
  );
}
