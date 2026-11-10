import { NextRequest } from "next/server";
import { overLimit, rows, rpc } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { canAct } from "../../../../../lib/server/v2/teacher";

// TC_06 실습 데이터 초기화(FR-R3-09): { institution, confirm: "RESET" } → 그 기관의 점수·대결·측정값을 지우고
//   키트 명령·자동화를 끈다. 다른 기관 행은 건드리지 않는다. 확인창 두 번은 화면 몫이고, 서버는 confirm 낱말로 실수 요청을 거른다.
//   사전·사후 문항 응답(R4)은 지우지 않고 기관의 문항 회차만 1 늘린다. 그 기관 선생님·담당자만(운영자 ×, 부록 2-2).

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const id = typeof body.institution === "string" && UUID.test(body.institution) ? body.institution : "";
    if (!id || !canAct(s, id)) return fail("FORBIDDEN", 403);
    if (body.confirm !== "RESET") return fail("NEED_CONFIRM", 400);
    if (await overLimit(`reset:${id}`, 60, 3)) return fail("RATE_LIMITED", 429);
    const where = `institution_id=eq.${id}`;
    const del = (t: string) => rows(`${t}?${where}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
    // 키트를 먼저 멈춘다. 지우기가 도중에 실패해도 자동화·펌프 명령이 켜진 채 남지 않게
    await rows(`devices?${where}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ led_on: false, fan_on: false, pump_on: false, window_open: false, lcd_name: null, probe_pin: null, cmd_at: null,
        // 자동화 기준값도 기본값으로(구버전 초기화와 같음). 키트별 보정값(pump_run_ms·soil_*_raw)은 그대로
        auto_on: false, light_th: 40, hum_th: 70, soil_th: 40 }),
    });
    await Promise.all([del("room_scores"), del("battle_scores"), del("sensor_readings")]);
    // 사전·사후 문항 응답(R4)은 지우지 않고 회차만 넘긴다. 같은 날 다음 반이 같은 방 번호로 처음부터 받게
    await rpc("bump_assess_run", { p_institution: id });
    return json({ ok: true });
  });
}
