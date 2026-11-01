// ━━━ 서버 전용 · 신버전 API 공통 — 응답 모양 {error: 코드}, 설정 확인, 방 토큰·로그인 확인 ━━━
//   e2e(Node)가 라우트를 직접 부르므로 이 폴더는 상대 경로로만 import 한다(구버전 battle/check.ts 와 같은 이유).
import { NextResponse } from "next/server";
import { sameOrigin } from "../../rateLimit";
import { readBody } from "../../tokenHash";
import { dbReady, DbError, institutionById, type Institution } from "./db";
import { roomAuthReady, roomFromRequest } from "./roomAuth";
import { staffFromRequest, type Staff } from "./teacher";

export const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export const fail = (error: string, status: number, extra: object = {}) => json({ error, ...extra }, status);

/** DB 설정이 없거나, 쓰기인데 다른 사이트에서 왔으면 바로 돌려줄 응답 */
export function precheck(req: Request, write: boolean): Response | null {
  if (!dbReady()) return fail("NOT_CONFIGURED", 503);
  if (write && !sameOrigin(req)) return fail("BAD_ORIGIN", 403);
  return null;
}

/** 처리 중 DB 오류는 502, 그 밖은 다시 던진다 */
export async function guarded(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof DbError || (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError" || e.message.startsWith("auth ")))) {
      console.error("v2 api:", e.message);
      return fail("UPSTREAM_ERROR", 502);
    }
    if (e instanceof TypeError) return fail("FETCH_FAILED", 502); // fetch 자체가 실패(네트워크)
    throw e;
  }
}

export interface StudentCtx {
  institution: Institution;
  room: number;
}

/** 방 토큰을 확인하고 기관을 읽는다. 기관 방 수가 줄어 방이 밖으로 나갔으면 그 토큰도 거절 */
export async function student(req: Request): Promise<StudentCtx | Response> {
  if (!roomAuthReady()) return fail("NO_SECRET", 503);
  const claim = roomFromRequest(req);
  if (!claim) return fail("BAD_TOKEN", 401);
  const institution = await institutionById(claim.institutionId);
  if (!institution || claim.room > institution.room_count) return fail("BAD_TOKEN", 401);
  return { institution, room: claim.room };
}

export async function staff(req: Request): Promise<Staff | Response> {
  const s = await staffFromRequest(req);
  return s ?? fail("NOT_SIGNED_IN", 401);
}

export { readBody };

export const asInt = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
