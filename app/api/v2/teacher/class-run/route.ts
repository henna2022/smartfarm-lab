import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { canAct } from "../../../../../lib/server/v2/teacher";
import { assessRun } from "../../../../../lib/server/v2/assessment";

// 지금 회차의 학급: { institution, grade: 1~3 | null, classNo: 1~20 | null }. 숫자만 받아 사람 이름이 들어갈 수 없다(설계안 5-2).
//   그 기관 선생님·담당자, 기관마다 분당 20회. 회차 줄이 없으면(첫 회차) 지금 수업 판으로 만든다

export const dynamic = "force-dynamic";

const ok = (v: unknown, max: number) => v === null || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max);

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const id = typeof body.institution === "string" && UUID.test(body.institution) ? body.institution : "";
    if (!id || !canAct(s, id, ["admin", "teacher"])) return fail("FORBIDDEN", 403);
    if (!ok(body.grade, 3) || !ok(body.classNo, 20)) return fail("BAD_CLASS", 400);
    if (await overLimit(`class-run:${id}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const run = await assessRun(id);
    const [inst] = await rows<{ class_hours?: number }>(`institutions?id=eq.${id}&select=class_hours`);
    await rows("class_runs?on_conflict=institution_id,run", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ institution_id: id, run, grade: body.grade, class_no: body.classNo, class_hours: inst?.class_hours ?? 3 }),
    });
    return json({ ok: true, run });
  });
}
