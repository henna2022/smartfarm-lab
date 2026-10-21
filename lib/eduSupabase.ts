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
//   ▸ 스키마: supabase/schema.sql · 펌웨어: firmware/src/main.cpp
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import type { Lang } from "./lang";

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
  // LCD 1행 표시 텍스트: 앱이 넣으면 보드가 1602 LCD에 표시(ASCII 16자 제한은 보드가 정제).
  // null/빈 값이면 기본 타이틀. migration-003 이전 DB에는 컬럼이 없다 → 읽기 폴백 시 null.
  lcd_name: string | null;
  // GPIO 탐구: 앱이 핀 번호를 넣으면 보드가 화이트리스트 핀만 잠깐 펄스 주고
  // 스스로 null로 되돌린다(pump_on과 같은 1회성 규약). migration-003 이전 DB에는 없다.
  probe_pin: number | null;
  updated_at: string;
  // 명령 시각(migration-010). 보드는 pump_on 만 되돌려 이 값이 남고, 매분 정리·선생님 초기화(서비스 키)는 함께 비운다(null).
  // migration-010 전 DB 에는 칸이 없어 undefined 다
  cmd_at?: string | null;
}

// DB에서 막 내려온 행 — 구 스키마면 pump_on(migration-002)·lcd_name·probe_pin(migration-003)이 없다
type RawDevice = Omit<EduDevice, "pump_on" | "lcd_name" | "probe_pin"> & {
  pump_on?: boolean;
  lcd_name?: string | null;
  probe_pin?: number | null;
};

function normalizeDevice(row: RawDevice | undefined): EduDevice | null {
  if (!row) return null;
  return {
    ...row,
    pump_on: row.pump_on ?? false,
    lcd_name: row.lcd_name ?? null,
    probe_pin: row.probe_pin ?? null,
  };
}

// 컬럼이 없는 구 DB를 한 번 감지하면 기억해 두고, 이후에는 곧바로 있는 컬럼만
// select 한다 (2초 폴링마다 400 응답을 반복하지 않기 위해 — 펌웨어의 3단계 폴백과 동일)
let pumpColumnMissing = false;
let exploreColumnsMissing = false; // lcd_name·probe_pin (migration-003)
let cmdColumnMissing = false; // cmd_at (migration-010)

/** DB에 pump_on 컬럼이 있다고 알려져 있는가 — false면 migration-002 실행 필요 */
export function pumpColumnAvailable(): boolean {
  return !pumpColumnMissing;
}

