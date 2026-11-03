"use client";

import { clearRoom, safeGet, safeRemove, safeSet, setRoom } from "../sim";
import { getRoomSession, roomFetch, setRoomSession } from "./roomSession";

export const LAB_CODE_KEY = "sfl:lab:code";
// 만료 뒤에도 돌아갈 기관 주소는 보존한다. 실습 중 표시·방 잠금과는 별개다.
const RETURN_CODE_KEY = "sfl:lab:return";
export const LAB_EVENT = "sfl:lab-session";

export function getLabCode(): string | null {
  return safeGet(LAB_CODE_KEY) || safeGet(RETURN_CODE_KEY) || null;
}

export function notifyLabSession() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(LAB_EVENT));
}

export function startLab(code: string) {
  const session = getRoomSession(code);
  if (!session) return;
  safeSet(LAB_CODE_KEY, code);
  safeRemove(RETURN_CODE_KEY);
  setRoom(String(session.room));
  notifyLabSession();
}

/** 만료·서버 거절: 실습 잠금을 풀고 기관 입장으로 돌아갈 주소만 남긴다. */
export function expireLab(code: string) {
  safeSet(RETURN_CODE_KEY, code);
  safeRemove(LAB_CODE_KEY);
  setRoomSession(code, null);
  clearRoom();
  notifyLabSession();
}

/** 학생이 명시적으로 다른 방을 고를 때는 신버전 모드도 해제한다. */
export function leaveLab(code: string) {
  setRoomSession(code, null);
  safeRemove(LAB_CODE_KEY);
  safeRemove(RETURN_CODE_KEY);
  clearRoom();
  notifyLabSession();
}

/** 기존 helper의 호출 모양을 유지하면서 학생 API만 방 토큰으로 보낸다. */
export async function labFetch(path: string, init: RequestInit = {}) {
  const code = getLabCode();
  if (!code) return fetch(path, init);
  // 토큰이 없는 동안은 구버전으로 폴백하거나 인증 없는 요청을 보내지 않는다.
  const session = getRoomSession(code);
  if (!session) {
    expireLab(code);
    throw new Error("BAD_TOKEN");
  }
  const res = await roomFetch(code, path.replace(/^\/api\//, "/api/v2/"), init);
  if (res.status === 401 && getRoomSession(code)?.token === session.token) expireLab(code);
  return res;
}
