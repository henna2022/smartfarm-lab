import { randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { COOKIE, configured, database, errorResponse, hashSecret, json, PersonalError, readBody, sameOrigin } from "@/lib/personal/server";
import { KIT_CODE_PATTERN, normalizeKitCode, type PersonalKit } from "@/lib/personal/types";
export const runtime = "nodejs";

// 팀 시험용 키트(2026-11-03 본인 결정): 환경변수 PERSONAL_TEST_KIT_CODE 의 8자리 코드 하나만 개인 DB 없이
// 「시험용 키트」로 연다. 쿠키는 그 코드에서 만든 값이라 환경변수를 바꾸거나 지우면 바로 끊긴다. 실제 키트 신호는 없다.
const testCode = () => { const c = normalizeKitCode(process.env.PERSONAL_TEST_KIT_CODE ?? ""); return KIT_CODE_PATTERN.test(c) ? c : null; };
const testToken = (code: string) => hashSecret(`test-kit|${code}`);
const TEST_KIT: PersonalKit = { id: "test-kit", name: "시험용 키트", lastSeen: null, telemetry: null };

export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get(COOKIE)?.value;
    const test = testCode();
    if (test && token === testToken(test)) return json({ configured: true, device: TEST_KIT });
    if (!configured()) return json({ configured: !!test, device: null });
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
    if (!KIT_CODE_PATTERN.test(code)) throw new PersonalError(400, "키트에 동봉된 8자리 연결코드를 확인해 주세요.");
    const test = testCode(); // 둘 다 8자라 길이가 같다
    const token = test && timingSafeEqual(Buffer.from(code), Buffer.from(test)) ? testToken(test) : randomBytes(32).toString("hex");
    if (!test || token !== testToken(test)) {
      const result = await database<{ ok?: boolean; error?: string }>("rpc/personal_open_session", {
        p_code_hash: hashSecret(code), p_token_hash: hashSecret(token),
        p_bucket: hashSecret(request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local"),
      });
      if (result.error === "rate_limited") throw new PersonalError(429, "시도가 많아요. 1분 후 다시 입력해 주세요.");
      if (!result.ok) throw new PersonalError(401, "연결코드가 맞지 않거나 사용할 수 없는 키트예요.");
    }
    const response = json({ ok: true });
    response.cookies.set(COOKIE, token, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "strict", path: "/api/personal", maxAge: 60 * 60 * 24 * 30 });
    return response;
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: NextRequest) {
  try {
    sameOrigin(request);
    const token = request.cookies.get(COOKIE)?.value;
    const test = testCode();
    if (token && /^[a-f0-9]{64}$/.test(token) && configured() && !(test && token === testToken(test))) await database(`personal_sessions?token_hash=eq.${hashSecret(token)}`, undefined, "DELETE");
    const response = json({ ok: true });
    response.cookies.set(COOKIE, "", { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "strict", path: "/api/personal", maxAge: 0 });
    return response;
  } catch (error) { return errorResponse(error); }
}
