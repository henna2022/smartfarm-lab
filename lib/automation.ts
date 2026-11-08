// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 4 미니 캡스톤 자동화 (/control/auto) — 읽기·저장·체험 모드 판단
//
//   ▸ 판단은 보드가 직접 한다(firmware/src/main.cpp autoStep). 화면은 기준값을 저장하고(/api/device),
//     보드가 측정값과 함께 보낸 실제 상태(sensor_readings light·led_on·fan_on·pump_ran)를 2초마다 읽는다.
//   ▸ 칸은 supabase/migration-011-automation.sql. 적용 전 DB 는 select 가 400 → AutoSchemaMissing.
//   ▸ decide() 는 펌웨어 autoStep 과 같은 규칙이다. 체험 모드(보드 없음)가 이것으로 흐름을 보여 준다.
//     규칙·숫자를 바꾸면 펌웨어도 같이 고친다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { DeviceApiError } from "./eduSupabase";
import { getLabCode, labFetch } from "./v2/labMode";
import { fetchLabReadings, invalidateLabReadings, setSensorTrial } from "./v2/labReadings";
import { activateStation } from "./sim";

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const EDU_KEY = process.env.NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY;

// ━━━ 펌웨어와 같은 숫자 (firmware/src/main.cpp) ━━━
export const AUTO_DEFAULTS = { light_th: 40, hum_th: 70, soil_th: 40 } as const;
export const AUTO_HYST = 3; // 끄는 쪽은 기준값에서 3%p 더 지나야 (경계에서 깜빡임 방지)
export const AUTO_PUMP_COOLDOWN_MS = 180_000; // 자동 급수 사이 최소 간격
export const AUTO_PUMP_MAX_RUNS = 3; // 흙이 젖지 않은 채 연속 자동 급수 한도
// 1회 급수 펌프 시간: firmware/include/config_edu.h PUMP_RUN_MS 와 같은 목록이다(한쪽을 바꾸면 같이 고친다).
// 1·6·9·14번 보드는 물을 끌어오는 힘이 약해 10초, 나머지는 4초 (2026-10-24 실물 확인)
const WEAK_PUMP_ROOMS = [1, 6, 9, 14];
export const pumpRunMs = (room: string | number): number => (WEAK_PUMP_ROOMS.includes(Number(room)) ? 10_000 : 4_000);
/** 마지막 측정값이 이보다 오래되면 보드가 꺼진 것으로 본다 (/api/device BOARD_OFF 와 같은 120초) */
export const FRESH_SEC = 120;

export interface Thresholds {
  light_th: number;
  hum_th: number;
  soil_th: number;
}
export type AutoSettings = Thresholds & { auto_on: boolean };

/** devices 행 — led_on·fan_on 은 수동 명령값(자동화 중에는 실제 상태와 다를 수 있다).
 *  window_open 은 신버전 창문 키트만 있다. 자동화 중 창문은 키트가 환기팬과 함께 여닫는다(firmware autoStep) */
export type AutoDevice = AutoSettings & { led_on: boolean; fan_on: boolean; window_open?: boolean };

/** sensor_readings 행 — 예전 펌웨어가 보낸 행은 새 칸이 null */
export interface AutoReading {
  hum: number | null;
  soil: number | null;
  light: number | null;
  led_on: boolean | null;
  fan_on: boolean | null;
  pump_ran: boolean | null;
  created_at: string;
}

/** migration-011 이 아직 적용되지 않은 DB (새 칸 select 가 400) */
export class AutoSchemaMissing extends Error {}

let clockOffsetMs = 0; // 서버 시각 − 이 PC 시각 (응답 Date 헤더로 맞춘다. PC 시계가 틀려도 꺼짐 판정이 맞게)

