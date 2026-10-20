// 상대 경로로 부른다: e2e(Node)는 스펙이 직접 부른 파일 안쪽의 「@/」 별칭을 풀지 못한다(test-mode-fill 주석)
import { verifyRoomToken } from "../../../lib/roomCode";
import { MIN_RANK_PER_CLASS, skillFromCounts, type FarmRule, type ModelSkill } from "../../control/app/farmSim";
import { ACTIONS, CONDITION_EVAL } from "../../control/app/ruleDefs";

// 대결 점수 요청의 검사(DB 에 닿기 전에 거절하는 것 전부). route.ts 밖에 두어 서버 키 없이 Node 에서
//   시험한다(e2e/farm-battle). HTTP 로 시험하면 검사가 무너진 날 그 요청이 운영 DB 에 써진다.

const MAX_RULES = 20; // lib/sim addRule 의 보관 상한과 같다
const isCount = (v: unknown, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;

function parseRules(v: unknown): FarmRule[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_RULES) return null;
  const out: FarmRule[] = [];
  for (const r of v) {
    if (!r || typeof r !== "object") return null;
    const { condition, condition2, action } = r as Record<string, unknown>;
    // in 은 상속 키(constructor·__proto__)도 통과시킨다: 자기 키만 받는다
    if (typeof condition !== "string" || !Object.hasOwn(CONDITION_EVAL, condition)) return null;
    if (condition2 !== undefined && (typeof condition2 !== "string" || !Object.hasOwn(CONDITION_EVAL, condition2))) return null;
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

export type FarmScoreCheck =
  | { ok: true; room: number; kind: "disease" | "growth"; rules: FarmRule[]; skill: ModelSkill }
  | { ok: false; error: string; status: number };

export function checkFarmScore(body: Record<string, unknown>): FarmScoreCheck {
  const { room, kind, token } = body;
  if (typeof room !== "number" || !Number.isInteger(room) || room < 1 || room > 15) return { ok: false, error: "BAD_ROOM", status: 400 };
  if (kind !== "disease" && kind !== "growth") return { ok: false, error: "BAD_KIND", status: 400 };
  if (!verifyRoomToken(token, room)) return { ok: false, error: "BAD_TOKEN", status: 401 };
  const rules = parseRules(body.rules);
  if (!rules) return { ok: false, error: "BAD_RULES", status: 400 };
  const skill = parseSkill(body.skill);
  if (!skill) return { ok: false, error: "BAD_SKILL", status: 400 };
  return { ok: true, room, kind, rules, skill };
}
