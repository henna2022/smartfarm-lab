import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { canAct } from "../../../../../lib/server/v2/teacher";
import { assessRun } from "../../../../../lib/server/v2/assessment";

// 수업 판 바꾸기: { institution, hours: 2 | 3 | 4 }. 그 기관 선생님·담당자만(검토 제한 시간과 같은 권한)
//   지금 회차(class_runs) 줄의 수업 판도 같이 바꾼다. 지난 회차 줄은 그대로(학습 성장 5-0)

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
    await rows("class_runs?on_conflict=institution_id,run", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ institution_id: id, run: await assessRun(id), class_hours: hours }),
    });
    return json({ ok: true, hours });
  });
}
