import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { kitCookie, testKitCode, testKitToken } from "@/lib/personal/server";
import { institutionByCode, overLimit } from "@/lib/server/v2/db";
import { fail, guarded, json, precheck, readBody } from "@/lib/server/v2/http";
import { clientIp } from "@/lib/rateLimit";
import { roomAuthReady, signRoomToken, signTestMode, TEST_COOKIE, TEST_MODE_MS } from "@/lib/server/v2/roomAuth";

// ━━━ test.smartfarm-lab.com 팀 시험 입장(2026-11-15 본인 「번호 다 찾을 필요 없이 모든 화면」, 팀 비번 한 번) ━━━
//   TEST_SITE_PASSWORD 가 있는 배포(시험 프로젝트)에서만 열린다. 맞으면 한 번에 돌려준다:
//     ① 시험 기관(testlab) 1번 방 토큰 → 학생 화면(/k, /control)
//     ② 시험 선생님(TEST_TEACHER_EMAIL·PASSWORD, testlab 담당자) 로그인 세션 → 선생님·기관 관리자 화면(/t)
//     ③ 그 선생님 이름의 테스트 모드 쿠키 → 단계 잠금 풀림, 점수·대결은 실습 DB 에 안 씀(lib/server/v2/http testMode)
//     ④ 시험 키트 쿠키(PERSONAL_TEST_KIT_CODE) → 개인 화면
//   비번 시도는 IP 마다 분당 5회, 모든 IP 를 합쳐 시간당 60회.
export const dynamic = "force-dynamic";

const INSTITUTION = "testlab";
const ROOM = 1;
const digest = (s: string) => createHash("sha256").update(s).digest();

export async function POST(req: NextRequest) {
  const pass = process.env.TEST_SITE_PASSWORD;
  if (!pass) return fail("NOT_FOUND", 404);
  const bad = precheck(req, true);
  if (bad) return bad;
  if (!roomAuthReady()) return fail("NO_SECRET", 503);
  const body = await readBody(req);
  return guarded(async () => {
    const ip = clientIp(req);
    if (await overLimit(`test-pass:${digest(ip).toString("hex").slice(0, 16)}`, 60, 5)) return fail("RATE_LIMITED", 429);
    // IP 를 바꿔 가며 넣는 대입은 IP 별 제한을 지나간다. 모든 IP 를 합쳐 시간당 60번까지만 대조한다(4차 보안 점검, 2026-12-26).
    if (await overLimit("test-pass:all", 3600, 60)) return fail("RATE_LIMITED", 429);
    if (typeof body.password !== "string" || !timingSafeEqual(digest(body.password), digest(pass))) return fail("BAD_PASSWORD", 403);

    const inst = await institutionByCode(INSTITUTION);
    const sign = await fetch(`${process.env.NEXT_PUBLIC_SFL_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: process.env.NEXT_PUBLIC_SFL_SUPABASE_ANON_KEY ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({ email: process.env.TEST_TEACHER_EMAIL, password: process.env.TEST_TEACHER_PASSWORD }),
      signal: AbortSignal.timeout(10_000),
    });
    const staff = sign.ok ? ((await sign.json()) as { access_token: string; refresh_token: string; expires_in: number; user: { id: string } }) : null;
    if (!inst || !staff) return fail("NOT_READY", 503);

    const res = json({
      institution: { id: inst.id, code: inst.code, name: inst.name },
      room: ROOM,
      token: signRoomToken(inst.id, ROOM),
      staff: { access_token: staff.access_token, refresh_token: staff.refresh_token, expires_in: staff.expires_in },
    });
    res.cookies.set(TEST_COOKIE, signTestMode(inst.id, staff.user.id), {
      httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/v2", maxAge: TEST_MODE_MS / 1000,
    });
    const kit = testKitCode();
    if (kit) res.cookies.set(...kitCookie(req, testKitToken(kit)));
    return res;
  });
}
