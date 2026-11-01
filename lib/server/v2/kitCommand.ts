// ━━━ 서버 전용 · 펌프를 움직이는 명령의 공통 검사 — 학생 /api/v2/device 와 선생님 /api/v2/teacher/water(TC_07)가 같이 쓴다 ━━━
//   ▸ 꺼진 키트에는 펌프 명령을 보내지 않는다(키트가 켜지는 순간 남은 명령으로 급수한다)
//   ▸ 쿨다운은 「pump_at 이 55초보다 오래됐을 때만 바꿔라」라는 조건부 PATCH 한 번. 동시에 온 두 요청 중 하나만 통과한다
import { rows } from "./db";

export const PUMP_COOLDOWN_MS = 55_000; // 키트 펌웨어 PUMP_COOLDOWN_MS 와 같은 값
const BOARD_FRESH_MS = 120_000;
const CLOCK_SLACK_MS = 60_000;

/** 마지막 측정값이 120초 안인가. 서버 시계보다 1분 넘게 앞선 값은 위조로 보고 꺼진 것으로 친다 */
export async function boardFresh(deviceId: string): Promise<boolean> {
  const [last] = await rows<{ created_at: string }>(
    `sensor_readings?device_id=eq.${encodeURIComponent(deviceId)}&select=created_at&order=created_at.desc&limit=1`,
  );
  const age = last ? Date.now() - Date.parse(last.created_at) : NaN;
  return age >= -CLOCK_SLACK_MS && age <= BOARD_FRESH_MS;
}

/** devices PATCH 주소에 붙이는 쿨다운 조건 */
export const pumpReadyFilter = () =>
  `&or=${encodeURIComponent(`(pump_at.is.null,pump_at.lt."${new Date(Date.now() - PUMP_COOLDOWN_MS).toISOString()}")`)}`;

/** 쿨다운에 걸렸을 때 기다릴 시간(ms) */
export const cooldownWaitMs = (pumpAt: string | null | undefined) =>
  Math.max(1000, PUMP_COOLDOWN_MS - (Date.now() - (pumpAt ? Date.parse(pumpAt) : Date.now())));