/** DB에 lcd_name·probe_pin 컬럼이 있다고 알려져 있는가 — false면 migration-003 실행 필요 */
export function exploreColumnsAvailable(): boolean {
  return !exploreColumnsMissing;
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
      const err = new Error(`교육용 Supabase 응답 오류: HTTP ${res.status}`) as Error & {
        status?: number;
      };
      err.status = res.status; // 아래 컬럼 폴백이 "스키마 문제(4xx)"와 "일시 오류"를 가른다
      throw err;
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

/**
 * SELECT 콘솔 심화(F7, count(*)) 전용 — 실물 모드의 진짜 개수 조회.
 * 폴링 캐시(fetchRecentReadings)는 최근 60개로 잘려 있어(limit), 그걸로 세면 실제
 * 총 행 수보다 작게 나올 수 있다 — count(*)의 취지(2초마다 쌓이는 증거)를 지키려면
 * 진짜 총 개수를 다시 물어봐야 한다. rest()와 같은 anon-key REST 방식(같은 두
 * NEXT_PUBLIC_* 환경변수)을 그대로 따른다 — 쓰기가 아니라 읽기라 서버를 거칠 필요가 없다.
 * rest()를 쓰지 않는 이유: 이 함수는 응답 본문이 아니라 content-range 헤더(총 개수)를
 * 읽어야 하는데 rest()는 JSON 본문만 돌려준다.
 */
export async function fetchDeviceReadingCount(deviceId: string): Promise<number> {
  if (!EDU_URL || !EDU_KEY) {
    throw new Error("교육용 Supabase 환경변수가 설정되지 않았어요.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `${EDU_URL}/rest/v1/sensor_readings?device_id=eq.${encodeURIComponent(deviceId)}` +
        `&select=id&limit=1`,
      {
        signal: controller.signal,
        headers: {
          apikey: EDU_KEY,
          Authorization: `Bearer ${EDU_KEY}`,
          Prefer: "count=exact",
        },
      }
    );
    if (!res.ok) throw new Error(`교육용 Supabase 응답 오류: HTTP ${res.status}`);
    const range = res.headers.get("content-range"); // 형식: "0-0/137"
    const total = range ? Number(range.split("/")[1]) : NaN;
    return Number.isFinite(total) ? total : 0;
  } finally {
    clearTimeout(timer);
  }
}

/** 없는 컬럼을 select 했을 때 PostgREST 가 주는 응답인가 (4xx).
 *  네트워크 끊김·타임아웃·5xx 는 스키마와 무관하므로 "migration 미적용"으로 확정하면 안 된다 —
 *  한 번의 일시 오류로 latch 가 박히면 멀쩡한 DB 에서도 STEP 3 ②③ 이 수업 내내 잠긴다. */
function isSchemaError(e: unknown): boolean {
  const st = (e as { status?: number } | null)?.status;
  return typeof st === "number" && st >= 400 && st < 500;
}

// 3단계 폴백 셀렉트 (펌웨어 firmware/src/main.cpp와 같은 구성)
//   tier 0: migration-003 이후 전체 / tier 1: migration-002까지 / tier 2: 최초 스키마
const DEVICE_COLS_FULL = "id,led_on,fan_on,pump_on,lcd_name,probe_pin,updated_at";
const DEVICE_COLS_PUMP = "id,led_on,fan_on,pump_on,updated_at"; // migration-003 이전 DB용
const DEVICE_COLS_LEGACY = "id,led_on,fan_on,updated_at"; // migration-002 이전 DB용

/** 보드 한 대의 제어 상태(led_on·fan_on·pump_on·lcd_name·probe_pin)를 읽는다. 없으면 null. */
export async function fetchDevice(deviceId: string): Promise<EduDevice | null> {
  const query = (cols: string) =>
    rest<RawDevice[]>(`devices?id=eq.${encodeURIComponent(deviceId)}&select=${cols}`);

  // 없는 컬럼을 select 하면 PostgREST가 400을 던진다 → 한 단계 좁은 컬럼으로 재시도.
  // 마지막 폴백까지 실패하면 진짜 네트워크/설정 문제 → 원래 오류를 보존해 throw.
  if (!cmdColumnMissing && !exploreColumnsMissing && !pumpColumnMissing) {
    try {
      const rows = await query(`${DEVICE_COLS_FULL},cmd_at`);
      return normalizeDevice(rows[0]);
    } catch (err) {
      if (!isSchemaError(err)) throw err; // 일시 오류면 다음 폴링이 다시 시도한다
      cmdColumnMissing = true; // migration-010 미적용 — 아래 단계로
    }
  }
  if (!exploreColumnsMissing && !pumpColumnMissing) {
    try {
      const rows = await query(DEVICE_COLS_FULL);
      return normalizeDevice(rows[0]);
    } catch (err) {
      try {
        const rows = await query(DEVICE_COLS_PUMP);
        // migration-003 미적용으로 **확정**하는 것은 4xx(스키마 오류)일 때만.
        //   일시 오류였다면 다음 폴링이 다시 전체 컬럼을 시도한다.
        if (isSchemaError(err)) exploreColumnsMissing = true;
        return normalizeDevice(rows[0]);
      } catch {
        const rows = await query(DEVICE_COLS_LEGACY).catch(() => {
          throw err; // 원래 오류를 보존해 상위의 실패 처리(체험 모드 폴백 등)로 넘긴다
        });
        if (isSchemaError(err)) {
          exploreColumnsMissing = true;
          pumpColumnMissing = true; // migration-002도 미적용 — 이후 폴링은 곧장 레거시 컬럼으로
        }
        return normalizeDevice(rows[0]);
      }
    }
  }
  if (!pumpColumnMissing) {
    try {
      const rows = await query(DEVICE_COLS_PUMP);
      return normalizeDevice(rows[0]);
    } catch (err) {
      const rows = await query(DEVICE_COLS_LEGACY).catch(() => {
        throw err;
      });
      if (isSchemaError(err)) pumpColumnMissing = true;
      return normalizeDevice(rows[0]);
    }
  }
  const rows = await query(DEVICE_COLS_LEGACY);
  return normalizeDevice(rows[0]);
}

// ━━━ 교사 화면 보드 현황판(/teacher) — 15대를 한 번에 읽는다 (anon 읽기만, 쓰기 없음) ━━━
/** 모든 보드의 devices 행 (id 순). 구 스키마면 좁은 컬럼으로 한 번 더 시도한다. */
export async function fetchAllDevices(): Promise<EduDevice[]> {
  const query = (cols: string) => rest<RawDevice[]>(`devices?select=${cols}&order=id`);
  const rows = await query(DEVICE_COLS_FULL).catch(() => query(DEVICE_COLS_LEGACY));
  return rows.map((r) => normalizeDevice(r)!);
}

/** 최근 windowSec 초 안에 들어온 모든 보드의 측정값 (최신순). 현황판이 방별 최신 1행으로 줄인다.
 *  보드 15대 × 실측 8초 간격이면 180초에 약 340행이라 limit 500 안에 든다. */
export async function fetchRecentReadingsAll(windowSec = 180): Promise<EduReading[]> {
  const since = new Date(serverNow() - windowSec * 1000).toISOString();
  return rest<EduReading[]>(
    `sensor_readings?select=id,device_id,temp,hum,soil,created_at&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=500`
  );
}

// 액추에이터·탐구 공통 쓰기 — 갱신된 행을 반환 (없으면 device_id가 시드에 없는 것).
// ESP32가 폴링으로 devices 행을 읽어 실물에 반영한다. 설정은 3초(CONTROL_POLL_MS)지만
// 루프가 전부 블로킹이라 실측 반응은 보통 5~16초다 (2026-07-26 esp32-01 실측).
//
// 읽기(폴링)와 달리 쓰기는 Supabase 로 직접 보내지 않고 우리 서버(/api/device)를
// 거친다 — anon 키가 브라우저 번들에 그대로 들어 있어, 직접 PATCH 구조에서는
// 개발자도구로 아무 방 보드나 조작할 수 있기 때문이다. 서버가 값·핀 번호를 검증하고
// 요청 수를 제한하며, 서비스 키를 넣으면 DB 쪽 anon 쓰기까지 잠글 수 있다
// (supabase/migration-005-lockdown.sql).
/**
 * /api/device 가 거절할 때 이유를 담아 던지는 오류 — 화면이 원인별로 다른 안내를
 * 보여줄 수 있게(특히 PUMP_COOLDOWN: 서버가 펌프 쿨다운 중이라 걸렀다는 뜻이지
 * "인터넷을 확인하라"는 안내와는 다르다) code·waitMs 를 함께 들고 다닌다.
 */
export class DeviceApiError extends Error {
  code?: string;
  waitMs?: number;
  constructor(message: string, code?: string, waitMs?: number) {
    super(message);
    this.name = "DeviceApiError";
    this.code = code;
    this.waitMs = waitMs;
  }
}

/** 교사용 방 보드(esp32-00)를 테스트 모드가 없는 PC에서 움직이려다 거절(TEACHER_ONLY)됐을 때의 안내.
 *  인터넷 문제가 아니므로 화면은 「인터넷 확인」 대신 이 문구를 보인다. 다른 오류면 null.
 *  0번 방을 없앤 뒤(2026-10-21) 학생 화면은 esp32-00 에 명령을 보내지 않아 나올 길이 없다. 서버 TEACHER_ONLY 안전장치의 짝이라 남김. */
export function teacherOnlyText(e: unknown, lang: Lang): string | null {
  if (!(e instanceof DeviceApiError) || e.code !== "TEACHER_ONLY") return null;
  return lang === "en"
    ? "The teacher-room board only moves on a PC with test mode on. Turn test mode on again in /teacher."
    : "교사용 방 보드는 테스트 모드를 켠 PC에서만 움직여요. /teacher에서 테스트 모드를 다시 켜 주세요.";
}

/** 명령이 서버에서 보내기 전에 거절된 이유(측정값 끊김·측정값 확인 실패·수업 밖 잠금) 안내. 다른 오류면 null.
 *  BOARD_OFF 를 「꺼짐」으로 단정하지 않고 온습도 센서 선을 함께 적는 이유: 펌웨어는 DHT 읽기에 실패하면 측정값을 아예
 *  보내지 않아, 보드가 켜져 있어도 서버에는 꺼진 보드로 보인다(firmware/src/main.cpp loop, 펌웨어 후속 과제).
 *  what="probe"(GPIO 탐구 23번)는 학생이 아직 23번이 무엇을 움직이는지 모르므로 물·펌프를 드러내지 않는다. */
export function pumpRefusalText(e: unknown, lang: Lang, what: "pump" | "probe" = "pump"): string | null {
  if (!(e instanceof DeviceApiError)) return null;
  if (e.code === "BOARD_OFF") {
    if (what === "probe")
      return lang === "en"
        ? "No readings have come from the board for over 2 minutes, so the pin 23 signal wasn't sent. Check its power, WiFi and temperature sensor wire."
        : "보드에서 측정값이 2분 넘게 오지 않아 23번 신호를 보내지 않았어요. 보드 전원과 WiFi, 온습도 센서 선을 확인해 주세요.";
    return lang === "en"
      ? "No readings have come from the board for over 2 minutes, so it didn't water. Check its power, WiFi and temperature sensor wire."
      : "보드에서 측정값이 2분 넘게 오지 않아 물을 주지 않았어요. 보드 전원과 WiFi, 온습도 센서 선을 확인해 주세요.";
  }
  if (e.code === "CHECK_FAILED")
    return lang === "en"
      ? "Couldn't check the board's status, so nothing was sent. Press again in a moment."
      : "보드 상태를 확인하지 못해 보내지 않았어요. 잠시 뒤 다시 눌러 주세요.";
  // EDU_PUMP_LOCK 은 펌프뿐 아니라 LED·팬·LCD·탐구 핀처럼 켜는 쪽 명령을 모두 잠근다
  if (e.code === "PUMP_LOCKED")
    return lang === "en" ? "Board controls are locked right now. Please tell your teacher." : "지금은 보드 조작이 잠겨 있어요. 선생님께 알려 주세요.";
  return null;
}

// 서버(/api/device)가 상류에 보내기 전에 거절한 이유들. 이때는 물·펄스가 확실히 안 나갔다(CHECK_FAILED 는 PATCH 전 측정값 확인 실패,
// PUMP_COOLDOWN 은 다른 화면의 펌프 명령 뒤 55초 안이라 거절). 화면은 보내기 전에 찍은 급수 시각을 되돌려, 서버가 알려 준 초가 지나면 다시 보낼 수 있다.
// 시간 초과·네트워크 오류·PATCH 상류 오류(UPSTREAM_ERROR·FETCH_FAILED)는 나갔는지 모르므로 넣지 않는다
const REFUSED_BEFORE_SEND = new Set(["BOARD_OFF", "PUMP_LOCKED", "TEACHER_ONLY", "RATE_LIMITED", "BAD_PATCH", "CHECK_FAILED", "PUMP_COOLDOWN"]);
export const refusedBeforeSend = (e: unknown) => e instanceof DeviceApiError && REFUSED_BEFORE_SEND.has(e.code ?? "");

async function patchDevice(
  deviceId: string,
  body: Partial<Pick<EduDevice, "led_on" | "fan_on" | "pump_on" | "lcd_name" | "probe_pin">>
): Promise<EduDevice | null> {
  // 서버는 펌프 명령 때 측정값 확인(2초)과 PATCH(5초)를 차례로 한다. 브라우저가 먼저 끊으면 실제로는 나간 명령을
  // 「전송 실패」로 보이므로 둘을 합친 것보다 길게 기다린다
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch("/api/device", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, patch: body }),
    });
    if (!res.ok) {
      let code: string | undefined;
      let waitMs: number | undefined;
      try {
        const errBody = (await res.json()) as { error?: string; waitMs?: number };
        code = errBody?.error;
        waitMs = errBody?.waitMs;
      } catch {
        /* 본문이 JSON이 아니면 코드 없이 그냥 던진다 */
      }
      throw new DeviceApiError(`보드 제어 응답 오류: HTTP ${res.status}`, code, waitMs);
    }
    const rows = (await res.json()) as RawDevice[];
    return normalizeDevice(Array.isArray(rows) ? rows[0] : undefined);
  } finally {
    clearTimeout(timer);
  }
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

