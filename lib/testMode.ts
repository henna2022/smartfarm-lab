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
//   ▸ 상태는 이 브라우저 전체에 적용된다(방별이 아니다). 방을 바꿔도 유지되고
//     "이 방 초기화"로는 꺼지지 않는다. 끄는 길은 셋이다 — 같은 버튼 다시 누르기,
//     화면 위쪽 알림 띠(TestModeBanner)의 끄기 버튼, 그리고 "모든 방 초기화"(lib/resetLocal).
//   ▸ 12시간이 지나면 서버 쪽에서 만료된다 (다음 수업 날에는 다시 묻는다).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

// 이 탭이 아는 현재 상태. null = 아직 서버에 물어보지 않았다.
//   ▸ 한 번 확인했으면 그대로 들고 간다 — 화면을 옮길 때마다 다시 묻지 않고,
//     순간적인 네트워크 오류로 리허설 중에 잠금이 되살아나지도 않는다.
let state: boolean | null = null;
let asking = false;

function emit() {
  listeners.forEach((l) => l());
}

/** 서버에 "지금 테스트 모드인가"를 물어보고, 값이 바뀌었을 때만 반영한다 */
function ask(onDone?: () => void) {
  if (typeof window === "undefined" || asking) return;
  asking = true;
  fetch("/api/test-mode", { cache: "no-store" })
    .then(async (res) => {
      // 확실한 답(200)일 때만 기억한다. 429 같은 일시적 응답을 "꺼짐"으로 굳히면
      // 그 뒤로 다시 묻지 않아, 켜 둔 테스트 모드가 영영 안 돌아온다.
      if (!res.ok) return;
      const data = (await res.json()) as { on?: boolean };
      const next = data.on === true;
      if (next !== state) {
        state = next;
        emit();
      }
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

/** 테스트 모드 on/off 를 구독한다 (켜지면 잠금이 전부 풀린다) */
export function useTestMode(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** 끄기 — 서버가 쿠키를 지운다 (끌 때는 비밀번호를 묻지 않는다) */
export async function turnOffTestMode(): Promise<void> {
  state = false;
  emit();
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
    if (res.status === 429) return { code: "RATE_LIMITED" };
    if (!res.ok) return { code: "HTTP", status: res.status };
    state = true; // 서버가 쿠키를 심어 줬다 — 다시 물어볼 필요 없이 바로 반영
    emit();
    return null;
  } catch {
    return { code: "NETWORK" };
  }
}
