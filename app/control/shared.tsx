"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 실습실 공용 컴포넌트 (PC/데스크탑 레이아웃)
//   ▸ LabShell    — 상단 바 + 넓은 중앙 컨테이너
//   ▸ LabColumns  — 2단(왼쪽 조작 / 오른쪽 실습용 Supabase 고정)
//   ▸ ConceptCard / StatusPill / StepTitle / FlowDiagram
//   ▸ SupabasePanel — 실습용 Supabase 테이블(행 INSERT 연출) ★핵심
//   ▸ CodeView    — 타이핑 없이 자동으로 값이 채워지는 읽기용 코드
//   ▸ Term        — 어려운 용어에 붙이는 클릭형 설명 말풍선
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState } from "react";
import { Sprout, X, Check, Database, ClipboardCheck, FlaskConical, Languages } from "lucide-react";
import {
  depthSummary,
  getLockedRoom,
  NO_ROOM,
  RoomState,
  safeGet,
  safeSet,
  SimRow,
  Station,
  StationState,
} from "@/lib/sim";
import { turnOffTestMode, unlockTestMode, useTestMode } from "@/lib/testMode";
import { Lang, pick, setLang, useLang } from "@/lib/lang";

const cell = (row: SimRow, key: string): unknown =>
  (row as unknown as Record<string, unknown>)[key];

// ━━━ 언어 토글 — 누르면 바뀔 언어를 보여준다(현재 ko면 "English", en이면 "한국어") ━━━
//   ▸ lib/lang 의 useLang() 이 하이드레이션 게이트를 내장하고 있어 여기서는 그냥 쓰면 된다.
export function LangToggle({
  className = "",
  compact = false,
}: {
  className?: string;
  /** 좁은 헤더용 — lg 미만에서 글자를 숨기고 아이콘만 남긴다 (aria-label 은 항상 유지) */
  compact?: boolean;
}) {
  const lang = useLang();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "ko" : "en")}
      aria-label={lang === "en" ? "한국어로 전환" : "Switch to English"}
      className={`inline-flex items-center gap-1 text-xs font-bold text-txt2 bg-white border border-brd rounded-full px-3 py-1.5 hover:border-g3 whitespace-nowrap shrink-0 ${className}`}
    >
      <Languages className="w-3.5 h-3.5 shrink-0" />
      <span className={compact ? "hidden lg:inline" : undefined}>
        {lang === "en" ? "한국어" : "English"}
      </span>
    </button>
  );
}

// ━━━ 상단 바 + 넓은 컨테이너 ━━━
export function LabShell({
  backHref,
  backLabel,
  right,
  progress,
  children,
}: {
  backHref?: string;
  backLabel?: string;
  right?: React.ReactNode;
  /** 방 번호 + 4개 스테이션 진행 배지 (교사가 뒤에서도 보이게, 헤더 바로 아래 고정) */
  progress?: React.ReactNode;
  children: React.ReactNode;
}) {
  const lang = useLang();
  return (
    <div className="lab-page">
      {/* 헤더와 진행 배지를 한 sticky 래퍼로 묶는다 — 좁은 화면에서 헤더가 두 줄로
          접혀 높이가 변해도(top-16 고정 오프셋 불가) 진행 배지가 정확히 아래 붙는다 */}
      <div className="sticky top-0 z-20">
        <header className="border-b border-brd bg-white/85 backdrop-blur-md">
          {/* < sm: 한 줄(뒤로·로고) + 배지 줄로 접어 가로 넘침을 없앤다. sm 이상은 기존 한 줄 그대로 */}
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 h-16 max-sm:h-auto max-sm:py-2 flex flex-wrap sm:flex-nowrap items-center gap-4 max-sm:gap-x-2.5 max-sm:gap-y-1.5">
            {backHref ? (
              <Link
                href={backHref}
                className="flex items-center gap-1.5 text-sm font-bold text-txt2 hover:text-g1 shrink-0"
              >
                ‹ {backLabel ?? pick(lang, "뒤로", "Back")}
              </Link>
            ) : (
              <span className="w-4" />
            )}
            <Link href="/control" className="flex items-center gap-2 font-extrabold text-g1">
              <Sprout className="w-5 h-5 shrink-0" />
              <span className="text-[15px] hidden sm:inline">
                {pick(lang, "스마트팜 실습실", "Smart Farm Lab")}
              </span>
            </Link>
            <div className="ml-auto flex items-center gap-2.5 max-sm:order-4 max-sm:ml-0 max-sm:basis-full max-sm:flex-wrap max-sm:justify-end max-sm:gap-1.5">
              {right}
            </div>
            {/* 오른쪽 로고(서울로봇인공지능과학관) 바로 옆 — 좁은 화면에서도 Image와 같은 order로 묶여 이동.
                compact: 헤더에 배지·버튼이 많아 sm~lg 구간(예: 768px)에서 한 줄이 넘치므로 아이콘만 */}
            <LangToggle compact className="max-sm:order-3" />
            <Image
              src="/seoulraim_logo.png"
              alt="서울로봇인공지능과학관"
              width={903}
              height={526}
              className="shrink-0 ml-2 h-6 w-auto max-sm:order-3 max-sm:ml-auto max-sm:h-5"
            />
          </div>
        </header>
        {/* 이름 있는 section = 랜드마크 — 헤더와 main 사이의 이 줄이 어느 랜드마크에도
            속하지 않으면 보조기술 사용자가 건너뛸 수 없다 (axe "region") */}
        {progress && (
          <section
            aria-label={pick(lang, "실습 진행 상황", "Activity progress")}
            className="border-b border-brd bg-g5/95 backdrop-blur-md"
          >
            <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5">{progress}</div>
          </section>
        )}
      </div>
      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-8">{children}</main>
    </div>
  );
}

