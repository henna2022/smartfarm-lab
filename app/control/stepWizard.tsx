"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Circle } from "lucide-react";
import { CheckIcon, ArrowUpRightIcon } from "./icons";
import { wizardLabel } from "./displayMaps";
import { safeGet, safeSet } from "@/lib/sim";
import { useTestMode } from "@/lib/testMode";
import { pick, useLang } from "@/lib/lang";
import { reviewHref, type ReviewStep } from "@/lib/review";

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
  /** 「다음 ›」 대신 쓸 버튼 글자 (예: STEP 2 카메라 판정 바로 앞의 「카메라 판정하기 ›」) */
  nextLabel?: string;
  /** 건너뛰어도 되는 단계 표시 */
  optional?: boolean;
  content: React.ReactNode;
}

const REVIEW_OF: Record<string, ReviewStep | undefined> = { weather: "weather", transfer: "ai", sensor: "sensor" };
const NEXT_STEP: Record<string, { n: number; href: string } | undefined> = {
  weather: { n: 2, href: "/control/transfer" },
  transfer: { n: 3, href: "/control/sensor" },
  sensor: { n: 4, href: "/control/auto" },
};

// ━━━ 지금 열린 위저드의 위치 — 진행 띠(ProgressBadge)가 「AI 5/9」를 그리게 알린다 ━━━
//   교사가 교실 뒤에서 보는 유일한 원격 신호가 진행 띠인데, ✓ 만으로는 STEP 안에서 누가
//   어디쯤인지 알 수 없었다 (2026-10-16 화면 점검 S4). key 는 wizardKey(dg_wizard:<station>:…).
let wizPos: { key: string; i: number; n: number } | null = null;
const wizListeners = new Set<() => void>();
function setWizPos(p: typeof wizPos) {
  wizPos = p;
  wizListeners.forEach((l) => l());
}
export function useWizardPos() {
  return useSyncExternalStore(
    (cb) => {
      wizListeners.add(cb);
      return () => {
        wizListeners.delete(cb);
      };
    },
    () => wizPos,
    () => null
  );
}

