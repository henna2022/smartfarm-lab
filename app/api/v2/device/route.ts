import { NextRequest } from "next/server";
import { pumpLocked } from "../../../../lib/rateLimit";
import { movesPump, turnsOn, validatePatch } from "../../../../lib/devicePatch";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, student } from "../../../../lib/server/v2/http";

// STEP 3 원격 제어·STEP 4 자동화(부록 5-1): { patch } → 방 토큰의 방에 연결된 키트에만 쓴다.
//   검사 순서와 값 규칙은 구버전 /api/device 와 같다(lib/devicePatch). 바뀐 것:
//   ▸ 키트 이름을 학생이 보내지 않는다. 방 토큰의 기관·방으로 서버가 찾는다(남의 방·남의 기관 키트를 고를 길이 없음)
//   ▸ 요청 제한·펌프 쿨다운이 DB 에 있다(NFR-04). 쿨다운은 「pump_at 이 55초보다 오래됐을 때만 바꿔라」라는
//     조건부 PATCH 한 번이라, 동시에 온 두 요청 중 하나만 통과한다(구버전은 서버 인스턴스마다 따로 셌다)
//   ▸ 요청 제한: 방마다 분당 40, 기관 전체 분당 방 수×16(NFR-03). 방 한도를 넘은 요청은 기관 한도에 세지 않는다
//     (함께 세면 한 방이 폭주해 기관 전체를 막는다)
//   ▸ 마지막 PATCH 에도 기관·방 조건을 건다. 조회와 PATCH 사이에 운영자가 키트를 다른 방으로 옮겨도 그 방 키트에 쓰지 않는다
//   ▸ 펌프 잠금(EDU_PUMP_LOCK)은 신버전에서 예외 없이 켜는 쪽 명령을 막는다. 구버전 테스트 모드 쿠키는 기관·사람과
//     묶이지 않아 믿지 않는다. 선생님 물 주기는 로그인 확인을 거치는 선생님 API 로 따로 만든다(TC_07)

export const dynamic = "force-dynamic";

const PUMP_COOLDOWN_MS = 55_000; // 키트 펌웨어 PUMP_COOLDOWN_MS 와 같은 값
const BOARD_FRESH_MS = 120_000;
const CLOCK_SLACK_MS = 60_000;

type Device = { id: string; pump_at?: string | null };

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    const checked = validatePatch(body.patch);
    if (!checked.ok) return fail("BAD_PATCH", 400, { why: checked.why });
    const patch = checked.patch;
    if (turnsOn(patch) && pumpLocked()) return fail("PUMP_LOCKED", 403);

    const inst = ctx.institution;
    if (await overLimit(`device:${inst.id}:${ctx.room}`, 60, 40)) return fail("RATE_LIMITED", 429);
    if (await overLimit(`device-inst:${inst.id}`, 60, inst.room_count * 16)) return fail("RATE_LIMITED", 429);

    const [device] = await rows<Device>(`devices?institution_id=eq.${inst.id}&room=eq.${ctx.room}&select=id`);
    if (!device) return fail("NO_KIT", 404);
    const id = encodeURIComponent(device.id);

    // 꺼진 키트에는 펌프 명령·자동화 켜기를 보내지 않는다(키트가 켜지는 순간 남은 명령으로 급수한다)
    if (movesPump(patch) || patch.auto_on === true) {
      const [last] = await rows<{ created_at: string }>(`sensor_readings?device_id=eq.${id}&select=created_at&order=created_at.desc&limit=1`);
      const age = last ? Date.now() - Date.parse(last.created_at) : NaN;
      if (!(age >= -CLOCK_SLACK_MS && age <= BOARD_FRESH_MS)) return fail("BOARD_OFF", 409);
    }

    let filter = `devices?id=eq.${id}&institution_id=eq.${inst.id}&room=eq.${ctx.room}`;
    if (movesPump(patch)) {
      const since = new Date(Date.now() - PUMP_COOLDOWN_MS).toISOString();
      filter += `&or=${encodeURIComponent(`(pump_at.is.null,pump_at.lt."${since}")`)}`;
    }
    const saved = await rows<Record<string, unknown>>(`${filter}&select=id,led_on,fan_on,pump_on,lcd_name,probe_pin,auto_on,light_th,hum_th,soil_th,updated_at`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(patch),
    });
    if (saved.length === 0) {
      // 0행: 그 사이 키트가 다른 방으로 옮겨졌거나(→ NO_KIT), 펌프 쿨다운 중이다
      const [now] = await rows<Device>(`devices?id=eq.${id}&institution_id=eq.${inst.id}&room=eq.${ctx.room}&select=id,pump_at`);
      if (!now || !movesPump(patch)) return fail("NO_KIT", 404);
      const at = now.pump_at ? Date.parse(now.pump_at) : Date.now();
      return fail("PUMP_COOLDOWN", 429, { waitMs: Math.max(1000, PUMP_COOLDOWN_MS - (Date.now() - at)) });
    }
    return json(saved);
  });
}
