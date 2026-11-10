import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, legacyWritesOff, pinFromEnv } from "@/lib/rateLimit";
import { AUTO_DEFAULTS } from "@/lib/automation";
import type { ResetTarget, ResetCode } from "./types";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 실습 데이터 초기화 (선생님 화면 전용)
//
//   ▸ 지우는 대상: 리더보드(room_scores) · AI 성능 대결 순위(battle_scores) · 측정값(sensor_readings) ·
//     보드 제어 상태(devices 를 기본값으로 되돌림, STEP 4 자동화 끄기 포함).
//     예전 캡스톤 표(room_farm_scores·class_challenge)는 2026-10-21 에 화면과 함께 없앴다 — DB 에 남아도 읽는 곳이 없다.
//   ▸ 각 PC 브라우저에 쌓이는 진행 상태(localStorage)와 학습 모델(IndexedDB)은
//     서버가 지울 수 없다 — 그건 /teacher 화면 아래 "이 PC 정리"가 자기 PC 분을 직접
//     지우고, 학생 PC 는 그 PC 에서 /teacher 를 열어 "모든 방 초기화"로 처리한다.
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

type TargetResult = {
  target: ResetTarget;
  ok: boolean;
  code: ResetCode;
  status?: number;
  left?: number;
  /** 서비스 키가 있어야 지울 수 있는 실패인가 */
  needsServiceKey?: boolean;
};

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

/** 초기화 뒤에도 **되돌아가지 않은** 보드 수 — 0 이면 깨끗, -1 이면 확인 실패.
 *  led_on·fan_on·pump_on·auto_on 이 켜져 있거나 lcd_name·probe_pin 이 남아 있으면 더러운 것으로 본다.
 *  auto_on 이 남으면 수업 뒤에도 보드가 흙이 마를 때마다 스스로 물을 준다. */
async function countDirtyDevices(): Promise<number> {
  const key = SERVICE_KEY || ANON_KEY!;
  try {
    const query = (auto: boolean) =>
      fetch(
        `${EDU_URL}/rest/v1/devices?select=id&or=(led_on.is.true,fan_on.is.true,pump_on.is.true,${auto ? "auto_on.is.true," : ""}lcd_name.not.is.null,probe_pin.not.is.null)`,
        { cache: "no-store", headers: { apikey: key, Authorization: `Bearer ${key}` } }
      );
    let res = await query(true);
    if (res.status === 400) res = await query(false); // migration-011 전 DB 에는 auto_on 이 없다
    // 구 스키마(migration-002·003 이전)에는 pump_on·lcd_name·probe_pin 이 없어 400 이 온다.
    //   그건 "확인 실패"가 아니라 "확인할 컬럼이 없다" 이므로 깨끗한 것으로 친다.
    if (res.status >= 400 && res.status < 500) return 0;
    if (!res.ok) return -1;
    const rows = (await res.json()) as unknown[];
    return Array.isArray(rows) ? rows.length : -1;
  } catch {
    return -1;
  }
}

