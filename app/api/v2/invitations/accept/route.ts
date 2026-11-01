import { NextRequest } from "next/server";
import { institutionById, overLimit, rpc } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, staff } from "../../../../../lib/server/v2/http";
import { SECRET_FORMAT, sha256 } from "../../../../../lib/server/v2/secret";

// 초대 수락(FR-R3-04): { token } + 로그인(Bearer). 초대 메일 링크(<사이트>/t?invite=<토큰>)로 돌아온 화면이 로그인 직후 부른다.
//   토큰 해시가 맞고, 7일 안이고, 아직 안 썼고, 로그인한 이메일이 초대 이메일과 같을 때만 소속을 만든다(DB 함수 accept_invitation 한 번).
//   하나라도 어긋나면 같은 404 INVALID_INVITATION — 어느 조건이 틀렸는지 알려 주지 않는다

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    if (typeof body.token !== "string" || !SECRET_FORMAT.test(body.token)) return fail("INVALID_INVITATION", 404);
    if (await overLimit(`accept:${s.userId}`, 60, 10)) return fail("RATE_LIMITED", 429);
    const id = await rpc<string | null>("accept_invitation", { p_token_hash: sha256(body.token), p_user: s.userId, p_email: s.email });
    const inst = id ? await institutionById(id) : null;
    return inst ? json({ institution: { id: inst.id, code: inst.code, name: inst.name } }) : fail("INVALID_INVITATION", 404);
  });
}
