import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, pinFromEnv, pumpLocked } from "@/lib/rateLimit";
import { TEST_ANSWERS } from "./answers";
import { TEST_COOKIE as COOKIE, signTestCookie, testSecretReady, validTestCookie as validToken } from "@/lib/testModeCookie";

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

// 요청마다 읽는다(시험이 짧은 비밀번호로 바꿔 WEAK_PIN 을 확인한다)
const testPin = () => pinFromEnv(process.env.EDU_TEST_PIN, "0526");

// 서명 비밀(EDU_TEST_SECRET)과 쿠키 검사는 lib/testModeCookie.ts — 비밀값이 없으면 켜지 않는다(NO_SECRET).
const MAX_AGE_S = 12 * 60 * 60; // 수업 하루치 — 다음 날에는 다시 비밀번호를 묻는다

// 틀린 시도 제한은 두 겹이다. 어느 한도에 걸려 있든 그동안은 맞는 비밀번호도 기록 없이 429 로 거절한다(/api/reset 과 같다).
//   맞는 값만 통과시키면 「틀리면 403·429, 맞으면 200」을 읽으며 끝까지 대입할 수 있다. 맞는 값은 1분 한도를 거치지 않고
//   1분 한도에 걸린 틀린 값은 1시간 한도에 세지 않던 판(d174fcd)은 0000부터 연달아 넣어 네 자리를 4822번 만에 맞혔다.
//   ▸ 1분 8회: 틀린 시도를 센다. 넘으면 1분 동안 이 IP 의 시도를 모두 429 로 받는다. 걸린 동안 보낸 것은 세지 않아
//     연타해도 1분이면 풀린다. 대가로 학생이 1분에 8번 틀리면 선생님도 1분 기다린다.
//   ▸ 1시간 40개: 같은 IP 의 「서로 다른 틀린 값」만 센다(같은 값 되풀이는 한 번). 40개면 그 IP 를 최대 한 시간 막는다
//     (LOCKED_HOUR). 인스턴스 하나 기준으로 IP 하나에 시간당 40개라 네 자리 전부에 250시간이다. 다만 카운터가 인스턴스 메모리라
//     요청이 여러 인스턴스로 나뉘면 상한도 인스턴스 수만큼 늘어 실제로는 그보다 짧을 수 있다(공유 카운터나 더 긴 PIN 이 필요한 이유).
//   ▸ 남는 한계: 교실은 공인 IP 하나를 함께 쓴다. 1분마다 서로 다른 틀린 값 8개씩 보내는 스크립트면 5분째에 그 IP 전체가
//     한 시간 막히고, 계속 보내면 풀리지 않는다. 막는 것은 한 번에 몰아 보내는 연타뿐이다. 그래서 수업 날에는 학생이
//     들어오기 전에 켜 둔다(12시간 유지, 점검표 9장). 막혔으면 휴대폰 데이터 등 다른 망으로 켜고, 한도는 인스턴스
//     메모리라 재배포하면 초기화된다.
const tryLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });
const hourLimit = createRateLimiter({ windowMs: 60 * 60_000, max: 40, maxKeys: 500 });
const seenWrong = createRateLimiter({ windowMs: 60 * 60_000, max: 1, maxKeys: 5000 }); // 「IP|틀린 값」을 한 시간 기억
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
  // pumpLocked: 수업 전 점검이 「EDU_PUMP_LOCK 이 꺼져 있나」를 이것으로 본다(켜져 있으면 학생 물 주기가 막힌다)
  return noStore(NextResponse.json({ on: validToken(req.cookies.get(COOKIE)?.value), pumpLocked: pumpLocked() }));
}

export async function POST(req: NextRequest) {
  // 다른 사이트의 숨은 요청으로 이 IP 의 시도 한도를 태우거나 {off:true} 로 끄지 못하게 한다. 브라우저는 POST 에 Origin 을
  // 늘 붙이므로 다른 출처면 거절한다. Origin 이 없는 요청(curl·시험 도구)은 Origin 을 마음대로 적을 수도 있어 막아도 얻는 것이 없다
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) {
    return noStore(NextResponse.json({ error: "BAD_ORIGIN" }, { status: 403 }));
  }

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

  if (!testSecretReady()) {
    return noStore(NextResponse.json({ error: "NO_SECRET" }, { status: 503 }));
  }

  // 수업 밖 잠금(EDU_PUMP_LOCK) 중에는 이 쿠키가 원격 급수의 유일한 열쇠다. 짧은 비밀번호로는 굽지 않는다.
  // 503 은 /teacher/test 가 「EDU_TEST_SECRET 없음」으로 읽으므로 409 로 돌려준다(화면에는 「확인에 실패했습니다. (HTTP 409)」).
  const pinNow = testPin();
  if (pumpLocked() && pinNow.length < 8) {
    return noStore(NextResponse.json({ error: "WEAK_PIN" }, { status: 409 }));
  }

  // 한도에 걸린 동안은 맞는 비밀번호도 비교하기 전에 거절하고, 기록도 남기지 않는다(위 tryLimit 주석).
  const ip = clientIp(req);
  if (hourLimit.blocked(ip)) {
    return noStore(
      NextResponse.json(
        { error: "LOCKED_HOUR", friendly: "이 네트워크는 틀린 시도가 많아 최대 한 시간 막혔습니다. 휴대폰 데이터 등 다른 망으로 켜 주세요." },
        { status: 429 }
      )
    );
  }
  if (tryLimit.blocked(ip)) {
    return noStore(NextResponse.json({ error: "RATE_LIMITED", friendly: "여러 번 틀렸습니다. 1분 뒤 다시 넣어 주세요." }, { status: 429 }));
  }

  // 세는 것은 **틀린 시도만**이다. 1시간 한도는 처음 보는 틀린 값만 센다.
  // 비교는 쿠키 서명(validTestCookie)처럼 길이를 먼저 보고 timingSafeEqual 로 한다
  const given = Buffer.from(typeof body.pin === "string" ? body.pin : "");
  const want = Buffer.from(pinNow);
  if (!given.length || given.length !== want.length || !timingSafeEqual(given, want)) {
    tryLimit.over(ip);
    const tried = `${ip}|${typeof body.pin === "string" ? body.pin.slice(0, 64) : ""}`;
    if (!seenWrong.blocked(tried)) {
      seenWrong.over(tried);
      hourLimit.over(ip);
    }
    return noStore(NextResponse.json({ error: "BAD_PIN" }, { status: 403 }));
  }

  const exp = String(Date.now() + MAX_AGE_S * 1000);
  const res = NextResponse.json({ ok: true, on: true });
  res.cookies.set(COOKIE, signTestCookie(exp), { ...COOKIE_OPTS, maxAge: MAX_AGE_S });
  return noStore(res);
}