/**
 * LCD 1행 텍스트 설정 — devices.lcd_name PATCH.
 * 보드가 폴링으로 읽어 1602 LCD에 표시한다 — 실측 반응 5~16초 (ASCII·16자 제한은 보드가 정제).
 * null을 넣으면 기본 타이틀로 되돌아간다.
 * migration-003 미적용 DB에서는 400으로 실패한다 (호출 전 exploreColumnsAvailable() 확인 권장).
 */
export function setDeviceLcdName(
  deviceId: string,
  name: string | null
): Promise<EduDevice | null> {
  return patchDevice(deviceId, { lcd_name: name });
}

/**
 * GPIO 탐구 신호 — devices.probe_pin PATCH.
 * 보드가 화이트리스트 핀만 잠깐 펄스 주고 스스로 null로 되돌린다(1회성 규약).
 * migration-003 미적용 DB에서는 400으로 실패한다 (호출 전 exploreColumnsAvailable() 확인 권장).
 */
export function sendProbePin(deviceId: string, pin: number): Promise<EduDevice | null> {
  return patchDevice(deviceId, { probe_pin: pin });
}

// ━━━ 방별 리더보드 (room_scores — migration-003) ━━━
//   ▸ STEP 2 홀드아웃 평가가 끝나면 방의 최고 검증 정확도를 upsert 하고,
//     허브의 선생님용 리더보드가 폴링으로 읽는다.
//   ▸ migration-003 이전 DB에는 테이블이 없다 → PostgREST가 4xx를 던진다.
//     한 번 감지하면 기억해 두고 이후 호출은 조용히 건너뛴다
//     (exploreColumnsMissing과 같은 기능 감지 패턴 — 오류 UI 없음).

