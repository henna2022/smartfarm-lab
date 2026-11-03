import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, readBody, student } from "../../../../lib/server/v2/http";
import { roomAuthReady, today } from "../../../../lib/server/v2/roomAuth";

// 학생 진행 보고(FR-R1-05, S-04~S-12 → T-02): 방 토큰의 기관·방·오늘 KST 날짜에만 쓴다.
//   같은 화면의 at_since 는 DB 가 유지한다. 테스트 모드·시연 방은 검사만 하고 저장하지 않는다.
//   단계·완료 칸 변경과 60초 주기 보고를 받으며 방마다 분당 30회로 제한한다.

export const dynamic = "force-dynamic";

const SCREENS = ["hub", "weather", "ai", "sensor", "auto", "battle", "tune", "quiz"];

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  if (!roomAuthReady()) return fail("NOT_CONFIGURED", 503);
  const body = await readBody(req);
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    const steps = body.steps;
    if (!steps || typeof steps !== "object" || Array.isArray(steps)) return fail("BAD_PROGRESS", 400);
    const { weather, ai, sensor, auto } = steps as Record<string, unknown>;
    if ([weather, ai, sensor, auto].some((v) => typeof v !== "boolean") ||
        typeof body.at !== "string" || !SCREENS.includes(body.at) ||
        (body.trial !== null && !["internet", "kit", "choice"].includes(body.trial as string))) {
      return fail("BAD_PROGRESS", 400);
    }
    if (ctx.test || ctx.room === 0) return json({ ok: true, test: true });
    if (await overLimit(`progress:${ctx.institution.id}:${ctx.room}`, 60, 30)) return fail("RATE_LIMITED", 429);
    await rows("room_progress", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({
        institution_id: ctx.institution.id, room: ctx.room, session_date: today(),
        weather, ai, sensor, auto, at: body.at, trial: body.trial,
      }),
    });
    return json({ ok: true });
  });
}
