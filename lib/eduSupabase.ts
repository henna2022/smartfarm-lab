// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 교육용 Supabase 얇은 클라이언트 (실물 스마트팜 수업 전용)
//
//   ▸ @supabase/supabase-js 를 쓰지 않는다 — 학교망에서 웹소켓(Realtime)이
//     막히는 경우가 있어, 순수 REST(PostgREST) + 2초 폴링으로만 동작한다.
//   ▸ 환경변수 두 개가 모두 있어야 "실물 모드"가 켜진다:
//       NEXT_PUBLIC_EDU_SUPABASE_URL       (예: https://xxxx.supabase.co)
//       NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY  (anon public 키)
//   ▸ 없으면 eduConfigured()가 false → 각 화면은 기존 체험 모드 시뮬레이션으로
//     자동 폴백한다 (수업 안전망).
//   ▸ 스키마: supabase/schema.sql · 펌웨어: hexa-smart-farm/src/main.cpp
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// NEXT_PUBLIC_* 은 빌드 시점에 번들에 인라인된다 (동적 접근 불가 — 반드시 풀네임으로)
const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const EDU_KEY = process.env.NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY;

/** 실물 모드 가능 여부 — 환경변수 두 개가 모두 설정돼 있는가 */
export function eduConfigured(): boolean {
  return Boolean(EDU_URL && EDU_KEY);
}

// ━━━ 행 타입 (supabase/schema.sql과 1:1) ━━━
export interface EduReading {
  id: number;
  device_id: string;
  temp: number | null;
  hum: number | null;
  soil: number | null;
  created_at: string;
}

export interface EduDevice {
  id: string;
  led_on: boolean;
  fan_on: boolean; // 환기팬 켜기/끄기 토글
  // 워터펌프 1회 급수: true로 PATCH 하면 보드가 4초 급수 후 스스로 false로 되돌린다.
  // migration-002 이전 DB에는 컬럼이 없을 수 있음 → 읽기 폴백 시 false로 채운다.
  pump_on: boolean;
  updated_at: string;
}

// DB에서 막 내려온 행 — 구 스키마(migration-002 미적용)면 pump_on이 없다
type RawDevice = Omit<EduDevice, "pump_on"> & { pump_on?: boolean };

function normalizeDevice(row: RawDevice | undefined): EduDevice | null {
  if (!row) return null;
  return { ...row, pump_on: row.pump_on ?? false };
}

// pump_on 컬럼이 없는 구 DB를 한 번 감지하면 기억해 두고, 이후에는
// 곧바로 레거시 컬럼만 select 한다 (2초 폴링마다 400 응답을 반복하지 않기 위해)
let pumpColumnMissing = false;

/** DB에 pump_on 컬럼이 있다고 알려져 있는가 — false면 migration-002 실행 필요 */
export function pumpColumnAvailable(): boolean {
  return !pumpColumnMissing;
}

// ━━━ 서버 시계 오프셋 (PC 시계 스큐 보정) ━━━
// 학생 PC 시계가 빠르거나 느리면 created_at 기반 신선도 판정이 항상 실패/성공할 수 있다.
// 매 REST 응답의 Date 헤더(서버 현재 시각, 초 단위 정밀도)로 오프셋을 갱신해 둔다.
let serverClockOffsetMs = 0; // (서버 시각 − 로컬 시각)

/** 서버 시계 기준의 "지금" — Date 헤더 오프셋으로 보정된 epoch ms (보정 전엔 로컬 시각) */
export function serverNow(): number {
  return Date.now() + serverClockOffsetMs;
}

