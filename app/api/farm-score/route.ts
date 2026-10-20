import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, sameOrigin } from "@/lib/rateLimit";
import { readBody } from "@/lib/tokenHash";
import { runFarm } from "@/app/control/app/farmSim";
import { checkFarmScore } from "./check";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 ④·⑤ 자동 스마트팜 대결 점수 쓰기 (room_farm_scores)
//   ▸ 점수를 받지 않는다. 규칙과 모델 성적을 받아 **서버가 같은 시뮬레이션(farmSim)으로 다시
//     계산**해 저장한다 — 시뮬레이션이 결정적이라 학생 화면과 같은 값이 나오고, 개발자도구로
//     다른 방을 −1,000,000 으로 덮는 식의 임의 점수는 들어갈 수 없다.
//   ▸ 방 확인: 자리 코드(lib/roomCode.ts)를 맞힌 PC가 받은 그 방·그날의 서명 토큰이 있어야 한다.
//     다른 방 번호로는 그 방 코드를 모르니 낼 수 없다(예전 선착순 점유 방식을 대신한다).
//   ▸ 모델 성적은 확률이 아니라 홀드아웃 장수(양성 pos 중 posHit, 음성 neg 중 negFalse)로 받아
//     서버가 확률을 만든다. 양성·음성 각 MIN_RANK_PER_CLASS 장 미만이면 받지 않는다(1장으로 탐지 100%
//     주장 금지). 남는 한계: 그 장수 자체는 학생 PC가 알려 주는 값이라 검증할 수 없다.
//   ▸ 모드(잎·익음)가 바뀌면 다른 종목 점수를 비운다 — 공용 mode 칸 하나라, 남은 점수가 바뀐 모드로
//     잘못 분류되지 않게.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;

// 교실 15방이 공인 IP 하나를 나눠 쓰고 「다시 돌리기」를 자주 누른다 — 분당 300건
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 300, maxKeys: 500 });

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const isMissingTable = (status: number) => status === 404 || status === 400 || status === 406;

function db(path: string, init: RequestInit = {}) {
  return fetch(`${EDU_URL}/rest/v1/${path}`, {
    ...init,
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
    headers: {
      apikey: SERVICE_KEY!,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

class Upstream extends Error {
  constructor(public status: number) {
    super(`upstream ${status}`);
  }
}

export async function POST(req: NextRequest) {
  if (!EDU_URL) return json({ error: "NOT_CONFIGURED" }, 503);
  if (!SERVICE_KEY) return json({ error: "NO_SERVICE_KEY" }, 503);
  if (!sameOrigin(req)) return json({ error: "BAD_ORIGIN" }, 403);

  const checked = checkFarmScore(await readBody(req));
  if (!checked.ok) return json({ error: checked.error }, checked.status);
  const { room, kind, rules, skill } = checked;
  if (ipLimit.over(clientIp(req))) return json({ error: "RATE_LIMITED" }, 429);

  const score = runFarm(kind, rules, skill).score;
  const col = `${kind}_score`;
  const other = kind === "disease" ? "growth_score" : "disease_score";
  try {
    const prev = await db(`room_farm_scores?room=eq.${room}&select=mode`);
    if (!prev.ok) throw new Upstream(prev.status);
    const prevMode = ((await prev.json()) as { mode: string | null }[])[0]?.mode;
    // PostgREST upsert 는 보낸 칸만 갱신한다. mode: 이 방 모델이 무엇을 알아보는가(잎=disease, 익음=ripe)
    const res = await db("room_farm_scores", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([
        {
          room,
          [col]: score,
          ...(prevMode && prevMode !== skill.target ? { [other]: null } : {}),
          mode: skill.target,
          updated_at: new Date().toISOString(),
        },
      ]),
    });
    if (!res.ok) throw new Upstream(res.status);
    return json({ posted: true, score });
  } catch (e) {
    if (e instanceof Upstream) {
      if (isMissingTable(e.status)) return json({ posted: false, tableMissing: true });
      console.error("farm-score proxy: upstream status", e.status);
      return json({ error: "UPSTREAM_ERROR" }, 502);
    }
    return json({ error: "FETCH_FAILED" }, 502);
  }
}