export interface RoomScoreRow {
  room: number; // 방 번호 1~15
  val_acc: number | null; // 검증 정확도 (0~1)
  samples: number | null; // 학습에 쓴 샘플 수
  updated_at: string;
}

// "표가 없다"는 판정은 **기간제**다. 예전에는 4xx 한 번이면 모듈 전역으로 영구히 박혀,
//   일시적인 400 하나로 선생님 화면의 폴링이 세션 내내 멈추고(요청 자체가 안 나갔다)
//   화면은 「migration-003 을 실행하세요」라는 틀린 조치를 고정했다. 하드 새로고침 말고는
//   되돌릴 길이 없었다. 이제 이 시간이 지나면 한 번 더 시험한다 — 진짜로 없는 DB 는
//   그때 다시 4xx 로 답해 그대로 잠기므로, 오류 UI 없이 조용히 넘어가는 성질은 유지된다.
const ROOM_SCORES_RETRY_MS = 60_000;
let roomScoresMissingAt = 0;

function roomScoresMissing(): boolean {
  return roomScoresMissingAt > 0 && Date.now() - roomScoresMissingAt < ROOM_SCORES_RETRY_MS;
}

/** DB에 room_scores 테이블이 있다고 알려져 있는가 — false면 migration-003 실행 필요 */
export function roomScoresAvailable(): boolean {
  return !roomScoresMissing();
}

