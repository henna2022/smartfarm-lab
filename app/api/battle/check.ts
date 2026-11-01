// 상대 경로로 부른다: e2e(Node)는 스펙이 직접 부른 파일 안쪽의 「@/」 별칭을 풀지 못한다(farm-score/check.ts 와 같다)
import { verifyRoomToken } from "../../../lib/roomCode";
import { EXAM_CLASSES, EXAM_POINTS, scoreExam, type ExamMode, type ExamPred } from "../../../lib/examScore";
import { BATTLE_ANSWERS } from "./answers";

// 대결 답안 검사·채점(DB 에 닿기 전 전부). route.ts 밖에 두어 서버 키 없이 Node 에서 시험한다(e2e/battle.spec.ts).

export const BATTLE_MODES: ExamMode[] = ["leaf", "ripeness"];
export const BATTLE_MAX: Record<ExamMode, number> = {
  leaf: BATTLE_ANSWERS.leaf.length * EXAM_POINTS.ok,
  ripeness: BATTLE_ANSWERS.ripeness.length * EXAM_POINTS.ok,
};

type Part = ReturnType<typeof scoreExam>;
export type BattleCheck =
  | { ok: false; error: string; status: number }
  | {
      ok: true;
      room: number;
      parts: Record<ExamMode, Part | null>;
      row: { score: number; leaf_score: number | null; ripe_score: number | null; correct: number; held: number; wrong: number };
    };

/** 한 모드의 판정 배열: null/undefined 는 그 모델이 없다는 뜻, 그 밖에 모양이 틀리면 false */
function cleanPreds(mode: ExamMode, v: unknown): ExamPred[] | null | false {
  if (v == null) return null;
  if (
    !Array.isArray(v) || v.length !== BATTLE_ANSWERS[mode].length ||
    !v.every((p) => p && typeof p === "object" && typeof p.hold === "boolean" && typeof p.cls === "string" && EXAM_CLASSES[mode].includes(p.cls))
  )
    return false;
  return v.map((p: ExamPred) => ({ cls: p.cls, hold: p.hold }));
}

/** testCookie: 요청에 유효한 테스트 모드 쿠키가 있나(route.ts 가 lib/testModeCookie 로 확인해 넘긴다) */
export function checkBattle(body: Record<string, unknown>, testCookie = false): BattleCheck {
  const { room, token } = body;
  if (typeof room !== "number" || !Number.isInteger(room) || room < 0 || room > 15) return { ok: false, error: "BAD_ROOM", status: 400 };
  // 교사용 방(0번)은 자리 코드표에 없다 — 테스트 모드를 켠 PC 의 시연만 채점한다(/api/device 의 TEACHER_ONLY 와 같은 규칙)
  if (room === 0) {
    if (!testCookie) return { ok: false, error: "TEACHER_ONLY", status: 403 };
  } else if (!verifyRoomToken(token, room)) return { ok: false, error: "BAD_TOKEN", status: 401 };
  const scored = scoreBattle(body);
  return scored.ok ? { ...scored, room } : scored;
}

/** 방 확인 없이 판정만 채점한다. 신버전 /api/v2/battle 은 방을 방 토큰으로 따로 확인한다 */
export function scoreBattle(body: Record<string, unknown>):
  | { ok: false; error: string; status: number }
  | (Omit<Extract<BattleCheck, { ok: true }>, "room">) {
  const leaf = cleanPreds("leaf", body.leaf);
  const ripeness = cleanPreds("ripeness", body.ripeness);
  if (leaf === false || ripeness === false || (!leaf && !ripeness)) return { ok: false, error: "BAD_PREDS", status: 400 };
  const parts = {
    leaf: leaf ? scoreExam(BATTLE_ANSWERS.leaf, leaf) : null,
    ripeness: ripeness ? scoreExam(BATTLE_ANSWERS.ripeness, ripeness) : null,
  };
  const sum = (k: "score" | "correct" | "held" | "wrong") => (parts.leaf?.[k] ?? 0) + (parts.ripeness?.[k] ?? 0);
  return {
    ok: true,
    parts,
    row: {
      score: sum("score"),
      leaf_score: parts.leaf?.score ?? null,
      ripe_score: parts.ripeness?.score ?? null,
      correct: sum("correct"),
      held: sum("held"),
      wrong: sum("wrong"),
    },
  };
}
