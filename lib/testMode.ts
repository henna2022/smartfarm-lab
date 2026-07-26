"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 테스트 모드 — 세부 단계 잠금을 통째로 푸는 스위치 (교사·검수자용)
//
//   ▸ 평소에는 앞 단계를 끝내야 다음으로 갈 수 있다. 리허설이나 화면 점검처럼
//     "실습을 하지 않고 화면만 훑어야" 할 때 그 잠금이 방해가 되므로,
//     비밀번호로 켜는 우회 스위치를 둔다.
//   ▸ 비밀번호는 서버(/api/test-mode)가 검사한다. 여기에 숫자를 두면 학생이
//     번들에서 그대로 읽는다. 실수·장난을 막는 잠금이지 보안 장치가 아니다.
//   ▸ 상태는 이 PC 전체에 적용된다(방별이 아니다). 방을 바꿔도 유지되고,
//     "이 방 초기화"로는 꺼지지 않는다 — 끄는 것은 같은 버튼을 다시 누르는 것.
//   ▸ 저장이 막힌 PC 에서도 동작하도록 lib/sim 의 safeGet/safeSet 을 쓴다
//     (그런 PC 에서는 새로고침하면 꺼진다).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { useSyncExternalStore } from "react";
import { safeGet, safeRemove, safeSet } from "./sim";

const KEY = "dg_test_mode";
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getSnapshot(): boolean {
  return safeGet(KEY) === "1";
}

// 서버 렌더에는 저장소가 없다 — 항상 꺼짐으로 그려 하이드레이션 불일치를 막는다.
function getServerSnapshot(): boolean {
  return false;
}

/** 테스트 모드 on/off 를 구독한다 (켜지면 잠금이 전부 풀린다) */
export function useTestMode(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function setTestMode(on: boolean) {
  if (on) safeSet(KEY, "1");
  else safeRemove(KEY);
  emit();
}

/**
 * 비밀번호를 서버에 확인하고 통과하면 테스트 모드를 켠다.
 * 반환값은 사용자에게 보여줄 문장 (성공이면 null).
 */
export async function unlockTestMode(pin: string): Promise<string | null> {
  try {
    const res = await fetch("/api/test-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    if (res.status === 403) return "비밀번호가 맞지 않아요.";
    if (res.status === 429) return "시도가 너무 잦아요. 1분 뒤에 다시 해주세요.";
    if (!res.ok) return `확인에 실패했어요. (HTTP ${res.status})`;
    setTestMode(true);
    return null;
  } catch {
    return "확인 중 문제가 생겼어요. 인터넷을 확인해 주세요.";
  }
}