// 테이블/스키마가 없어서 난 4xx만 "미설치"로 기억한다 (네트워크 순단은 다음에 재시도)
function markRoomScoresMissing(err: unknown) {
  const msg = err instanceof Error ? err.message : "";
  if (/HTTP (400|404|406)/.test(msg)) roomScoresMissingAt = Date.now();
}

/**
 * 리더보드 전체를 검증 정확도 내림차순으로 읽는다.
 * 미설정·미설치·오류면 null (호출부는 오류 UI 없이 마지막 값을 유지하면 된다).
 */
export async function fetchRoomScores(): Promise<RoomScoreRow[] | null> {
  if (!eduConfigured() || roomScoresMissing()) return null;
  try {
    // 2차 정렬 키(room.asc)가 없으면 동점 방들의 순서를 Postgres 가 정하는 대로 받는다 —
    //   한 방이 기록을 다시 올려 행이 갱신되면 물리적 순서가 바뀌어, 화면의 1등 강조가
    //   갱신 때마다 다른 방으로 옮겨 다닌다(홀드아웃 8장이라 동점이 기본값이다).
    return await rest<RoomScoreRow[]>(
      "room_scores?select=room,val_acc,samples,updated_at" +
        "&order=val_acc.desc.nullslast,room.asc&limit=15"
    );
  } catch (err) {
    markRoomScoresMissing(err);
    return null;
  }
}

