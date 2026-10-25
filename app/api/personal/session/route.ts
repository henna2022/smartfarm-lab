import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { COOKIE, configured, database, errorResponse, hashSecret, json, PersonalError, readBody, sameOrigin } from "@/lib/personal/server";
import { KIT_CODE_PATTERN, normalizeKitCode, type PersonalKit } from "@/lib/personal/types";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    if (!configured()) return json({ configured: false, device: null });
    const token = request.cookies.get(COOKIE)?.value;
    const device = token && /^[a-f0-9]{64}$/.test(token)
      ? await database<PersonalKit | null>("rpc/personal_read_session", { p_token_hash: hashSecret(token) }) : null;
    return json({ configured: true, device });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    const body = await readBody(request);
    const code = typeof body.code === "string" ? normalizeKitCode(body.code) : "";
    if (!KIT_CODE_PATTERN.test(code)) throw new PersonalError(400, "키트에 동봉된 SF로 시작하는 연결코드를 확인해 주세요.");
    const token = randomBytes(32).toString("hex");
    const result = await database<{ ok?: boolean; error?: string }>("rpc/personal_open_session", {
      p_code_hash: hashSecret(code), p_token_hash: hashSecret(token),
      p_bucket: hashSecret(request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local"),
    });
    if (result.error === "rate_limited") throw new PersonalError(429, "시도가 많아요. 1분 후 다시 입력해 주세요.");
    if (!result.ok) throw new PersonalError(401, "연결코드가 맞지 않거나 사용할 수 없는 키트예요.");
    const response = json({ ok: true });
    response.cookies.set(COOKIE, token, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "strict", path: "/api/personal", maxAge: 60 * 60 * 24 * 30 });
    return response;
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: NextRequest) {
  try {
    sameOrigin(request);
    const token = request.cookies.get(COOKIE)?.value;
    if (token && /^[a-f0-9]{64}$/.test(token)) await database(`personal_sessions?token_hash=eq.${hashSecret(token)}`, undefined, "DELETE");
    const response = json({ ok: true });
    response.cookies.set(COOKIE, "", { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "strict", path: "/api/personal", maxAge: 0 });
    return response;
  } catch (error) { return errorResponse(error); }
}
