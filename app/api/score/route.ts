import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, legacyWritesOff, sameOrigin } from "@/lib/rateLimit";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 리더보드 기록 쓰기 프록시 (STEP 2 홀드아웃 평가 결과)
//
//   ▸ 왜 서버를 거치나: /api/device 와 같은 이유다. 교육용 anon 키는
//     NEXT_PUBLIC_ 이라 브라우저 번들에 그대로 들어간다. 브라우저가 Supabase 로
//     직접 upsert 하는 구조에서는 개발자도구에서 학습을 한 번도 하지 않고
//     아무 방이나 100% 로 올릴 수 있고, 반 전체 방을 100% 로 채워 리더보드를
//     통째로 무의미하게 만들 수도 있다. migration-004 의 keep-best 트리거는
//     "낮추는 갱신"만 막아서 이 방향을 전혀 못 막는다.
//   ▸ 쓰기를 이 라우트로 모으면 ① 값 검증 ② 요청 제한 ③ (서비스 키가 있으면)
//     anon 쓰기 권한 자체를 DB 에서 잠그기(migration-006) 가 가능해진다.
//   ▸ 읽기(리더보드 표시)는 그대로 브라우저가 Supabase 에서 직접 select 한다 —
//     anon select 는 계속 열려 있고, 막을 이유도 없다.
//   ▸ 인증이 없는 수업용 구조라 "요청한 브라우저가 정말 그 방인지"는 서버도 알 수
//     없다. 이 라우트가 없애는 건 임의 값·무제한 반복이지, 방 사칭이 아니다.
//     (/api/device 와 같은 한계 — 방 사칭까지 막으려면 학생 인증이 필요하다)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;

// 요청 제한 — /api/kma 와 같은 셈법이다. 교실 15명이 하나의 공인 IP(NAT)로 나가고,
// 선생님이 진도를 맞추면 홀드아웃 평가가 한 순간에 몰린다. 재학습·재평가를 몇 번씩
// 반복하는 학생까지 더하면 분당 수십 건이 정상이므로, 여기를 조이면 막으려던 것
// (기록이 조용히 안 올라가는 상황)을 스스로 만들게 된다.
//
// 방별 상한은 두지 않는다. 가짜 100% 는 첫 요청에서 이미 올라가므로 횟수 제한이
// 막아 주는 것이 없고(그건 인증의 몫이다), 오히려 남의 방 한도를 미리 태워
// 그 방 학생의 진짜 기록을 1분간 막는 도구가 된다. keep-best 규칙 덕에 같은 방에
// 반복해 써도 값이 나빠지지 않으므로, 남는 위험은 상류 호출량뿐이고 그건 아래
// IP 상한이 잡는다.
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 120, maxKeys: 500 });

// 학습에 쓸 수 있는 견본 수의 현실적인 상한 — 이 위는 값이 아니라 장난이다
const MAX_SAMPLES = 100_000;

function upstream(path: string, init: RequestInit, timeoutMs = 5000) {
  const key = SERVICE_KEY || ANON_KEY!;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(`${EDU_URL}/rest/v1/${path}`, {
    ...init,
    signal: controller.signal,
    cache: "no-store",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  }).finally(() => clearTimeout(timer));
}

/** 상류가 "그런 테이블 없다"고 답했는가 — migration-003 미적용 DB */
const isMissingTable = (status: number) =>
  status === 404 || status === 400 || status === 406;

