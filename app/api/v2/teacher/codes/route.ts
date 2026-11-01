import { NextRequest } from "next/server";
import { institutionById } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, staff, UUID } from "../../../../../lib/server/v2/http";
import { roomAuthReady, seatCode, today } from "../../../../../lib/server/v2/roomAuth";
import { canAct } from "../../../../../lib/server/v2/teacher";

// T-04 자리 코드표: ?institution=<기관 ID> → 오늘 날짜, 방 수만큼 4자리 코드, 학생 입장 주소에 붙일 기관 코드.
//   구버전은 공용 비밀번호(EDU_RESET_PIN)로 열었다. 신버전은 그 기관 선생님·담당자 로그인으로만, 운영자도 볼 수 있다(부록 2-2).

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  if (!roomAuthReady()) return fail("NO_SECRET", 503);
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const id = req.nextUrl.searchParams.get("institution") ?? "";
    if (!UUID.test(id) || !canAct(s, id, ["admin", "teacher"], true)) return fail("FORBIDDEN", 403);
    const inst = await institutionById(id);
    if (!inst) return fail("NO_INSTITUTION", 404);
    const day = today();
    return json({
      day,
      code: inst.code,
      name: inst.name,
      codes: Array.from({ length: inst.room_count }, (_, i) => ({ room: i + 1, code: seatCode(inst.id, i + 1, day) })),
    });
  });
}
