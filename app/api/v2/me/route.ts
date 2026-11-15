import { NextRequest } from "next/server";
import { rows } from "../../../../lib/server/v2/db";
import { guarded, json, precheck, staff } from "../../../../lib/server/v2/http";

// 로그인한 사람의 소속 기관과 역할. 선생님 화면이 로그인 직후 한 번 부른다

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const ids = s.memberships.map((m) => m.institution_id);
    const list = ids.length
      ? await rows<{ id: string }>(`institutions?id=in.(${ids.join(",")})&select=id,code,name,crop_id,room_count,tune_minutes&order=name.asc`)
      : [];
    // 수업 판은 따로 읽는다. schema.sql 의 class_hours 칸이 아직 없는 DB 에서도 로그인은 그대로 되게(그때는 3)
    const hours = ids.length
      ? await rows<{ id: string; class_hours: number }>(`institutions?id=in.(${ids.join(",")})&select=id,class_hours`).catch(() => [])
      : [];
    const hoursOf = new Map(hours.map((h) => [h.id, h.class_hours]));
    const role = new Map(s.memberships.map((m) => [m.institution_id, m.role]));
    return json({
      email: s.email,
      operator: s.operator,
      institutions: list.map((i) => ({ ...i, class_hours: hoursOf.get(i.id) ?? 3, role: role.get(i.id) })),
    });
  });
}
