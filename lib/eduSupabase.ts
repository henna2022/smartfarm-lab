// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 교육용 Supabase 얇은 클라이언트 (실물 스마트팜 수업 전용)
//
//   ▸ @supabase/supabase-js 를 쓰지 않는다 — 학교망에서 웹소켓(Realtime)이
//     막히는 경우가 있어, 순수 REST(PostgREST) + 2초 폴링으로만 동작한다.
//   ▸ 환경변수 두 개가 모두 있어야 "실물 모드"가 켜진다:
//       NEXT_PUBLIC_EDU_SUPABASE_URL       (예: https://xxxx.supabase.co)
//       NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY  (anon public 키)
//   ▸ 없으면 eduConfigured()가 false → 각 화면은 기존 가상 시뮬레이션으로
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
  fan_on: boolean;
  updated_at: string;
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

/** 보드 한 대의 제어 상태(led_on 등)를 읽는다. 없으면 null. */
export async function fetchDevice(deviceId: string): Promise<EduDevice | null> {
  const rows = await rest<EduDevice[]>(
    `devices?id=eq.${encodeURIComponent(deviceId)}&select=id,led_on,fan_on,updated_at`
  );
  return rows[0] ?? null;
}

/**
 * 실물 LED 켜기/끄기 — devices.led_on을 PATCH 하면
 * ESP32가 폴링(약 2초)으로 읽어서 실제 LED를 켠다/끈다.
 * 갱신된 행을 반환 (없으면 device_id가 시드에 없는 것).
 */
export async function setDeviceLed(
  deviceId: string,
  on: boolean
): Promise<EduDevice | null> {
  const rows = await rest<EduDevice[]>(
    `devices?id=eq.${encodeURIComponent(deviceId)}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ led_on: on }),
    }
  );
  return rows[0] ?? null;
}

/** created_at → "몇 초 전인지" (음수 방지: PC와 서버 시계가 어긋나도 0으로 클램프) */
export function secondsSince(createdAt: string, now: number = Date.now()): number {
  const t = new Date(createdAt).getTime();
  if (isNaN(t)) return Infinity;
  return Math.max(0, Math.round((now - t) / 1000));
}

/** 최근 60초 안에 들어온 측정값이 있는가 — 실물 모드 진입(프로브) 판정 */
export function hasFreshReading(rows: EduReading[], windowSec = 60): boolean {
  const last = rows[rows.length - 1];
  return last != null && secondsSince(last.created_at) <= windowSec;
}
