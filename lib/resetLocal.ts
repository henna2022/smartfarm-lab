"use client";

// ━━━ 이 PC 안의 실습 흔적을 남김없이 지우는 헬퍼 ━━━
//   lib/sim 의 resetRoom 은 localStorage 만 비운다. STEP 2 에서 학습한 모델은
//   IndexedDB 에 따로 저장되기 때문에, 그것까지 지우지 않으면 초기화 뒤에도
//   STEP 4 가 "STEP 2에서 학습한 내 모델을 찾았어요!" 라고 옛 모델을 집어 든다.
//
//   trainer 는 tfjs 를 끌고 오므로 정적 import 하지 않고, 초기화를 실제로 누른
//   순간에만 동적으로 불러온다 (초기 번들에 tfjs 가 들어가지 않게).

import { ROOMS, TEACHER_ROOM, resetRoom } from "@/lib/sim";
import { turnOffTestMode } from "@/lib/testMode";

/** 방 하나 — 진행 상태(localStorage) + 학습 모델(IndexedDB). 테스트 모드는 건드리지 않는다 */
async function resetRoomData(room: string): Promise<void> {
  resetRoom(room);
  try {
    const trainer = await import("@/lib/trainer");
    await Promise.all([trainer.deleteHead(room, "leaf"), trainer.deleteHead(room, "ripeness")]);
  } catch {
    /* tfjs 로드 실패·IndexedDB 차단 — 진행 상태는 이미 지워졌으니 그대로 진행 */
  }
}

/** 방 하나 + 테스트 모드 해제. 「이 방 초기화」가 부른다.
 *   ▸ 테스트 모드는 이 PC 전체에 적용되는데(방별이 아니다), 그 정답이 코드 칸마다
 *     그대로 남은 채 "이 방을 초기화했다"고 안심하면 다음 학생이 정답을 그대로 본다.
 *     그래서 방 하나만 지워도 테스트 모드까지 함께 끈다.
 *   ▸ 둘을 동시에 시작한다 — resetRoomData는 tfjs 청크(@/lib/trainer)를 불러오느라
 *     실제로 몇백ms 걸릴 수 있는데, turnOffTestMode를 그 뒤로 미루면 그 사이(탭을
 *     닫아 버리면 영영) 테스트 모드 쿠키와 「정답 채우기」 버튼이 살아남는다.
 *     turnOffTestMode 쪽 클라이언트 상태 반영은 동기라 먼저 끝나는 것과 다르지 않다. */
export async function resetRoomFully(room: string): Promise<void> {
  await Promise.all([resetRoomData(room), turnOffTestMode()]);
}

/** 이 PC 의 모든 방 (1~15 + 교사용 방) + 테스트 모드 해제 — resetRoomFully 를 15번 부르면 turnOffTestMode
 *  도 15번 POST 하므로, 방 데이터만 지우는 내부 함수를 15번 돌리고 마지막에 한 번만 끈다. */
export async function resetAllRoomsFully(): Promise<void> {
  for (const room of [...ROOMS, TEACHER_ROOM]) {
    await resetRoomData(room);
  }
  await turnOffTestMode();
}
