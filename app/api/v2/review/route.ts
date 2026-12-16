import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, readBody, student } from "../../../../lib/server/v2/http";
import { roomAuthReady, today } from "../../../../lib/server/v2/roomAuth";
import { assessRun } from "../../../../lib/server/v2/assessment";
import { gradeReview, isReviewStep, reviewExplain, reviewKey } from "../../../../lib/server/v2/review";
import { REVIEW_SET, reviewCount } from "../../../../lib/review";

// 챕터 끝 복습 문항(설계안 14-4): 방 토큰의 기관·방·오늘 KST 날짜·지금 회차·STEP 마다 첫 응답만.
//   GET  ?step= → { set, run, count, done: { answers, correct, total, key } | null } (count: 2시간판 2, 그 밖 3)
//   POST { step, set, answers[count], run? } → 서버가 채점해 저장하고 저장된 답·정답 번호·해설을 돌려준다.
//     이미 냈으면 저장한 첫 응답을 그대로 돌려준다. 지난 회차(run 불일치)는 409 STALE_RUN.
//   테스트 모드는 채점만 하고 저장하지 않는다. 방마다 분당 20회.

export const dynamic = "force-dynamic";

type Saved = { answers: number[]; correct: number; total: number };
const where = (institution: string, room: number, run: number, step: string) =>
  `room_reviews?institution_id=eq.${institution}&room=eq.${room}&session_date=eq.${today()}&run=eq.${run}&step=eq.${step}`;
// 낸 뒤의 결과: 저장된 첫 응답 그대로 + 정답 번호·해설
const withKey = (step: Parameters<typeof reviewKey>[0], s: Saved) => ({ ...s, key: reviewKey(step, s.total), explain: reviewExplain(step, s.total) });

async function count(institution: string) {
  const [r] = await rows<{ class_hours?: number }>(`institutions?id=eq.${institution}&select=class_hours`);
  return reviewCount(r?.class_hours);
}

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  if (!roomAuthReady()) return fail("NOT_CONFIGURED", 503);
  const step = req.nextUrl.searchParams.get("step");
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    if (!isReviewStep(step)) return fail("BAD_STEP", 400);
    if (ctx.test) return json({ set: REVIEW_SET, count: 3, done: null, test: true });
    if (await overLimit(`review:${ctx.institution.id}:${ctx.room}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const [run, n] = await Promise.all([assessRun(ctx.institution.id), count(ctx.institution.id)]);
    const [saved] = await rows<Saved>(`${where(ctx.institution.id, ctx.room, run, step)}&select=answers,correct,total`);
    return json({ set: REVIEW_SET, run, count: n, done: saved ? withKey(step, saved) : null });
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
    const step = body.step;
    if (!isReviewStep(step)) return fail("BAD_STEP", 400);
    if (body.set !== REVIEW_SET) return fail("BAD_SET", 400);
    if (ctx.test) {
      const score = gradeReview(step, body.answers, Array.isArray(body.answers) ? body.answers.length : 0);
      return score ? json({ saved: false, test: true, ...withKey(step, { answers: body.answers as number[], correct: score.correct, total: score.total }) }) : fail("BAD_ANSWERS", 400);
    }
    if (await overLimit(`review:${ctx.institution.id}:${ctx.room}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const [run, n] = await Promise.all([assessRun(ctx.institution.id), count(ctx.institution.id)]);
    if (body.run !== undefined && body.run !== run) return fail("STALE_RUN", 409);
    const score = gradeReview(step, body.answers, n);
    if (!score) return fail("BAD_ANSWERS", 400);
    const saved = await rows<Saved>("room_reviews?on_conflict=institution_id,room,session_date,run,step&select=answers,correct,total", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({
        institution_id: ctx.institution.id, room: ctx.room, session_date: today(), run, step,
        item_set: REVIEW_SET, answers: body.answers, correct: score.correct, total: score.total,
      }),
    });
    if (saved.length) return json({ saved: true, ...withKey(step, saved[0]) }, 201);
    const [first] = await rows<Saved>(`${where(ctx.institution.id, ctx.room, run, step)}&select=answers,correct,total`);
    return json({ saved: false, already: true, ...withKey(step, first ?? { answers: body.answers as number[], ...score }) });
  });
}
