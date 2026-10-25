import { NextRequest, NextResponse } from "next/server";
// 상대 경로로 부른다: e2e(Node, battle.spec)가 이 라우트를 직접 부르는데 「@/」 별칭을 풀지 못한다(api/battle/check.ts 와 같다)
import { clientIp, createRateLimiter, sameOrigin } from "../../../lib/rateLimit";
import { readBody } from "../../../lib/tokenHash";
import { roomCode, roomCodeReady, signRoomToken, today } from "../../../lib/roomCode";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 자리 코드 (lib/roomCode.ts)
//   sheet  — 선생님: 오늘의 방별 4자리 코드표 (초기화와 같은 PIN, EDU_RESET_PIN 이 있어야만)
//   verify — 학생: 자기 방 코드를 맞히면 그 방·그날에만 통하는 방 확인 표시(토큰)를 받는다
//   ▸ 틀린 코드는 두 겹으로 센다 — 걸린 동안은 맞는 코드도 거절(4자리 무차별 대입 차단).
//     ① 브라우저(RoomCodeGate 가 만든 임의 id)+방마다 1분 8번: 한 학생 오타가 같은 방 전체를 막지 않는다.
//        id 가 없거나 형식이 이상하면 IP+방으로 센다.
//     ② 방 전체 1분 40번: id 는 학생이 바꿀 수 있으니 이 상한이 무차별 대입을 막는다.
//        대가로 남의 방 번호에 id 를 바꿔 가며 40번 던지면 그 방이 1분 기다린다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const PIN = process.env.EDU_RESET_PIN?.trim() || null;
const pinLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });
const seatLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 2000 });
const roomLimit = createRateLimiter({ windowMs: 60_000, max: 40, maxKeys: 100 });
const CLIENT_ID = /^[A-Za-z0-9_-]{16,64}$/;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });

export async function POST(req: NextRequest) {
  if (!roomCodeReady()) return json({ error: "NO_SECRET" }, 503);
  if (!sameOrigin(req)) return json({ error: "BAD_ORIGIN" }, 403);
  const body = await readBody(req);

  if (body.action === "sheet") {
    if (!PIN) return json({ error: "NO_PIN" }, 503);
    const ip = clientIp(req);
    if (pinLimit.blocked(ip)) return json({ error: "RATE_LIMITED" }, 429);
    if (typeof body.pin !== "string" || body.pin !== PIN) {
      pinLimit.over(ip);
      return json({ error: "BAD_PIN" }, 403);
    }
    const day = today();
    return json({ day, codes: Array.from({ length: 15 }, (_, i) => ({ room: i + 1, code: roomCode(i + 1, day) })) });
  }

  if (body.action === "verify") {
    const { room, code, client } = body;
    if (typeof room !== "number" || !Number.isInteger(room) || room < 1 || room > 15) return json({ error: "BAD_ROOM" }, 400);
    const roomKey = `room:${room}`;
    const seatKey = typeof client === "string" && CLIENT_ID.test(client) ? `${room}:id:${client}` : `${room}:ip:${clientIp(req)}`;
    if (roomLimit.blocked(roomKey) || seatLimit.blocked(seatKey)) return json({ error: "RATE_LIMITED" }, 429);
    if (typeof code !== "string" || code.trim() !== roomCode(room)) {
      roomLimit.over(roomKey);
      seatLimit.over(seatKey);
      return json({ error: "BAD_CODE" }, 403);
    }
    return json({ token: signRoomToken(room) });
  }

  return json({ error: "BAD_ACTION" }, 400);
}