// ━━━ 2단 레이아웃 (오른쪽은 스크롤해도 따라옴) ━━━
export function LabColumns({
  left,
  right,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
}) {
  return (
    <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
      <div className="space-y-5 min-w-0">{left}</div>
      <aside className="lg:sticky lg:top-[88px] space-y-4 min-w-0">{right}</aside>
    </div>
  );
}

// ━━━ 상태 뱃지 ━━━
export function StatusPill({ active }: { active: boolean }) {
  const lang = useLang();
  return (
    <span
      className={`text-xs font-bold px-3 py-1 rounded-full ${
        active ? "bg-g3 text-g1" : "bg-[#F2F2EE] text-txt3"
      }`}
    >
      {active ? pick(lang, "● 연결됨", "● Connected") : pick(lang, "○ 미연결", "○ Not connected")}
    </span>
  );
}

// ━━━ 방 배지 — 교사가 배정한 방을 고정 표시 (학생용 변경 버튼 없음) ━━━
export function RoomBadge({ room }: { room: string }) {
  const lang = useLang();
  if (!room) return null;
  return (
    <span className="text-sm font-extrabold text-white bg-g1 px-3.5 py-1.5 rounded-full whitespace-nowrap">
      {pick(lang, `${room}번 방`, `Room ${room}`)}
      {/* 좁은 화면(< md)에서는 보드 번호를 숨겨 헤더가 가로로 넘치지 않게 한다 */}
      <span className="hidden md:inline">
        {pick(lang, ` · 보드 esp32-${room.padStart(2, "0")}`, ` · Board esp32-${room.padStart(2, "0")}`)}
      </span>
    </span>
  );
}

// ━━━ 방 배정 가드 — 아직 방이 잠기지 않은 채 STEP 화면에 오면 진입 화면(/control)으로 ━━━
export function useRequireRoom() {
  const router = useRouter();
  useEffect(() => {
    if (getLockedRoom() === NO_ROOM) router.replace("/control");
  }, [router]);
}

// ━━━ 세부 단계 위저드 — 한 화면에 한 단계씩 크고 직관적으로 ━━━
//   ▸ STEP 페이지가 세부 단계(①②③…)를 한 화면에 다 쌓지 않고, 한 번에 하나씩
//     크게 보여준다. 이전/다음 버튼(하단)과 상단 단계 표시줄로 이동한다.
//   ▸ 현재 위치·완료 목록은 방+스텝별 localStorage(safeGet/safeSet)에 저장 —
//     새로고침해도 하던 자리에서 이어진다.
//   ▸ 완료한 단계는 표시줄 칩을 눌러 언제든 다시 볼 수 있다.
//   ▸ 단계가 ready=false 를 선언하면 다음 버튼이 잠긴다 (예: 견본을 다 모으기 전).
//   ▸ 접근성: 이동 시 새 단계 제목으로 포커스 이동, 현재 칩에 aria-current="step".

export interface WizardSubStep {
  key: string;
  /** 단계 표시줄 칩에 들어갈 짧은 라벨 */
  label: string;
  /** 화면 상단 큰 제목 */
  title: string;
  /** 제목 아래 한 줄 설명 */
  sub?: string;
  /** false 면 다음 버튼 잠금 (기본 true) */
  ready?: boolean;
  /** 다음 버튼이 잠겨 있을 때 옆에 보여줄 안내 한 줄 */
  readyHint?: string;
  /** 건너뛰어도 되는 단계 표시 */
  optional?: boolean;
  content: React.ReactNode;
}

