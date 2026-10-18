import { NextRequest, NextResponse } from "next/server";
import { clientIp, createCooldownGate, createRateLimiter, sameOrigin } from "@/lib/rateLimit";
import { TEST_COOKIE, validTestCookie } from "@/lib/testModeCookie";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 보드 제어 프록시 (STEP 3 원격 제어 · SQL 콘솔 · 캡스톤 실물 연동)
//
//   ▸ 왜 서버를 거치나: 교육용 Supabase anon 키는 NEXT_PUBLIC_ 이라 브라우저
//     번들에 그대로 들어간다. 브라우저가 Supabase 로 직접 PATCH 하는 구조에서는
//     개발자도구에서 같은 키로 아무 방 보드나 조작할 수 있다. 쓰기를 이 라우트
//     하나로 모으면 ① 값 검증 ② 요청 제한 ③ (서비스 키가 있으면) anon 쓰기 권한
//     자체를 DB에서 잠그기(migration-005) 가 가능해진다.
//   ▸ 인증이 없는 수업용 구조라 "요청한 브라우저가 정말 그 방인지"는 서버도 알 수
//     없다. 이 라우트가 없애는 건 임의 값·임의 핀·무제한 반복이지, 방 사칭이 아니다.
//     방 사칭까지 막으려면 학생 인증이 필요하다 (수업 범위 밖).
//   ▸ 서비스 키(EDU_SUPABASE_SERVICE_KEY)가 설정돼 있으면 그 키로, 없으면 기존처럼
//     anon 키로 상류에 쓴다. 덕분에 이 라우트를 먼저 배포해도 동작이 그대로다
//     (migration-005 는 서비스 키를 넣은 뒤에 적용한다).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;

// 앱이 실제로 여는 보드만 — 방 번호 1~15(+예비 16)가 esp32-01~16 에 1:1로 붙는다.
// 교탁 시연 보드 esp32-00 은 교사용 방(lib/sim 의 TEACHER_ROOM, 2026-10-18 본인 결정)이 쓴다.
// 주소(?room=0)만 알면 누구나 그 방에 들어올 수 있어, 00 번 명령은 테스트 모드 쿠키
// (선생님 비밀번호로 켠 PC, lib/testModeCookie.ts)가 있을 때만 받는다(TEACHER_ONLY).
// 아래 분당 제한·보드별 제한·펌프 쿨다운은 00 번도 똑같이 받는다.
const DEVICE_ID = /^esp32-(0[0-9]|1[0-6])$/;
const TEACHER_DEVICE = "esp32-00";
// firmware/src/main.cpp 화이트리스트 · supabase/migration-004 제약과 같은 목록
const PROBE_PINS = [18, 19, 23, 26, 27];
// 1602 LCD 1행에 표시할 수 있는 값 (앱 SQL 검사기와 같은 규격)
const LCD_NAME = /^[A-Za-z0-9 ]{1,16}$/;

// 요청 제한 — /api/kma 와 같은 최선 노력 방어(서버리스라 인스턴스별).
// 교실 15명이 같은 공인 IP로 나가고, 실물 연동은 10초마다 평가하며 한 번에
// 최대 2건(LED·팬)을 보낸다 → 분당 180 이상은 정상 사용으로 보기 어렵다.
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 240 });

// 보드 한 대 기준 상한 — IP 제한만 두면 한 브라우저가 240회를 16대에 흩뿌려
// 남의 방 펌프를 계속 눌러댈 수 있다. 실물 연동은 10초마다 평가하며 한 번에
// 최대 2건(LED·팬)을 보내므로, 보드 하나당 분당 40이면 정상 사용에 넉넉하다.
const deviceLimit = createRateLimiter({ windowMs: 60_000, max: 40, maxKeys: 100 });

