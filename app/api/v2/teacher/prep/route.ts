import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { asInt, fail, guardedForScreens as guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { today } from "../../../../../lib/server/v2/roomAuth";
import { canAct } from "../../../../../lib/server/v2/teacher";

// 준비시간(FR-R4, T-07): 그 기관 선생님·담당자의 내 기록만, 운영자는 소속이 있어도 거절한다.
//   가장 최근 기록이 있으면 같은 log_date 를 고치고, 없으면 오늘 KST 날짜로 만든다.
//   읽기·쓰기를 합쳐 사용자·기관마다 분당 20회, minutes 0~600 정수·note 500자까지.

export const dynamic = "force-dynamic";

type Log = { log_date: string; minutes: number; note: string | null };
const logView = (log: Log) => ({ logDate: log.log_date, minutes: log.minutes, note: log.note });

async function handle(req: NextRequest, write: boolean) {
  const bad = precheck(req, write);
  if (bad) return bad;
  const body = write ? await readBody(req) : {};
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const value = write ? body.institution : req.nextUrl.searchParams.get("institution");
    const id = typeof value === "string" && UUID.test(value) ? value : "";
    if (!id || s.operator || !canAct(s, id)) return fail("FORBIDDEN", 403);
    const minutes = asInt(body.minutes, 0, 600);
    if (write && minutes === null) return fail("BAD_MINUTES", 400);
    if (write && body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) return fail("BAD_NOTE", 400);
    if (await overLimit(`prep:${id}:${s.userId}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const where = `prep_logs?institution_id=eq.${id}&user_id=eq.${encodeURIComponent(s.userId)}`;
    const [existing] = await rows<Log>(`${where}&select=log_date,minutes,note&order=log_date.desc&limit=1`);
    if (!write) return json({ log: existing ? logView(existing) : null });
    const logDate = existing?.log_date ?? today();
    const values = { minutes, note: body.note ?? null, updated_at: new Date().toISOString() };
    const [saved] = await rows<Log>(existing ? `${where}&log_date=eq.${logDate}&select=log_date,minutes,note` : "prep_logs?select=log_date,minutes,note", {
      method: existing ? "PATCH" : "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(existing ? values : { institution_id: id, user_id: s.userId, log_date: logDate, ...values }),
    });
    if (!saved) return fail("UPSTREAM_ERROR", 502);
    return json({ log: logView(saved) });
  });
}

export const GET = (req: NextRequest) => handle(req, false);
export const POST = (req: NextRequest) => handle(req, true);