// ━━━ 테스트 모드 스위치 (단계 표시줄 오른쪽 끝) ━━━
//   ▸ 켜면 앞 단계를 끝내지 않아도 다음 버튼·단계 칩이 열린다. 리허설·화면 점검용.
//   ▸ 켤 때만 비밀번호를 묻고, 검사는 서버(/api/test-mode)가 한다.
//   ▸ 이 PC 전체에 적용되고 방을 바꿔도 유지된다 — 끄는 것은 같은 버튼을 다시 누르기.
function TestModeToggle() {
  const lang = useLang();
  const on = useTestMode();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const click = async () => {
    setMsg(null);
    if (on) {
      await turnOffTestMode();
      return;
    }
    const pin = window.prompt(
      pick(lang, "테스트 모드 비밀번호를 넣어 주세요 (선생님용)", "Enter the test-mode password (for teachers)")
    );
    if (pin == null || pin === "") return;
    setBusy(true);
    setMsg(await unlockTestMode(pin.trim()));
    setBusy(false);
  };

  return (
    <div className="ml-auto shrink-0 text-right">
      <button
        type="button"
        onClick={click}
        disabled={busy}
        aria-pressed={on}
        className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-xs font-bold transition disabled:opacity-40 ${
          on
            ? "bg-g1 border-g1 text-white"
            : "bg-white border-brd text-txt3 hover:border-g3"
        }`}
      >
        <FlaskConical className="w-3.5 h-3.5 shrink-0" />
        {on ? pick(lang, "테스트 모드 켜짐 · 끄기", "Test mode on · turn off") : pick(lang, "테스트 모드", "Test mode")}
      </button>
      {on && (
        <p className="mt-1 text-[11px] font-bold text-g1">
          {pick(lang, "단계 잠금이 풀려 있어요", "Step locks are open")}
        </p>
      )}
      {msg && <p className="mt-1 text-[11px] font-bold text-[#C0392B]">{msg}</p>}
    </div>
  );
}

export function StepWizard({
  storageKey,
  steps,
}: {
  /** 방+스텝별 저장 키 — lib/sim 의 wizardKey(station, room) 사용 */
  storageKey: string;
  steps: WizardSubStep[];
}) {
  const lang = useLang();
  const [nav, setNav] = useState<{ i: number; done: ReadonlySet<string> }>({
    i: 0,
    done: new Set(),
  });
  // 복원 전 초기값(객체 동일성으로 식별)은 절대 저장하지 않는다.
  //   ▸ 마운트 시 복원 effect(setNav 예약)와 저장 effect(아직 초기 nav)가 같은 패스에
  //     돌기 때문에, 이 가드가 없으면 초기 빈 값이 저장분을 덮어쓴다. 특히 개발 모드
  //     StrictMode 는 마운트 effect 를 두 번 돌려 두 번째 복원이 방금 덮어쓴 빈 값을
  //     읽게 되어(메모리 폴백 우선) 완료 목록이 통째로 사라진다.
  const initialNav = useRef(nav);
  const restored = useRef(false);
  const navigated = useRef(false); // 첫 마운트에 포커스를 훔치지 않기 위한 플래그
  const headingRef = useRef<HTMLHeadingElement>(null);
  const headingId = useId();

  // 저장된 위치·완료 목록 복원 — SSR 에는 저장소가 없어 마운트 후 1회만 가능
  useEffect(() => {
    let i = 0;
    let done = new Set<string>();
    try {
      const raw = safeGet(storageKey);
      if (raw) {
        const p = JSON.parse(raw) as { i?: number; done?: string[] };
        if (typeof p.i === "number") {
          i = Math.min(Math.max(0, Math.floor(p.i)), steps.length - 1);
        }
        if (Array.isArray(p.done)) {
          done = new Set(p.done.filter((k) => steps.some((s) => s.key === k)));
        }
      }
    } catch {
      /* 손상된 저장분은 무시하고 처음부터 */
    }
    restored.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR엔 저장소가 없어 마운트 후에만 복원 가능한 표준 게이트 (하이드레이션 불일치 방지)
    setNav({ i, done });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- steps 는 렌더마다 새 배열이지만 키 구성은 고정 — storageKey(방+스텝) 기준으로만 복원한다
  }, [storageKey]);

  // 위치·완료 목록 저장 (복원 전에는 초기값으로 덮어쓰지 않는다)
  useEffect(() => {
    if (!restored.current) return;
    if (nav === initialNav.current) return; // 복원 전 초기값 — 저장 금지 (위 주석 참고)
    safeSet(storageKey, JSON.stringify({ i: nav.i, done: [...nav.done] }));
  }, [nav, storageKey]);

  // 사용자가 이동했을 때만 새 단계 제목으로 포커스 이동
  useEffect(() => {
    if (navigated.current) headingRef.current?.focus();
  }, [nav.i]);

  const cur = steps[Math.min(nav.i, steps.length - 1)];
  // 테스트 모드가 켜져 있으면 단계 잠금을 전부 무시한다 (교사·검수자용, lib/testMode)
  const testMode = useTestMode();
  const ready = testMode || cur.ready !== false;
  const isLast = nav.i >= steps.length - 1;

  const go = (to: number, markDone = false) => {
    navigated.current = true;
    setNav((n) => ({
      i: Math.min(Math.max(0, to), steps.length - 1),
      done: markDone ? new Set(n.done).add(steps[n.i].key) : n.done,
    }));
  };

  return (
    <div>
      {/* 단계 표시줄 — 완료(✓)·현재(aria-current)·예정 칩 */}
      <nav aria-label={pick(lang, "세부 단계", "Sub-steps")} className="mb-6 flex items-start gap-3">
        <ol className="flex flex-wrap gap-1.5 sm:gap-2 min-w-0">
          {steps.map((s, i) => {
            const isCur = i === nav.i;
            const isDone = nav.done.has(s.key);
            // 아직 안 끝낸 앞 단계로는 건너뛸 수 없다 (테스트 모드는 예외)
            const clickable = testMode || isDone || i <= nav.i;
            return (
              <li key={s.key}>
                <button
                  type="button"
                  disabled={!clickable}
                  aria-label={pick(lang, `${i + 1}단계 ${s.label}`, `Step ${i + 1} ${s.label}`)}
                  aria-current={isCur ? "step" : undefined}
                  onClick={() => {
                    if (!isCur) go(i);
                  }}
                  className={`flex items-center gap-1.5 rounded-full border-2 pl-1.5 pr-3 py-1.5 text-sm font-bold transition ${
                    isCur
                      ? "bg-g1 border-g1 text-white"
                      : isDone
                      ? "bg-g5 border-g3 text-g1 hover:border-g1"
                      : "bg-[#F2F2EE] border-brd text-txt3"
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                      isCur
                        ? "bg-white text-g1"
                        : isDone
                        ? "bg-g1 text-white"
                        : "bg-white text-txt3"
                    }`}
                  >
                    {isDone && !isCur ? (
                      <Check className="w-3.5 h-3.5" strokeWidth={3} />
                    ) : (
                      i + 1
                    )}
                  </span>
                  {/* 좁은 화면에서는 현재 단계만 라벨을 펼친다 (aria-label 로 이름은 유지) */}
                  <span className={`whitespace-nowrap ${isCur ? "" : "max-sm:hidden"}`}>
                    {s.label}
                    {s.optional ? (
                      <span className="font-normal opacity-80"> {pick(lang, "(선택)", "(optional)")}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <TestModeToggle />
      </nav>

      {/* 현재 단계 — 큰 제목 + 내용 (제목은 이동 시 포커스를 받는다) */}
      <section aria-labelledby={headingId}>
        <div className="mb-5">
          <p className="text-xs font-extrabold text-g1">
            {pick(lang, `단계 ${nav.i + 1} / ${steps.length}`, `Step ${nav.i + 1} / ${steps.length}`)}
          </p>
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl sm:text-3xl font-extrabold leading-tight outline-none mt-0.5"
          >
            {cur.title}
          </h2>
          {cur.sub && <p className="text-sm sm:text-base text-txt2 mt-1.5">{cur.sub}</p>}
        </div>
        <div key={cur.key}>{cur.content}</div>
      </section>

      {/* 하단 이동 버튼 — 크고 명확하게 */}
      <div className="mt-8 flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={() => go(nav.i - 1)}
          disabled={nav.i === 0}
          className="inline-flex items-center gap-1.5 text-base font-extrabold text-txt2 bg-white border-2 border-brd rounded-2xl px-6 py-3.5 hover:border-g3 disabled:opacity-40 active:scale-[0.98] transition"
        >
          {pick(lang, "‹ 이전", "‹ Back")}
        </button>
        {!isLast && (
          <div className="ml-auto flex items-center gap-3 min-w-0">
            {!ready && cur.readyHint && (
              <p className="text-xs sm:text-sm font-bold text-txt3 text-right">
                {cur.readyHint}
              </p>
            )}
            <button
              type="button"
              onClick={() => go(nav.i + 1, true)}
              disabled={!ready}
              className="inline-flex items-center gap-1.5 text-base font-extrabold text-white bg-g1 rounded-2xl px-8 py-3.5 disabled:opacity-40 active:scale-[0.98] transition shrink-0"
            >
              {pick(lang, "다음 ›", "Next ›")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ━━━ 교사 모니터링(ADR-001 옵션 A: 무서버 "진행 코드") ━━━
// 4개 스테이션 표시 순서 + 짧은 라벨(교사가 뒤에서도 한눈에 읽도록)
const PROGRESS_STATIONS: { key: Station; label: Record<Lang, string>; code: string }[] = [
  { key: "weather", label: { ko: "날씨", en: "Weather" }, code: "W" },
  { key: "yolo", label: { ko: "AI", en: "AI" }, code: "Y" },
  { key: "sensor", label: { ko: "센서", en: "Sensor" }, code: "S" },
  { key: "camera", label: { ko: "카메라", en: "Camera" }, code: "C" },
];

/** `R07-W1Y1S0C0` 형태의 짧은 진행 코드 (교사가 순회하며 받아 적거나 화면으로 확인) */
export function progressCode(room: string, stations: Record<Station, StationState>): string {
  const flags = PROGRESS_STATIONS.map(
    (s) => `${s.code}${stations[s.key].active ? "1" : "0"}`
  ).join("");
  return `R${room.padStart(2, "0")}-${flags}`;
}

// ━━━ 방 번호 + 4개 스테이션 완료 상태를 한 줄로 (뒤에서도 읽히게 큼직하고 대비가 강함) ━━━
export function ProgressBadge({
  room,
  stations,
}: {
  room: string;
  stations: Record<Station, StationState>;
}) {
  const lang = useLang();
  if (!room) return null; // 방이 아직 선택되지 않았으면 표시하지 않음
  return (
    <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap text-base sm:text-xl leading-none">
      <span className="font-extrabold text-g1 whitespace-nowrap">
        {pick(lang, "방", "Room")} {room.padStart(2, "0")}
      </span>
      <span className="text-txt3">·</span>
      <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
        {PROGRESS_STATIONS.map(({ key, label }) => {
          const on = stations[key].active;
          return (
            <span
              key={key}
              className={`font-extrabold whitespace-nowrap ${on ? "text-g1" : "text-txt3/80"}`}
            >
              {label[lang]}
              {on ? "✓" : "–"}
            </span>
          );
        })}
      </div>
    </div>
  );
}

// ━━━ 교사확인용 "깊이" 배지 (기존 g1 색/둥근 배지 스타일과 통일) ━━━
function DepthBadge({ label, value, on }: { label: string; value: string; on: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-base font-bold ${
        on ? "bg-g5 border-g3 text-g1" : "bg-[#F2F2EE] border-brd text-txt3"
      }`}
    >
      <span>{label}</span>
      <span className="font-extrabold">{value}</span>
    </span>
  );
}