// ━━━ 공통 REST 호출 (타임아웃 5초, 실패 시 throw) ━━━
async function rest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!EDU_URL || !EDU_KEY) {
    throw new Error("교육용 Supabase 환경변수가 설정되지 않았어요.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${EDU_URL}/rest/v1/${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        apikey: EDU_KEY,
        Authorization: `Bearer ${EDU_KEY}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    // 응답 Date 헤더로 서버 시계 오프셋 갱신 (신선도 판정의 시계 스큐 보정용)
    const dateHeader = res.headers.get("date");
    if (dateHeader) {
      const serverMs = new Date(dateHeader).getTime();
      if (!isNaN(serverMs)) serverClockOffsetMs = serverMs - Date.now();
    }
    if (!res.ok) {
      throw new Error(`교육용 Supabase 응답 오류: HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 특정 보드의 최근 측정값을 시간 오름차순으로 가져온다 (기본 60개).
 * 그래프에 바로 넣을 수 있도록 오래된 것 → 최신 순으로 뒤집어서 반환.
 */
export async function fetchRecentReadings(
  deviceId: string,
  limit = 60
): Promise<EduReading[]> {
  const rows = await rest<EduReading[]>(
    `sensor_readings?device_id=eq.${encodeURIComponent(deviceId)}` +
      `&select=id,device_id,temp,hum,soil,created_at` +
      `&order=created_at.desc&limit=${limit}`
  );
  return rows.reverse();
}

const DEVICE_COLS = "id,led_on,fan_on,pump_on,updated_at";
const DEVICE_COLS_LEGACY = "id,led_on,fan_on,updated_at"; // migration-002 이전 DB용

/** 보드 한 대의 제어 상태(led_on·fan_on·pump_on)를 읽는다. 없으면 null. */
export async function fetchDevice(deviceId: string): Promise<EduDevice | null> {
  const query = (cols: string) =>
    rest<RawDevice[]>(`devices?id=eq.${encodeURIComponent(deviceId)}&select=${cols}`);

  if (!pumpColumnMissing) {
    try {
      const rows = await query(DEVICE_COLS);
      return normalizeDevice(rows[0]);
    } catch (err) {
      // pump_on 컬럼이 없는 구 DB면 PostgREST가 400을 던진다 → 레거시 컬럼으로 재시도.
      // 레거시 select까지 실패하면 진짜 네트워크/설정 문제 → 그대로 throw (기존 동작).
      const rows = await query(DEVICE_COLS_LEGACY).catch(() => {
        throw err; // 원래 오류를 보존해 상위의 실패 처리(체험 모드 폴백 등)로 넘긴다
      });
      pumpColumnMissing = true; // 이후 폴링은 곧장 레거시 컬럼으로
      return normalizeDevice(rows[0]);
    }
  }
  const rows = await query(DEVICE_COLS_LEGACY);
  return normalizeDevice(rows[0]);
}

// 액추에이터 공통 PATCH — 갱신된 행을 반환 (없으면 device_id가 시드에 없는 것).
// ESP32가 폴링(약 2초)으로 devices 행을 읽어 실물에 반영한다.
async function patchDevice(
  deviceId: string,
  body: Partial<Pick<EduDevice, "led_on" | "fan_on" | "pump_on">>
): Promise<EduDevice | null> {
  const rows = await rest<RawDevice[]>(
    `devices?id=eq.${encodeURIComponent(deviceId)}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(body),
    }
  );
  return normalizeDevice(rows[0]);
}

/** 실물 LED 켜기/끄기 — devices.led_on PATCH */
export function setDeviceLed(deviceId: string, on: boolean): Promise<EduDevice | null> {
  return patchDevice(deviceId, { led_on: on });
}

/** 실물 환기팬 켜기/끄기 — devices.fan_on PATCH */
export function setDeviceFan(deviceId: string, on: boolean): Promise<EduDevice | null> {
  return patchDevice(deviceId, { fan_on: on });
}

/**
 * 워터펌프 1회 급수 시작 — devices.pump_on을 true로 PATCH.
 * 보드가 4초 동안 급수한 뒤 스스로 pump_on을 false로 되돌린다(1회 급수 규약).
 * 앱은 폴링으로 false 복귀를 감지해 "급수 완료"를 표시하면 된다.
 * migration-002 미적용 DB에서는 400으로 실패한다 (호출 전 pumpColumnAvailable() 확인 권장).
 */
export function startDevicePump(deviceId: string): Promise<EduDevice | null> {
  return patchDevice(deviceId, { pump_on: true });
}

/** created_at → "몇 초 전인지" (음수 방지: PC와 서버 시계가 어긋나도 0으로 클램프) */
export function secondsSince(createdAt: string, now: number = Date.now()): number {
  const t = new Date(createdAt).getTime();
  if (isNaN(t)) return Infinity;
  return Math.max(0, Math.round((now - t) / 1000));
}

/**
 * 최근 60초 안에 들어온 측정값이 있는가 — 실물 모드 진입(프로브) 판정.
 * PC 시계가 빠른 경우에도 오판하지 않도록, 로컬 시각 대신
 * 직전 응답의 Date 헤더로 보정한 서버 시각(serverNow) 기준으로 판정한다.
 */
export function hasFreshReading(rows: EduReading[], windowSec = 60): boolean {
  const last = rows[rows.length - 1];
  return last != null && secondsSince(last.created_at, serverNow()) <= windowSec;
}
