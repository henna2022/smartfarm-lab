import { NextRequest } from "next/server";
import { institutionByCode, overLimit } from "../../../../lib/server/v2/db";
import { asInt, fail, guarded, json, precheck, readBody } from "../../../../lib/server/v2/http";
import { roomAuthReady, seatCode, signRoomToken } from "../../../../lib/server/v2/roomAuth";

// S-02 학생 입장(FR-R3-06): { code: 기관 코드, room, seat: 자리 코드 4자리 } → 방 토큰.
//   시도는 코드를 보기 **전에** 방마다 분당 8회로 센다(NFR-03, 맞는 코드도 센다). 「막혔나 보고 → 틀리면 세기」로 나누면
//   그 사이가 비어 수천 건을 한꺼번에 보내면 모두 판정을 받는다. 세기와 판정이 DB 함수 한 번이라 그 틈이 없다.
//   정상 입장은 방마다 하루 몇 번이라 막히지 않는다. 시간당 40번, 하루 200번 상한을 더 둔다(아래).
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

    const key = `seat:${inst.id}:${room}`;
    if (await overLimit(key, 60, 8)) return fail("RATE_LIMITED", 429);
    // 분당 8회만으로는 하루 11,520번이라 4자리 1만 가지를 그날 안에 다 넣어 볼 수 있다(4차 보안 점검, 2026-12-26).
    //   자리 하나의 정상 입장은 하루 몇 번이므로 시간당 40번, 하루 200번을 넘으면 맞는 코드도 거절한다. 하루에 넣어 볼 수 있는 수가 200개(2%)로 준다.
    //   하루 상한까지 가려면 시간 상한에 다섯 시간 걸려 있어야 하므로, 하루 상한 때문에 새로 생기는 방해 수단은 없다.
    // ponytail: 근본 해결은 코드 자릿수를 늘리는 것. 1~2월 시범수업 동결이 풀리면 6자리로 올린다.
    if ((await overLimit(`${key}:h`, 3600, 40)) || (await overLimit(`${key}:d`, 86400, 200))) return fail("LOCKED", 429);
    if (typeof body.seat !== "string" || body.seat.trim() !== seatCode(inst.id, room)) return fail("BAD_CODE", 403);
    return json({ token: signRoomToken(inst.id, room), room, institution: { code: inst.code, name: inst.name } });
  });
}