// ━━━ "선생님 확인" 전체화면 오버레이 — 교사가 "다 같이 화면 들어보세요" 한 번으로 순회 없이 전체 현황 파악 ━━━
export function TeacherCheckButton({
  room,
  state,
}: {
  room: string;
  /** 방 전체 상태 — 스테이션 진행 + "깊이"(규칙/실험/성찰/카메라) 요약에 사용 */
  state: RoomState;
}) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const stations = state.stations;
  const depth = depthSummary(state);
  // 헤더가 backdrop-blur(= backdrop-filter)를 쓰기 때문에 fixed 오버레이를 헤더 안에 그대로
  // 두면 CSS containing block 규칙상 헤더 박스 안에 갇혀 버린다. document.body로 포탈해서
  // 진짜 전체화면으로 뜨게 한다. (SSR에는 document가 없어 마운트된 뒤에만 포탈한다.)
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR엔 document가 없어 마운트 후에만 포탈을 켜는 표준 게이트, 마운트 1회 setState가 설계 의도
  useEffect(() => setMounted(true), []);
  if (!room) return null;

  const overlay = (
    <div
      className="fixed inset-0 z-50 bg-white overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={pick(lang, "선생님 확인 화면", "Teacher check screen")}
    >
      <button
        onClick={() => setOpen(false)}
        className="fixed top-6 right-6 z-10 text-base font-extrabold text-txt2 bg-white border border-brd rounded-full px-5 py-2.5 hover:border-g3"
      >
        <span className="inline-flex items-center gap-1.5">
          <X className="w-4 h-4" />
          {pick(lang, "닫기", "Close")}
        </span>
      </button>
      <div className="min-h-full flex flex-col items-center justify-center gap-8 p-8 py-20">
        <p className="text-2xl font-extrabold text-txt3">{pick(lang, "선생님 확인 화면", "Teacher check screen")}</p>
        <p className="text-[clamp(64px,16vw,160px)] leading-none font-extrabold text-g1">
          {pick(lang, `${room.padStart(2, "0")}번`, `Room ${room.padStart(2, "0")}`)}
        </p>
        <div className="flex items-center gap-5 flex-wrap justify-center">
          {PROGRESS_STATIONS.map(({ key, label }) => {
            const on = stations[key].active;
            return (
              <div
                key={key}
                className={`flex flex-col items-center gap-1 rounded-3xl px-6 py-5 border-2 min-w-[110px] ${
                  on ? "bg-g5 border-g3 text-g1" : "bg-[#F2F2EE] border-brd text-txt3"
                }`}
              >
                {on ? (
                  <Check className="w-12 h-12" strokeWidth={2.5} />
                ) : (
                  <span className="text-5xl font-extrabold">–</span>
                )}
                <span className="text-lg font-bold">{label[lang]}</span>
              </div>
            );
          })}
        </div>
        {/* "깊이" 요약 — 스테이션 연결을 넘어 학생이 실제로 얼마나 파고들었는지 한 줄로 */}
        <div className="flex items-center gap-2.5 flex-wrap justify-center">
          <DepthBadge label={pick(lang, "자동화 규칙", "Automation rules")} value={pick(lang, `${depth.rules}개`, String(depth.rules))} on={depth.rules > 0} />
          <DepthBadge label={pick(lang, "데이터", "Data")} value={pick(lang, `${depth.sources}종`, String(depth.sources))} on={depth.sources > 0} />
          <DepthBadge label={pick(lang, "AI 실험", "AI experiments")} value={pick(lang, `${depth.experiments}회`, String(depth.experiments))} on={depth.experiments > 0} />
          <DepthBadge label={pick(lang, "카메라 요약", "Camera summary")} value={depth.camera ? "✓" : "–"} on={depth.camera} />
          <DepthBadge label={pick(lang, "퀴즈", "Quiz")} value={depth.quiz ?? "–"} on={depth.quiz != null} />
        </div>
        <p className="font-mono text-2xl sm:text-3xl font-extrabold text-txt2 bg-bg-main border border-brd rounded-2xl px-6 py-3">
          {progressCode(room, stations)}
        </p>
      </div>
    </div>
  );

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="text-sm font-bold text-g1 bg-white border-2 border-g1 px-3.5 py-1.5 rounded-full whitespace-nowrap"
      >
        <span className="inline-flex items-center gap-1.5">
          <ClipboardCheck className="w-4 h-4" />
          {pick(lang, "선생님 확인", "Teacher check")}
        </span>
      </button>
      {open && mounted && createPortal(overlay, document.body)}
    </>
  );
}

