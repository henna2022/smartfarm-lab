import { NextRequest } from "next/server";
import { db, overLimit, rows, rpc } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { newSecret, sha256 } from "../../../../../lib/server/v2/secret";
import { canAct } from "../../../../../lib/server/v2/teacher";

// AD_01 선생님 초대(A-01, FR-R3-04): 그 기관 담당자와 운영자만(부록 2-2. 운영자가 새 기관의 첫 담당자를 초대한다).
//   POST   { institution, email, role: admin|teacher } → 7일짜리 초대. 이미 소속된 이메일이면 409 ALREADY_MEMBER.
//          같은 이메일에 기다리는 초대가 있으면 지우고 새로 만든다(다시 보내기).
//          링크 토큰은 원문을 메일·응답에만 싣고 DB 에는 해시만(invitations.token_hash).
//          메일은 Supabase Auth 가 보낸다: 계정이 없으면 /auth/v1/invite(계정을 만들고 링크), 있으면 /auth/v1/otp(로그인 링크).
//          링크는 <사이트>/t?invite=<토큰> 으로 돌아오고, 화면이 로그인 뒤 POST /api/v2/invitations/accept 를 부른다.
//          메일이 막혀도 초대는 남기고 mailed:false 와 link 를 돌려준다(담당자가 직접 전할 수 있게. 수락은 그 이메일로 로그인해야 됨)
//   DELETE { institution, id } → 기다리는 초대 취소

export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

async function admin(req: NextRequest, body: Record<string, unknown>) {
  const s = await staff(req);
  if (s instanceof Response) return s;
  const id = typeof body.institution === "string" && UUID.test(body.institution) ? body.institution : "";
  if (!id || !canAct(s, id, ["admin"], true)) return fail("FORBIDDEN", 403);
  return { s, id };
}

/** 초대 메일. 보냈으면 true. 실패해도 초대는 남긴다 */
async function mail(email: string, redirect: string): Promise<boolean> {
  const to = `?redirect_to=${encodeURIComponent(redirect)}`;
  const invite = await db(`/auth/v1/invite${to}`, { method: "POST", body: JSON.stringify({ email }) }, 10_000);
  if (invite.ok) return true;
  if (invite.status !== 422) return false; // 422 = 이미 계정이 있음 → 로그인 링크로
  const otp = await db(`/auth/v1/otp${to}`, { method: "POST", body: JSON.stringify({ email, create_user: false }) }, 10_000);
  return otp.ok;
}

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const who = await admin(req, body);
    if (who instanceof Response) return who;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email.length > 254 || !EMAIL.test(email)) return fail("BAD_EMAIL", 400);
    if (body.role !== "admin" && body.role !== "teacher") return fail("BAD_ROLE", 400);
    if (await overLimit(`invite:${who.id}`, 60, 20)) return fail("RATE_LIMITED", 429);

    const members = await rpc<{ email: string }[]>("institution_members", { inst: who.id });
    if (members.some((m) => m.email?.toLowerCase() === email)) return fail("ALREADY_MEMBER", 409);

    const token = newSecret();
    await rows(`invitations?institution_id=eq.${who.id}&email=eq.${encodeURIComponent(email)}&accepted_at=is.null`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    });
    const [inv] = await rows<{ id: string; expires_at: string }>("invitations?select=id,email,role,expires_at", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ institution_id: who.id, email, role: body.role, token_hash: sha256(token), created_by: who.s.userId }),
    });
    const link = `${req.nextUrl.origin}/t?invite=${token}`;
    const mailed = await mail(email, link).catch(() => false);
    return json({ ...inv, mailed, link }, 201);
  });
}

export async function DELETE(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const who = await admin(req, body);
    if (who instanceof Response) return who;
    if (typeof body.id !== "string" || !UUID.test(body.id)) return fail("BAD_ID", 400);
    const gone = await rows(`invitations?id=eq.${body.id}&institution_id=eq.${who.id}&accepted_at=is.null&select=id`, {
      method: "DELETE",
      headers: { Prefer: "return=representation" },
    });
    return gone.length ? json({ ok: true }) : fail("NO_INVITATION", 404);
  });
}
