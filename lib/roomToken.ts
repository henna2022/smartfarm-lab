"use client";

// ━━━ 이 PC가 이 방이라는 표시(방 토큰) — AI 성능 대결 점수 쓰기에 붙인다 ━━━
//   학생이 자리 코드(선생님 /teacher/codes 코드표)를 맞히면 서버가 그 방·그날에만 통하는 서명
//   토큰(v1.<방>.<날짜>.<서명>, lib/roomCode.ts)을 준다. 여기는 그것을 방별로 보관만 한다.
//   ▸ 날짜가 지난 토큰은 없는 것으로 본다(서버도 거절). 서버가 BAD_TOKEN 이면 지우고 다시 받는다.
//   ▸ 키에 방 이름표(:<방>)를 붙이지 않는다 — 「이 방 초기화」가 토큰까지 지우면 코드를 또 넣어야 한다.
import { useSyncExternalStore } from "react";
import { safeGet, safeSet } from "@/lib/sim";

import { getLabCode, expireLab, LAB_EVENT } from "./v2/labMode";
import { getRoomSession } from "./v2/roomSession";

const KEY = "dg_room_tokens";
const subs = new Set<() => void>();

const readMap = (): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(safeGet(KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export function roomToken(room: string): string | null {
  const code = getLabCode();
  if (code) {
    const session = getRoomSession(code);
    return session && String(session.room) === room ? session.token : null;
  }
  const t = readMap()[room];
  if (typeof t !== "string") return null;
  const [, r, day] = t.split(".");
  return r === room && day === new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }) ? t : null;
}

export function setRoomToken(room: string, token: string | null) {
  const code = getLabCode();
  if (code) {
    if (!token) expireLab(code);
    return;
  }
  const map = readMap();
  if (token) map[room] = token;
  else delete map[room];
  safeSet(KEY, JSON.stringify(map));
  subs.forEach((f) => f());
}

export function useRoomToken(room: string): string | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      window.addEventListener(LAB_EVENT, f);
      return () => { subs.delete(f); window.removeEventListener(LAB_EVENT, f); };
    },
    () => roomToken(room),
    () => null,
  );
}
