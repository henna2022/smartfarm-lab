import { NextRequest } from "next/server";
import { guardedForScreens as guarded, precheck } from "../../../../../../lib/server/v2/http";
import { report, reportCsv, reportParams } from "../../../../../../lib/server/v2/growth";

// 집계 CSV(FR-R4-07, 학습 성장 D2 로 바꿈): ?institution=<ID>&from=&to=(없으면 이번 학년도 3월 1일 ~ 오늘 KST, 최대 1년).
//   한 줄이 회차(학급) 하나. 자리 번호·짝 번호·응답 원본은 내보내지 않고 칸마다 자리 5 미만이면 비운다(lib/server/v2/growth.ts).
//   그 기관 선생님·담당자·운영자, 기관마다 분당 10회. 엑셀이 바로 열게 UTF-8 BOM.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const p = await reportParams(req, "assess-csv");
    if (p instanceof Response) return p;
    return new Response(reportCsv(await report(p.id, p.from, p.to, p.open)), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="report-${p.inst.code}-${p.from}-${p.to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
