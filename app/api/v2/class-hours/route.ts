import { NextRequest } from "next/server";
import { rows } from "../../../../lib/server/v2/db";
import { guarded, json, precheck, student } from "../../../../lib/server/v2/http";

// 수업 판(institutions.class_hours): 학생 화면이 STEP 2 단계 구성과 STEP 1 심화를 고른다.
// 칸이 아직 없거나(schema.sql 미적용) 읽지 못하면 3(기본 판). 입장·실습은 그대로 돈다.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return json({ hours: 3, unavailable: true });
  const res = await guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    const [row] = await rows<{ class_hours?: number }>(`institutions?id=eq.${ctx.institution.id}&select=class_hours`);
    return json({ hours: row?.class_hours ?? 3 });
  });
  return res.ok ? res : json({ hours: 3, unavailable: true });
}
