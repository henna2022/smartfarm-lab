import { NextRequest, NextResponse } from "next/server";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 테스트 모드 잠금 해제 (세부 단계 잠금 우회 — 교사·검수자용)
//
//   ▸ 비밀번호는 서버에서 검사한다. 클라이언트 번들에 넣으면 학생이 그대로 읽고,
//     그러면 앞 단계를 건너뛰는 것이 반 전체에 퍼진다.
//   ▸ /api/reset 과 같은 성격의 잠금이다 — 실수·장난을 막는 장치이지 보안이 아니다.
//     그래서 같은 방식으로 시도 횟수를 제한한다.
//   ▸ 통과해도 서버가 하는 일은 없다. 브라우저가 자기 화면의 잠금을 푸는 것뿐이다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const TEST_PIN = process.env.EDU_TEST_PIN ?? "0526";

const WINDOW_MS = 60_000;
const MAX_TRIES = 8;
const hits = new Map<string, number[]>();

function overLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 500) {
    for (const [k, v] of hits) {
      if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
    }
  }
  return recent.length > MAX_TRIES;
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (overLimit(ip)) {
    return NextResponse.json(
      {
        error: "RATE_LIMITED",
        friendly: "시도가 너무 잦아요. 1분 뒤에 다시 해주세요.",
      },
      { status: 429 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  if (typeof body.pin !== "string" || body.pin !== TEST_PIN) {
    return NextResponse.json({ error: "BAD_PIN" }, { status: 403 });
  }

  return NextResponse.json({ ok: true });
}
