import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, sameOrigin } from "@/lib/rateLimit";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 「자동 스마트팜 대결」 점수 쓰기 프록시 (room_farm_scores)
//   /api/score 와 같은 이유로 서버를 거친다 — 값 검증·요청 제한·서비스 키 쓰기.
//   방마다 그 대결의 **마지막** 점수를 덮어쓴다(지금 설계한 농장의 성적).
//   같은 방의 다른 대결 칸은 건드리지 않는다(PostgREST upsert 는 보낸 칸만 갱신한다).
//   표가 없는 DB(migration-008 미적용)는 tableMissing 으로 조용히 알린다.
//   인증이 없는 수업용 구조라 방 사칭은 못 막는다(/api/score 와 같은 한계).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;

const ipLimit = createRateLimiter({ windowMs: 60_000, max: 120, maxKeys: 500 });

// migration-008 의 check 제약과 같은 범위
const RANGE = { disease: [0, 100], growth: [-1_000_000, 1_000_000] } as const;

export async function POST(req: NextRequest) {
  if (!EDU_URL || !ANON_KEY) {
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }
  if (!sameOrigin(req)) {
    return NextResponse.json({ error: "BAD_ORIGIN" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const { room, kind, score } = body;
  if (typeof room !== "number" || !Number.isInteger(room) || room < 1 || room > 15) {
    return NextResponse.json({ error: "BAD_ROOM" }, { status: 400 });
  }
  if (kind !== "disease" && kind !== "growth") {
    return NextResponse.json({ error: "BAD_KIND" }, { status: 400 });
  }
  const [lo, hi] = RANGE[kind];
  if (typeof score !== "number" || !Number.isInteger(score) || score < lo || score > hi) {
    return NextResponse.json({ error: "BAD_SCORE" }, { status: 400 });
  }
  // IP 상한은 상류에 실제로 나갈 요청만 센다 (/api/score 와 같은 이유)
  if (ipLimit.over(clientIp(req))) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  const key = SERVICE_KEY || ANON_KEY;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${EDU_URL}/rest/v1/room_farm_scores`, {
      method: "POST",
      signal: controller.signal,
      cache: "no-store",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify([
        { room, [`${kind}_score`]: score, updated_at: new Date().toISOString() },
      ]),
    });
    if (res.ok) return NextResponse.json({ posted: true });
    if (res.status === 404 || res.status === 400 || res.status === 406) {
      return NextResponse.json({ posted: false, tableMissing: true });
    }
    console.error("farm-score proxy: upstream status", res.status);
    return NextResponse.json({ error: "UPSTREAM_ERROR" }, { status: 502 });
  } catch {
    return NextResponse.json({ error: "FETCH_FAILED" }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
