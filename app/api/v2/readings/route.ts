import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, student } from "../../../../lib/server/v2/http";

// STEP 3·4 내 키트 측정값(부록 1-2): 방 토큰의 방에 연결된 키트 하나만 읽는다. 구버전은 공개 키로 아무 키트나 읽었다.
//   STEP 3·4 화면은 2초마다 부른다(화면 하나에 분당 30회). 한 키트를 두 PC 가 같이 보거나 탭을 둘 연 방도
//   끊기지 않게 방마다 분당 120회(화면 넷 몫). 40회였을 때는 화면 둘이면 매 분 뒤쪽 20초가 429 로 막혀
//   STEP 3 에 「연결이 계속 실패」가 떴다. 키트가 아직 없는 방이면 device: null(화면은 체험 모드).
//   명령 시각(cmd_at)도 함께 준다. STEP 3 화면은 이 칸이 비었는지로 「키트가 급수했다」와 「2분 정리·초기화가 명령을 지웠다」를
//   가른다. 빠져 있을 때는 지워진 명령도 그 뒤 측정값만 오면 「급수를 마쳤어요」로 보였다.

export const dynamic = "force-dynamic";

const LIVE_MS = 120_000; // 체험 모드 판정 기준(부록 12-1)
const READINGS_PER_MIN = 120;

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    if (await overLimit(`readings:${ctx.institution.id}:${ctx.room}`, 60, READINGS_PER_MIN)) return fail("RATE_LIMITED", 429);
    const [device] = await rows<{ id: string }>(
      `devices?institution_id=eq.${ctx.institution.id}&room=eq.${ctx.room}` +
        `&select=id,led_on,fan_on,pump_on,window_open,lcd_name,probe_pin,auto_on,light_th,hum_th,soil_th,updated_at,cmd_at`,
    );
    if (!device) return json({ device: null, readings: [], live: false });
    const readings = await rows<{ created_at: string }>(
      `sensor_readings?device_id=eq.${encodeURIComponent(device.id)}` +
        `&select=id,temp,hum,soil,light,led_on,fan_on,pump_ran,created_at&order=created_at.desc&limit=60`,
    );
    const last = readings[0] ? Date.parse(readings[0].created_at) : NaN;
    return json({ device, readings, live: Date.now() - last <= LIVE_MS });
  });
}
