import { NextRequest } from "next/server";
import { institutionById, overLimit, rows } from "../../../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, precheck, staff, UUID } from "../../../../../../lib/server/v2/http";
import { pairId, roomAuthReady, today } from "../../../../../../lib/server/v2/roomAuth";
import { canAct } from "../../../../../../lib/server/v2/teacher";
import { DAY, marks, type Row } from "../../../../../../lib/server/v2/assessment";
import { ITEMS } from "../../../../../../lib/r4";

// R4 사전·사후 응답 CSV(FR-R4-07): ?institution=<ID>&from=&to=(YYYY-MM-DD, 없으면 이번 학년도 3월 1일 ~ 오늘 KST).
//   한 줄이 응답 하나. 방 번호 대신 짝 번호(기관·날짜·회차·방을 서버 비밀값으로 섞은 8자리). 기간은 최대 1년.
//   그 기관 선생님·담당자·운영자, 기관마다 분당 10회. 엑셀이 바로 열게 UTF-8 BOM.

export const dynamic = "force-dynamic";

type Full = Row & { session_date: string; created_at: string };
const PAGE = 1000; // PostgREST 기본 최대 행 수
const yearStart = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return `${m >= 3 ? y : y - 1}-03-01`;
};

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
    const to = q.get("to") ?? today();
    const from = q.get("from") ?? yearStart(to);
    if (!DAY.test(from) || !DAY.test(to) || from > to || Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return fail("BAD_RANGE", 400);
    if (!roomAuthReady()) return fail("NO_SECRET", 503); // 짝 번호를 비밀값 없이 만들면 방 번호로 되돌릴 수 있다
    if (await overLimit(`assess-csv:${id}`, 60, 10)) return fail("RATE_LIMITED", 429);
    const inst = await institutionById(id);
    if (!inst) return fail("BAD_INSTITUTION", 400);

    const list: Full[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = await rows<Full>(
        `assessments?institution_id=eq.${id}&session_date=gte.${from}&session_date=lte.${to}` +
          `&select=room,run,phase,answers,correct,total,item_set,session_date,created_at&order=session_date.asc,run.asc,room.asc,phase.desc&limit=${PAGE}&offset=${offset}`,
      );
      list.push(...page);
      if (page.length < PAGE) break;
    }
    const head = ["날짜", "회차", "짝번호", "단계", "문항세트", ...ITEMS.map((_, i) => `문${i + 1}`), "맞힌수", "문항수", "제출시각"];
    // ponytail: 문항 세트가 하나(r4-v1)라 지금 정답으로 표시한다. 세트를 바꾸면 세트별 정답을 두고 여기서 고른다
    const lines = list.map((r) => [
      r.session_date, r.run, pairId(id, r.session_date, r.run, r.room), r.phase === "pre" ? "사전" : "사후", r.item_set ?? "",
      ...marks(r.answers), r.correct, r.total,
      new Date(r.created_at).toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" }),
    ].join(","));
    return new Response("﻿" + [head.join(","), ...lines].join("\r\n") + "\r\n", {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="assessment-${inst.code}-${from}-${to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
