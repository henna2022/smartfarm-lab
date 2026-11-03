import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../../lib/server/v2/db";
import { asInt, fail, guardedForScreens as guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { canAct } from "../../../../../lib/server/v2/teacher";
import { schoolTerm } from "../../../../../lib/server/v2/term";

// 학기 말 설문(FR-R4, A-02): 그 기관 선생님·담당자의 이번 학기 내 응답, 운영자 ×.
//   KST 3~8월은 YYYY-1, 9~2월은 YYYY-2(1·2월은 전년도). 기존 응답은 생성 시각을 유지하며 고친다.
//   role 은 현재 소속에서 읽고, 사용자·기관마다 읽기·쓰기를 합쳐 분당 20회로 제한한다.

export const dynamic = "force-dynamic";

type Survey = { id: number; intent: number; reason: string | null; created_at: string };
const surveyView = (survey: Survey) => ({ intent: survey.intent, reason: survey.reason, createdAt: survey.created_at });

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
    const intent = asInt(body.intent, 1, 4);
    if (write && intent === null) return fail("BAD_INTENT", 400);
    if (write && body.reason !== undefined && (typeof body.reason !== "string" || body.reason.length > 1000)) return fail("BAD_REASON", 400);
    if (await overLimit(`survey:${id}:${s.userId}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const { term, since, until } = schoolTerm();
    const where = `renewal_surveys?institution_id=eq.${id}&user_id=eq.${encodeURIComponent(s.userId)}&created_at=gte.${encodeURIComponent(since)}&created_at=lt.${encodeURIComponent(until)}`;
    const [existing] = await rows<Survey>(`${where}&select=id,intent,reason,created_at&order=created_at.desc&limit=1`);
    if (!write) return json({ term, survey: existing ? surveyView(existing) : null });
    const role = s.memberships.find((m) => m.institution_id === id)!.role;
    const values = { role, intent, reason: body.reason ?? null };
    const [saved] = await rows<Survey>(existing ? `${where}&id=eq.${existing.id}&select=id,intent,reason,created_at` : "renewal_surveys?select=id,intent,reason,created_at", {
      method: existing ? "PATCH" : "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(existing ? values : { institution_id: id, user_id: s.userId, ...values }),
    });
    if (!saved) return fail("UPSTREAM_ERROR", 502);
    return json({ term, survey: surveyView(saved) });
  });
}

export const GET = (req: NextRequest) => handle(req, false);
export const POST = (req: NextRequest) => handle(req, true);
