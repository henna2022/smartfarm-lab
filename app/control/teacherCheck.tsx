"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { Check, Circle, ClipboardCheck, X } from "lucide-react";
import { RoomState, Station, StationState, TEACHER_ROOM } from "@/lib/sim";
import { Lang, pick, useLang } from "@/lib/lang";
import { TestModeBanner } from "./shared";
import { useWizardPos } from "./stepWizard";

// ━━━ 교사 모니터링(ADR-001 옵션 A: 무서버 "진행 코드") ━━━
// 4개 스테이션 표시 순서 + 짧은 라벨(교사가 뒤에서도 한눈에 읽도록)
const PROGRESS_STATIONS: { key: Station; label: Record<Lang, string>; code: string }[] = [
  { key: "weather", label: { ko: "날씨", en: "Weather" }, code: "W" },
  { key: "transfer", label: { ko: "AI", en: "AI" }, code: "Y" }, // 배포된 교사용 진행 코드와 호환
  { key: "sensor", label: { ko: "센서", en: "Sensor" }, code: "S" },
  { key: "auto", label: { ko: "자동화", en: "Auto" }, code: "A" },
];

/** `R07-W1Y1S0A0` 형태의 짧은 진행 코드 (교사가 순회하며 받아 적거나 화면으로 확인) */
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
  const pos = useWizardPos();
  if (!room) return null; // 방이 아직 선택되지 않았으면 표시하지 않음
  return (
    <div className="flex items-center gap-4 flex-wrap text-xs leading-[1.4] lg:flex-nowrap lg:overflow-x-auto thin-scroll">
      <span className="font-semibold text-label-neutral whitespace-nowrap">
        {room === TEACHER_ROOM ? pick(lang, "교사용", "Teacher") : `${pick(lang, "방", "Room")} ${room.padStart(2, "0")}`}
      </span>
      {/* 영어 모바일은 방 번호 아래에 목록을 놓는다. */}
      <span className={`text-label-alternative ${lang === "en" ? "hidden sm:inline" : ""}`}>·</span>
      <div className={`flex items-center gap-x-6 gap-y-3 flex-wrap lg:flex-nowrap lg:shrink-0 ${lang === "en" ? "w-full sm:w-auto" : ""}`}>
        {PROGRESS_STATIONS.map(({ key, label }, index) => {
          const on = stations[key].active;
          // ✓ 는 지금처럼 「연결됨」 기준(AI 성능 대결 4/4 와 같은 뜻)이고, 지금 열린 STEP 에만
          //   세부 위치(「AI 5/9」)를 덧붙인다 — 늦은 자리는 위치로 찾는다 (2026-10-16 점검)
          const here = pos && pos.key.startsWith(`dg_wizard:${key}:`) ? pos : null;
          const real = key === "sensor" && on && stations.sensor.payload?.mode === "real";
          return (
            <span
              key={key}
              aria-current={here ? "location" : undefined}
              className={`lab-upper-step inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold ${here ? "bg-inverse-bg text-lime-80" : on ? "bg-blue-95 text-primary-readable" : "bg-fill-normal text-label-neutral"}`}
            >
              <span className="tracking-normal">STEP {index + 1}</span>
              {label[lang]}
              {on ? (
                <Check aria-hidden="true" className="order-first h-4 w-4 shrink-0 rounded-full bg-primary p-0.5 text-white" strokeWidth={3} />
              ) : (
                <Circle aria-hidden="true" className="ml-1 h-3 w-3 sm:h-4 sm:w-4 shrink-0" />
              )}
              <span className="sr-only">
                {on ? pick(lang, " 완료", " done") : pick(lang, " 미완료", " not yet")}
              </span>
              {here && (
                <span className="ml-1 text-xs tabular-nums">
                  {here.i + 1}/{here.n}
                </span>
              )}
              {real && (
                <span className="ml-1.5 inline-block align-middle text-xs font-bold text-lime-80 bg-inverse-bg rounded-full px-2 py-0.5">
                  {pick(lang, "실물", "Real")}
                </span>
              )}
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
        on ? "bg-lime-95 border-line text-label-normal" : "bg-fill-normal border-line text-label-alternative"
      }`}
    >
      <span>{label}</span>
      <span className="font-bold">{value}</span>
    </span>
  );
}

// ━━━ "선생님 확인" 전체화면 오버레이 — 교사가 "다 같이 화면 들어보세요" 한 번으로 순회 없이 전체 현황 파악 ━━━
export function TeacherCheckButton({
  room,
  state,
}: {
  room: string;
  /** 방 전체 상태 — 스테이션 진행 + "깊이"(AI 실험·퀴즈) 요약에 사용 */
  state: RoomState;
}) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const stations = state.stations;
  // 헤더가 backdrop-blur(= backdrop-filter)를 쓰기 때문에 fixed 오버레이를 헤더 안에 그대로
  // 두면 CSS containing block 규칙상 헤더 박스 안에 갇혀 버린다. document.body로 포탈해서
  // 진짜 전체화면으로 뜨게 한다. (SSR에는 document가 없어 마운트된 뒤에만 포탈한다.)
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR엔 document가 없어 마운트 후에만 포탈을 켜는 표준 게이트, 마운트 1회 setState가 설계 의도
  useEffect(() => setMounted(true), []);

  // 이 오버레이는 화면을 통째로 덮지만 **키보드는 뒤에 그대로 닿았다** — 흰 화면 뒤의
  //   「이 방 초기화」 같은 버튼이 Tab 으로 잡히고, ESC 로 닫을 수도 없었다.
  //   교사가 교탁에서 띄워 두는 화면이라 뒤에 살아 있는 버튼이 있는 것이 특히 나쁘다.
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) {
      return;
    }
    const trigger = triggerRef.current; // 정리 함수에서 쓸 값은 여기서 잡아 둔다
    closeRef.current?.focus(); // 열자마자 「닫기」로 — 낭독기도 여기서 시작한다
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const box = dialogRef.current;
      if (!box) return;
      const items = box.querySelectorAll<HTMLElement>("button, [href], input, select, textarea");
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const cur = document.activeElement;
      // 오버레이 밖으로 나가려는 순간 되돌린다 (뒤 화면의 파괴적 버튼에 닿지 않게)
      if (!box.contains(cur as Node)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && cur === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && cur === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // 닫을 때는 열었던 버튼으로 되돌려준다 — 안 돌려주면 포커스가 <body> 로 떨어져
      //   키보드·낭독기 사용자는 헤더 맨 앞부터 다시 Tab 해서 내려와야 한다.
      trigger?.focus();
    };
  }, [open]);

  if (!room) return null;

  const overlay = (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 bg-white overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={pick(lang, "선생님 확인 화면", "Teacher check screen")}
    >
      <button
        ref={closeRef}
        onClick={() => setOpen(false)}
        className="fixed top-6 right-6 z-10 text-base font-bold text-label-neutral bg-white border border-line rounded-full px-5 py-2.5 hover:border-line"
      >
        <span className="inline-flex items-center gap-1.5">
          <X className="w-4 h-4" />
          {pick(lang, "닫기", "Close")}
        </span>
      </button>
      <div className="min-h-full flex flex-col items-center justify-center gap-8 p-8 py-20">
        <p className="text-2xl font-bold text-label-alternative">{pick(lang, "선생님 확인 화면", "Teacher check screen")}</p>
        {/* 이 오버레이는 흰 배경으로 화면을 통째로 덮어, 위저드 줄의 테스트 모드 표시까지
            가린다 — 교사가 순회 대신 훑는 화면이 정작 그것만 못 보여 주고 있었다 */}
        <TestModeBanner />
        <p className="text-[clamp(64px,16vw,160px)] leading-none font-bold text-label-normal">
          {room === TEACHER_ROOM
            ? pick(lang, "교사용", "Teacher")
            : pick(lang, `${room.padStart(2, "0")}번`, `Room ${room.padStart(2, "0")}`)}
        </p>
        <div className="flex items-center gap-5 flex-wrap justify-center">
          {PROGRESS_STATIONS.map(({ key, label }) => {
            const on = stations[key].active;
            return (
              <div
                key={key}
                className={`flex flex-col items-center gap-1 rounded-xl px-6 py-5 border-2 min-w-[110px] ${
                  on ? "bg-lime-95 border-line text-label-normal" : "bg-fill-normal border-line text-label-alternative"
                }`}
              >
                {on ? (
                  <Check className="w-12 h-12" strokeWidth={2.5} />
                ) : (
                  <span className="text-5xl font-bold">-</span>
                )}
                <span className="text-lg font-bold">{label[lang]}</span>
              </div>
            );
          })}
        </div>
        {/* "깊이" 요약 — 스테이션 연결을 넘어 학생이 실제로 얼마나 파고들었는지 한 줄로 */}
        <div className="flex items-center gap-2.5 flex-wrap justify-center">
          <DepthBadge label={pick(lang, "AI 실험", "AI experiments")} value={pick(lang, `${state.transfer_runs.length}회`, String(state.transfer_runs.length))} on={state.transfer_runs.length > 0} />
          <DepthBadge label={pick(lang, "퀴즈", "Quiz")} value={state.quiz ? pick(lang, `최고 ${state.quiz.score}/${state.quiz.total}`, `Best ${state.quiz.score}/${state.quiz.total}`) : "-"} on={state.quiz != null} />
        </div>
        <p className="font-mono text-2xl sm:text-3xl font-bold text-label-neutral bg-bg-alt border border-line rounded-xl px-6 py-3">
          {progressCode(room, stations)}
        </p>
        {/* 테스트 모드 스위치는 이 오버레이에 두지 않는다 — 학생도 이 화면을 스스로 연다.
            켜는 곳은 /teacher 「이 PC 정리」 한 곳이고, 여기서는 길만 알려 준다 */}
        <Link href="/teacher" className="text-sm font-bold text-label-alternative underline underline-offset-2 hover:text-label-normal">
          {pick(lang, "선생님 화면 열기 (테스트 모드 · 이 PC 정리)", "Open the teacher screen (test mode · clean up this PC)")}
        </Link>
      </div>
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-label-neutral"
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
