"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, FlaskConical } from "lucide-react";
import { safeGet, safeSet } from "@/lib/sim";
import { turnOffTestMode, unlockTestMode, useTestMode, type UnlockFail } from "@/lib/testMode";
import { Lang, pick, useLang } from "@/lib/lang";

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

/** 잠금 해제 실패 사유 → 화면 문구 (/teacher 의 wrongPin·tooManyTries 와 같은 말) */
function unlockMsg(fail: UnlockFail | null, lang: Lang): string | null {
  if (!fail) return null;
  switch (fail.code) {
    case "WRONG_PIN":
      return pick(lang, "비밀번호가 맞지 않아요.", "That password isn't right.");
    case "RATE_LIMITED":
      return pick(
        lang,
        "시도가 너무 잦아요. 1분 뒤에 다시 해주세요.",
        "Too many attempts. Please try again in a minute."
      );
    case "HTTP":
      return pick(
        lang,
        `확인에 실패했어요. (HTTP ${fail.status})`,
        `Verification failed. (HTTP ${fail.status})`
      );
    default:
      return pick(
        lang,
        "확인 중 문제가 생겼어요. 인터넷을 확인해 주세요.",
        "Something went wrong while verifying. Please check your internet."
      );
  }
}

// ━━━ 테스트 모드 스위치 (단계 표시줄 오른쪽 끝) ━━━
//   ▸ 켜면 앞 단계를 끝내지 않아도 다음 버튼·단계 칩이 열린다. 리허설·화면 점검용.
//   ▸ 켤 때만 비밀번호를 묻고, 검사는 서버(/api/test-mode)가 한다.
//   ▸ 이 PC 전체에 적용되고 방을 바꿔도 유지된다 — 끄는 것은 같은 버튼을 다시 누르기.
//   ▸ 허브 진행률 아래에도 같은 버튼을 둔다 — 캡스톤 게이트(4/4)를 풀어 바로 열어 볼 때
//     STEP 화면을 거치지 않아도 되게 ('26-09-12 교사 요청).
export function TestModeToggle() {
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
    setMsg(unlockMsg(await unlockTestMode(pin.trim()), lang));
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
  // 이번 화면에서 지금까지 도달한 가장 먼 단계 — 뒤로 갔다가 다시 앞으로 갈 때 쓴다.
  //   go() 에서만 갱신한다(렌더·effect 에서 상태를 쓰지 않는다).
  const [furthest, setFurthest] = useState(0);

  const initialNav = useRef(nav);
  const restored = useRef(false);
  const navigated = useRef(false); // 첫 마운트에 포커스를 훔치지 않기 위한 플래그
  const headingRef = useRef<HTMLHeadingElement>(null);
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

  const cur = steps[Math.min(nav.i, steps.length - 1)];
  // 테스트 모드가 켜져 있으면 단계 잠금을 전부 무시한다 (교사·검수자용, lib/testMode)
  const testMode = useTestMode();
  const ready = testMode || cur.ready !== false;
  const isLast = nav.i >= steps.length - 1;

  const go = (to: number, markDone = false) => {
    navigated.current = true;
    const next = Math.min(Math.max(0, to), steps.length - 1);
    setFurthest((f) => (next > f ? next : f));
    setNav((n) => ({
      i: next,
      done: markDone ? new Set(n.done).add(steps[n.i].key) : n.done,
    }));
  };

  return (
    <div>
      {/* 단계 표시줄 — 완료(✓)·현재(aria-current)·예정 칩 */}
      {/* flex-wrap: 매우 좁은 폭(≈320~374px — 데스크톱 브라우저 300%+ 확대와 동등)에서
          현재 단계 칩은 라벨을 강제로 펼쳐(whitespace-nowrap) 더 줄어들 수 없다. wrap이
          없으면 ol이 min-w-0로 억지로 눌리면서 그 칩이 TestModeToggle과 같은 자리에
          겹쳐 그려졌다 — wrap을 주면 안 맞을 때 토글이 통째로 다음 줄로 내려가 겹치지
          않는다(오른쪽 정렬은 ml-auto가 새 줄에서도 그대로 지킨다). */}
      <nav aria-label={pick(lang, "세부 단계", "Sub-steps")} className="mb-6 flex flex-wrap items-start gap-3">
        <ol className="flex flex-wrap gap-1.5 sm:gap-2 min-w-0">
          {steps.map((s, i) => {
            const isCur = i === nav.i;
            const isDone = nav.done.has(s.key);
            // 아직 안 끝낸 앞 단계로는 건너뛸 수 없다 (테스트 모드는 예외)
            // 이미 지나온 단계로는 언제든 되돌아갈 수 있어야 한다. i <= nav.i 만 보면,
            // 3단계에서 1단계로 돌아간 순간 3단계 칩이 죽어(마지막 단계는 done 에 안 들어간다)
            // 방금까지 보던 화면으로 칩으로 못 돌아간다 — 「다음」을 두 번 눌러야 했다.
            const clickable = testMode || isDone || i <= nav.i || i <= furthest;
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
                    {/* 끝낸 칩: 넓은 화면은 체크만으로 충분하지만(라벨이 옆에 보인다),
                        좁은 화면은 라벨이 숨으므로 번호를 남겨야 어느 단계인지 알 수 있다.
                        안 그러면 끝낸 칩 여덟 개가 서로 완전히 같은 동그라미가 된다. */}
                    {isDone && !isCur ? (
                      <>
                        <Check className="w-3.5 h-3.5 max-sm:hidden" strokeWidth={3} />
                        <span className="hidden max-sm:inline">{i + 1}</span>
                      </>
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
              <p
                id={`${headingId}-nexthint`}
                role="status"
                className="text-xs sm:text-sm font-bold text-txt3 text-right"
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
