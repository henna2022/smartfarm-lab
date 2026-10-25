/** Frozen final exam. Never used in model.fit, validation curves, or model selection. */
export const FINAL_EXAM_VERSION = "2026-10-25-v1";
export const FINAL_EXAM_COUNTS = { leaf: 100, ripeness: 120 } as const;
export interface FinalExamResult {
  version: string;
  total: number;
  correct: number;
  held: number;
  automaticCorrect: number;
  accuracy: number;
  attempts: number;
  at: string;
}
export function summarizeExam(rows: readonly { correct: boolean; hold: boolean }[]) {
  const total = rows.length;
  const correct = rows.filter(r => r.correct).length;
  const held = rows.filter(r => r.hold).length;
  const automaticCorrect = rows.filter(r => r.correct && !r.hold).length;
  return { total, correct, held, automaticCorrect, accuracy: total ? Math.round(correct / total * 1000) / 10 : 0 };
}
/** Stable fingerprint of features, used to reject an exact training/validation image at final evaluation.
 * Source and pixel audits in the dataset builder additionally catch duplicated crops and files. */
export function embeddingFingerprint(embedding: ArrayLike<number>): string {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < embedding.length; i++) {
    const x = Math.round(embedding[i] * 10000);
    a = Math.imul(a ^ x, 16777619); b = Math.imul(b, 33) ^ x;
  }
  return `${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}