// ━━━ 스테이션 헤더(제목 + 상태) ━━━
export function StationTitle({
  step,
  emoji,
  title,
  sub,
  active,
}: {
  step: number;
  emoji: React.ReactNode;
  title: string;
  sub: string;
  active: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 mb-1">
      <div className="flex items-center gap-3">
        <span className="text-3xl">{emoji}</span>
        <div>
          <p className="text-xs font-extrabold text-g1">STEP {step}</p>
          <h1 className="text-2xl font-extrabold leading-tight">{title}</h1>
          <p className="text-sm text-txt2 mt-0.5">{sub}</p>
        </div>
      </div>
      <StatusPill active={active} />
    </div>
  );
}

// ━━━ "왜?" 개념 카드 ━━━
export function ConceptCard({
  emoji,
  title,
  headingLevel = 3,
  children,
}: {
  emoji: React.ReactNode;
  title: string;
  /**
   * 기본 h3 — 위저드가 그리는 h2 아래에 놓이는 STEP 화면 기준.
   * 위저드가 없어 h1 바로 다음에 오는 화면(퀴즈)은 2를 넘겨 제목 단계를 건너뛰지 않게 한다.
   */
  headingLevel?: 2 | 3;
  children: React.ReactNode;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="bg-g5 rounded-2xl p-5">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-lg">{emoji}</span>
        <Heading className="text-sm font-extrabold text-g1">{title}</Heading>
      </div>
      <p className="text-sm text-txt2 leading-relaxed">{children}</p>
    </div>
  );
}

