import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, staff, UUID } from "../../../../../lib/server/v2/http";
import { today } from "../../../../../lib/server/v2/roomAuth";
import { canAct } from "../../../../../lib/server/v2/teacher";
import { assessRun, DAY, type Row } from "../../../../../lib/server/v2/assessment";
import { classSummary, seats, type Prog, type Proc } from "../../../../../lib/server/v2/growth";

// 자리별 변화·학급 요약(설계안 7절, D2): ?institution=<ID>&date=YYYY-MM-DD(없으면 오늘 KST)&run=(없으면 지금 회차, 그날 없으면 마지막)
//   그 기관 선생님·담당자·운영자만. 자리별 값은 이 화면에만 나가고 기관 보고·CSV 에는 나가지 않는다. 기관마다 분당 30회.
//   시도·막힘·머문 시간은 학생 PC 가 보낸 참고값(화면에 그렇게 적는다). 점수는 서버 채점.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const q = req.nextUrl.searchParams;
    const id = q.get("institution") ?? "";
    if (!UUID.test(id)) return fail("BAD_INSTITUTION", 400);
    if (!canAct(s, id, ["admin", "teacher"], true)) return fail("FORBIDDEN", 403);
    const date = q.get("date") ?? today();
    if (!DAY.test(date)) return fail("BAD_DATE", 400);
    const want = q.get("run");
    if (want !== null && !/^[1-9]\d{0,5}$/.test(want)) return fail("BAD_RUN", 400);
    if (await overLimit(`growth:${id}`, 60, 30)) return fail("RATE_LIMITED", 429);
    const at = `institution_id=eq.${id}&session_date=eq.${date}`;
    const [assess, proc, prog, current] = await Promise.all([
      rows<Row>(`assessments?${at}&select=room,run,phase,answers,correct,total,item_set`),
      rows<Proc & { run: number }>(`room_process?${at}&select=room,run,step,tries,fails,hints,active_sec,kit_sent,kit_ok,done_at`),
      rows<Prog & { run: number }>(`room_progress?${at}&select=room,run,weather,ai,sensor,auto`),
      assessRun(id),
    ]);
    const runs = [...new Set([...assess, ...proc, ...prog].map((r) => r.run))].sort((a, b) => a - b);
    const run = want !== null ? Number(want) : runs.includes(current) ? current : runs.at(-1) ?? current;
    const [cr] = await rows<{ grade: number | null; class_no: number | null; class_hours: number }>(
      `class_runs?institution_id=eq.${id}&run=eq.${run}&select=grade,class_no,class_hours`);
    const list = seats(assess.filter((r) => r.run === run), proc.filter((r) => r.run === run), prog.filter((r) => r.run === run));
    return json({
      date, run, current, runs,
      classRun: { grade: cr?.grade ?? null, classNo: cr?.class_no ?? null, hours: cr?.class_hours ?? null },
      seats: list, summary: classSummary(list),
    });
  });
}
