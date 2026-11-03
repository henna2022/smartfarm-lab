"use client";

import type { EduDevice, EduReading } from "../eduSupabase";
import { getLabCode, labFetch, notifyLabSession } from "./labMode";
import { getRoomSession } from "./roomSession";

export type Trial = null | "internet" | "kit" | "choice";
type Readings = { device: EduDevice | null; readings: EduReading[]; live: boolean };
let cached: { key: string; at: number; pending: Promise<Readings> } | null = null;
let sensorTrial: { key: string; reason: Trial } | null = null;

function sessionKey() {
  const code = getLabCode();
  return code ? `${code}:${getRoomSession(code)?.token ?? ""}` : "";
}

export function setSensorTrial(reason: Trial) {
  sensorTrial = { key: sessionKey(), reason };
  notifyLabSession();
}

export function getSensorTrial(): Trial {
  return sensorTrial?.key === sessionKey() ? sensorTrial.reason : null;
}

/** 병렬 fetchRecentReadings·fetchDevice·진입 프로브를 한 요청으로 합친다. */
export function fetchLabReadings(): Promise<Readings> {
  const key = sessionKey();
  if (cached?.key === key && Date.now() - cached.at < 1000) return cached.pending;
  const pending = (async () => {
    const res = await labFetch("/api/readings", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`Readings HTTP ${res.status}`);
    const data = (await res.json()) as Readings;
    return {
      ...data,
      // v2 응답의 측정값에는 device_id가 없다. 기존 그래프·미러링에 키트 ID를 채운다.
      readings: data.device ? data.readings.map((row) => ({ ...row, device_id: data.device!.id })) : [],
    };
  })();
  cached = { key, at: Date.now(), pending };
  void pending.catch(() => { if (cached?.pending === pending) cached = null; });
  return pending;
}

export function invalidateLabReadings() {
  cached = null;
}

// hasFreshReading은 동기 함수다. 서버 live 판정을 반환한 배열에 연결한다.
export const readingLive = new WeakMap<EduReading[], boolean>();
