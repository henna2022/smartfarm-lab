import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, sameOrigin } from "@/lib/rateLimit";
import { readBody } from "@/lib/tokenHash";
import { roomCode, roomCodeReady, signRoomToken, today } from "@/lib/roomCode";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 자리 코드 (lib/roomCode.ts)
//   sheet  — 선생님: 오늘의 방별 4자리 코드표 (초기화와 같은 PIN, EDU_RESET_PIN 이 있어야만)
//   verify — 학생: 자기 방 코드를 맞히면 그 방·그날에만 통하는 방 확인 표시(토큰)를 받는다
//   ▸ 틀린 코드는 방마다 1분에 8번까지 — 걸린 동안은 맞는 코드도 거절(4자리 무차별 대입 차단).
//     대가로 남의 방 번호에 틀린 코드를 던지면 그 방이 1분 기다린다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const PIN = process.env.EDU_RESET_PIN?.trim() || null;
const pinLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });
const codeLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });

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
    const { room, code } = body;
    if (typeof room !== "number" || !Number.isInteger(room) || room < 1 || room > 15) return json({ error: "BAD_ROOM" }, 400);
    const key = `room:${room}`;
    if (codeLimit.blocked(key)) return json({ error: "RATE_LIMITED" }, 429);
    if (typeof code !== "string" || code.trim() !== roomCode(room)) {
      codeLimit.over(key);
      return json({ error: "BAD_CODE" }, 403);
    }
    return json({ token: signRoomToken(room) });
  }

  return json({ error: "BAD_ACTION" }, 400);
}
