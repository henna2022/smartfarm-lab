import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, sameOrigin } from "@/lib/rateLimit";
import { isToken, readBody, tokenHash } from "@/lib/tokenHash";
import { MIN_RANK_PER_CLASS, runFarm, skillFromCounts, type FarmRule, type ModelSkill } from "@/app/control/app/farmSim";
import { ACTIONS, CONDITION_EVAL } from "@/app/control/app/ruleDefs";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 ④·⑤ 자동 스마트팜 대결 점수 쓰기 (room_farm_scores)
//   ▸ 점수를 받지 않는다. 규칙과 모델 성적을 받아 **서버가 같은 시뮬레이션(farmSim)으로 다시
//     계산**해 저장한다 — 시뮬레이션이 결정적이라 학생 화면과 같은 값이 나오고, 개발자도구로
//     다른 방을 −1,000,000 으로 덮는 식의 임의 점수는 들어갈 수 없다.
//   ▸ 방 토큰(lib/roomToken.ts): 그 방에 처음 올린 PC의 토큰만 계속 받는다. 다른 토큰이면
//     ROOM_TAKEN. 선생님이 /teacher 에서 방 기록을 비우면 다시 비어 있는 방이 된다.
//   ▸ 모델 성적은 확률이 아니라 홀드아웃 장수(양성 pos 중 posHit, 음성 neg 중 negFalse)로 받아
//     서버가 확률을 만든다. 양성·음성 각 MIN_RANK_PER_CLASS 장 미만이면 받지 않는다(1장으로 탐지 100%
//     주장 금지). 남는 한계: 그 장수 자체는 학생 PC가 알려 주는 값이라 검증할 수 없다.
//   ▸ 저장은 원자적으로: 빈 방이면 insert(이미 있으면 아무것도 안 함)로 차지하고, 아니면 내 토큰
//     행만 조건부로 갱신한다(조회 뒤 쓰기로 나누면 빈 방에 두 PC가 동시에 낼 때 나중 쓰기가 덮었다).
//   ▸ 모드(잎·익음)가 바뀌면 다른 종목 점수를 비운다 — 공용 mode 칸 하나라, 남은 점수가 바뀐 모드로
//     잘못 분류되지 않게.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;

// 교실 15방이 공인 IP 하나를 나눠 쓰고 「다시 돌리기」를 자주 누른다 — 분당 300건
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 300, maxKeys: 500 });
const MAX_RULES = 20; // lib/sim addRule 의 보관 상한과 같다

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const isMissingTable = (status: number) => status === 404 || status === 400 || status === 406;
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

class Upstream extends Error {
  constructor(public status: number) {
    super(`upstream ${status}`);
  }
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
  const { target, pos, posHit, neg, negFalse, holds } = v as Record<string, unknown>;
  if (target !== "disease" && target !== "ripe") return null;
  // 시험 기록이 모자란 방은 연습 점수라 올리지 않는다(학생 화면이 보내지도 않는다)
  if (!isCount(pos, 1000) || !isCount(neg, 1000) || pos < MIN_RANK_PER_CLASS || neg < MIN_RANK_PER_CLASS) return null;
  if (!isCount(posHit, pos) || !isCount(negFalse, neg) || !isCount(holds, pos + neg)) return null;
  return skillFromCounts(target, { pos, posHit, neg, negFalse, holds });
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
  const col = `${kind}_score`;
  const other = kind === "disease" ? "growth_score" : "disease_score";
  const updated_at = new Date().toISOString();
  // 응답 행 수로 「내가 썼는가」를 판단한다
  const wrote = async (res: Response) => {
    if (!res.ok) throw new Upstream(res.status);
    return ((await res.json()) as unknown[]).length > 0;
  };
  try {
    // ① 빈 방이면 차지 — 이미 행이 있으면 아무것도 쓰지 않는다(원자적)
    //   mode: 이 방 모델이 무엇을 알아보는가(잎=disease, 익음=ripe) — 모드가 다르면 순위를 따로 매긴다
    const claim = await db("room_farm_scores?select=room", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify([{ room, [col]: score, mode: skill.target, token_hash: hash, updated_at }]),
    });
    if (await wrote(claim)) return json({ posted: true, score });
    // ② 내 토큰 행이고 모드가 같으면 그 종목만 갱신. 토큰이 비어 있는 옛 행(토큰 도입 전)은 차지한다
    const mine = `room=eq.${room}&or=(token_hash.eq.${hash},token_hash.is.null)&select=room`;
    const same = await db(`room_farm_scores?${mine}&mode=eq.${skill.target}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ [col]: score, token_hash: hash, updated_at }),
    });
    if (await wrote(same)) return json({ posted: true, score });
    // ③ 모드가 바뀌었으면 다른 종목 점수를 비우고 모드를 바꾼다
    const changed = await db(`room_farm_scores?${mine}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ [col]: score, [other]: null, mode: skill.target, token_hash: hash, updated_at }),
    });
    if (await wrote(changed)) return json({ posted: true, score });
    return json({ error: "ROOM_TAKEN" }, 409);
  } catch (e) {
    if (e instanceof Upstream) {
      if (isMissingTable(e.status)) return json({ posted: false, tableMissing: true });
      console.error("farm-score proxy: upstream status", e.status);
      return json({ error: "UPSTREAM_ERROR" }, 502);
    }
    return json({ error: "FETCH_FAILED" }, 502);
  }
}