/**
 * 방의 기록이 기존보다 좋을 때만 upsert 한다 (최고 기록 유지).
 * valAccPct 는 %(0~100) — DB에는 0~1 real 로 저장한다 (migration-003 규약).
 * 성공적으로 "새 기록"을 올렸을 때만 true. 실패·미설치·기존 기록 이하는 false (조용히).
 *
 * 읽기(fetchRoomScores)와 달리 쓰기는 Supabase 로 직접 보내지 않고 우리 서버
 * (/api/score)를 거친다 — anon 키가 브라우저 번들에 그대로 있어, 직접 upsert
 * 구조에서는 개발자도구로 학습 없이 아무 방이나 100% 로 올릴 수 있기 때문이다.
 * 서버가 방 번호·정확도·표본 수를 검증하고 요청 수를 제한하며, 서비스 키를 넣으면
 * DB 쪽 anon 쓰기까지 잠글 수 있다 (supabase/migration-006-scores-lockdown.sql).
 */
export async function upsertRoomScoreIfBetter(
  room: number,
  valAccPct: number,
  samples: number
): Promise<boolean> {
  if (!eduConfigured() || roomScoresMissing()) return false;
  if (!Number.isInteger(room) || room < 1 || room > 15) return false;
  const controller = new AbortController();
  // /api/score 는 상류(Supabase)를 순서대로 두 번(GET 확인 → POST 저장) 부르고, 각각
  // 독립된 5000ms 타임아웃을 쓴다(app/api/score/route.ts upstream()) — 최악의 경우
  // 서버 쪽에서만 약 10초가 걸릴 수 있다. 여기를 5000ms로 두면 상류가 느려질 때
  // (교실 15개 방이 몰리는 순간 등) 클라이언트가 서버보다 먼저 포기해, 실제로는
  // 정상적으로 저장된 새 기록도 학생 화면엔 조용히 "실패"로만 보인다. 서버 최악
  // 시간보다 넉넉히 길게 잡아 그 사이에 끊지 않는다.
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch("/api/score", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, valAccPct, samples }),
    });
    if (!res.ok) return false; // 오류 UI 없음 — 수업 흐름 우선 (기존 동작 그대로)
    const data = (await res.json()) as { posted?: boolean; tableMissing?: boolean };
    // migration-003 미적용 DB — 한 번 알면 이후 호출은 조용히 건너뛴다
    if (data.tableMissing) roomScoresMissingAt = Date.now();
    return data.posted === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ━━━ 캡스톤 「자동 스마트팜 대결」 순위 (room_farm_scores, migration-008) ━━━
//   리더보드와 같은 구조: 읽기는 anon 직접, 쓰기는 서버(/api/farm-score) 경유.
//   "표가 없다" 판정도 같은 기간제(ROOM_SCORES_RETRY_MS)다.
export interface FarmScoreRow {
  room: number;
  disease_score: number | null; // 병해 대결: 지킨 포기 − 헛걸음 (0~100)
  growth_score: number | null; // 생육 대결: 가상 순수익(원)
  mode?: "disease" | "ripe" | null; // 모델 모드 — 모드가 다르면 순위를 따로 매긴다
  updated_at: string;
}
let farmScoresMissingAt = 0;
const farmScoresMissing = () =>
  farmScoresMissingAt > 0 && Date.now() - farmScoresMissingAt < ROOM_SCORES_RETRY_MS;

/** DB에 room_farm_scores 표가 있다고 알려져 있는가 — false면 migration-008 실행 필요 */
export function farmScoresAvailable(): boolean {
  return !farmScoresMissing();
}

export async function fetchFarmScores(): Promise<FarmScoreRow[] | null> {
  if (!eduConfigured() || farmScoresMissing()) return null;
  try {
    return await rest<FarmScoreRow[]>(
      "room_farm_scores?select=room,disease_score,growth_score,mode,updated_at&order=room.asc&limit=15"
    );
  } catch (err) {
    if (/HTTP (400|404|406)/.test(err instanceof Error ? err.message : "")) farmScoresMissingAt = Date.now();
    return null;
  }
}

/** 대결 한 판을 올린다 — 점수가 아니라 규칙·모델 성적을 보내고 서버가 다시 계산한다.
 *  "posted" = 순위표에 올라감, "badToken" = 자리 코드 확인이 지났거나 틀림, "failed" = 실패·미설치(조용히) */