export async function POST(req: NextRequest) {
  if (legacyWritesOff()) return NextResponse.json({ error: "MOVED_TO_V2" }, { status: 410 }); // 신버전 배포에서는 꺼진다(lib/rateLimit legacyWritesOff)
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
  //   단, 틀린 시도가 상한에 닿은 동안에는 **맞는 비밀번호도 거절**한다. 예전에는 맞는 값만
  //   통과시켜, 상한을 넘긴 뒤에도 「429 = 틀림, 성공 = 맞음」으로 읽으며 후보를 계속 보낼 수
  //   있었다(2026-10-17 검토). 대가로 학생이 틀린 값을 연달아 던지면 선생님도 1분 기다려야 한다.
  const ip = clientIp(req);
  const rateLimited = () =>
    NextResponse.json(
      {
        error: "RATE_LIMITED",
        friendly: "시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.",
      },
      { status: 429 }
    );
  if (pinLimit.blocked(ip)) return rateLimited();
  if (typeof body.pin !== "string" || !body.pin || body.pin !== RESET_PIN) {
    pinLimit.over(ip);
    return NextResponse.json({ error: "BAD_PIN" }, { status: 403 });
  }

  // 비밀번호만 확인하고 끝낸다 — 화면이 "정말 지울까요?"를 묻기 전에 쓴다.
  // 틀린 비밀번호로도 되돌릴 수 없다는 경고를 먼저 보게 되면, 그 경고가 무뎌진다.
  if (body.verify === true) {
    return NextResponse.json({ ok: true });
  }

  const results: TargetResult[] = [];
  const note = (target: ResetTarget, r: { ok: boolean; status: number }) =>
    results.push(
      r.ok
        ? { target, ok: true, code: "CLEARED" }
        : r.status === 0
          ? { target, ok: false, code: "UNREACHABLE" }
          : {
              target,
              ok: false,
              code: "HTTP_ERROR",
              status: r.status,
              // 서비스 키를 권하는 것은 **권한 문제(401·403)** 일 때만이다. 5xx 는
              //   상류 장애라 키를 넣어도 그대로다 — 교사를 헛돌게 한다.
              needsServiceKey: r.status === 401 || r.status === 403,
            }
    );

  // ── 리더보드 ──
  // 1순위: 행 삭제 (서비스 키 필요 — anon 에는 delete 권한이 없다)
  // 2순위: 서비스 키가 없을 때를 위한 대체 경로 — anon 에게 열려 있는 update 로
  //        점수만 비운다. 단 migration-004 의 keep-best 트리거가 적용된 뒤에는
  //        "낮추는 갱신"이 조용히 무시되므로, 쓰고 나서 실제로 비었는지 확인한다.
  //        (성공했다고 보고했는데 남아 있는 게 제일 나쁜 결과다)
  const lbDelete = await call("room_scores?room=gt.0", { method: "DELETE" });
  if (lbDelete.ok) {
    note("leaderboard", lbDelete);
  } else if (lbDelete.status === 0) {
    // 상류에 닿지도 못했다 — 대체 경로(PATCH)를 시도할 것도 없고, 무엇보다
    //   「비운 뒤 확인 실패」로 보고하면 교사가 **지워졌을 수도 있다**고 읽는다.
    //   실제로는 아무것도 건드리지 못했다. 다른 두 대상과 같은 말을 해야 한다.
    note("leaderboard", lbDelete);
  } else {
    // 지울 것이 있었는지 먼저 센다 — 없으면 PATCH 가 아무 일도 안 하고도 「점수를 비웠어요」가
    //   되어, 교사가 「지웠다」고 믿고 넘어간다(다음 반이 앞 기수 기록 위에서 시작한다).
    const before = await countRoomScores();
    if (before === 0) {
      results.push({ target: "leaderboard", ok: true, code: "NOTHING_TO_CLEAR" });
    } else {
      const lbPatch = await call("room_scores?room=gt.0", {
        method: "PATCH",
        body: JSON.stringify({ val_acc: null, samples: null }),
      });
      if (lbPatch.status === 0) {
        note("leaderboard", lbPatch); // 대체 경로도 못 닿았다
      } else {
        const left = await countRoomScores();
        results.push(
          left === 0
            ? { target: "leaderboard", ok: true, code: "SCORES_CLEARED" }
            : left < 0
              ? { target: "leaderboard", ok: false, code: "VERIFY_FAILED" }
              : { target: "leaderboard", ok: false, code: "LEFT", left, needsServiceKey: true }
        );
      }
    }
  }

  // AI 성능 대결 순위 — 표가 없는 DB(migration-012 미적용, 404·400)는 지울 것이 없는 것과 같다
  const battleDelete = await call("battle_scores?room=gte.1", { method: "DELETE" });
  if (battleDelete.status === 404 || battleDelete.status === 400) results.push({ target: "battle", ok: true, code: "NOTHING_TO_CLEAR" });
  else note("battle", battleDelete);

  // 측정값 — identity id 는 1부터라 id=gt.0 이 전체 행
  note("readings", await call("sensor_readings?id=gt.0", { method: "DELETE" }));

  // 보드 제어 상태 — 지우는 게 아니라 기본값으로 되돌린다 (행 자체는 시드라 유지)
  //   migration-005 적용 후에는 anon 으로 되돌릴 수 없다(끄는 방향만 허용하되
  //   lcd_name 은 잠긴다) → 이것도 서비스 키가 필요해진다.
  //   서비스 키면 명령 시각(cmd_at, migration-010)도 비운다. STEP 3 화면은 cmd_at 이 비었으면 보드가 아니라 정리·초기화가
  //   지운 것(물 안 나옴)으로 본다. anon 은 이 칸 쓰기 권한이 없고, migration-010 전 DB 에는 칸이 없어 400 이면 빼고 다시 보낸다.
  //   STEP 4 자동화(auto_on, migration-011)도 서비스 키로 끈다 — 켜진 채 남으면 보드가 흙이 마를 때마다 스스로 급수한다.
  //   anon 은 이 칸도 쓰기 권한이 없다(남으면 아래 「더러운 보드」 검사가 알린다). 칸이 없는 DB(400)는 011 → 010 순으로 빼고 다시 보낸다.
  //   STEP 4 기준값(light_th·hum_th·soil_th, 011)도 기본값 40·70·40 으로 되돌린다. 앞 반이 바꾼 값으로 다음 반이 시작하지 않게.
  const devReset = { led_on: false, fan_on: false, pump_on: false, lcd_name: null, probe_pin: null };
  const patchDevices = (body: object) =>
    call("devices?id=like.esp32-*", { method: "PATCH", body: JSON.stringify(body) });
  let devPatch = await patchDevices(SERVICE_KEY ? { ...devReset, cmd_at: null, auto_on: false, ...AUTO_DEFAULTS } : devReset);
  if (SERVICE_KEY && devPatch.status === 400) devPatch = await patchDevices({ ...devReset, cmd_at: null });
  if (SERVICE_KEY && devPatch.status === 400) devPatch = await patchDevices(devReset);
  if (!devPatch.ok) {
    note("devices", devPatch);
  } else {
    // 200 을 받아도 실제로 되돌아갔는지는 별개다 — migration-005 가 적용된 DB 에서
    //   서비스 키 없이 보내면 RLS 가 **조용히 0행**만 갱신하고 성공으로 답한다.
    //   그러면 앞 반 학생의 LCD 이름과 켜진 LED 가 그대로 남는데 화면은 「지웠어요」다.
    //   리더보드와 같은 규칙으로, 쓰고 나서 남았는지 센다.
    const dirty = await countDirtyDevices();
    results.push(
      dirty === 0
        ? { target: "devices", ok: true, code: "CLEARED" }
        : dirty < 0
          ? { target: "devices", ok: false, code: "VERIFY_FAILED" }
          : { target: "devices", ok: false, code: "LEFT", left: dirty, needsServiceKey: true }
    );
  }

  return NextResponse.json({
    usingServiceKey: !!SERVICE_KEY,
    results,
  });
}
