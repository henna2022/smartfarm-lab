import { NextRequest } from "next/server";
import { clientIp } from "../../../../lib/rateLimit";
import { institutionByCode, overLimit } from "../../../../lib/server/v2/db";
import { fail, guarded, json, precheck } from "../../../../lib/server/v2/http";

// S-01 기관 입장: 주소의 기관 코드로 기관 이름과 방 수를 알려 준다. 기관 ID 는 내보내지 않는다.
//   없는 코드와 형식이 틀린 코드는 같은 404 — 어떤 코드가 있는지 하나씩 알아보는 데 쓰이지 않게 IP 당 분당 240회.
//   학교는 교실 전체가 공인 IP 하나로 나가고 학생마다 입장 화면을 세 번 지난다(시작 → 방 고르기 → 내 방).
//   40자리가 1분 안에 함께 들어와도 120회라, 새로고침까지 넉넉히 둔다.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    if (await overLimit(`inst:${clientIp(req)}`, 60, 240)) return fail("RATE_LIMITED", 429);
    const inst = await institutionByCode(req.nextUrl.searchParams.get("code") ?? "");
    if (!inst) return fail("NO_INSTITUTION", 404);
    return json({ code: inst.code, name: inst.name, roomCount: inst.room_count, cropId: inst.crop_id });
  });
}
