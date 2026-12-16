import { NextRequest } from "next/server";
import { overLimit, rows, rpc } from "../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, readBody, student } from "../../../../lib/server/v2/http";
import { roomAuthReady, today } from "../../../../lib/server/v2/roomAuth";
import { assessRun } from "../../../../lib/server/v2/assessment";

// 학생 진행 보고(FR-R1-05, S-04~S-12 → T-02): 방 토큰의 기관·방·오늘 KST 날짜에만 쓴다.
//   같은 화면의 at_since 는 DB 가 유지한다. 테스트 모드·시연 방은 검사만 하고 저장하지 않는다.
//   단계·완료 칸 변경과 60초 주기 보고를 받으며 방마다 분당 30회로 제한한다.
//   학습 성장(2026-12): 진행 줄은 기관의 지금 회차마다 따로. 응답에 회차를 실어 화면이 사전·사후 문항 키에 쓴다.
//   run 은 화면이 아는 회차. 지난 회차면 아무것도 쓰지 않고 지금 회차만 알려 준다(화면이 앞 반 기록을 버림).
//   proc { batch, run, steps } 는 과정 기록 묶음(lib/v2/process.ts). 지난 회차 묶음은 더하지 않고 받은 것으로만 답한다(화면이 버림).
//   완료 시각은 완료 칸이 처음 참이 된 보고 때 DB 가 한 번만 적는다.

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
        (body.trial !== null && !["internet", "kit", "choice"].includes(body.trial as string)) ||
        (body.help != null && !["weather", "ai", "sensor", "auto"].includes(body.help as string))) {
      return fail("BAD_PROGRESS", 400);
    }
    if (ctx.test || ctx.room === 0) return json({ ok: true, test: true });
    if (await overLimit(`progress:${ctx.institution.id}:${ctx.room}`, 60, 30)) return fail("RATE_LIMITED", 429);
    const run = await assessRun(ctx.institution.id);
    // 초기화 전 반의 화면이 보낸 보고(회차를 실어 왔는데 지금 회차가 아님)는 진행·완료·과정 어디에도 쓰지 않는다
    if (body.run !== undefined && body.run !== run) {
      return json({ ok: true, run, stale: true, batch: typeof (body.proc as { batch?: unknown })?.batch === "string" ? (body.proc as { batch: string }).batch : undefined });
    }
    const day = today();
    await rows("room_progress", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({
        institution_id: ctx.institution.id, room: ctx.room, session_date: day, run,
        weather, ai, sensor, auto, at: body.at, trial: body.trial,
        ...(body.help !== undefined ? { help_step: body.help } : {}), // 「선생님 부르기」. 부른 시각은 DB 가 적는다
      }),
    });
    const proc = body.proc as { batch?: unknown; run?: unknown; steps?: unknown } | undefined;
    const fresh = proc && typeof proc.batch === "string" && /^[A-Za-z0-9_-]{8,40}$/.test(proc.batch) &&
      (proc.run == null || proc.run === run) && proc.steps && typeof proc.steps === "object" && !Array.isArray(proc.steps);
    const done = Object.entries({ weather, ai, sensor, auto }).filter(([, v]) => v).map(([k]) => k);
    if (fresh || done.length) {
      await rpc("add_room_process", {
        p_institution: ctx.institution.id, p_room: ctx.room, p_day: day, p_run: run,
        p_batch: fresh ? proc.batch : null, p_steps: fresh ? proc.steps : null, p_done: done,
      });
    }
    return json({ ok: true, run, batch: typeof proc?.batch === "string" ? proc.batch : undefined });
  });
}
