import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { canAct } from "../../../../../lib/server/v2/teacher";

// 수업 판 바꾸기: { institution, hours: 2 | 3 | 4 }. 그 기관 선생님·담당자만(검토 제한 시간과 같은 권한)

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
    const hours = body.hours;
    if (hours !== 2 && hours !== 3 && hours !== 4) return fail("BAD_HOURS", 400);
    if (await overLimit(`hours:${id}`, 60, 20)) return fail("RATE_LIMITED", 429);
    await rows(`institutions?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ class_hours: hours }) });
    return json({ ok: true, hours });
  });
}
