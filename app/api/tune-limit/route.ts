import { NextRequest, NextResponse } from "next/server";
// 상대 경로로 부른다: e2e(Node, battle.spec)가 이 라우트를 직접 부르는데 「@/」 별칭을 풀지 못한다(battle/route.ts 와 같다)
import { clientIp, createRateLimiter, legacyWritesOff, pinFromEnv, sameOrigin } from "../../../lib/rateLimit";
import { readBody } from "../../../lib/tokenHash";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 「내 AI 성능 검토하기」 제한 시간 (class_settings, migration-013)
//   GET : 지금 고른 시간(분). 표가 없거나 읽지 못하면 기본 5분 — 학생 화면은 그대로 돈다.
//   POST: { pin, minutes: 3~15 정수 } 선생님 비밀번호(EDU_RESET_PIN)를 서버가 확인한 뒤 바꾼다.
//          비밀번호 시도 제한은 /api/reset 과 같은 규칙(틀린 시도만 세고, 상한에 닿으면 맞는 값도 1분 거절).
//   ▸ 표는 anon 이 읽지도 쓰지도 못해 서비스 키를 가진 이 라우트만 다룬다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export const dynamic = "force-dynamic";

// 1분 단위 3~15분. 화면 쪽 같은 값: app/control/battle/tuneLimit.ts (그 파일은 「@/」 별칭을 써서 여기서 못 부른다)
const DEFAULT_TUNE_MINUTES = 5;
const isTuneMinutes = (m: unknown): m is number => Number.isInteger(m) && (m as number) >= 3 && (m as number) <= 15;

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;

// 15방이 공인 IP 하나를 나눠 쓴다. 학생 화면은 들어올 때 한 번만 읽는다
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 120, maxKeys: 500 });
const pinLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const isMissingTable = (status: number) => status === 404 || status === 400 || status === 406;

function db(path: string, init: RequestInit = {}) {
  return fetch(`${EDU_URL}/rest/v1/${path}`, {
    ...init,
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
    headers: {
      apikey: SERVICE_KEY!,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

export async function GET(req: NextRequest) {
  const fallback = (extra: object) => json({ minutes: DEFAULT_TUNE_MINUTES, ...extra });
  if (!EDU_URL || !SERVICE_KEY) return fallback({ unavailable: true });
  if (ipLimit.over(clientIp(req))) return fallback({ unavailable: true });
  try {
    const res = await db("class_settings?id=eq.1&select=tune_minutes");
    if (!res.ok) return fallback(isMissingTable(res.status) ? { tableMissing: true } : { unavailable: true });
    const rows = (await res.json()) as { tune_minutes?: number }[];
    const m = rows[0]?.tune_minutes;
    return json({ minutes: isTuneMinutes(m) ? m : DEFAULT_TUNE_MINUTES });
  } catch {
    return fallback({ unavailable: true });
  }
}

export async function POST(req: NextRequest) {
  if (legacyWritesOff()) return json({ error: "MOVED_TO_V2" }, 410); // 신버전 배포에서는 꺼진다(lib/rateLimit legacyWritesOff)
  if (!sameOrigin(req)) return json({ error: "BAD_ORIGIN" }, 403);
  if (!EDU_URL) return json({ error: "NOT_CONFIGURED" }, 503);
  const body = await readBody(req);
  const ip = clientIp(req);
  if (pinLimit.blocked(ip)) return json({ error: "RATE_LIMITED" }, 429);
  if (typeof body.pin !== "string" || !body.pin || body.pin.trim() !== pinFromEnv(process.env.EDU_RESET_PIN, "4300")) {
    pinLimit.over(ip);
    return json({ error: "BAD_PIN" }, 403);
  }
  const minutes = body.minutes;
  if (!isTuneMinutes(minutes)) return json({ error: "BAD_MINUTES" }, 400);
  if (!SERVICE_KEY) return json({ error: "NO_SERVICE_KEY" }, 503);
  try {
    const res = await db("class_settings", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ id: 1, tune_minutes: minutes, updated_at: new Date().toISOString() }]),
    });
    if (!res.ok) return json({ error: isMissingTable(res.status) ? "TABLE_MISSING" : "FETCH_FAILED" }, isMissingTable(res.status) ? 503 : 502);
    return json({ ok: true, minutes });
  } catch {
    return json({ error: "FETCH_FAILED" }, 502);
  }
}
