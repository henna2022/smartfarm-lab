import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, pinFromEnv } from "@/lib/rateLimit";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 실습 데이터 초기화 (선생님 화면 전용)
//
//   ▸ 지우는 대상: 리더보드(room_scores) · 측정값(sensor_readings) ·
//     보드 제어 상태(devices 를 기본값으로 되돌림).
//   ▸ 각 PC 브라우저에 쌓이는 진행 상태(localStorage)와 학습 모델(IndexedDB)은
//     서버가 지울 수 없다 — 그건 /teacher 화면이 자기 PC 분을 직접 지우고,
//     학생 PC 는 허브의 "모든 방 초기화"로 처리한다.
//   ▸ PIN 은 서버에서 검사한다. 클라이언트 번들에 넣으면 학생이 그대로 읽는다.
//     실수로 누르는 것을 막는 잠금장치이지 보안 장치가 아니다 —
//     주소를 아는 사람은 PIN 을 추측해 볼 수 있다.
//   ▸ DELETE 는 anon 에게 열려 있지 않다(schema.sql 5절). 서비스 키가 있어야
//     리더보드·측정값이 실제로 지워진다. 없으면 대상별로 실패를 그대로 알린다 —
//     "지워진 줄 알았는데 남아 있는" 상태가 제일 나쁘다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;
const RESET_PIN = pinFromEnv(process.env.EDU_RESET_PIN, "4300");

// ━━━ PIN 시도 제한 ━━━
//   ▸ PIN 은 짧고(교사가 수업 중에 입력한다) 학생 허브에 /teacher 링크가 보인다.
//     제한이 없으면 콘솔에서 fetch 를 돌려 네 자리를 전수로 훑는 데 몇 초면 된다
//     — 그 끝에 지워지는 건 반 전체의 측정값과 리더보드다.
//   ▸ 선생님의 정상 사용은 수업당 몇 번뿐이라 분당 8회면 넉넉하다.
//   ▸ 다른 라우트와 같은 최선 노력 방어다(서버리스라 인스턴스별). 그래도
//     "한 브라우저가 초당 수십 번"이라는 유일한 현실적 공격 모양은 끊는다.
//   ▸ 요청자 IP 판별은 lib/rateLimit 의 clientIp 로 모았다 — 위조 가능한
//     헤더 칸을 세면 이 제한이 있으나 마나가 된다.
const pinLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });

type TargetResult = { target: string; ok: boolean; detail: string };

async function call(
  path: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number }> {
  const key = SERVICE_KEY || ANON_KEY!;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${EDU_URL}/rest/v1/${path}`, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
        ...(init.headers ?? {}),
      },
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/** 점수가 아직 남아 있는 방 수. 확인 자체가 실패하면 -1 (모른다는 뜻). */
async function countRoomScores(): Promise<number> {
  const key = SERVICE_KEY || ANON_KEY!;
  try {
    const res = await fetch(
      `${EDU_URL}/rest/v1/room_scores?select=room&val_acc=not.is.null`,
      {
        cache: "no-store",
        headers: { apikey: key, Authorization: `Bearer ${key}` },
      }
    );
    if (!res.ok) return -1;
    const rows = (await res.json()) as unknown[];
    return Array.isArray(rows) ? rows.length : -1;
  } catch {
    return -1;
  }
}

export async function POST(req: NextRequest) {
  if (!EDU_URL || !ANON_KEY) {
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  // 세는 것은 **틀린 시도만**이다.
  //   교실은 전원이 하나의 공인 IP(NAT)로 나간다. 맞는 비밀번호까지 같은 카운터를
  //   쓰면, 학생이 틀린 비밀번호를 분당 8번씩 계속 던지는 것만으로 선생님의 초기화를
  //   수업 내내 막을 수 있다 — 제한이 곧 공격 도구가 된다.
  //   맞는 비밀번호를 아는 사람은 어차피 지울 수 있으므로 통과시켜도 잃는 것이 없고,
  //   전수 대입은 틀린 시도를 세는 것만으로 그대로 끊긴다.
  if (typeof body.pin !== "string" || !body.pin || body.pin !== RESET_PIN) {
    if (pinLimit.over(clientIp(req))) {
      return NextResponse.json(
        {
          error: "RATE_LIMITED",
          friendly: "시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.",
        },
        { status: 429 }
      );
    }
    return NextResponse.json({ error: "BAD_PIN" }, { status: 403 });
  }

  // 비밀번호만 확인하고 끝낸다 — 화면이 "정말 지울까요?"를 묻기 전에 쓴다.
  // 틀린 비밀번호로도 되돌릴 수 없다는 경고를 먼저 보게 되면, 그 경고가 무뎌진다.
  if (body.verify === true) {
    return NextResponse.json({ ok: true, verified: true });
  }

  const results: TargetResult[] = [];
  const note = (target: string, r: { ok: boolean; status: number }, hint: string) =>
    results.push({
      target,
      ok: r.ok,
      detail: r.ok
        ? "지웠어요"
        : r.status === 0
          ? "서버에 닿지 못했어요"
          : `실패 (HTTP ${r.status}) — ${hint}`,
    });

  const needsService = "서비스 키(EDU_SUPABASE_SERVICE_KEY)가 있어야 지울 수 있어요";

  // ── 리더보드 ──
  // 1순위: 행 삭제 (서비스 키 필요 — anon 에는 delete 권한이 없다)
  // 2순위: 서비스 키가 없을 때를 위한 대체 경로 — anon 에게 열려 있는 update 로
  //        점수만 비운다. 단 migration-004 의 keep-best 트리거가 적용된 뒤에는
  //        "낮추는 갱신"이 조용히 무시되므로, 쓰고 나서 실제로 비었는지 확인한다.
  //        (성공했다고 보고했는데 남아 있는 게 제일 나쁜 결과다)
  const lbDelete = await call("room_scores?room=gt.0", { method: "DELETE" });
  if (lbDelete.ok) {
    note("리더보드", lbDelete, needsService);
  } else {
    await call("room_scores?room=gt.0", {
      method: "PATCH",
      body: JSON.stringify({ val_acc: null, samples: null }),
    });
    const left = await countRoomScores();
    results.push({
      target: "리더보드",
      ok: left === 0,
      detail:
        left === 0
          ? "점수를 비웠어요 (행은 남지만 표에서 사라져요)"
          : left < 0
            ? "비운 뒤 확인에 실패했어요 — 화면을 새로 고쳐 직접 확인해 주세요"
            : `${left}개 방의 점수가 남아 있어요 — ${needsService}`,
    });
  }

  // 측정값 — identity id 는 1부터라 id=gt.0 이 전체 행
  note(
    "측정값",
    await call("sensor_readings?id=gt.0", { method: "DELETE" }),
    needsService
  );

  // 보드 제어 상태 — 지우는 게 아니라 기본값으로 되돌린다 (행 자체는 시드라 유지)
  //   migration-005 적용 후에는 anon 으로 되돌릴 수 없다(끄는 방향만 허용하되
  //   lcd_name 은 잠긴다) → 이것도 서비스 키가 필요해진다.
  note(
    "보드 상태",
    await call("devices?id=like.esp32-*", {
      method: "PATCH",
      body: JSON.stringify({
        led_on: false,
        fan_on: false,
        pump_on: false,
        lcd_name: null,
        probe_pin: null,
      }),
    }),
    needsService
  );

  return NextResponse.json({
    ok: results.every((r) => r.ok),
    usingServiceKey: !!SERVICE_KEY,
    results,
  });
}
