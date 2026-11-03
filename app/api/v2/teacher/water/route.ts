import { NextRequest } from "next/server";
import { institutionById, overLimit, rows } from "../../../../../lib/server/v2/db";
import { asInt, fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { boardFresh, cooldownWaitMs, pumpReadyFilter } from "../../../../../lib/server/v2/kitCommand";
import { canAct } from "../../../../../lib/server/v2/teacher";

// TC_07 흙 수분 관리 물 주기(T-05): { institution, room: 0~방 수 } → 그 방 키트에 pump_on:true.
//   그 기관 선생님·담당자만(운영자 ×, 부록 2-2). 학생 /api/v2/device 와 다른 길이라 펌프 잠금(EDU_PUMP_LOCK)을 보지 않는다 —
//   잠금은 수업 밖 학생 명령을 막는 장치이고, 로그인한 선생님이 식물을 돌보는 것은 막을 이유가 없다.
//   꺼진 키트(BOARD_OFF)·펌프 쿨다운(pump_at 55초, PUMP_COOLDOWN)은 학생 명령과 같은 규칙(lib/server/v2/kitCommand)이라
//   학생 물 주기와 선생님 물 주기가 겹쳐도 55초 안에 두 번 돌지 않는다.

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const id = typeof body.institution === "string" && UUID.test(body.institution) ? body.institution : "";
    // 운영자는 그 기관 소속이어도 막는다(화면 T-05도 운영자에게 물 주기를 숨김)
    if (!id || s.operator || !canAct(s, id)) return fail("FORBIDDEN", 403);
    const inst = await institutionById(id);
    if (!inst) return fail("NO_INSTITUTION", 404);
    const room = asInt(body.room, 0, inst.room_count);
    if (room === null) return fail("BAD_ROOM", 400);
    if (await overLimit(`water:${id}`, 60, inst.room_count * 2)) return fail("RATE_LIMITED", 429);

    const [device] = await rows<{ id: string }>(`devices?institution_id=eq.${id}&room=eq.${room}&select=id`);
    if (!device) return fail("NO_KIT", 404);
    if (!(await boardFresh(device.id))) return fail("BOARD_OFF", 409);
    const where = `devices?id=eq.${encodeURIComponent(device.id)}&institution_id=eq.${id}&room=eq.${room}`;
    const saved = await rows(`${where}${pumpReadyFilter()}&select=id,pump_on,pump_at`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ pump_on: true }),
    });
    if (saved.length) return json({ ok: true, kit: device.id });
    const [now] = await rows<{ pump_at: string | null }>(`${where}&select=pump_at`);
    return now ? fail("PUMP_COOLDOWN", 429, { waitMs: cooldownWaitMs(now.pump_at) }) : fail("NO_KIT", 404);
  });
}
