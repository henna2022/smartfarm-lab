"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 테스트 모드 — 세부 단계 잠금을 통째로 푸는 스위치 (교사·검수자용)
//
//   ▸ 평소에는 앞 단계를 끝내야 다음으로 갈 수 있다. 리허설이나 화면 점검처럼
//     "실습을 하지 않고 화면만 훑어야" 할 때 그 잠금이 방해가 되므로,
//     비밀번호로 켜는 우회 스위치를 둔다.
//   ▸ 비밀번호도, **켜져 있다는 사실도** 서버(/api/test-mode)가 들고 있다.
//     예전에는 통과 뒤 localStorage 에 "1" 을 적는 것으로 끝냈는데, 그러면
//     비밀번호를 몰라도 개발자도구 한 줄로 잠금이 열려서 서버 검사가 아무것도
//     지키지 못했다. 지금은 서버가 서명한 httpOnly 쿠키가 유일한 근거다 —
//     브라우저 스크립트는 그 쿠키를 읽지도 쓰지도 못한다.
//   ▸ 상태는 이 브라우저 전체에 적용된다(방별이 아니다). 방을 바꿔도 유지된다.
//     이 PC에서 끄는 길은 다섯이다: /teacher/test 의 「끄기」, 화면 위쪽 알림 띠(TestModeBanner)의
//     끄기 버튼, "이 방 초기화"(lib/resetLocal.resetRoomFully), "모든 방 초기화", 그리고
//     /teacher 「실습 데이터 초기화」에서 「이 PC의 진행 상태와 학습 모델도 함께 지우기」를 켜고 실행.
//   ▸ 12시간이 지나면 서버 쪽에서 만료된다 (다음 수업 날에는 다시 묻는다).
//
//   ▸ 켜는 것만으로는 정답이 채워지지 않는다. 잠금만 풀린다. 코드 칸에 정답을
//     채우려면 테스트 모드일 때만 보이는 「정답 채우기」 버튼을 교사가 직접 눌러야
//     하고, 그 순간에만 서버가 정답표(TEST_ANSWERS)를 실어 준다 — 그래야 학생 PC
//     의 잠금만 풀어 주려고 켠 순간 반 전체 정답이 함께 보이는 일이 없다.
//   ▸ 정답은 이 모듈 메모리에만 있다. localStorage·sessionStorage·URL 어디에도
//     쓰지 않는다. 정답이 채워진 동안 「추가」로 성공한 규칙(farm_rules.py)은 정답
//     그대로일 때만 기억해 뒀다가, 정답을 지우는 순간 lib/sim.removeRule 로 함께
//     지운다 — 실물 연동을 켠 다음 펌프·팬을 건드릴 수 있는 유일한 채움이기 때문.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { useEffect, useRef, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

// 이 탭이 아는 현재 상태. null = 아직 서버에 물어보지 않았다.
//   ▸ 한 번 확인했으면 그대로 들고 간다 — 화면을 옮길 때마다 다시 묻지 않고,
//     순간적인 네트워크 오류로 리허설 중에 잠금이 되살아나지도 않는다.
let state: boolean | null = null;
let asking = false;

// 서버가 준 정답표. null = 아직 안 채웠거나(꺼짐 포함) 지웠다.
let answers: Readonly<Record<string, string>> | null = null;

// unlockTestMode·turnOffTestMode·fillTestAnswers 가 상태를 바꿀 때마다 올린다.
// ask() 는 요청을 보내기 전의 순번을 기억해 뒀다가, 응답이 왔을 때 순번이 달라져
// 있으면(그사이 셋 중 하나가 먼저 상태를 바꿨다는 뜻) 그 응답을 버린다 — 그러지
// 않으면 "끄기"가 진행 중일 때 뒤늦게 도착한 "켜짐" 재확인 응답이 막 끈 상태를
// 되살릴 수 있다.
let seq = 0;

function emit() {
  listeners.forEach((l) => l());
}

// 정답이 채워진 동안 farm_rules.py 「추가」로 성공한 규칙 중, 그 순간의 채운 값
// 그대로였던 것만 기억한다. 선생님이 직접 고쳐 쓰거나 새로 지어 낸 규칙은 담지
// 않는다 — 정답을 지울 때 이 목록만 lib/sim.removeRule 로 지운다.
//   ▸ 모듈 메모리(filledRules)가 근거다 — sessionStorage가 막혀 있어도(교실 PC의
//     프라이빗 모드 등) 지금 이 탭에서 추가한 규칙은 반드시 지워져야 한다.
//   ▸ id만 sessionStorage에도 함께 적어 둔다(정답 텍스트는 절대 담지 않는다) — 모듈
//     메모리는 새로고침으로 비므로, 그것만 믿으면 「추가」 직후 새로고침했을 때 정리
//     대상을 잃어버려 정답으로 넣은 규칙(급수 포함)이 그대로 남는다. 지울 때는 두
//     출처를 합쳐서 지운다.
const FILLED_RULES_KEY = "dg_tm_filled_rules";

let filledRules: { room: string; id: number }[] = [];