export async function postFarmScore(body: {
  room: number;
  kind: "disease" | "growth";
  token: string;
  rules: { condition: string; condition2?: string; action: string }[];
  skill: { target: string; pos: number; posHit: number; neg: number; negFalse: number; holds: number };
}): Promise<"posted" | "badToken" | "failed"> {
  if (!eduConfigured() || farmScoresMissing()) return "failed";
  try {
    const res = await fetch("/api/farm-score", {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { posted?: boolean; tableMissing?: boolean; error?: string };
    if (data.tableMissing) farmScoresMissingAt = Date.now();
    if (data.error === "BAD_TOKEN") return "badToken";
    return res.ok && data.posted === true ? "posted" : "failed";
  } catch {
    return "failed";
  }
}

// ━━━ 캡스톤 ③ AI 공통 시험 (class_challenge · challenge_results, migration-009) ━━━
//   시험(사진·마감 여부)은 anon 직접 읽기(정답 칸은 DB 가 막는다). 답안·채점·순위·정답은
//   전부 /api/challenge — 마감 전에는 점수와 정답을 주지 않는다.
export interface ChallengeMeta {
  id: number;
  mode: "leaf" | "ripeness";
  created_at: string;
  closed_at: string | null; // 선생님이 마감한 시각 — 그 뒤에만 점수·정답이 나온다
}
let challengeMissingAt = 0;
const challengeMissing = () =>
  challengeMissingAt > 0 && Date.now() - challengeMissingAt < ROOM_SCORES_RETRY_MS;

/** DB에 공통 시험 표가 있다고 알려져 있는가 — false면 migration-009 실행 필요 */
export function challengeAvailable(): boolean {
  return !challengeMissing();
}

async function challengeRest<T>(path: string): Promise<T | undefined> {
  if (!eduConfigured() || challengeMissing()) return undefined;
  try {
    return await rest<T>(path);
  } catch (err) {
    if (/HTTP (400|404|406)/.test(err instanceof Error ? err.message : "")) challengeMissingAt = Date.now();
    return undefined;
  }
}

/** 가장 최근 시험(사진 빼고). null = 아직 시험 없음, undefined = 읽기 실패·미설치 */
export async function fetchChallengeMeta(): Promise<ChallengeMeta | null | undefined> {
  const rows = await challengeRest<ChallengeMeta[]>("class_challenge?select=id,mode,created_at,closed_at&order=id.desc&limit=1");
  return rows === undefined ? undefined : (rows[0] ?? null);
}

/** 시험 사진(224×224 JPEG data URL) — 시험이 바뀔 때만 한 번 받는다 */
export async function fetchChallengePhotos(id: number): Promise<string[] | undefined> {
  const rows = await challengeRest<{ photos: string[] }[]>(`class_challenge?select=photos&id=eq.${id}`);
  return rows?.[0]?.photos;
}

/** /api/challenge 호출. 표가 없다는 답이면 기억해 두고 폴링을 쉰다 */
export async function callChallengeApi<T>(
  body: Record<string, unknown>
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/challenge", {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string; tableMissing?: boolean };
    if (data.tableMissing) {
      challengeMissingAt = Date.now();
      return { ok: false, error: "TABLE_MISSING" };
    }
    if (!res.ok || data.error) return { ok: false, error: data.error ?? `HTTP_${res.status}` };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "FETCH_FAILED" };
  }
}

/** created_at → "몇 초 전인지" (음수 방지: PC와 서버 시계가 어긋나도 0으로 클램프) */
export function secondsSince(createdAt: string, now: number = Date.now()): number {
  const t = new Date(createdAt).getTime();
  if (isNaN(t)) return Infinity;
  return Math.max(0, Math.round((now - t) / 1000));
}

/**
 * 최근 windowSec 안에 들어온 측정값이 있는가 — 실물 모드 진입(프로브) 판정.
 * PC 시계가 빠른 경우에도 오판하지 않도록, 로컬 시각 대신
 * 직전 응답의 Date 헤더로 보정한 서버 시각(serverNow) 기준으로 판정한다.
 *
 * 기본 120초: 보드의 전송 주기 설정은 2초지만 실측 간격은 중앙값 8초·최대 45초다
 * (2026-07-26 esp32-01, TLS 핸드셰이크가 매 요청 새로 일어난다). 60초로 두면
 * 살아 있는 보드를 놓쳐 체험 모드로 열리는 방이 생긴다.
 */
export function hasFreshReading(rows: EduReading[], windowSec = 120): boolean {
  const last = rows[rows.length - 1];
  return last != null && secondsSince(last.created_at, serverNow()) <= windowSec;
}