// ━━━ 섹션 소제목 ━━━
export function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <span className="w-6 h-6 rounded-full bg-g1 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
        {n}
      </span>
      <h2 className="text-base font-extrabold">{children}</h2>
    </div>
  );
}

// ━━━ 전송 흐름 애니메이션: [출발] → 인터넷 → [Supabase] ━━━
export function FlowDiagram({ from, pingKey }: { from: React.ReactNode; pingKey: number }) {
  const lang = useLang();
  return (
    <div className="relative bg-bg-main rounded-2xl px-5 py-3.5 overflow-hidden">
      <div className="flex items-center justify-between gap-2 text-xs font-bold">
        <span className="text-txt2 whitespace-nowrap">{from}</span>
        <span className="text-txt3">{pick(lang, "·· 인터넷 ··", "·· internet ··")}</span>
        <span className="inline-flex items-center gap-1 text-g1 whitespace-nowrap">
          <Database className="w-3.5 h-3.5 shrink-0" />
          Supabase
        </span>
      </div>
      {pingKey > 0 && (
        <span
          key={pingKey}
          className="absolute top-1/2 w-2.5 h-2.5 rounded-full bg-g3"
          style={{ marginTop: -5, animation: "simFlow 0.9s ease-in-out" }}
        />
      )}
      <p className="mt-2 text-[11px] text-txt3 font-mono">
        {pick(lang, "POST /rest/v1 · 측정값을 데이터베이스로 전송", "POST /rest/v1 · sending the reading to the database")}
      </p>
    </div>
  );
}

// ━━━ 읽기용 코드 뷰 (타이핑 없음 — 슬롯 값이 자동으로 채워짐) ━━━
//   ▸ tone: "param" — 값(예: nx·ny 위치 파라미터)을 일반 슬롯(황색, 예: 인증키)과
//     다른 색으로 구분해 강조할 때만 지정한다. 생략하면 기존 황색 그대로(하위 호환).
type CodePart = string | { slot: string; value: string | null; tone?: "value" | "param" };

