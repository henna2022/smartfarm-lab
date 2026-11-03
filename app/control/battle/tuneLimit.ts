"use client";

// ━━━ 「내 AI 성능 검토하기」 제한 시간 ━━━
//   ▸ 몇 분인지는 선생님이 /teacher 에서 고른다(/api/tune-limit, migration-013). 표가 없거나 못 읽으면 5분.
//   ▸ 언제부터인지는 이 PC 가 검토 화면에 처음 들어온 때. 방·날짜(한국 날짜)별로 브라우저에 남겨 새로고침해도 이어진다.
//     키에 방 이름표(:<방>)를 붙여 「이 방 초기화」가 함께 지운다.
import { getLabCode, labFetch } from "@/lib/v2/labMode";
import { useEffect, useState } from "react";
import { safeGet, safeSet } from "@/lib/sim";

// 1분 단위 3~15분. 서버 쪽 같은 값: app/api/tune-limit/route.ts · supabase/migration-013-class-settings.sql check
export const TUNE_MIN_MINUTES = 3;
export const TUNE_MAX_MINUTES = 15;
export const DEFAULT_TUNE_MINUTES = 5;
export const isTuneMinutes = (m: unknown): m is number =>
  Number.isInteger(m) && (m as number) >= TUNE_MIN_MINUTES && (m as number) <= TUNE_MAX_MINUTES;

export async function fetchTuneMinutes(): Promise<{ minutes: number; tableMissing: boolean } | null> {
  try {
    const res = await labFetch("/api/tune-limit", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const data = (await res.json()) as { minutes?: number; tableMissing?: boolean };
    const m = isTuneMinutes(data.minutes) ? data.minutes : DEFAULT_TUNE_MINUTES;
    return { minutes: m, tableMissing: !!data.tableMissing };
  } catch {
    return null;
  }
}

/** 선생님 화면에서 바꾸기. 돌려주는 값은 화면이 문구를 고르는 코드 */
export async function postTuneMinutes(pin: string, minutes: number): Promise<"OK" | string> {
  // 신버전 설정 쓰기는 /t에서 staffFetch로 한다. 구버전 PIN 경로로 우회하지 않는다.
  if (getLabCode()) return "FORBIDDEN";
  try {
    const res = await fetch("/api/tune-limit", {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: pin.trim(), minutes }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return res.ok && data.ok ? "OK" : (data.error ?? `HTTP_${res.status}`);
  } catch {
    return "NETWORK";
  }
}

const startKey = (room: string) => `dg_tune_start:${room}`;
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

/** 오늘 이 방이 검토 화면에 처음 들어온 시각(ms). 없으면 지금으로 적는다 */
export function tuneStart(room: string): number {
  try {
    const v = JSON.parse(safeGet(startKey(room)) ?? "null") as { day?: string; at?: number } | null;
    if (v?.day === today() && typeof v.at === "number" && v.at <= Date.now()) return v.at;
  } catch {
    /* 깨진 값은 새로 적는다 */
  }
  return restartTune(room);
}

/** 교사용 방 테스트 모드의 「타이머 다시 시작」 */
export function restartTune(room: string): number {
  const at = Date.now();
  safeSet(startKey(room), JSON.stringify({ day: today(), at }));
  return at;
}

/** 남은 시간(ms, 0 이상). start 가 바뀌면 다시 잰다 */
export function useTuneLeft(start: number | null, minutes: number): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (start == null) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [start]);
  return start == null || now == null ? null : Math.max(0, start + minutes * 60_000 - now);
}

export const fmtLeft = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
