import { NextRequest } from "next/server";
import { clientIp } from "../../../../lib/rateLimit";
import { institutionByCode, overLimit } from "../../../../lib/server/v2/db";
import { fail, guarded, json, precheck } from "../../../../lib/server/v2/http";

// S-01 기관 입장: 주소의 기관 코드로 기관 이름과 방 수를 알려 준다. 기관 ID 는 내보내지 않는다.
//   없는 코드와 형식이 틀린 코드는 같은 404 — 어떤 코드가 있는지 하나씩 알아보는 데 쓰이지 않게 IP 당 분당 60회.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    if (await overLimit(`inst:${clientIp(req)}`, 60, 60)) return fail("RATE_LIMITED", 429);
    const inst = await institutionByCode(req.nextUrl.searchParams.get("code") ?? "");
    if (!inst) return fail("NO_INSTITUTION", 404);
    return json({ code: inst.code, name: inst.name, roomCount: inst.room_count, cropId: inst.crop_id });
  });
}
