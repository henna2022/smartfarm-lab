// ━━━ 「AI 성능 대결」 화면 공용: 시험지 사진 주소와 /api/battle 읽기·내기 ━━━
//   학생 화면(/control/battle)과 전자칠판(/teacher/board?view=battle)이 같이 쓴다. 정답은 서버만 안다.
import { getLabCode, labFetch } from "@/lib/v2/labMode";
import type { ExamMark, ExamMode, ExamPred } from "@/lib/examScore";

const pad = (i: number) => String(i + 1).padStart(2, "0");
/** 시험지 사진(scripts/make_battle_sheet.py 가 만든 224px JPEG): 장 수는 서버 정답 수와 같아야 한다 */
export const BATTLE_PHOTOS: Record<ExamMode, string[]> = {
  leaf: Array.from({ length: 10 }, (_, i) => `/battle/leaf_${pad(i)}.jpg`),
  ripeness: Array.from({ length: 9 }, (_, i) => `/battle/fruit_${pad(i)}.jpg`),
};

export type BattleRow = {
  room: number;
  score: number;
  leaf_score: number | null;
  ripe_score: number | null;
  correct: number;
  held: number;
  wrong: number;
  updated_at: string;
};
export type BattleMax = Record<ExamMode, number>;
export type BattlePart = { score: number; correct: number; held: number; wrong: number; marks: ExamMark[] };
export type BattleResult = { score: number; max: BattleMax; leaf: BattlePart | null; ripeness: BattlePart | null; saved: boolean; best?: boolean };

/** 순위표. null = 읽기 실패, missing = 표가 아직 없음(migration-012 전) */
export async function fetchBattle(): Promise<{ rows: BattleRow[]; max: BattleMax; missing: boolean } | null> {
  try {
    const res = await labFetch("/api/battle", { cache: "no-store", signal: AbortSignal.timeout(12_000) });
    const data = (await res.json()) as { rows?: BattleRow[]; max?: BattleMax; tableMissing?: boolean };
    if (!res.ok || !data.rows || !data.max) return null;
    return { rows: data.rows, max: data.max, missing: !!data.tableMissing };
  } catch {
    return null;
  }
}

export async function postBattle(body: {
  room: number;
  token: string | null; // 교사용 방(0번)은 자리 코드가 없다 — 서버가 테스트 모드 쿠키로 확인한다
  leaf: ExamPred[] | null;
  ripeness: ExamPred[] | null;
}): Promise<{ ok: true; data: BattleResult } | { ok: false; error: string }> {
  try {
    const res = await labFetch("/api/battle", {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(getLabCode() ? { leaf: body.leaf, ripeness: body.ripeness } : body),
    });
    const data = (await res.json().catch(() => ({}))) as BattleResult & { error?: string };
    if (!res.ok || data.error) return { ok: false, error: data.error ?? `HTTP_${res.status}` };
    return { ok: true, data };
  } catch {
    // 서버가 답한 FETCH_FAILED(DB 실패, 502)와 구분한다: 이쪽은 요청 자체가 나가지 못함(인터넷·시간 초과)
    return { ok: false, error: "NETWORK" };
  }
}

/** 같은 점수는 같은 순위(공통 시험 전자칠판과 같은 규칙) */
export const rankOf = (rows: BattleRow[], score: number) => 1 + rows.filter((r) => r.score > score).length;
export const sortBattle = (rows: BattleRow[]) =>
  [...rows].sort((a, b) => b.score - a.score || a.updated_at.localeCompare(b.updated_at) || a.room - b.room);