export async function POST(req: NextRequest) {
  // 사이트 점검 H5: 신버전 배포에서는 꺼진다(이유는 lib/rateLimit legacyWritesOff)
  if (legacyWritesOff()) {
    return NextResponse.json({ error: "MOVED_TO_V2" }, { status: 410 });
  }
  if (!EDU_URL || !ANON_KEY) {
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }

  // 리더보드를 실제로 쓰는 라우트라 다른 사이트발 숨은 요청부터 막는다
  // (자세한 이유는 lib/rateLimit.ts 의 sameOrigin 주석, /api/device 와 같다).
  if (!sameOrigin(req)) {
    return NextResponse.json({ error: "BAD_ORIGIN" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  // ── 값 검증 — 하나라도 규격을 벗어나면 통째로 거절 ──
  //   Number(v) 로 변환해서 검사하면 안 된다. null·true·[] ·"" 이 전부 숫자로
  //   바뀌어(0·1·0·0) 규격 안에 들어앉는다 — null 을 보내면 "0%" 기록이 되어
  //   상류에 그대로 써진다. 진짜 숫자만 받는다.
  const asNumber = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;

  const room = asNumber(body.room);
  if (room === null || !Number.isInteger(room) || room < 1 || room > 15) {
    return NextResponse.json({ error: "BAD_ROOM" }, { status: 400 });
  }
  const valAccPct = asNumber(body.valAccPct);
  if (valAccPct === null || valAccPct < 0 || valAccPct > 100) {
    return NextResponse.json({ error: "BAD_ACCURACY" }, { status: 400 });
  }
  const samples = asNumber(body.samples);
  if (samples === null || !Number.isInteger(samples) || samples < 0 || samples > MAX_SAMPLES) {
    return NextResponse.json({ error: "BAD_SAMPLES" }, { status: 400 });
  }

  // IP 상한은 **상류에 실제로 나갈 요청만** 센다 — 규격을 벗어난 요청 앞에 두면,
  //   교실이 공유하는 공인 IP 하나로 학생 한 명이 400 만 받는 요청을 120번 보내
  //   60초 동안 반 전체의 기록 등록을 막을 수 있다(/api/device 와 같은 이유).
  if (ipLimit.over(clientIp(req))) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  const valAcc = Math.max(0, Math.min(1, valAccPct / 100));

  try {
    // ① 기존 기록 확인 — 최고 기록만 올린다 (migration-004 트리거와 같은 규칙)
    const prevRes = await upstream(`room_scores?room=eq.${room}&select=room,val_acc`, {
      method: "GET",
    });
    if (!prevRes.ok) {
      if (isMissingTable(prevRes.status)) {
        return NextResponse.json({ posted: false, tableMissing: true });
      }
      console.error("score proxy: upstream read status", prevRes.status);
      return NextResponse.json({ error: "UPSTREAM_ERROR" }, { status: 502 });
    }
    const prevRows = (await prevRes.json()) as { val_acc: number | null }[];
    const prev = prevRows[0]?.val_acc;
    if (prev != null && prev >= valAcc) {
      return NextResponse.json({ posted: false }); // 기존 최고 기록 유지
    }

    // ② upsert — 같은 방 행이 이미 있으면 병합
    const saveRes = await upstream("room_scores", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify([
        { room, val_acc: valAcc, samples, updated_at: new Date().toISOString() },
      ]),
    });
    if (!saveRes.ok) {
      if (isMissingTable(saveRes.status)) {
        return NextResponse.json({ posted: false, tableMissing: true });
      }
      console.error("score proxy: upstream write status", saveRes.status);
      return NextResponse.json({ error: "UPSTREAM_ERROR" }, { status: 502 });
    }

    // ①과 ② 사이에 다른 탭이 더 좋은(또는 같은) 기록을 올렸을 수 있다. migration-004의
    // keep-best 트리거는 "new.val_acc <= old.val_acc" 면 갱신하지 않으므로, 동점(같은
    // val_acc)으로 여러 요청이 동시에 처음 행을 만들려고 경합하면 승자를 뺀 나머지는
    // 트리거가 val_acc·samples·updated_at을 전부 기존(=자기 자신과 값이 같은) 행으로
    // 되돌린다. val_acc만 비교하면 이 경우 "값은 같다"는 이유로 실제로는 무시된
    // 요청도 posted:true 로 잘못 응답한다 — samples 까지 함께 일치해야 "내가 보낸
    // 기록이 실제로 저장됐다"고 말할 수 있다.
    // (val_acc 는 real 이라 왕복에 미세한 오차가 생긴다 → 허용 오차로 비교)
    const saved = (await saveRes.json()) as { val_acc: number | null; samples: number | null }[];
    const stored = saved[0]?.val_acc;
    const storedSamples = saved[0]?.samples;
    return NextResponse.json({
      posted:
        stored != null &&
        Math.abs(stored - valAcc) < 1e-4 &&
        storedSamples === samples,
    });
  } catch {
    return NextResponse.json({ error: "FETCH_FAILED" }, { status: 502 });
  }
}
