"use client";

// ━━━ 이 PC 안의 실습 흔적을 남김없이 지우는 헬퍼 ━━━
//   lib/sim 의 resetRoom 은 localStorage 만 비운다. STEP 2 에서 학습한 모델은
//   IndexedDB 에 따로 저장되기 때문에, 그것까지 지우지 않으면 초기화 뒤에도
//   STEP 4 가 "STEP 2에서 학습한 내 모델을 찾았어요!" 라고 옛 모델을 집어 든다.
//
//   trainer 는 tfjs 를 끌고 오므로 정적 import 하지 않고, 초기화를 실제로 누른
//   순간에만 동적으로 불러온다 (초기 번들에 tfjs 가 들어가지 않게).

import { ROOMS, resetRoom } from "@/lib/sim";

/** 방 하나 — 진행 상태(localStorage) + 학습 모델(IndexedDB) */
export async function resetRoomFully(room: string): Promise<void> {
  resetRoom(room);
  try {
    const trainer = await import("@/lib/trainer");
    await trainer.deleteHead(room);
  } catch {
    /* tfjs 로드 실패·IndexedDB 차단 — 진행 상태는 이미 지워졌으니 그대로 진행 */
  }
}

/** 이 PC 의 모든 방 (1~15) */
export async function resetAllRoomsFully(): Promise<void> {
  for (const room of ROOMS) {
    await resetRoomFully(room);
  }
}