export function CodeView({ parts }: { parts: CodePart[] }) {
  return (
    <pre className="rounded-2xl bg-[#0f172a] text-[#e2e8f0] font-mono text-[12.5px] leading-relaxed p-4 overflow-x-auto whitespace-pre-wrap thin-scroll">
      {parts.map((p, i) => {
        if (typeof p === "string") return <span key={i}>{p}</span>;
        const isParam = p.tone === "param";
        if (p.value) {
          return (
            <span
              key={i}
              className={
                isParam
                  ? "inline-block bg-[#93c5fd] text-[#1e3a8a] font-bold rounded px-1.5 py-0.5 mx-0.5"
                  : "inline-block bg-[#fde68a] text-[#1e293b] font-bold rounded px-1.5 py-0.5 mx-0.5"
              }
              style={{ animation: "simPop 0.4s ease-out" }}
            >
              {p.value}
            </span>
          );
        }
        return (
          <span
            key={i}
            className={
              isParam
                ? "inline-block border border-dashed border-[#93c5fd] text-[#93c5fd] rounded px-2 py-0.5 mx-0.5"
                : "inline-block border border-dashed border-[#94A3B8] text-[#94A3B8] rounded px-2 py-0.5 mx-0.5"
            }
          >
            {p.slot}
          </span>
        );
      })}
    </pre>
  );
}

// ━━━ 실습용 Supabase 테이블 패널 ★수업의 핵심 시각화 ★ ━━━
export type Column = { key: string; label: string };

