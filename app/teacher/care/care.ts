// ━━━ 스마트팜 관리(/teacher/care) — 데이터 읽기와 상태 판정 ━━━
//   ▸ 읽기 함수만 둔다. 물 주기는 page.tsx 가 /api/device 로 보낸다.
//   ▸ 지금 값: 방마다 sensor_readings 최신 1행(lib/eduSupabase fetchRecentReadings 재사용).
//   ▸ 흐름: 24시간·7일 원본은 보드 한 대에 수만 행이라 다 받을 수 없다(PostgREST 한 번에 1000행).
//     그래서 일정 간격마다 30초 창 하나씩만 골라 받는다. 창 목록을 or=(and(..),..) 한 요청에 담아
//     보드 한 대당 요청 하나로 끝난다. (device_id, created_at) 인덱스를 그대로 탄다.
//   ▸ 마지막 급수는 따로 기록되는 곳이 없다(pump_on 은 급수(4초, 1·6·9·14번은 10초) 뒤 보드가 되돌리고, devices.updated_at 은
//     LED·팬·LCD 변경에도 바뀐다). 그래서 흙 수분이 표본 사이에 크게 오른 구간을 「물 준 흔적」으로 본다.
//     손으로 준 물도 잡히고, 정확한 시각이 아니라 표본 간격만큼의 구간으로만 말한다.
import { fetchRecentReadings, type EduReading } from "@/lib/eduSupabase";
import { ROOMS } from "@/lib/sim";

/** 방 1~15 ↔ 보드 esp32-01~15. 교탁 보드 esp32-00·예비 esp32-16 은 관리 대상이 아니다 */
export const CARE_ROOMS = ROOMS.map((room) => ({ room, deviceId: `esp32-${room.padStart(2, "0")}` }));

// 보드 상태 기준은 /teacher 「보드 현황」과 같다: 50초 안이면 켜짐, 120초 안이면 조용함, 그 뒤는 꺼짐
export const ON_SEC = 50;
export const QUIET_SEC = 120;
/** 표본 사이에 이만큼(%p) 넘게 오르면 물을 준 것으로 본다. 실측 급수 한 번에 34%→68% (2026-10-20 esp32-07) */
export const WATER_RISE = 10;
export const DEFAULT_THRESHOLD = 40;

export type RangeKey = "day" | "week";
export const RANGES: Record<RangeKey, { hours: number; stepMin: number }> = {
  day: { hours: 24, stepMin: 30 }, // 48개 표본
  week: { hours: 168, stepMin: 180 }, // 56개 표본
};
// 보드 전송 간격(실측 약 3초, 최대 45초)보다 넉넉해야 창마다 한 행 이상 걸린다. supabase/migration-010
// prune_sensor_readings 가 3시간 넘은 측정값을 이 창(UTC 30분 경계의 첫 30초)만 남기므로,
// 값이나 RANGES 의 간격을 바꾸면 그 함수도 함께 고친다
const WINDOW_SEC = 30;

export type TrendPoint = { t: number; soil: number };

export async function fetchLatest(deviceId: string): Promise<EduReading | null> {
  return (await fetchRecentReadings(deviceId, 1))[0] ?? null;
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** 범위 안 표본 시각 목록(오래된 것부터). 간격 경계에 맞춰 두어 새로 고쳐도 같은 창을 받는다 */
export function sampleTimes(range: RangeKey, now: number): number[] {
  const { hours, stepMin } = RANGES[range];
  const step = stepMin * 60_000;
  const n = (hours * 60) / stepMin;
  const end = Math.floor(now / step) * step;
  return Array.from({ length: n }, (_, i) => end - (n - 1 - i) * step);
}

export async function fetchSoilTrend(deviceId: string, range: RangeKey, now: number): Promise<TrendPoint[]> {
  const url = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  const times = sampleTimes(range, now);
  const or = times
    .map((t) => `and(created_at.gte.${iso(t)},created_at.lt.${iso(t + WINDOW_SEC * 1000)})`)
    .join(",");
  const res = await fetch(
    `${url}/rest/v1/sensor_readings?select=soil,created_at&device_id=eq.${deviceId}&or=(${or})&order=created_at.asc&limit=1000`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return windowAverages((await res.json()) as { soil: number | null; created_at: string }[], times);
}

/** 창마다 흙 수분 평균 하나. 값이 없는 창(보드 꺼짐)은 건너뛴다 */
export function windowAverages(rows: { soil: number | null; created_at: string }[], times: number[]): TrendPoint[] {
  const sums = new Map<number, { s: number; n: number }>();
  for (const r of rows) {
    if (r.soil == null) continue;
    const at = new Date(r.created_at).getTime();
    const t = times.find((w) => at >= w && at < w + WINDOW_SEC * 1000);
    if (t == null) continue;
    const cur = sums.get(t) ?? { s: 0, n: 0 };
    sums.set(t, { s: cur.s + r.soil, n: cur.n + 1 });
  }
  return times.filter((t) => sums.has(t)).map((t) => ({ t, soil: Math.round(sums.get(t)!.s / sums.get(t)!.n) }));
}

/** 마지막 「물 준 흔적」: 표본 사이에 WATER_RISE 넘게 오른 마지막 구간. 0%(센서가 흙 밖)에서 오른 것은 뺀다 */
export function lastWatering(points: TrendPoint[]): { from: number; to: number; rise: number } | null {
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1];
    const b = points[i];
    if (a.soil > 0 && b.soil - a.soil >= WATER_RISE) return { from: a.t, to: b.t, rise: b.soil - a.soil };
  }
  return null;
}

export type BoardState = "on" | "quiet" | "off" | "never";
export type CareStatus = "water" | "sensor" | "off" | "ok";

export function boardState(last: EduReading | null, age: number | null): BoardState {
  if (!last || age == null) return "never";
  return age <= ON_SEC ? "on" : age <= QUIET_SEC ? "quiet" : "off";
}

/** 흙 0%·값 없음은 센서가 흙 밖이거나 선이 빠진 것이라 물 필요로 보지 않는다 */
export function careStatus(last: EduReading | null, board: BoardState, threshold: number): CareStatus {
  if (!last || board === "off" || board === "never") return "off";
  if (last.soil == null || last.soil === 0 || last.temp == null || last.hum == null) return "sensor";
  return last.soil < threshold ? "water" : "ok";
}

const ORDER: Record<CareStatus, number> = { water: 0, sensor: 1, off: 2, ok: 3 };

/** 급한 방부터: 물 필요(흙 수분 낮은 순) → 센서 확인 → 보드 꺼짐 → 괜찮음, 같으면 방 번호 순 */
export function byUrgency<T extends { status: CareStatus; soil: number | null; room: string }>(a: T, b: T): number {
  return (
    ORDER[a.status] - ORDER[b.status] ||
    (a.status === "water" ? (a.soil ?? 0) - (b.soil ?? 0) : 0) ||
    Number(a.room) - Number(b.room)
  );
}
