// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 잎 판정 모델 상수 — 판정 임계·표시 라벨의 단일 정본
//
//   ▸ tfjs 를 import 하지 않는다 — 페이지들이 lib/trainer 를 dynamic import로만 불러
//     초기 번들에서 tfjs 를 격리하는데, 이 파일이 tfjs 에 얽히면 그 격리가 깨진다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** 판단보류 기준 — 실제 스마트팜 서비스와 동일. 신뢰도가 이 값(%) 미만이면 단정하지 않는다. */
export const HOLD_THRESHOLD = 75;

/** 판단보류 표시 라벨 — 저장 데이터(진단 기록 등)에도 그대로 박히는 값이라 언어와 무관하게 고정한다. */
export const HOLD_LABEL = "판단보류";


export type TaskKey = "leaf" | "ripeness";
export interface ClassDef {
  key: string;
  name: string;
  nameEn: string;
  color: string;
  glyph: string;
  sampleKey: string;
}
export const TASK_DEFS: Record<TaskKey, {
  classes: ClassDef[];
  positiveKey: string;
  positive: "병" | "익음";
  negative: "건강" | "아직";
}> = {
  leaf: {
    classes: [
      { key: "healthy", sampleKey: "healthy", name: "건강한 잎", nameEn: "Healthy leaf", color: "#2D7A5F", glyph: "●" },
      { key: "diseased", sampleKey: "diseased", name: "병해 잎", nameEn: "Diseased leaf", color: "#C0392B", glyph: "▲" },
    ],
    positiveKey: "diseased", positive: "병", negative: "건강",
  },
  ripeness: {
    classes: [
      { key: "unripe", sampleKey: "unripe", name: "덜 익음", nameEn: "Unripe", color: "#2D7A5F", glyph: "●" },
      { key: "half", sampleKey: "half", name: "반쯤 익음", nameEn: "Half-ripe", color: "#B45309", glyph: "■" },
      { key: "ripe", sampleKey: "ripe", name: "다 익음", nameEn: "Ripe", color: "#C0392B", glyph: "▲" },
    ],
    positiveKey: "ripe", positive: "익음", negative: "아직",
  },
};
/** 잎 클래스 이름: 인덱스가 곧 라벨 (0=건강, 1=병해) */
export const CLASS_NAMES = TASK_DEFS.leaf.classes.map((c) => c.name);

export function ripenessPercent(probs: number[]): number {
  return Math.round(probs.reduce((sum, p, i) => sum + p * [0, 50, 100][i], 0));
}
