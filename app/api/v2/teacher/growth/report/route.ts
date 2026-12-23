import { NextRequest } from "next/server";
import { guardedForScreens as guarded, json, precheck } from "../../../../../../lib/server/v2/http";
import { report, reportParams } from "../../../../../../lib/server/v2/growth";

// 기관 보고(설계안 8절): ?institution=<ID>&from=&to=(없으면 이번 학년도 3월 1일 ~ 오늘 KST, 최대 1년).
//   회차(학급)별 집계만. 자리 번호·짝 번호·응답 원본 없음, 칸마다 자리 5 미만이면 비움. 진행 중 회차는 빠짐. 기관마다 분당 10회

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const p = await reportParams(req, "growth-report");
    if (p instanceof Response) return p;
    return json({ institution: p.inst.name, from: p.from, to: p.to, minRooms: 5, openRun: p.open.run, runs: await report(p.id, p.from, p.to, p.open) });
  });
}