// 펌프 쿨다운 — 보드 자신이 지키는 침수 방지 쿨다운(firmware/src/main.cpp
// PUMP_COOLDOWN_MS)과 같은 값. lib/pumpClock.ts 는 이 시각을 브라우저
// localStorage 에만 적어 두는데, 그 기록은 그 PC의 그 브라우저에만 있다 —
// 다른 PC·다른 브라우저·시크릿창으로 급수 버튼을 누르면 이 가드를 그냥
// 지나쳐 명령이 그대로 나간다. 보드는 물리적으로 아직 쿨다운 중이면 그
// 명령을 조용히 건너뛰고 pump_on 플래그만 되돌리므로(펌웨어), 화면은 물이
// 한 방울도 안 나왔는데 "급수 완료"로 표시한다. 서버가 보드 하나당 이
// 쿨다운 동안 pump_on:true 요청을 하나만 통과시키면, 그 사이 들어오는
// 요청은 상류로 나가기 전에 걸러져 최소한 이 창(같은 서버리스 인스턴스)
// 안에서는 그 오탐이 사라진다 — ipLimit·deviceLimit과 같은 최선 노력
// 방어(서버리스라 인스턴스별)라는 한계는 동일하다.
// createRateLimiter가 아니라 createCooldownGate를 쓴다: 슬라이딩 윈도우는 막힌
// 재시도까지 창을 늘려 라이브락이 되고(재시도가 55초 창보다 촘촘하면 영원히 안
// 풀림), 상류가 실패해도 판정 전에 이미 슬롯을 하나 태운다. 쿨다운 게이트는
// start()를 상류 성공 뒤에만 불러 두 문제를 함께 막는다.
const PUMP_COOLDOWN_MS = 55_000;
const pumpCooldown = createCooldownGate({ windowMs: PUMP_COOLDOWN_MS, maxKeys: 100 });

type Patch = Partial<{
  led_on: boolean;
  fan_on: boolean;
  pump_on: boolean;
  lcd_name: string | null;
  probe_pin: number;
}>;

/** 허용된 컬럼·값만 남긴다. 하나라도 규격을 벗어나면 통째로 거절. */
function validatePatch(raw: unknown): { ok: true; patch: Patch } | { ok: false; why: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, why: "patch 가 객체가 아니에요." };
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return { ok: false, why: "바꿀 값이 없어요." };

  const patch: Patch = {};
  for (const [key, value] of entries) {
    switch (key) {
      case "led_on":
      case "fan_on":
      case "pump_on":
        if (typeof value !== "boolean") return { ok: false, why: `${key} 는 true/false 여야 해요.` };
        patch[key] = value;
        break;
      case "lcd_name":
        if (value === null) {
          patch.lcd_name = null;
        } else if (typeof value === "string" && LCD_NAME.test(value)) {
          patch.lcd_name = value;
        } else {
          return { ok: false, why: "lcd_name 은 영문·숫자 16자까지예요." };
        }
        break;
      case "probe_pin":
        if (typeof value === "number" && PROBE_PINS.includes(value)) {
          patch.probe_pin = value;
        } else {
          return { ok: false, why: `probe_pin 은 ${PROBE_PINS.join("·")} 중 하나예요.` };
        }
        break;
      default:
        return { ok: false, why: `${key} 는 바꿀 수 없는 항목이에요.` };
    }
  }
  return { ok: true, patch };
}