function readFilledRuleIds(): { room: string; id: number }[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(FILLED_RULES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as { room: string; id: number }[]) : [];
  } catch {
    return [];
  }
}

function writeFilledRuleIds(list: { room: string; id: number }[]) {
  if (typeof window === "undefined") return;
  try {
    if (list.length === 0) window.sessionStorage.removeItem(FILLED_RULES_KEY);
    else window.sessionStorage.setItem(FILLED_RULES_KEY, JSON.stringify(list));
  } catch {
    /* sessionStorage 차단 — 모듈 메모리(filledRules)가 그대로 근거로 남는다 */
  }
}

/** app/control/app RuleBuilder 전용 — 「추가」가 그 순간의 채운 값과 같을 때만 부른다 */
export function rememberFilledRule(room: string, id: number): void {
  filledRules.push({ room, id });
  writeFilledRuleIds(filledRules);
}

function forgetFilledRules() {
  const toRemove = [...filledRules, ...readFilledRuleIds()];
  filledRules = [];
  writeFilledRuleIds([]);
  if (toRemove.length === 0) return;
  // 순환 import(lib/sim → …→ lib/testMode 는 없지만, 습관적으로 정적 import 를
  // 늘리지 않는다는 저장소 관례를 따른다) 를 피해 동적으로만 불러온다.
  import("@/lib/sim").then(({ removeRule }) => {
    for (const { room, id } of toRemove) removeRule(room, id);
  });
}

/** 정답을 지운다 — useTestFill 들이 채운 칸을 스스로 원상태로 되돌리고(answer가
 *  undefined가 되므로), 정답으로 추가된 규칙은 여기서 함께 지운다.
 *  answers가 이미 null이어도(새로고침 직후 등) 정리 목록은 sessionStorage에 남아
 *  있을 수 있으므로 forgetFilledRules는 항상 부른다. */
export function clearTestAnswers(): void {
  if (answers !== null) {
    answers = null;
    emit();
  }
  forgetFilledRules();
}

/** 서버에 "지금 테스트 모드인가"를 물어보고, 값이 바뀌었을 때만 반영한다 */
function ask(onDone?: () => void) {
  if (typeof window === "undefined" || asking) return;
  asking = true;
  const mySeq = seq; // 응답이 오는 사이 unlock/off/fill 이 먼저 끝나면 이 응답은 버린다
  fetch("/api/test-mode", { cache: "no-store" })
    .then(async (res) => {
      // 확실한 답(200)일 때만 기억한다. 429 같은 일시적 응답을 "꺼짐"으로 굳히면
      // 그 뒤로 다시 묻지 않아, 켜 둔 테스트 모드가 영영 안 돌아온다.
      if (!res.ok) return;
      const data = (await res.json()) as { on?: boolean };
      // await 하는 동안 unlock/off/fill 이 먼저 끝났을 수 있다 — body를 다 읽은
      // "지금" 다시 확인해야 한다(await 전 확인만으로는 그 사이의 변경을 놓친다).
      if (seq !== mySeq) return;
      const next = data.on === true;
      if (next !== state) {
        state = next;
        emit();
      }
      // 서버가 꺼짐이라고 답하면(다른 PC에서 끔·만료) 이 탭에 남은 정답도 함께 지운다.
      if (!next) clearTestAnswers();
    })
    .catch(() => {
      // 확인 실패는 지금 값을 그대로 둔다 — 다음 재확인에서 다시 시도한다.
    })
    .finally(() => {
      asking = false;
      onDone?.();
    });
}

/** 서버에 "지금 테스트 모드인가"를 물어본다 (탭당 최초 1회, 실패하면 다음 마운트에서 재시도) */
function ensureAsked() {
  if (state !== null || asking) return;
  ask();
}

// ━━━ 다른 탭·PC 가 테스트 모드를 켜거나 끄면 이 탭도 맞춘다 ━━━
//   상태가 서버 서명 httpOnly 쿠키에만 있어(위 주석) localStorage 의 storage 이벤트로는
//   못 따라간다. 대신 이 탭이 다시 눈에 보일 때(창을 다시 보거나 포커스가 돌아올 때)
//   서버에 한 번 더 물어본다 — 이미 열려 있던 탭이 "껐다고 확인했는데 여전히 잠금이
//   풀린 채"거나 "다른 PC 가 켰는데 이 탭만 모르는" 채로 남는 것을 막는다.
if (typeof window !== "undefined") {
  const recheck = () => {
    if (document.visibilityState !== "visible") return;
    ask();
  };
  document.addEventListener("visibilitychange", recheck);
  window.addEventListener("focus", recheck);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  ensureAsked();
  return () => {
    listeners.delete(cb);
  };
}

function getSnapshot(): boolean {
  return state === true;
}

// 서버 렌더에는 쿠키 판정 결과가 없다 — 항상 꺼짐으로 그려 하이드레이션 불일치를 막는다.
function getServerSnapshot(): boolean {
  return false;
}

function getAnswersSnapshot(): Readonly<Record<string, string>> | null {
  return answers;
}

