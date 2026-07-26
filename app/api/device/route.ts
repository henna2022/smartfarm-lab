import { NextRequest, NextResponse } from "next/server";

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

// 수업에 존재하는 보드만 (교사 테스트 00 + 학생 01~16)
const DEVICE_ID = /^esp32-(0[0-9]|1[0-6])$/;
// firmware/src/main.cpp 화이트리스트 · supabase/migration-004 제약과 같은 목록
const PROBE_PINS = [18, 19, 23, 26, 27];
// 1602 LCD 1행에 표시할 수 있는 값 (앱 SQL 검사기와 같은 규격)
const LCD_NAME = /^[A-Za-z0-9 ]{1,16}$/;

// 요청 제한 — /api/kma 와 같은 최선 노력 방어(서버리스라 인스턴스별).
// 교실 15명이 같은 공인 IP로 나가고, 실물 연동은 10초마다 평가하며 한 번에
// 최대 2건(LED·팬)을 보낸다 → 분당 180 이상은 정상 사용으로 보기 어렵다.
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 240;
const rateHits = new Map<string, number[]>();

function overRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (rateHits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  rateHits.set(ip, recent);
  if (rateHits.size > 1000) {
    for (const [k, v] of rateHits) {
      if (v.every((t) => now - t >= RATE_WINDOW_MS)) rateHits.delete(k);
    }
  }
  return recent.length > RATE_MAX;
}

type Patch = Partial<{
  led_on: boolean;
  fan_on: boolean;
  pump_on: boolean;
  lcd_name: string | null;
  probe_pin: number | null;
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
        if (value === null) {
          patch.probe_pin = null;
        } else if (typeof value === "number" && PROBE_PINS.includes(value)) {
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

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (overRateLimit(ip)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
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

  const checked = validatePatch(body.patch);
  if (!checked.ok) {
    return NextResponse.json({ error: "BAD_PATCH", why: checked.why }, { status: 400 });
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
    // PostgREST 는 배열로 돌려준다 — 클라이언트가 기대하는 형태 그대로 전달
    return NextResponse.json(await res.json());
  } catch {
    return NextResponse.json({ error: "FETCH_FAILED" }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