export async function POST(req: NextRequest) {
  if (!EDU_URL || !ANON_KEY) {
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }

  // 실물 보드를 실제로 켜고 끄는 라우트라 다른 사이트발 숨은 요청부터 막는다
  // (자세한 이유는 lib/rateLimit.ts 의 sameOrigin 주석).
  if (!sameOrigin(req)) {
    return NextResponse.json({ error: "BAD_ORIGIN" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const deviceId = typeof body.deviceId === "string" ? body.deviceId : "";
  if (!DEVICE_ID.test(deviceId)) {
    return NextResponse.json({ error: "BAD_DEVICE_ID" }, { status: 400 });
  }
  if (deviceId === TEACHER_DEVICE && !validTestCookie(req.cookies.get(TEST_COOKIE)?.value)) {
    return NextResponse.json({ error: "TEACHER_ONLY" }, { status: 403 });
  }
  const checked = validatePatch(body.patch);
  if (!checked.ok) {
    return NextResponse.json({ error: "BAD_PATCH", why: checked.why }, { status: 400 });
  }

  // IP 상한도 **상류에 실제로 나갈 요청만** 센다.
  //   앞에 두면 규격을 벗어난 요청(엉터리 deviceId·patch)만으로 한도를 태울 수 있다.
  //   교실은 NAT 로 공인 IP 하나를 공유하므로, 학생 한 명이 400 만 받는 요청을 240번
  //   보내면 **그 순간부터 60초 동안 반 전체의 보드 제어가 429** 가 된다 — 아래
  //   보드별 상한과 정확히 같은 이유다(제한이 공격 도구가 되면 안 된다).
  if (ipLimit.over(clientIp(req))) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  // 보드별 상한은 **상류에 실제로 나갈 요청만** 센다.
  //   ▸ 규격을 통과한 보드 이름만 — 아무 문자열이나 맵에 쌓이지 않게.
  //   ▸ 값 검사 뒤에 — 앞에 두면 엉터리 patch 를 40번 보내는 것만으로 그 방의
  //     한도를 태워, 정작 그 방 학생의 정상 조작이 1분간 429가 된다. 상류에
  //     닿지도 않는 요청으로 남의 방을 막을 수 있으면 제한이 공격 도구가 된다.
  if (deviceLimit.over(deviceId)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  // pump_on:true 요청만 쿨다운을 본다 — 끄는 요청(pump_on:false)·펌프와 무관한
  // patch(LED·팬·LCD·핀)는 그대로 통과시킨다. 위 lib/pumpClock.ts 주석 참고.
  // remaining()은 조회만 할 뿐 기록을 남기지 않는다 — 슬롯 소비는 상류 성공 뒤
  // start()에서만 일어난다(아래).
  const isPumpOn = checked.patch.pump_on === true;
  if (isPumpOn) {
    const leftMs = pumpCooldown.remaining(deviceId);
    if (leftMs > 0) {
      return NextResponse.json({ error: "PUMP_COOLDOWN", waitMs: leftMs }, { status: 429 });
    }
  }

  // 서비스 키가 있으면 그것으로 — anon 쓰기를 DB에서 잠근 뒤에도 이 경로만 살아 있다
  const key = SERVICE_KEY || ANON_KEY;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `${EDU_URL}/rest/v1/devices?id=eq.${encodeURIComponent(deviceId)}`,
      {
        method: "PATCH",
        signal: controller.signal,
        cache: "no-store",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify(checked.patch),
      }
    );
    if (!res.ok) {
      // 상류 본문에는 키가 없지만, 그대로 흘려보내지 않고 상태코드만 전한다
      console.error("device proxy: upstream status", res.status);
      return NextResponse.json({ error: "UPSTREAM_ERROR", status: res.status }, { status: 502 });
    }
    // 실제로 물이 나가라는 명령이 상류까지 성공적으로 전달된 뒤에만 쿨다운을 시작한다 —
    // 여기보다 앞에서 시작시키면 상류가 실패했을 때(네트워크 오류·5xx) 물은 안 나갔는데
    // 슬롯만 소비되어, 곧바로 오는 정당한 재시도까지 PUMP_COOLDOWN 으로 거절하게 된다.
    if (isPumpOn) pumpCooldown.start(deviceId);
    // PostgREST 는 배열로 돌려준다 — 클라이언트가 기대하는 형태 그대로 전달
    return NextResponse.json(await res.json());
  } catch {
    return NextResponse.json({ error: "FETCH_FAILED" }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