function getAnswersServerSnapshot(): null {
  return null;
}

/** 테스트 모드 on/off 를 구독한다 (켜지면 잠금이 전부 풀린다) */
export function useTestMode(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** 「정답 채우기」로 받은 정답표를 구독한다. null = 아직 안 채웠거나 지웠다 */
export function useTestAnswers(): Readonly<Record<string, string>> | null {
  return useSyncExternalStore(subscribe, getAnswersSnapshot, getAnswersServerSnapshot);
}

/**
 * 테스트 모드일 때만 보이는 「정답 채우기」 버튼이 부른다. 쿠키가 유효할 때만
 * 서버가 정답표를 실어 준다 — 실패하면(테스트 모드가 그사이 끊겼다는 뜻) false.
 */
export async function fillTestAnswers(): Promise<boolean> {
  const mySeq = seq; // 응답이 오는 사이 끄기·초기화가 먼저 끝나면 이 응답은 버린다
  try {
    const res = await fetch("/api/test-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fill: true }),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; answers?: Record<string, string> }
      | null;
    if (!data?.ok || !data.answers) return false;
    // 그사이 테스트 모드가 꺼졌거나(순번이 바뀌었거나 state가 이미 false) 다른 요청이
    // 먼저 상태를 바꿨다면, 늦게 도착한 이 정답은 버린다 — 그러지 않으면 "끄기"를
    // 누른 뒤에도 뒤늦은 fill 응답이 정답을 다시 채운다.
    if (seq !== mySeq || state !== true) return false;
    seq++;
    answers = data.answers;
    emit();
    return true;
  } catch {
    return false;
  }
}

/** 끄기 — 서버가 쿠키를 지운다 (끌 때는 비밀번호를 묻지 않는다) */
export async function turnOffTestMode(): Promise<void> {
  seq++;
  state = false;
  answers = null;
  emit();
  forgetFilledRules();
  try {
    await fetch("/api/test-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ off: true }),
    });
  } catch {
    /* 쿠키가 남아도 이 탭은 꺼진 상태로 보인다 — 새로고침하면 서버 값으로 맞춰진다 */
  }
}

/** 잠금 해제 실패 사유 — 화면 문구는 화면이 고른다(이 파일은 서버 검사만 맡는다). */
export type UnlockFail =
  | { code: "WRONG_PIN" }
  | { code: "RATE_LIMITED" }
  | { code: "LOCKED_HOUR" } // 1시간 한도: 이 네트워크(공인 IP)가 최대 한 시간 막혔다. 1분 기다려도 풀리지 않는다
  | { code: "NO_SECRET" }
  | { code: "HTTP"; status: number }
  | { code: "NETWORK" };

/**
 * 비밀번호를 서버에 확인하고 통과하면 테스트 모드를 켠다.
 * 성공이면 null, 실패면 사유 코드 (문구를 여기서 만들지 않는다 —
 * 예전에는 한국어 문장을 그대로 돌려줘 en 사용자가 실패 이유를 읽을 수 없었다).
 */
export async function unlockTestMode(pin: string): Promise<UnlockFail | null> {
  try {
    const res = await fetch("/api/test-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    if (res.status === 403) return { code: "WRONG_PIN" };
    if (res.status === 429) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      return { code: data?.error === "LOCKED_HOUR" ? "LOCKED_HOUR" : "RATE_LIMITED" };
    }
    if (res.status === 503) return { code: "NO_SECRET" };
    if (!res.ok) return { code: "HTTP", status: res.status };
    seq++;
    state = true; // 서버가 쿠키를 심어 줬다 — 다시 물어볼 필요 없이 바로 반영
    emit();
    return null;
  } catch {
    return { code: "NETWORK" };
  }
}

/**
 * 정답 채우기 훅 — 원안(prefill_mechanism)의 훅을 그대로 옮긴 것.
 *   ▸ 칸이 비어 있거나(blank) 직전에 이 훅이 채운 값 그대로일 때만 answer로 채운다.
 *     선생님이 직접 고쳐 쓴 값은 절대 덮지 않는다.
 *   ▸ answer가 사라지면(정답을 지움) 칸이 아직 그 채운 값 그대로일 때만 blank로 되돌린다.
 *   ▸ [answer]에만 반응한다 — 타이핑 중에는(=answer가 그대로인 동안) 절대 발동하지 않는다.
 *   ▸ 같은 칸을 비우는 기존 효과(방 전환 등) 뒤에 호출해야 한다 — 먼저 호출하면 그 기존
 *     효과가 이 훅이 막 채운 값을 다시 지운다.
 */
export function useTestFill(
  value: string,
  set: (v: string) => void,
  answer: string | undefined,
  blank = ""
) {
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    const prev = last.current;
    last.current = answer;
    if (answer !== undefined && (value === blank || value === prev)) set(answer);
    else if (answer === undefined && prev !== undefined && value === prev) set(blank);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 정답이 바뀔 때만 채운다. value·set·blank 는 여기서 매번 다시 보지 않는다(타이핑 중에는 절대 발동하지 않아야 한다)
  }, [answer]);
}