export function StepWizard({
  storageKey,
  steps,
  finish,
  onStepChange,
}: {
  /** 방+스텝별 저장 키 — lib/sim 의 wizardKey(station, room) 사용 */
  storageKey: string;
  steps: WizardSubStep[];
  onStepChange?: () => void;
  /** 마지막 단계에서 「다음 ›」 자리에 그리는 끝 버튼. 네 STEP 의 출구를 이 한 자리로 모은다
   *  (예전에는 STEP 마다 오른쪽 단 배너·중간 단계 배너로 갈려, STEP 2 ⑨ 는 출구가 없었다).
   *  ready=false 면 잠그고 hint 를 옆에 보인다 (테스트 모드는 예외). */
  finish?: { href: string; label: string; ready?: boolean; hint?: string };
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
  // 이번 화면에서 지금까지 도달한 가장 먼 단계 — 뒤로 갔다가 다시 앞으로 갈 때 쓴다.
  //   go() 에서만 갱신한다(렌더·effect 에서 상태를 쓰지 않는다).
  const [furthest, setFurthest] = useState(0);

  const initialNav = useRef(nav);
  const restored = useRef(false);
  const navigated = useRef(false); // 첫 마운트에 포커스를 훔치지 않기 위한 플래그
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stepListRef = useRef<HTMLOListElement>(null);
  const headingId = useId();

  // 저장된 위치·완료 목록 복원 — SSR 에는 저장소가 없어 마운트 후 1회만 가능
  //   storageKey 가 빈 문자열이면 아직 방이 안 정해진 렌더다(wizardKey 참고) — 복원도
  //   저장도 하지 않는다. 방이 정해지면 키가 바뀌어 이 효과가 다시 돌면서 제대로 복원한다.
  useEffect(() => {
    if (!storageKey) return;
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
    setFurthest(i); // 복원된 위치가 곧 지금까지 도달한 가장 먼 단계다
    // eslint-disable-next-line react-hooks/exhaustive-deps -- steps 는 렌더마다 새 배열이지만 키 구성은 고정 — storageKey(방+스텝) 기준으로만 복원한다
  }, [storageKey]);

  // 위치·완료 목록 저장 (복원 전에는 초기값으로 덮어쓰지 않는다)
  useEffect(() => {
    if (!storageKey) return; // 방 미정 렌더 — 방 없는 키를 만들지 않는다 (위 주석 참고)
    if (!restored.current) return;
    if (nav === initialNav.current) return; // 복원 전 초기값 — 저장 금지 (위 주석 참고)
    safeSet(storageKey, JSON.stringify({ i: nav.i, done: [...nav.done] }));
  }, [nav, storageKey]);

  // 사용자가 이동했을 때만 새 단계 제목으로 포커스 이동
  useEffect(() => {
    if (navigated.current) headingRef.current?.focus();
  }, [nav.i]);

  // 복원하거나 단계를 바꾸면 현재 칸만 가로로 드러낸다. 세로 위치와 포커스는 유지한다.
  useEffect(() => {
    const list = stepListRef.current;
    const item = list?.children[nav.i];
    if (!list || !(item instanceof HTMLElement)) return;
    const viewport = list.getBoundingClientRect();
    const card = item.getBoundingClientRect();
    if (card.left < viewport.left || card.right > viewport.right) {
      list.scrollLeft += card.left - viewport.left;
    }
  }, [nav.i]);

  const cur = steps[Math.min(nav.i, steps.length - 1)];
  // 테스트 모드가 켜져 있으면 단계 잠금을 전부 무시한다 (교사·검수자용, lib/testMode)
  const testMode = useTestMode();
  const ready = testMode || cur.ready !== false;
  const isLast = nav.i >= steps.length - 1;
  // STEP 을 마치면 대시보드를 거치지 않고 다음 STEP 으로 바로 간다(「종료」는 대시보드로). key = dg_wizard:<station>:…
  const station = storageKey.split(":")[1];
  const nextStep = NEXT_STEP[station];
  // STEP 을 마치고 다음으로 갈 때는 그 STEP 복습(설계안 14-4)을 거친다. 「종료」는 복습 없이 대시보드로
  const review = REVIEW_OF[station];
  const goNext = (href: string) => (review ? reviewHref(review, href) : href);
  // 칩이 많은 위저드도 좁은 화면에서는 이름을 유지하고 가로로 스크롤한다.
  const compact = steps.length > 6;

  // 진행 띠에 지금 위치를 알린다 (방이 정해지기 전 렌더의 빈 키는 알리지 않는다)
  useEffect(() => {
    if (storageKey) setWizPos({ key: storageKey, i: nav.i, n: steps.length });
  }, [storageKey, nav.i, steps.length]);
  useEffect(() => () => setWizPos(null), []);

  const go = (to: number, markDone = false) => {
    navigated.current = true;
    const next = Math.min(Math.max(0, to), steps.length - 1);
    if (next !== nav.i) onStepChange?.();
    setFurthest((f) => (next > f ? next : f));
    setNav((n) => ({
      i: next,
      done: markDone ? new Set(n.done).add(steps[n.i].key) : n.done,
    }));
  };

  return (
    <div>
      {/* 단계 표시줄 — 완료(✓)·현재(aria-current)·예정 칩.
          테스트 모드 스위치는 학생 길잡이 줄에 두지 않는다 — /teacher 「이 PC 정리」로 옮겼다
          (2026-10-16 화면 점검). 켜진 표시·끄기는 모든 화면 위 TestModeBanner 가 맡는다. */}
      <nav aria-label={pick(lang, "세부 단계", "Sub-steps")} className="lab-wizard-nav">
        <ol ref={stepListRef} className={`lab-wizard-list thin-scroll ${compact ? "is-compact" : ""}`}>
          {steps.map((s, i) => {
            const isCur = i === nav.i;
            const isDone = nav.done.has(s.key);
            const label = wizardLabel(storageKey, s.key, lang, s.label) + (s.label.endsWith(" ✓") ? " ✓" : "");
            // 아직 안 끝낸 앞 단계로는 건너뛸 수 없다 (테스트 모드는 예외)
            // 이미 지나온 단계로는 언제든 되돌아갈 수 있어야 한다. i <= nav.i 만 보면,
            // 3단계에서 1단계로 돌아간 순간 3단계 칩이 죽어(마지막 단계는 done 에 안 들어간다)
            // 방금까지 보던 화면으로 칩으로 못 돌아간다 — 「다음」을 두 번 눌러야 했다.
            const clickable = testMode || isDone || i <= nav.i || i <= furthest;
            return (
              <li key={s.key} className="lab-wizard-item">
                <button
                  type="button"
                  disabled={!clickable}
                  aria-disabled={!clickable ? true : undefined}
                  aria-label={pick(lang, `${i + 1}단계 ${label}`, `Step ${i + 1} ${label}`)}
                  aria-current={isCur ? "step" : undefined}
                  onClick={() => {
                    if (!isCur) go(i);
                  }}
                  className={`lab-wizard-card ${isCur ? "is-current" : isDone ? "is-done" : clickable ? "is-available" : "is-todo"}`}
                >
                  <span>
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    <span className="lab-state-mark">{isCur ? <ArrowUpRightIcon /> : isDone ? <CheckIcon /> : <Circle aria-hidden="true" size={16} />}</span>
                  </span>
                  <span className="whitespace-normal">
                    {label}
                    {s.optional ? (
                      <span className="font-normal opacity-80"> {pick(lang, "(선택)", "(optional)")}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* 현재 단계 — 큰 제목 + 내용 (제목은 이동 시 포커스를 받는다) */}
      <section aria-labelledby={headingId}>
        <div className="lab-wizard-title">
          <p className="lab-step-badge">
            {pick(lang, `단계 ${nav.i + 1}/${steps.length}`, `Step ${nav.i + 1}/${steps.length}`)}
          </p>
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-bold leading-[1.4] outline-none text-label-strong"
          >
            {cur.title}
          </h2>
          {cur.sub && <p className="text-xs font-medium text-label-strong">{cur.sub}</p>}
        </div>
        <div key={cur.key} className="lab-wizard-content">{cur.content}</div>
      </section>

      {/* 하단 이동 버튼 — 크고 명확하게 */}
      <div className="lab-step-navigation">
        {/* 첫 단계는 「이전」이 갈 곳이 없어 잠겨 있었다 → 실습실 홈으로(2026-11-16 본인) */}
        {nav.i === 0 ? (
          <Link href={finish?.href ?? "/control"} className="lab-prev">
            {pick(lang, "홈으로", "Home")}
          </Link>
        ) : (
          <button type="button" onClick={() => go(nav.i - 1)} className="lab-prev">
            {pick(lang, "이전", "Back")}
          </button>
        )}
        {!isLast && (
          <div className="flex flex-wrap items-center justify-center gap-3 min-w-0">
            {!ready && cur.readyHint && (
              <p
                id={`${headingId}-nexthint`}
                role="status"
                className="text-xs sm:text-sm font-bold text-label-alternative text-right"
              >
                {cur.readyHint}
              </p>
            )}
            <button
              type="button"
              onClick={() => go(nav.i + 1, true)}
              disabled={!ready}
              // 잠긴 이유를 버튼에 붙인다 — disabled 는 탭 순서에서 빠지므로
              //   옆에 <p> 로 두는 것만으로는 키보드·낭독 사용자에게 닿지 않는다.
              aria-describedby={!ready && cur.readyHint ? `${headingId}-nexthint` : undefined}
              className="lab-next"
            >
              {cur.nextLabel?.replace(/\s*›$/, "") ?? pick(lang, "다음", "Next")}
            </button>
          </div>
        )}
        {isLast && finish && (
          <div className="flex flex-wrap items-center justify-center gap-3 min-w-0">
            {!(testMode || finish.ready !== false) && finish.hint && (
              <p
                id={`${headingId}-finishhint`}
                role="status"
                className="text-xs sm:text-sm font-bold text-label-alternative text-right"
              >
                {finish.hint}
              </p>
            )}
            {nextStep && (
              <Link href={finish.href} className="lab-prev">
                {pick(lang, "종료", "Finish")}
              </Link>
            )}
            {testMode || finish.ready !== false ? (
              <Link
                href={goNext(nextStep?.href ?? finish.href)}
                className="lab-next"
              >
                {nextStep ? pick(lang, `STEP ${nextStep.n} 시작하기`, `Start STEP ${nextStep.n}`) : pick(lang, "종료", "Finish")}
              </Link>
            ) : (
              <span
                aria-disabled="true"
                aria-describedby={finish.hint ? `${headingId}-finishhint` : undefined}
                className="lab-next"
              >
                {nextStep ? pick(lang, `STEP ${nextStep.n} 시작하기`, `Start STEP ${nextStep.n}`) : pick(lang, "종료", "Finish")}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
