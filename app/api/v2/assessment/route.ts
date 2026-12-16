import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, readBody, student } from "../../../../lib/server/v2/http";
import { roomAuthReady, today } from "../../../../lib/server/v2/roomAuth";
import { assessRun, grade } from "../../../../lib/server/v2/assessment";
import { ITEM_SET } from "../../../../lib/r4";

// R4 사전·사후 문항(S-03·S-12, FR-R4-01~03): 방 토큰의 기관·방·오늘 KST 날짜·기관의 지금 회차로만 읽고 쓴다.
//   GET  → { set, run, pre, post } 지금 회차와 이번 회차에 냈는지
//   POST { phase, set, answers[8], run? } → 서버가 채점해 저장. 같은 회차 같은 단계는 첫 응답만(409 ALREADY_SUBMITTED).
//     run 을 실어 왔는데 지금 회차가 아니면(초기화 전 반의 다시 보내기) 저장하지 않는다(409 STALE_RUN). 안 실은 옛 화면은 지금 회차로.
//   테스트 모드 PC 는 검사만 하고 저장하지 않는다. GET·POST 합쳐 방마다 분당 20회.

export const dynamic = "force-dynamic";

const where = (institution: string, room: number, run: number) =>
  `assessments?institution_id=eq.${institution}&room=eq.${room}&session_date=eq.${today()}&run=eq.${run}`;

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  if (!roomAuthReady()) return fail("NOT_CONFIGURED", 503);
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    if (ctx.test) return json({ set: ITEM_SET, pre: false, post: false, test: true });
    if (await overLimit(`assess:${ctx.institution.id}:${ctx.room}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const run = await assessRun(ctx.institution.id);
    const done = await rows<{ phase: string }>(`${where(ctx.institution.id, ctx.room, run)}&select=phase`);
    return json({ set: ITEM_SET, run, pre: done.some((d) => d.phase === "pre"), post: done.some((d) => d.phase === "post") });
  });
}

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  if (!roomAuthReady()) return fail("NOT_CONFIGURED", 503);
  const body = await readBody(req);
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    if (body.phase !== "pre" && body.phase !== "post") return fail("BAD_PHASE", 400);
    if (body.set !== ITEM_SET) return fail("BAD_SET", 400);
    const score = grade(body.answers);
    if (!score) return fail("BAD_ANSWERS", 400);
    if (ctx.test) return json({ saved: false, test: true });
    if (await overLimit(`assess:${ctx.institution.id}:${ctx.room}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const run = await assessRun(ctx.institution.id);
    if (body.run !== undefined && body.run !== run) return fail("STALE_RUN", 409);
    const saved = await rows("assessments?on_conflict=institution_id,room,session_date,run,phase&select=id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({
        institution_id: ctx.institution.id, room: ctx.room, session_date: today(), run, phase: body.phase,
        item_set: ITEM_SET, answers: body.answers, ...score,
      }),
    });
    return saved.length ? json({ saved: true }, 201) : fail("ALREADY_SUBMITTED", 409);
  });
}
