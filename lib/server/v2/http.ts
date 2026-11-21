// ━━━ 서버 전용 · 신버전 API 공통 — 응답 모양 {error: 코드}, 설정 확인, 방 토큰·로그인 확인 ━━━
//   e2e(Node)가 라우트를 직접 부르므로 이 폴더는 상대 경로로만 import 한다(구버전 battle/check.ts 와 같은 이유).
import { NextResponse } from "next/server";
import { sameOrigin } from "../../rateLimit";
import { readBody } from "../../tokenHash";
import { dbReady, DbError, institutionById, rows, type Institution } from "./db";
import { roomAuthReady, roomFromRequest, testModeFromRequest } from "./roomAuth";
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
    if (e instanceof TypeError) {
      // fetch 자체가 실패(네트워크). 코드 버그도 TypeError 라 원인을 찾을 수 있게 기록은 남긴다
      console.error("v2 api:", e);
      return fail("FETCH_FAILED", 502);
    }
    throw e;
  }
}

interface StudentCtx {
  institution: Institution;
  room: number;
  /** 테스트 모드(TC_08)로 들어온 선생님. kit: 시연 키트(0번) 명령을 보낼 수 있나(소속 선생님·담당자 ○, 운영자 ×, 부록 2-2) */
  test?: { userId: string; kit: boolean; exp: number };
}

/** 테스트 모드 쿠키가 맞고, 켠 사람이 아직 그 기관 소속(또는 운영자)이면 그 기관 시연 방(0번) 맥락.
 *  쿠키는 12시간 가지만 소속은 요청마다 다시 본다 — 내보낸 선생님의 PC 가 남은 시간 동안 테스트 모드로 남지 않게 */
export async function testMode(req: Request): Promise<StudentCtx | null> {
  const claim = testModeFromRequest(req);
  if (!claim) return null;
  const user = encodeURIComponent(claim.userId);
  const [institution, member, op] = await Promise.all([
    institutionById(claim.institutionId),
    rows(`memberships?user_id=eq.${user}&institution_id=eq.${claim.institutionId}&select=role`),
    rows(`operators?user_id=eq.${user}&select=user_id`),
  ]);
  if (!institution || (!member.length && !op.length)) return null;
  return { institution, room: 0, test: { userId: claim.userId, kit: member.length > 0, exp: claim.exp } };
}

/** 방 토큰을 확인하고 기관을 읽는다. 기관 방 수가 줄어 방이 밖으로 나갔으면 그 토큰도 거절.
 *  테스트 모드 쿠키가 살아 있으면 방 토큰보다 먼저 본다. 그 PC 의 점수·대결은 실습 DB 에 쓰지 않는다(score·battle 이 ctx.test 를 본다) */
export async function student(req: Request): Promise<StudentCtx | Response> {
  if (!roomAuthReady()) return fail("NO_SECRET", 503);
  const tm = await testMode(req);
  if (tm) return tm;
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

/** 새 화면 API 계약: 네트워크 연결 실패도 UPSTREAM_ERROR. 기존 guarded 의 응답은 유지한다 */
export async function guardedForScreens(run: () => Promise<Response>): Promise<Response> {
  return guarded(async () => {
    try {
      return await run();
    } catch (e) {
      if (e instanceof TypeError) throw new DbError(502);
      throw e;
    }
  });
}
