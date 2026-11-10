// ━━━ 서버 전용 · R4 사전·사후 문항: 정답·채점·회차·요약 ━━━
//   정답은 이 파일에만 있다(학생 화면 코드에 넣지 않는다). 문항 문장은 lib/r4.ts.
//   요약은 사전·사후를 모두 낸 자리(짝)만 모아 계산하고, 짝이 MIN_PAIRS 미만이면 평균·문항별 값을 비운다(한두 명 점수가 드러나지 않게).
import { ITEMS, ITEM_SET, UNKNOWN, type Phase } from "../../r4";
import { rows } from "./db";

const KEY = [2, 0, 1, 3, 2, 1, 3, 0]; // ITEMS 와 같은 순서, 0~3
export const MIN_PAIRS = 5;
export const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 답 배열 검사: 문항 수만큼, 각 0~4 정수. 맞으면 맞힌 수, 아니면 null */
export function grade(answers: unknown): { correct: number; total: number } | null {
  if (!Array.isArray(answers) || answers.length !== ITEMS.length) return null;
  if (!answers.every((a) => Number.isInteger(a) && a >= 0 && a <= UNKNOWN)) return null;
  return { correct: answers.filter((a, i) => a === KEY[i]).length, total: ITEMS.length };
}

/** 문항별 맞음(1)·틀림(0)·모르겠어요(?) — CSV 칸 */
export const marks = (answers: number[]) => answers.map((a, i) => (a === UNKNOWN ? "?" : a === KEY[i] ? "1" : "0"));

/** 기관의 지금 회차. 「실습 데이터 초기화」 때 1 늘어난다 */
export async function assessRun(institutionId: string): Promise<number> {
  const [r] = await rows<{ assess_run?: number }>(`institutions?id=eq.${institutionId}&select=assess_run`);
  return r?.assess_run ?? 1;
}

export type Row = { room: number; run: number; phase: Phase; answers: number[]; correct: number; total: number; item_set?: string };

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);

/** 한 회차의 응답 → 응답 수와 짝 기준 평균·문항별 정답률(%) */
export function summarize(list: Row[]) {
  const by = (phase: Phase) => new Map(list.filter((r) => r.phase === phase && (r.item_set ?? ITEM_SET) === ITEM_SET).map((r) => [r.room, r]));
  const pre = by("pre");
  const post = by("post");
  const pairs = [...pre.keys()].filter((room) => post.has(room)).map((room) => [pre.get(room)!, post.get(room)!] as const);
  const n = pairs.length;
  const shown = n >= MIN_PAIRS;
  const all = n * ITEMS.length;
  const avg = (side: 0 | 1) => (shown ? pct(pairs.reduce((s, p) => s + p[side].correct, 0), all) : null);
  const unknown = (side: 0 | 1) => (shown ? pct(pairs.reduce((s, p) => s + p[side].answers.filter((a) => a === UNKNOWN).length, 0), all) : null);
  const item = (side: 0 | 1, i: number) => (shown ? pct(pairs.filter((p) => p[side].answers[i] === KEY[i]).length, n) : null);
  const preAvg = avg(0);
  const postAvg = avg(1);
  return {
    pre: pre.size,
    post: post.size,
    paired: n,
    preOnly: pre.size - n,
    postOnly: post.size - n,
    preAvg,
    postAvg,
    gainPp: preAvg !== null && postAvg !== null ? Math.round((postAvg - preAvg) * 10) / 10 : null,
    improved: shown ? pct(pairs.filter(([a, b]) => b.correct > a.correct).length, n) : null,
    unknownPre: unknown(0),
    unknownPost: unknown(1),
    items: ITEMS.map((it, i) => ({ concept: it.concept, pre: item(0, i), post: item(1, i) })),
  };
}
