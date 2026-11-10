import { NextRequest, NextResponse } from "next/server";
// 상대 경로로 부른다: e2e(Node, battle.spec)가 이 라우트를 직접 부르는데 「@/」 별칭을 풀지 못한다(room-code/route.ts 와 같다)
import { clientIp, createRateLimiter, legacyWritesOff, sameOrigin } from "../../../lib/rateLimit";
import { readBody } from "../../../lib/tokenHash";
import { TEST_COOKIE, validTestCookie } from "../../../lib/testModeCookie";
import { BATTLE_MAX, checkBattle } from "./check";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 「AI 성능 대결」 (battle_scores, migration-012)
//   GET : 방별 최고 점수(순위표). 학생 화면·전자칠판이 10초마다 읽는다. 점수만, 정답·판정은 없다.
//   POST: 내 두 모델(잎·딸기)의 판정만 받아 서버가 채점한다(check.ts). 맞힘 10 · 판단보류 7 · 틀림 0.
//          모델이 하나뿐이면 다른 쪽은 null(0점). 여러 번 낼 수 있고, 표에는 방마다 최고 점수만 남는다.
//   ▸ 정답은 answers.ts 에만 있고 응답에 싣지 않는다. 사진별 맞힘·보류·틀림 표시(marks)만 돌려준다.
//   ▸ 방 확인: 자리 코드 서명 토큰(lib/roomCode.ts). 표는 anon 이 읽지도 쓰지도 못해
//     서비스 키를 가진 이 라우트만 다룬다.
//   ▸ 교사용 방(0번): 자리 코드 대신 테스트 모드 쿠키(lib/testModeCookie)가 있을 때만 채점해 돌려주고,
//     표에는 쓰지 않는다(순위표에 0번이 남지 않게). 쿠키가 없으면 TEACHER_ONLY.
//   ▸ 한계: 판정은 학생 PC가 알려 주는 값이라, 개발자도구로 꾸며 보내는 것은 막지 못한다.
//     방마다 1분 6번으로, 판정을 하나씩 바꿔 보내며 정답을 알아내는 것만 늦춘다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export const dynamic = "force-dynamic";

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;

// 15방이 공인 IP 하나를 나눠 쓰고 학생 화면·전자칠판이 10초마다 순위를 읽는다: 분당 300건
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 300, maxKeys: 500 });
// 한 판은 사진 19장 판정에 10초 남짓: 방마다 1분 6번이면 수업에는 넉넉하다
const roomLimit = createRateLimiter({ windowMs: 60_000, max: 6, maxKeys: 100 });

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

class Missing extends Error {}
async function rows<T>(path: string, init?: RequestInit): Promise<T[]> {
  const res = await db(path, init);
  if (!res.ok) {
    if (isMissingTable(res.status)) throw new Missing();
    throw new Error(`upstream ${res.status}`);
  }
  return res.status === 204 ? [] : ((await res.json()) as T[]);
}

function guard(req: NextRequest) {
  if (!EDU_URL) return json({ error: "NOT_CONFIGURED" }, 503);
  if (!SERVICE_KEY) return json({ error: "NO_SERVICE_KEY" }, 503);
  if (ipLimit.over(clientIp(req))) return json({ error: "RATE_LIMITED" }, 429);
  return null;
}

export async function GET(req: NextRequest) {
  const bad = guard(req);
  if (bad) return bad;
  try {
    const list = await rows("battle_scores?select=room,score,leaf_score,ripe_score,correct,held,wrong,updated_at&order=room.asc");
    return json({ rows: list, max: BATTLE_MAX });
  } catch (e) {
    if (e instanceof Missing) return json({ tableMissing: true, rows: [], max: BATTLE_MAX });
    return json({ error: "FETCH_FAILED" }, 502);
  }
}

export async function POST(req: NextRequest) {
  if (legacyWritesOff()) return json({ error: "MOVED_TO_V2" }, 410); // 신버전 배포에서는 꺼진다(lib/rateLimit legacyWritesOff)
  if (!sameOrigin(req)) return json({ error: "BAD_ORIGIN" }, 403);
  const bad = guard(req);
  if (bad) return bad;
  const checked = checkBattle(await readBody(req), validTestCookie(req.cookies.get(TEST_COOKIE)?.value));
  if (!checked.ok) return json({ error: checked.error }, checked.status);
  const { room, parts } = checked;
  if (roomLimit.over(`room:${room}`)) return json({ error: "RATE_LIMITED" }, 429);

  const row = { ...checked.row, updated_at: new Date().toISOString() };
  const result = { score: row.score, max: BATTLE_MAX, leaf: parts.leaf, ripeness: parts.ripeness };
  if (room === 0) return json({ ...result, saved: false, best: false });
  try {
    // 첫 판이면 넣고, 이미 있으면 더 높을 때만 바꾼다: 두 요청 모두 DB 가 한 번에 판단해 동시에 낸 판이 서로 덮지 않는다
    const ins = await rows("battle_scores?select=room", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify([{ room, ...row }]),
    });
    const best =
      ins.length > 0 ||
      (await rows(`battle_scores?room=eq.${room}&score=lt.${row.score}&select=room`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(row),
      })).length > 0;
    return json({ ...result, saved: true, best });
  } catch (e) {
    // 표가 없어도(migration-012 전) 채점 결과는 돌려준다: 순위에만 오르지 않는다
    if (e instanceof Missing) return json({ ...result, saved: false, tableMissing: true });
    return json({ error: "FETCH_FAILED" }, 502);
  }
}