export function SupabasePanel({
  table,
  columns,
  rows,
  emptyHint,
  format,
  maxRows = 8,
}: {
  table: string;
  columns: Column[];
  rows: readonly SimRow[];
  emptyHint?: string;
  format?: (key: string, value: unknown) => string;
  maxRows?: number;
}) {
  const lang = useLang();
  // 호출부(각 화면)가 넘긴 emptyHint 는 다음 단계 몫이라 그대로 두고, 이 컴포넌트가
  // 스스로 그리는 기본값만 언어에 맞춘다.
  const shownEmptyHint =
    emptyHint ??
    pick(
      lang,
      "아직 데이터가 없어요. 왼쪽에서 버튼을 눌러 전송해 보세요.",
      "No data yet. Click a button on the left to send some."
    );
  const view = [...rows].reverse().slice(0, maxRows);
  const fmt = (k: string, v: unknown) =>
    format ? format(k, v) : v == null ? "—" : String(v);

  const latest = rows[rows.length - 1];
  // 최신 행에 값이 없는 컬럼(예: 구 저장분의 soil)은 INSERT 연출에서 컬럼 자체를 생략
  const insertCols = columns.filter(
    (c) => c.key !== "id" && c.key !== "created_at" && (!latest || cell(latest, c.key) != null)
  );
  const insertSql = latest
    ? `INSERT INTO ${table} (${insertCols.map((c) => c.key).join(", ")})\n  VALUES (${insertCols
        .map((c) => {
          const v = cell(latest, c.key);
          return typeof v === "number" ? String(v) : `'${fmt(c.key, v)}'`;
        })
        .join(", ")});`
    : null;

  return (
    <div className="rounded-2xl overflow-hidden bg-bg-card shadow-sm">
      <div className="flex items-center gap-2 px-4 py-3 bg-[#1f2933]">
        <Database className="w-4 h-4 text-white shrink-0" />
        <span className="text-[13px] font-bold text-white whitespace-nowrap">
          {pick(lang, "실습용 Supabase", "Practice Supabase")}
        </span>
        <span className="text-xs font-mono text-[#9aa5b1] truncate">public.{table}</span>
        <span className="ml-auto flex items-center gap-1 text-[11px] font-bold text-g3">
          <span className="w-1.5 h-1.5 rounded-full bg-g3 inline-block" /> live
        </span>
      </div>

      {insertSql && (
        <pre
          key={String(latest?.id)}
          className="px-4 py-3 bg-[#0f172a] text-[#7ee2b8] font-mono text-[11.5px] leading-snug overflow-x-auto whitespace-pre thin-scroll"
          style={{ animation: "fadeIn 0.3s ease-out" }}
        >
          {insertSql}
        </pre>
      )}

      {rows.length === 0 ? (
        <p className="px-4 py-10 text-sm text-txt3 text-center">{shownEmptyHint}</p>
      ) : (
        <div className="overflow-x-auto thin-scroll">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-txt3 bg-[#F7F7F4]">
                {columns.map((c) => (
                  <th key={c.key} className="text-left font-semibold px-3 py-2 whitespace-nowrap">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.map((r, idx) => (
                <tr
                  key={String(r.id)}
                  className="border-t border-brd"
                  style={idx === 0 ? { animation: "simPop 0.5s ease-out" } : undefined}
                >
                  {columns.map((c) => (
                    <td key={c.key} className="px-3 py-2 font-mono text-txt2 whitespace-nowrap">
                      {c.key === "id" && idx === 0 ? (
                        <span className="text-g1 font-bold">{fmt(c.key, cell(r, c.key))}</span>
                      ) : (
                        fmt(c.key, cell(r, c.key))
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="px-4 py-2 text-[11px] text-txt3 border-t border-brd bg-[#FAFAF7]">
        {pick(lang, `rows: ${rows.length} · 실시간 반영됨`, `rows: ${rows.length} · live`)}
        {rows.length > maxRows
          ? pick(lang, ` · 최근 ${maxRows}행만 표시`, ` · showing the latest ${maxRows} rows`)
          : ""}
      </div>
    </div>
  );
}

// ━━━ 다음 단계로 이동하는 성공 배너 ━━━
export function DoneBanner({
  children,
  href,
  cta,
}: {
  children: React.ReactNode;
  href: string;
  cta: React.ReactNode;
}) {
  return (
    <div
      className="rounded-2xl bg-g1 text-white p-5 flex flex-wrap items-center gap-x-4 gap-y-3"
      style={{ animation: "fadeIn 0.4s" }}
    >
      <p className="text-sm font-bold leading-relaxed flex-1 min-w-[200px]">✓ {children}</p>
      <Link
        href={href}
        className="inline-block bg-white text-g1 font-extrabold text-sm px-4 py-2.5 rounded-xl active:scale-[0.98] transition shrink-0"
      >
        {cta}
      </Link>
    </div>
  );
}

// ━━━ 한국어 조사 자동 선택 ━━━
//   앞말이 변수일 때("STEP 2"/"STEP 3", "날씨"/"AI 진단") 조사를 글자로 박아두면
//   둘 중 하나는 반드시 틀린다. 앞말의 받침 유무를 보고 조사를 고른다.
//   ▸ 한글은 유니코드 종성으로, 숫자는 한국어 읽기(1 일, 2 이 …)로 판정한다.
//   ▸ 그 밖의 글자는 받침 없음으로 본다 — 이 앱이 넘기는 값은 위 두 가지뿐이다.
const DIGIT_HAS_FINAL: Record<string, boolean> = {
  "0": true, // 영
  "1": true, // 일
  "2": false, // 이
  "3": true, // 삼
  "4": false, // 사
  "5": false, // 오
  "6": true, // 육
  "7": true, // 칠
  "8": true, // 팔
  "9": false, // 구
};

function hasFinalConsonant(word: string): boolean {
  const last = word.trim().slice(-1);
  if (!last) return false;
  if (last in DIGIT_HAS_FINAL) return DIGIT_HAS_FINAL[last];
  const code = last.charCodeAt(0);
  // 한글 음절(가~힣): (코드 − 가) % 28 이 0이면 받침 없음
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  return false;
}

/**
 * 앞말에 맞는 조사 하나를 고른다. 예: josa("STEP 2", "을/를") → "를"
 * 짝은 "받침 있을 때/없을 때" 순서로만 받는다(와/과는 순서가 뒤집혀 있어 넣지 않는다).
 */
export function josa(word: string, pair: "을/를" | "이/가" | "은/는"): string {
  const [withFinal, withoutFinal] = pair.split("/");
  return hasFinalConsonant(word) ? withFinal : withoutFinal;
}

// lang 은 선택 인자다(기본 ko) — 기존 호출부(각 화면, 다음 단계에서 번역)를 깨지 않으면서
// 화면이 준비되면 자기 lang 을 넘겨 로케일만 맞출 수 있게 한다.
export function fmtTime(v: unknown, lang: Lang = "ko"): string {
  if (typeof v !== "string") return "—";
  const d = new Date(v);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(lang === "en" ? "en-US" : "ko-KR", { hour12: false });
}

// ━━━ 용어 설명 말풍선 (클릭 토글이 기본, hover는 보조) ━━━
export function Term({ word, desc }: { word: string; desc: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const tipId = useId();

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  return (
    <span ref={ref} className="relative inline-block group">
      {/* title 속성은 쓰지 않는다 — 아래 말풍선과 네이티브 툴팁이 겹쳐 뜨고,
          보조기술에서 버튼 이름이 낱말 대신 설명문으로 읽힐 수 있다.
          설명은 aria-describedby 로 말풍선에 연결한다. */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-describedby={tipId}
        className="underline decoration-dotted underline-offset-2 cursor-help font-bold text-g1"
      >
        {word}
      </button>
      <span
        id={tipId}
        role="tooltip"
        className={`absolute z-30 bottom-full left-1/2 -translate-x-1/2 mb-2 w-56 max-w-[calc(100vw-24px)] rounded-xl bg-g1 text-white text-xs leading-relaxed px-3 py-2.5 shadow-lg ${
          // 닫힘 상태는 display:none — opacity-0으로 남겨두면 화면 밖으로 뻗은
          // 말풍선 폭만큼 좁은 화면에서 가로 스크롤이 생긴다
          open ? "block" : "hidden group-hover:block"
        }`}
      >
        {desc}
        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-g1" />
      </span>
    </span>
  );
}
