import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { clientIp, createRateLimiter, pinFromEnv } from "@/lib/rateLimit";
import { TEST_ANSWERS } from "./answers";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 테스트 모드 잠금 해제 (세부 단계 잠금 우회 + 「정답 채우기」 — 교사·검수자용)
//
//   ▸ 비밀번호는 서버에서 검사한다. 클라이언트 번들에 넣으면 학생이 그대로 읽고,
//     그러면 앞 단계를 건너뛰는 것이 반 전체에 퍼진다.
//   ▸ /api/reset 과 같은 성격의 잠금이다 — 실수·장난을 막는 장치이지 보안이 아니다.
//     그래서 같은 방식으로 시도 횟수를 제한한다.
//   ▸ 다만 정답표(TEST_ANSWERS)만큼은 다르다 — 켜져 있다는 사실만으로는 나가지 않고,
//     이 쿠키가 유효한 상태에서 교사가 「정답 채우기」를 눌러 POST {fill:true} 를
//     보낼 때만 실어 보낸다(GET 에는 절대 싣지 않는다). 아래 answers.ts 헤더 참고.
//
// ━━━ 왜 켜짐 상태를 서버가 서명해서 들고 있나 ━━━
//   예전에는 통과 뒤 브라우저가 localStorage 에 dg_test_mode="1" 을 적는 것으로
//   끝냈다. 그러면 비밀번호를 아예 몰라도 개발자도구에 한 줄
//       localStorage.setItem('dg_test_mode','1')
//   이면 잠금이 통째로 열린다 — 막으려던 "장난"이 정확히 이 모양이라, 서버 검사가
//   사실상 아무것도 지키지 못하고 있었다.
//   이제 통과하면 서버가 HMAC 으로 서명한 값을 httpOnly 쿠키에 담아 준다.
//     · httpOnly 라 브라우저 스크립트가 읽지도 쓰지도 못한다.
//     · 같은 이름의 쿠키를 손으로 만들어도 서명이 맞지 않아 GET 검사에서 떨어진다.
//     · 서명 재료(비밀번호·서버 비밀)는 서버 밖으로 나가지 않는다.
//   남는 한계: 화면을 그리는 판단 자체는 결국 브라우저 안에 있다. 개발자도구로
//   자바스크립트를 직접 건드리는 수준까지는 이 방식으로도 못 막는다 — 그건 학생
//   인증이 있어야 하는 이야기이고, 이 수업의 범위 밖이다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const TEST_PIN = pinFromEnv(process.env.EDU_TEST_PIN, "0526");

// 서명 비밀. EDU_TEST_SECRET 이 없으면 테스트 모드를 켜지 않는다(NO_SECRET).
//   예전에는 비밀번호에서 만들었는데, 그러면 비밀번호를 아는 사람이 서명을 직접 계산해
//   POST 없이(분당 8회 제한도 거치지 않고) 쿠키를 만들 수 있었다. EDU_TEST_PIN 을 등록하지
//   않은 배포는 그 비밀번호가 저장소에 적힌 기본값이라 사실상 공개 값이다.
const SECRET = process.env.EDU_TEST_SECRET?.trim() || null;

const COOKIE = "dg_tm";
const MAX_AGE_S = 12 * 60 * 60; // 수업 하루치 — 다음 날에는 다시 비밀번호를 묻는다

const tryLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });
// GET 은 서명 검사만 하는 값싼 경로지만(상류 호출 없음), 그래도 상한은 둔다.
// 화면마다 마운트 때 한 번 부르므로 넉넉해야 한다.
const checkLimit = createRateLimiter({ windowMs: 60_000, max: 600 });

// httpOnly — 브라우저 스크립트가 읽지도 쓰지도 못하게 하는 것이 이 잠금의 핵심이다.
// secure 는 프로덕션에서만: 로컬 개발·교실 내 http 접속에서도 동작해야 한다.
const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
};

const sign = (secret: string, exp: string) => createHmac("sha256", secret).update(exp).digest("hex");

/** 서명·만료가 모두 성립하는 토큰인가 (형식이 조금이라도 어긋나면 false) */
function validToken(raw: string | undefined): boolean {
  if (!raw || !SECRET) return false;
  const [exp, sig] = raw.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Date.now()) return false;
  const expected = sign(SECRET, exp);
  // 길이가 다르면 timingSafeEqual 이 던진다 — 먼저 확인하고 같은 길이일 때만 비교
  if (sig.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

// 정답표가 실리는 응답을 포함해 이 라우트의 모든 JSON 응답에 붙인다 — 교실 프록시나
// 공유 캐시가 정답이 담긴 응답을 다른 학생에게 그대로 돌려주는 일이 없게 한다.
function noStore(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}

/** 현재 요청이 테스트 모드인지 — 화면이 마운트될 때마다 이걸로 확인한다. 정답은 싣지 않는다 */
export async function GET(req: NextRequest) {
  if (checkLimit.over(clientIp(req))) {
    return noStore(NextResponse.json({ on: false }, { status: 429 }));
  }
  return noStore(NextResponse.json({ on: validToken(req.cookies.get(COOKIE)?.value) }));
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  // ── 끄기는 비밀번호 없이 ── 켜 둔 PC 를 정리하는 동작이라 막을 이유가 없고,
  // 여기에 비밀번호를 요구하면 리허설 뒤 정리가 번거로워진다.
  if (body.off === true) {
    const res = NextResponse.json({ ok: true, on: false });
    res.cookies.set(COOKIE, "", { ...COOKIE_OPTS, maxAge: 0 });
    return noStore(res);
  }

  // ── 정답 채우기 ── 비밀번호를 다시 묻지 않는다: 이 쿠키가 유효하다는 것 자체가
  // 근거다. 교사가 이 버튼을 누르는 그 순간에만 정답표를 실어 보낸다 — 켜져 있다는
  // 사실만으로는(GET) 절대 나가지 않는다.
  if (body.fill === true) {
    if (!validToken(req.cookies.get(COOKIE)?.value)) {
      return noStore(NextResponse.json({ ok: false }, { status: 403 }));
    }
    return noStore(NextResponse.json({ ok: true, answers: TEST_ANSWERS }));
  }

  if (!SECRET) {
    return noStore(NextResponse.json({ error: "NO_SECRET" }, { status: 503 }));
  }

  // 세는 것은 **틀린 시도만**이다 — /api/reset 과 같은 이유다. 교실이 하나의 공인
  // IP 로 나가므로, 맞는 비밀번호까지 같은 카운터를 쓰면 학생이 틀린 값을 계속
  // 던지는 것만으로 선생님이 리허설 중에 테스트 모드를 못 켜게 만들 수 있다.
  if (typeof body.pin !== "string" || !body.pin || body.pin !== TEST_PIN) {
    if (tryLimit.over(clientIp(req))) {
      return noStore(
        NextResponse.json(
          {
            error: "RATE_LIMITED",
            friendly: "시도가 너무 잦아요. 1분 뒤에 다시 해주세요.",
          },
          { status: 429 }
        )
      );
    }
    return noStore(NextResponse.json({ error: "BAD_PIN" }, { status: 403 }));
  }

  const exp = String(Date.now() + MAX_AGE_S * 1000);
  const res = NextResponse.json({ ok: true, on: true });
  res.cookies.set(COOKIE, `${exp}.${sign(SECRET, exp)}`, { ...COOKIE_OPTS, maxAge: MAX_AGE_S });
  return noStore(res);
}
