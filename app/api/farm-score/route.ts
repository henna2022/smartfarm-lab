import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, sameOrigin } from "@/lib/rateLimit";
import { isToken, readBody, tokenHash } from "@/lib/tokenHash";
import { runFarm, type FarmRule, type ModelSkill } from "@/app/control/app/farmSim";
import { ACTIONS, CONDITION_EVAL } from "@/app/control/app/ruleDefs";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 ④·⑤ 자동 스마트팜 대결 점수 쓰기 (room_farm_scores)
//   ▸ 점수를 받지 않는다. 규칙과 모델 성적을 받아 **서버가 같은 시뮬레이션(farmSim)으로 다시
//     계산**해 저장한다 — 시뮬레이션이 결정적이라 학생 화면과 같은 값이 나오고, 개발자도구로
//     다른 방을 −1,000,000 으로 덮는 식의 임의 점수는 들어갈 수 없다.
//   ▸ 방 토큰(lib/roomToken.ts): 그 방에 처음 올린 PC의 토큰만 계속 받는다. 다른 토큰이면
//     ROOM_TAKEN. 선생님이 /teacher 에서 방 기록을 비우면 다시 비어 있는 방이 된다.
//   ▸ 남는 한계: 모델 성적(탐지·오경보 확률)은 학생 PC가 알려 주는 값이라 검증할 수 없다(0~1만 확인).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;

// 교실 15방이 공인 IP 하나를 나눠 쓰고 「다시 돌리기」를 자주 누른다 — 분당 300건
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 300, maxKeys: 500 });
const MAX_RULES = 20; // lib/sim addRule 의 보관 상한과 같다

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const isMissingTable = (status: number) => status === 404 || status === 400 || status === 406;
const isProb = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
const isCount = (v: unknown, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;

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

function parseRules(v: unknown): FarmRule[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_RULES) return null;
  const out: FarmRule[] = [];
  for (const r of v) {
    if (!r || typeof r !== "object") return null;
    const { condition, condition2, action } = r as Record<string, unknown>;
    if (typeof condition !== "string" || !(condition in CONDITION_EVAL)) return null;
    if (condition2 !== undefined && (typeof condition2 !== "string" || !(condition2 in CONDITION_EVAL))) return null;
    if (typeof action !== "string" || !ACTIONS.includes(action)) return null;
    out.push(condition2 === undefined ? { condition, action } : { condition, condition2, action });
  }
  return out;
}

function parseSkill(v: unknown): ModelSkill | null {
  if (!v || typeof v !== "object") return null;
  const { target, detect, falseAlarm, tests, holds } = v as Record<string, unknown>;
  if (target !== "disease" && target !== "ripe") return null;
  if (!isProb(detect) || !isProb(falseAlarm)) return null;
  // 시험 기록이 없는 방은 연습 점수라 올리지 않는다(학생 화면이 보내지도 않는다)
  if (!isCount(tests, 1000) || tests < 1 || !isCount(holds, tests)) return null;
  return { target, detect, falseAlarm, tests, holds };
}

export async function POST(req: NextRequest) {
  if (!EDU_URL) return json({ error: "NOT_CONFIGURED" }, 503);
  if (!SERVICE_KEY) return json({ error: "NO_SERVICE_KEY" }, 503);
  if (!sameOrigin(req)) return json({ error: "BAD_ORIGIN" }, 403);

  const body = await readBody(req);
  const { room, kind, token } = body;
  if (typeof room !== "number" || !Number.isInteger(room) || room < 1 || room > 15) return json({ error: "BAD_ROOM" }, 400);
  if (kind !== "disease" && kind !== "growth") return json({ error: "BAD_KIND" }, 400);
  if (!isToken(token)) return json({ error: "BAD_TOKEN" }, 400);
  const rules = parseRules(body.rules);
  if (!rules) return json({ error: "BAD_RULES" }, 400);
  const skill = parseSkill(body.skill);
  if (!skill) return json({ error: "BAD_SKILL" }, 400);
  if (ipLimit.over(clientIp(req))) return json({ error: "RATE_LIMITED" }, 429);

  const score = runFarm(kind, rules, skill).score;
  const hash = await tokenHash(token);
  try {
    const prev = await db(`room_farm_scores?room=eq.${room}&select=token_hash`);
    if (!prev.ok) return isMissingTable(prev.status) ? json({ posted: false, tableMissing: true }) : json({ error: "UPSTREAM_ERROR" }, 502);
    const owner = ((await prev.json()) as { token_hash: string | null }[])[0]?.token_hash;
    if (owner && owner !== hash) return json({ error: "ROOM_TAKEN" }, 409);

    // PostgREST upsert 는 보낸 칸만 갱신한다 — 같은 방의 다른 대결 칸은 그대로
    const res = await db("room_farm_scores", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      // mode: 이 방 모델이 무엇을 알아보는가(잎=disease, 익음=ripe) — 모드가 다르면 조건이 달라 순위를 따로 매긴다
      body: JSON.stringify([{ room, [`${kind}_score`]: score, mode: skill.target, token_hash: hash, updated_at: new Date().toISOString() }]),
    });
    if (res.ok) return json({ posted: true, score });
    if (isMissingTable(res.status)) return json({ posted: false, tableMissing: true });
    console.error("farm-score proxy: upstream status", res.status);
    return json({ error: "UPSTREAM_ERROR" }, 502);
  } catch {
    return json({ error: "FETCH_FAILED" }, 502);
  }
}
