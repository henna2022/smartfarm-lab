"use client";

// ━━━ 이 PC가 이 방이라는 표시(방 토큰) — 캡스톤 대결·공통 시험 점수 쓰기에 붙인다 ━━━
//   로그인이 없는 수업이라 방 번호만으로는 다른 방이 내 방 점수를 덮을 수 있었다.
//   PC마다 방별로 임의 값을 하나 만들어 두고, 서버는 그 방에 처음 점수를 올린 토큰만
//   계속 받아 준다(다른 토큰이면 거절). 남이 먼저 차지한 방은 선생님이 /teacher 에서 비운다.
//   ▸ 키에 방 이름표(:<방>)를 붙이지 않는다 — 「이 방 초기화」가 토큰까지 지우면
//     자기 방 기록을 다시 못 올린다. 이 PC가 곧 그 방이다.
import { safeGet, safeSet } from "@/lib/sim";

const KEY = "dg_room_tokens";

export function roomToken(room: string): string {
  let map: Record<string, string> = {};
  try {
    map = JSON.parse(safeGet(KEY) ?? "{}") ?? {};
  } catch {
    /* 깨진 값은 새로 만든다 */
  }
  if (typeof map[room] !== "string" || map[room].length < 16) {
    map[room] = crypto.randomUUID();
    safeSet(KEY, JSON.stringify(map));
  }
  return map[room];
}
