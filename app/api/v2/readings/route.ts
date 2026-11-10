import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, student } from "../../../../lib/server/v2/http";

// STEP 3·4 내 키트 측정값(부록 1-2): 방 토큰의 방에 연결된 키트 하나만 읽는다. 구버전은 공개 키로 아무 키트나 읽었다.
//   화면이 3초마다 부르므로 방마다 분당 40회. 키트가 아직 없는 방이면 device: null(화면은 체험 모드).

export const dynamic = "force-dynamic";

const LIVE_MS = 120_000; // 체험 모드 판정 기준(부록 12-1)

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    if (await overLimit(`readings:${ctx.institution.id}:${ctx.room}`, 60, 40)) return fail("RATE_LIMITED", 429);
    const [device] = await rows<{ id: string }>(
      `devices?institution_id=eq.${ctx.institution.id}&room=eq.${ctx.room}` +
        `&select=id,led_on,fan_on,pump_on,window_open,lcd_name,probe_pin,auto_on,light_th,hum_th,soil_th,updated_at`,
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
