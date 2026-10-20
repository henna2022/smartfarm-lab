"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 마지막 실물 급수 시각 — 화면 밖에 둔다
//
//   ▸ 예전에는 STEP 3(sensor)과 캡스톤(app)이 각자 useRef 로 이 시각을 들고 있었다.
//     둘은 서로를 모르고, 새로고침·화면 이동이면 0 으로 돌아간다. 그래서 —
//       ① STEP 3 에서 「물 주기」를 누른 직후 캡스톤에서 연동을 켜면 즉시 다시 보내고
//       ② 급수 직후 F5 만 해도 다시 보내고
//       ③ 그 사이 23번 탐구 가드도 함께 풀려 학생이 「아무 일 없음」으로 오답을 적는다
//     보드는 자기 쿨다운(55초) 안이면 급수를 조용히 건너뛰고 플래그만 되돌리므로,
//     앱에서는 이것이 「급수 완료」와 구별되지 않는다 — 물은 한 방울도 안 나오는데.
//   ▸ 방 이름표가 붙은 키(`dg_pumpat:<방>`)라 「이 방 초기화」 스윕에 그대로 걸린다
//     (lib/sim roomScopedKeys).
//
// ━━━ 기다리는 초가 화면마다 다른 이유 (셋 다 맞다 — 재는 시작점이 다르다) ━━━
//   · 55초 BOARD_PUMP_COOLDOWN_MS — 보드가 **물을 뿜기 시작한 순간**부터 세는 펌웨어 값
//     (firmware/src/main.cpp). 이게 진짜 기준이다.
//   · 60초 캡스톤 실물 연동 — **앱이 명령을 보낸 순간**부터 센다. 명령이 닿는 데
//     10~16초가 걸리고 그 지연이 다음 명령에도 똑같이 붙어, 보드가 느끼는 간격은 55초를 넘는다.
//   · 95초 STEP 3 가드 — 여기서는 보드가 신호를 건너뛰면 학생이 채점에서 틀리므로
//     일부러 넉넉히 잡는다.
//   같은 설명이 강사 가이드·교안(scripts/make_guideline.py)에도 그대로 있다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { safeGet, safeSet } from "@/lib/sim";

/** 보드가 스스로 지키는 침수 방지 쿨다운 (firmware/src/main.cpp PUMP_COOLDOWN_MS) */
export const BOARD_PUMP_COOLDOWN_MS = 55_000;

const key = (room: string) => `dg_pumpat:${room}`;

/** 실물 급수(또는 23번 탐구 펄스) 명령을 보낸 시각을 기록한다. 찍기 전 값을 돌려준다(undoPumpSent 용) */
export function markPumpSent(room: string): string | null {
  if (!room) return null;
  const prev = safeGet(key(room));
  safeSet(key(room), String(Date.now()));
  return prev;
}

/** 보내기 전에 찍은 기록을 되돌린다. 서버가 상류에 보내기 전에 거절해(lib/eduSupabase refusedBeforeSend) 물이 확실히
 *  안 나갔을 때만 부른다. 그러지 않으면 물이 안 나왔는데 95초 동안 「방금 물이 나온 뒤라 쉬는 중」이 뜬다 */
export function undoPumpSent(room: string, prev: string | null) {
  if (!room) return;
  safeSet(key(room), prev ?? "0");
}

/** 다음 급수가 열리는 시각(ms). 기록이 없으면 0 */
export function pumpReadyAt(room: string, waitMs: number): number {
  const at = Number(safeGet(key(room)) ?? 0);
  return Number.isFinite(at) && at > 0 ? at + waitMs : 0;
}

/** 이 방에서 다음 급수까지 남은 시간(ms). 기록이 없거나 다 지났으면 0. */
export function pumpWaitLeftMs(room: string, waitMs: number): number {
  if (!room) return 0;
  const at = Number(safeGet(key(room)) ?? 0);
  if (!Number.isFinite(at) || at <= 0) return 0;
  const left = waitMs - (Date.now() - at);
  return left > 0 ? left : 0;
}
