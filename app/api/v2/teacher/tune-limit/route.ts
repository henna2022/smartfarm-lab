import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { asInt, fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { canAct } from "../../../../../lib/server/v2/teacher";

// 검토 제한 시간 바꾸기: { institution, minutes: 3~15 }. 그 기관 선생님·담당자만(운영자 ×, 부록 2-2)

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
    const minutes = asInt(body.minutes, 3, 15);
    if (minutes === null) return fail("BAD_MINUTES", 400);
    if (await overLimit(`tune:${id}`, 60, 20)) return fail("RATE_LIMITED", 429);
    await rows(`institutions?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ tune_minutes: minutes }) });
    return json({ ok: true, minutes });
  });
}
