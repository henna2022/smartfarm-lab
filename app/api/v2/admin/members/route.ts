import { NextRequest } from "next/server";
import { db, DbError, overLimit, rows, rpc } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { canAct } from "../../../../../lib/server/v2/teacher";

// AD_01 선생님 목록·내보내기(A-01, FR-R3-04): 그 기관 담당자와 운영자만(부록 2-2).
//   GET    ?institution=        → { members: [{ user_id, email, role, created_at }], invitations: [기다리는 초대] }
//   DELETE { institution, userId } → 소속에서 뺀다(계정은 남김). 마지막 담당자는 409 LAST_ADMIN —
//          판정은 DB 트리거(memberships_guard)가 기관 행을 잠그고 하므로, 두 담당자를 동시에 빼는 요청도 하나만 통과한다

export const dynamic = "force-dynamic";

async function admin(req: NextRequest, id: unknown) {
  const s = await staff(req);
  if (s instanceof Response) return s;
  if (typeof id !== "string" || !UUID.test(id) || !canAct(s, id, ["admin"], true)) return fail("FORBIDDEN", 403);
  return id;
}

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const id = await admin(req, req.nextUrl.searchParams.get("institution"));
    if (id instanceof Response) return id;
    const [members, invitations] = await Promise.all([
      rpc("institution_members", { inst: id }),
      rows(`invitations?institution_id=eq.${id}&accepted_at=is.null&select=id,email,role,expires_at,created_at&order=created_at.desc`),
    ]);
    return json({ members, invitations });
  });
}

export async function DELETE(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const id = await admin(req, body.institution);
    if (id instanceof Response) return id;
    if (typeof body.userId !== "string" || !UUID.test(body.userId)) return fail("BAD_USER", 400);
    if (await overLimit(`members:${id}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const res = await db(`/rest/v1/memberships?user_id=eq.${body.userId}&institution_id=eq.${id}&select=user_id`, {
      method: "DELETE",
      headers: { Prefer: "return=representation" },
    });
    if (res.status === 400 && ((await res.json().catch(() => ({}))) as { message?: string }).message === "last admin") return fail("LAST_ADMIN", 409);
    if (!res.ok) throw new DbError(res.status);
    return ((await res.json()) as unknown[]).length ? json({ ok: true }) : fail("NOT_MEMBER", 404);
  });
}