async function get<T>(path: string): Promise<T> {
  if (!EDU_URL || !EDU_KEY) throw new Error("교육용 Supabase 환경변수가 설정되지 않았어요.");
  const res = await fetch(`${EDU_URL}/rest/v1/${path}`, {
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
    headers: { apikey: EDU_KEY, Authorization: `Bearer ${EDU_KEY}` },
  });
  const serverMs = Date.parse(res.headers.get("date") ?? "");
  if (!isNaN(serverMs)) clockOffsetMs = serverMs - Date.now();
  if (res.status === 400) throw new AutoSchemaMissing(`HTTP ${res.status}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** 내 보드의 자동화 설정과 최근 측정값 5개(최신이 앞). 보드 행이 없으면 device 가 null. */
export async function fetchAutoState(deviceId: string): Promise<{ device: AutoDevice | null; readings: AutoReading[] }> {
  if (getLabCode()) {
    // 신버전: 방 토큰의 키트 하나(/api/v2/readings). 체험 모드 이유는 진행 보고(T-02)가 읽는다
    let data: Awaited<ReturnType<typeof fetchLabReadings>>;
    try {
      data = await fetchLabReadings();
    } catch (e) {
      setSensorTrial("internet");
      throw e;
    }
    setSensorTrial(data.device && data.live ? null : "kit");
    const d = data.device as (AutoDevice & Record<string, unknown>) | null;
    return {
      device: d && {
        auto_on: d.auto_on, light_th: d.light_th, hum_th: d.hum_th, soil_th: d.soil_th, led_on: d.led_on, fan_on: d.fan_on, window_open: d.window_open,
      },
      readings: data.readings.slice(0, 5) as unknown as AutoReading[],
    };
  }
  const id = encodeURIComponent(deviceId);
  const [devices, readings] = await Promise.all([
    get<AutoDevice[]>(`devices?id=eq.${id}&select=auto_on,light_th,hum_th,soil_th,led_on,fan_on`),
    get<AutoReading[]>(
      `sensor_readings?device_id=eq.${id}&select=hum,soil,light,led_on,fan_on,pump_ran,created_at&order=created_at.desc&limit=5`
    ),
  ]);
  return { device: devices[0] ?? null, readings };
}

/** 측정값이 몇 초 전 것인가 (서버 시각 기준, 음수는 0) */
export function readingAgeSec(createdAt: string): number {
  const t = Date.parse(createdAt);
  return isNaN(t) ? Infinity : Math.max(0, (Date.now() + clockOffsetMs - t) / 1000);
}

/** 기준값·자동화 스위치 저장 — /api/device 를 거친다(값 검사·요청 제한·꺼진 보드·잠금은 서버가). 거절이면 DeviceApiError. */
export async function saveAuto(deviceId: string, patch: Partial<AutoSettings>): Promise<AutoDevice | null> {
  const res = await labFetch("/api/device", {
    method: "POST",
    signal: AbortSignal.timeout(8000), // 서버는 자동화 켜기 때 측정값 확인(2초)과 PATCH(5초)를 차례로 한다
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(getLabCode() ? { patch } : { deviceId, patch }), // 신버전은 키트를 방 토큰으로 찾는다
  });
  if (!res.ok) {
    let body: { error?: string; waitMs?: number } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      /* 본문이 JSON 이 아니면 코드 없이 */
    }
    throw new DeviceApiError(`보드 제어 응답 오류: HTTP ${res.status}`, body.error, body.waitMs);
  }
  const rows = (await res.json()) as AutoDevice[];
  if (getLabCode()) invalidateLabReadings();
  return Array.isArray(rows) ? (rows[0] ?? null) : null;
}

// ━━━ 체험 모드 판단 — 펌웨어 autoStep 과 같은 규칙 ━━━
export interface AutoActuators {
  led: boolean;
  fan: boolean;
  lastPumpAt: number | null; // 마지막 급수 시각(ms)
  runs: number; // 흙이 젖지 않은 채 연속 자동 급수 횟수
}
export interface AutoSensors {
  light: number | null; // 조도센서가 없으면 null → LED 규칙은 쉰다
  hum: number;
  soil: number;
}

export function decide(prev: AutoActuators, s: AutoSensors, th: Thresholds, now: number): { next: AutoActuators; pumped: boolean } {
  let { led, fan, lastPumpAt, runs } = prev;
  let pumped = false;
  // 끄는 값은 0~100 안으로 자른다(펌웨어와 같게). 안 자르면 밝기 기준 98 은 101%, 습도 기준 2 는 -1% 라 영영 안 꺼진다
  if (s.light != null) {
    if (s.light < th.light_th) led = true;
    else if (s.light >= Math.min(th.light_th + AUTO_HYST, 100)) led = false;
  }
  if (s.hum > th.hum_th) fan = true;
  else if (s.hum <= Math.max(th.hum_th - AUTO_HYST, 0)) fan = false;
  if (s.soil >= Math.min(th.soil_th + AUTO_HYST, 100)) runs = 0;
  if (s.soil < th.soil_th && runs < AUTO_PUMP_MAX_RUNS && (lastPumpAt == null || now - lastPumpAt >= AUTO_PUMP_COOLDOWN_MS)) {
    runs += 1;
    lastPumpAt = now;
    pumped = true;
  }
  return { next: { led, fan, lastPumpAt, runs }, pumped };
}

// ━━━ 완료 기록 ━━━
// 완료 조건: 자동화를 켜고, 기준값을 한 번 이상 바꿔 저장했다(실물·체험 같은 규칙).
// 허브의 STEP 4 「연결됨」과 4/4(→ AI 성능 대결)가 이 스테이션 상태를 본다. 「이 방 초기화」가 함께 지운다.
export function markAutoDone(room: string, payload: AutoSettings): void {
  activateStation(room, "auto", { ...payload });
}
