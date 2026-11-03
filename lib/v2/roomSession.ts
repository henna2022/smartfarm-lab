"use client";

// ━━━ 신버전 학생 방 토큰 보관(브라우저) ━━━
//   키 앞에 기관 코드를 붙여 한 PC 를 여러 기관이 써도 섞이지 않는다(부록 12-2).
//   토큰 날짜가 오늘이 아니면 없는 것으로 본다(서버도 거절).
import { safeGet, safeSet } from "../sim";

export interface RoomSession {
  room: number;
  token: string;
}

const key = (code: string) => `sfl:${code}:room`;
const todayKst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

export function getRoomSession(code: string): RoomSession | null {
  try {
    const v = JSON.parse(safeGet(key(code)) ?? "null") as RoomSession | null;
    if (!v || typeof v.token !== "string" || !Number.isInteger(v.room) || v.room < 1 || v.room > 40) return null;
    return v.token.split(".")[3] === todayKst() ? v : null;
  } catch {
    return null;
  }
}

export function setRoomSession(code: string, s: RoomSession | null) {
  safeSet(key(code), JSON.stringify(s));
}

/** 방 토큰을 붙여 신버전 학생 API 를 부른다 */
export function roomFetch(code: string, path: string, init: RequestInit = {}) {
  const s = getRoomSession(code);
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (s) headers.set("x-room-token", s.token);
  return fetch(path, { ...init, headers });
}
