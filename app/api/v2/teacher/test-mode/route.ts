import { NextRequest } from "next/server";
import { TEST_ANSWERS } from "../../../test-mode/answers";
import { overLimit } from "../../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, staff, testMode, UUID } from "../../../../../lib/server/v2/http";
import { roomAuthReady, signTestMode, TEST_COOKIE, TEST_MODE_MS } from "../../../../../lib/server/v2/roomAuth";
import { canAct } from "../../../../../lib/server/v2/teacher";

// TC_08 테스트 모드(T-06, FR-R3-05): 구버전 공용 비밀번호(EDU_TEST_PIN) 대신 로그인.
//   GET                          → { on, until?, code? } 이 PC 가 테스트 모드인가. 정답은 싣지 않는다
//   POST { institution, on:true } → 로그인한 그 기관 선생님·담당자·운영자(부록 2-2)가 이 PC 에 12시간 쿠키를 굽는다
//   POST { on:false }             → 끄기. 로그인 없이(켜 둔 PC 를 정리하는 동작)
//   POST { fill:true }            → 「정답 채우기」. 쿠키가 살아 있을 때 누른 그 순간에만 정답표를 싣는다(구버전과 같음)
//   쿠키는 httpOnly·/api/v2 에만. 켜지면 학생 API 는 그 기관 시연 방(0번) 맥락이 되고, 점수·대결은 실습 DB 에 쓰지 않는다
//   (lib/server/v2/http student). 단계 잠금 풀기는 화면 몫.

export const dynamic = "force-dynamic";

const cookie = (value: string, maxAgeS: number) =>
  `${TEST_COOKIE}=${value}; Path=/api/v2; Max-Age=${maxAgeS}; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

const withCookie = (res: Response, value: string) => {
  res.headers.append("Set-Cookie", value);
  return res;
};

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const tm = roomAuthReady() ? await testMode(req) : null;
    return json(tm ? { on: true, until: new Date(tm.test!.exp).toISOString(), code: tm.institution.code } : { on: false });
  });
}

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  if (body.on === false) return withCookie(json({ on: false }), cookie("", 0));
  if (!roomAuthReady()) return fail("NO_SECRET", 503);
  return guarded(async () => {
    if (body.fill === true) {
      const tm = await testMode(req);
      return tm ? json({ answers: TEST_ANSWERS }) : fail("NOT_TEST_MODE", 403);
    }
    if (body.on !== true) return fail("BAD_REQUEST", 400);
    const s = await staff(req);
    if (s instanceof Response) return s;
    const id = typeof body.institution === "string" && UUID.test(body.institution) ? body.institution : "";
    if (!id || !canAct(s, id, ["admin", "teacher"], true)) return fail("FORBIDDEN", 403);
    if (await overLimit(`test-mode:${s.userId}`, 60, 10)) return fail("RATE_LIMITED", 429);
    const exp = Date.now() + TEST_MODE_MS;
    return withCookie(json({ on: true, until: new Date(exp).toISOString() }), cookie(signTestMode(id, s.userId, exp), TEST_MODE_MS / 1000));
  });
}
