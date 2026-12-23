import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, student } from "../../../../lib/server/v2/http";
import { roomAuthReady, today } from "../../../../lib/server/v2/roomAuth";
import { assessRun, marks } from "../../../../lib/server/v2/assessment";

// 학생 리포트(설계안 14-5): 방 토큰의 그 자리·오늘·지금 회차 것만. 다른 자리·반 평균·순위는 없다.
//   선생님 자리 카드·기관 집계와 같은 서버 채점 값(assessments·room_reviews)을 그대로 돌려준다.
//   GET → { pre, post: { correct, total, marks: ("1"|"0"|"?")[] } | null, reviews: { step, correct, total }[] }

export const dynamic = "force-dynamic";

type A = { phase: "pre" | "post"; answers: number[]; correct: number; total: number };

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  if (!roomAuthReady()) return fail("NOT_CONFIGURED", 503);
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    if (ctx.test) return json({ test: true, pre: null, post: null, reviews: [] });
    if (await overLimit(`report:${ctx.institution.id}:${ctx.room}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const run = await assessRun(ctx.institution.id);
    const at = `institution_id=eq.${ctx.institution.id}&room=eq.${ctx.room}&session_date=eq.${today()}&run=eq.${run}`;
    const [assess, reviews] = await Promise.all([
      rows<A>(`assessments?${at}&item_set=eq.r4-v1&select=phase,answers,correct,total`),
      rows<{ step: string; correct: number; total: number }>(`room_reviews?${at}&select=step,correct,total&order=step`),
    ]);
    const one = (phase: A["phase"]) => {
      const a = assess.find((x) => x.phase === phase);
      return a ? { correct: a.correct, total: a.total, marks: marks(a.answers) } : null;
    };
    // 사후를 내기 전에는 아무것도 주지 않는다(사전 정오표를 보고 사후를 고칠 수 있으므로)
    if (!assess.some((a) => a.phase === "post")) return json({ pre: null, post: null, reviews: [] });
    return json({ pre: one("pre"), post: one("post"), reviews });
  });
}
