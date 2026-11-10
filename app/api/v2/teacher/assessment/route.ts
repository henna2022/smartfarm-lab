import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, staff, UUID } from "../../../../../lib/server/v2/http";
import { today } from "../../../../../lib/server/v2/roomAuth";
import { canAct } from "../../../../../lib/server/v2/teacher";
import { DAY, MIN_PAIRS, summarize, type Row } from "../../../../../lib/server/v2/assessment";

// R4 사전·사후 문항 요약(T-02 카드, FR-R4-07): ?institution=<ID>&date=YYYY-MM-DD(없으면 오늘 KST).
//   그 기관 선생님·담당자·운영자. 회차마다 응답 수와, 짝(사전·사후 둘 다 낸 방)이 MIN_PAIRS 이상일 때만 평균·문항별 정답률.
//   방 번호별 점수는 돌려주지 않는다(2026-11-10 본인 결정). 기관마다 분당 30회.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const id = req.nextUrl.searchParams.get("institution") ?? "";
    if (!UUID.test(id)) return fail("BAD_INSTITUTION", 400);
    if (!canAct(s, id, ["admin", "teacher"], true)) return fail("FORBIDDEN", 403);
    const date = req.nextUrl.searchParams.get("date") ?? today();
    if (!DAY.test(date)) return fail("BAD_DATE", 400);
    if (await overLimit(`assess-sum:${id}`, 60, 30)) return fail("RATE_LIMITED", 429);
    const list = await rows<Row>(`assessments?institution_id=eq.${id}&session_date=eq.${date}&select=room,run,phase,answers,correct,total,item_set`);
    const runs = [...new Set(list.map((r) => r.run))].sort((a, b) => a - b);
    return json({ date, minPairs: MIN_PAIRS, runs: runs.map((run) => ({ run, ...summarize(list.filter((r) => r.run === run)) })) });
  });
}
