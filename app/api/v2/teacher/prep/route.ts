import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { asInt, fail, guardedForScreens as guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { today } from "../../../../../lib/server/v2/roomAuth";
import { canAct } from "../../../../../lib/server/v2/teacher";
import { PREP_PARTS } from "../../../../../lib/r4";

// 준비시간(FR-R4, T-07): 그 기관 선생님·담당자의 내 기록만, 운영자는 소속이 있어도 거절한다.
//   가장 최근 기록이 있으면 같은 log_date 를 고치고, 없으면 오늘 KST 날짜로 만든다.
//   읽기·쓰기를 합쳐 사용자·기관마다 분당 20회, minutes 0~600 정수·note 500자까지.
//   R4: parts(교안 읽기·연수·키트·리허설·기타, 각 0~600 정수)를 보내면 minutes 는 그 합(600 이하)으로 정한다.

export const dynamic = "force-dynamic";

type Parts = Record<(typeof PREP_PARTS)[number]["key"], number>;
type Log = { log_date: string; minutes: number; note: string | null; parts?: Parts | null };
const logView = (log: Log) => ({ logDate: log.log_date, minutes: log.minutes, note: log.note, parts: log.parts ?? null });

/** 항목별 분: 아는 항목만, 각 0~600 정수, 빠진 항목은 0. 틀리면 null */
function readParts(v: unknown): Parts | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const known = PREP_PARTS.map((p) => p.key) as string[];
  if (Object.keys(v).some((k) => !known.includes(k))) return null;
  const out = {} as Parts;
  for (const { key } of PREP_PARTS) {
    const n = (v as Record<string, unknown>)[key] ?? 0;
    const m = asInt(n, 0, 600);
    if (m === null) return null;
    out[key] = m;
  }
  return out;
}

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
    const parts = write && body.parts !== undefined ? readParts(body.parts) : null;
    if (write && body.parts !== undefined && !parts) return fail("BAD_PARTS", 400);
    const minutes = parts ? Object.values(parts).reduce((a, b) => a + b, 0) : asInt(body.minutes, 0, 600);
    if (parts && minutes! > 600) return fail("BAD_PARTS", 400);
    if (write && minutes === null) return fail("BAD_MINUTES", 400);
    if (write && body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) return fail("BAD_NOTE", 400);
    if (await overLimit(`prep:${id}:${s.userId}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const where = `prep_logs?institution_id=eq.${id}&user_id=eq.${encodeURIComponent(s.userId)}`;
    const [existing] = await rows<Log>(`${where}&select=log_date,minutes,note,parts&order=log_date.desc&limit=1`);
    if (!write) return json({ log: existing ? logView(existing) : null });
    const logDate = existing?.log_date ?? today();
    const values = { minutes, note: body.note ?? null, parts, updated_at: new Date().toISOString() };
    const [saved] = await rows<Log>(existing ? `${where}&log_date=eq.${logDate}&select=log_date,minutes,note,parts` : "prep_logs?select=log_date,minutes,note,parts", {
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
