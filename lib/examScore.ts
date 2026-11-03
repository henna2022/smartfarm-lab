// ━━━ AI 성능 대결 — 채점 규칙 (서버 /api/battle 과 화면이 같이 쓴다) ━━━
//   모든 방 모델이 같은 시험지(잎 11장·딸기 10장, 시험지마다 학습 범위 밖 사진 1장)를 같은 조건에서 판정한다.
//   학습 범위 밖 사진의 정답 "none" 은 어느 클래스와도 같지 않아 판정하면 틀림, 판단보류하면 7점 — 그래서 100점은 나오지 않는다.
//   점수는 STEP 2 19장 비용 규칙(틀림 −10, 보류 −3)과 같은 비율: 맞힘 10 · 판단보류 7 · 틀림 0.
//   클래스 키는 lib/leafModelConstants 의 TASK_DEFS 순서와 같다(서버가 "use client" 파일을
//   불러오지 않도록 여기 따로 둔다).
export type ExamMode = "leaf" | "ripeness";
export const EXAM_CLASSES: Record<ExamMode, readonly string[]> = {
  leaf: ["healthy", "diseased"],
  ripeness: ["unripe", "half", "ripe"],
};
export const EXAM_POINTS = { ok: 10, hold: 7, wrong: 0 } as const;

/** 화면 표시용 100점 만점 환산(채점·순위는 정수 점수 그대로): 소수 둘째 자리까지, 184/190 → "96.84" */
export const score100 = (score: number, max: number) => (Math.round((score * 10000) / max) / 100).toFixed(2);

export type ExamPred = { cls: string; hold: boolean };
export type ExamMark = "ok" | "hold" | "wrong";

export function scoreExam(answers: readonly string[], preds: readonly ExamPred[]) {
  const marks: ExamMark[] = answers.map((a, i) => (preds[i].hold ? "hold" : preds[i].cls === a ? "ok" : "wrong"));
  const n = (m: ExamMark) => marks.filter((x) => x === m).length;
  const correct = n("ok");
  const held = n("hold");
  return { marks, correct, held, wrong: n("wrong"), score: correct * EXAM_POINTS.ok + held * EXAM_POINTS.hold };
}
