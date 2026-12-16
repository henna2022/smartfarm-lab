// ━━━ 서버 전용 · 챕터 끝 복습 문항 정답·채점(설계안 14-4). 문항 문장은 lib/review.ts ━━━
import { REVIEW, REVIEW_STEPS, type ReviewStep } from "../../review";

const KEY: Record<ReviewStep, number[]> = { weather: [1, 2, 0], ai: [1, 3, 0], sensor: [2, 1, 3], auto: [0, 1, 2] };

export const isReviewStep = (v: unknown): v is ReviewStep => REVIEW_STEPS.includes(v as ReviewStep);

/** 앞 count 문항의 답(0~3 정수)만 받는다. 맞으면 { correct, total, key }, 아니면 null */
export function gradeReview(step: ReviewStep, answers: unknown, count: number) {
  const n = Math.min(count, REVIEW[step].length);
  if (!Array.isArray(answers) || answers.length !== n || !answers.every((a) => Number.isInteger(a) && a >= 0 && a <= 3)) return null;
  const key = KEY[step].slice(0, n);
  return { correct: answers.filter((a, i) => a === key[i]).length, total: n, key };
}

export const reviewKey = (step: ReviewStep, n: number) => KEY[step].slice(0, n);
