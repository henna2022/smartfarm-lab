import { NextRequest } from "next/server";
import { institutionByCode, overLimit } from "../../../../lib/server/v2/db";
import { asInt, fail, guarded, json, precheck, readBody } from "../../../../lib/server/v2/http";
import { roomAuthReady, seatCode, signRoomToken } from "../../../../lib/server/v2/roomAuth";

// S-02 학생 입장(FR-R3-06): { code: 기관 코드, room, seat: 자리 코드 4자리 } → 방 토큰.
//   시도는 코드를 보기 **전에** 방마다 분당 8회로 센다(NFR-03, 맞는 코드도 센다). 「막혔나 보고 → 틀리면 세기」로 나누면
//   그 사이가 비어 수천 건을 한꺼번에 보내면 모두 판정을 받는다. 세기와 판정이 DB 함수 한 번이라 그 틈이 없다.
//   4자리 1만 개 / 분당 8 = 최소 1,250분. 정상 입장은 방마다 하루 몇 번이라 막히지 않는다.
//   카운터는 DB(rate_limits)라 서버가 여러 대여도 같다(FR-R3-10).

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  if (!roomAuthReady()) return fail("NO_SECRET", 503);
  const body = await readBody(req);
  return guarded(async () => {
    const inst = typeof body.code === "string" ? await institutionByCode(body.code) : null;
    if (!inst) return fail("NO_INSTITUTION", 404);
    const room = asInt(body.room, 1, inst.room_count);
    if (room === null) return fail("BAD_ROOM", 400);

    if (await overLimit(`seat:${inst.id}:${room}`, 60, 8)) return fail("RATE_LIMITED", 429);
    if (typeof body.seat !== "string" || body.seat.trim() !== seatCode(inst.id, room)) return fail("BAD_CODE", 403);
    return json({ token: signRoomToken(inst.id, room), room, institution: { code: inst.code, name: inst.name } });
  });
}
