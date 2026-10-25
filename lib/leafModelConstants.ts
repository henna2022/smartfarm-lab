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
/** 학습 범위 밖이라 보류한 판정의 저장 라벨 — 신뢰도가 높아도 보류라 숫자 대신 이유를 남긴다 */
export const OUT_OF_SCOPE_LABEL = `${HOLD_LABEL} · 학습 범위 밖`;
/** 학습 범위 밖 판단보류의 뜻 — STEP 2 카메라 판정과 AI 성능 대결 결과 옆에 한 줄로 보인다(화면 표시 전용) */
export const OUT_OF_SCOPE_NOTE = {
  ko: "학습한 사진들과 많이 달라 판단하지 않았어요.",
  en: "Too different from the training photos, so the model didn't judge.",
} as const;

/** 구간 판정 기준 — 익음 모드에서 확신도가 HOLD_THRESHOLD 미만이어도 이웃한 두 단계의 확률합이 이 값
 *  이상이면 판단보류 대신 「A~B 사이」로 답한다. 2026-10-17 측정(딸기 익음 분류 점검, 수업 흐름 100회):
 *  판단보류 15.2 → 2.3%, 구간 판정 12.9%의 정답 포함률 100%. */
export const RANGE_MASS = 0.9;
/** 구간 판정의 저장 라벨 — 진단 기록에 그대로 박힌다(「반쯤 익음~다 익음 사이」). */
export const rangeLabel = (names: readonly string[], range: readonly [number, number]) =>
  `${names[range[0]]}~${names[range[1]]} 사이`;
export const RANGE_LABEL_RE = /^(.+)~(.+) 사이$/;
/** 판정 기록에 남기는 이름 — ⑧ 진단과 STEP 2 카메라 판정이 같은 이름을 쓴다. 잎 모드의 병해 클래스는 클래스 이름(「병해 잎」)
 *  대신 「병해 의심」(AI 는 의심까지만 말한다). */
export const judgementName = (isRipeness: boolean, classIdx: number, className: string) =>
  isRipeness ? className : classIdx === 0 ? "건강한 잎" : "병해 의심";
/** 판정 한 건의 이름 — ⑧ 진단·카메라 판정 기록과 ⑤ 채점·실험 ③·AI 성능 대결 화면이 같은 이름을 쓴다. 구간이면 「A~B 사이」,
 *  학습 범위 밖이면 OUT_OF_SCOPE_LABEL, 그 밖의 보류는 HOLD_LABEL. 점수·집계는 구간도 보류로 센다(pred.hold). */
export const judgementLabel = (
  pred: { classIdx: number; className: string; hold: boolean; range?: readonly [number, number]; outOfScope?: boolean },
  isRipeness: boolean,
  classNames: readonly string[]
) =>
  pred.range
    ? rangeLabel(classNames, pred.range)
    : pred.outOfScope
    ? OUT_OF_SCOPE_LABEL
    : pred.hold
    ? HOLD_LABEL
    : judgementName(isRipeness, pred.classIdx, pred.className);


export type TaskKey = "leaf" | "ripeness";
export interface ClassDef {
  key: string;
  name: string;
  nameEn: string;
  color: string;
  glyph: string;
  sampleKey: string;
}
/** ⑤ 평가 아래 참고 수치 — 같은 견본·같은 방식으로 runs 번 학습·채점한 기본 시험 정확도(%).
 *  출처: docs/reports/모델_성능_측정_20261017.md (scripts/benchmark_models.mjs, 30번씩 3회 합쳐 90번, 잎 2026-10-18,
 *  익음은 견본을 단계마다 50장으로 늘린 2026-10-23)
 *  min~max 는 90번에서 실제로 나온 최저~최고라서, 기본 조건으로 학습한 학생이 「범위 아래」를 보는 일은 드물다. 한 번 돌린 30번 평균은
 *  시험 문제가 잎 24장, 익음 36장이라 흔들린다(잎 89.7~92.2%, 익음 91.9~94.1%).
 *  다시 재기: node scripts/benchmark_models.mjs --runs 30 --out a.json 을 세 번 돌리고(각 약 8분, 잎·익음 함께)
 *  node scripts/benchmark_models.mjs --merge a.json,b.json,c.json 으로 합친다. 바뀌면 여기 값을 고친다.
 *  epochs 는 그 모드의 기본 epoch 이기도 하다(코드 셀 빈칸 안내·슬라이더 초깃값·테스트 모드 정답이 이 값을 따른다) */
export interface ReferenceScore {
  mean: number;
  min: number;
  max: number;
  sd: number; // 한 번 돌릴 때의 표준편차(%p)
  tests: number; // 회차마다 시험 문제 장수 (defaultHoldCount 그대로)
  runs: number;
  epochs: number;
  learningRate: number;
}
export const TASK_DEFS: Record<TaskKey, {
  classes: ClassDef[];
  positiveKey: string;
  positive: "병" | "익음";
  negative: "건강" | "아직";
  reference: ReferenceScore;
}> = {
  leaf: {
    classes: [
      { key: "healthy", sampleKey: "healthy", name: "건강한 잎", nameEn: "Healthy leaf", color: "#2D7A5F", glyph: "●" },
      { key: "diseased", sampleKey: "diseased", name: "병해 잎", nameEn: "Diseased leaf", color: "#C0392B", glyph: "▲" },
    ],
    positiveKey: "diseased", positive: "병", negative: "건강",
    reference: { mean: 91, min: 75, max: 100, sd: 5.6, tests: 24, runs: 90, epochs: 15, learningRate: 0.001 },
  },
  ripeness: {
    classes: [
      { key: "unripe", sampleKey: "unripe", name: "덜 익음", nameEn: "Unripe", color: "#2D7A5F", glyph: "●" },
      { key: "half", sampleKey: "half", name: "반쯤 익음", nameEn: "Half-ripe", color: "#B45309", glyph: "■" },
      { key: "ripe", sampleKey: "ripe", name: "다 익음", nameEn: "Ripe", color: "#C0392B", glyph: "▲" },
    ],
    positiveKey: "ripe", positive: "익음", negative: "아직",
    reference: { mean: 93, min: 86.1, max: 100, sd: 3.7, tests: 36, runs: 90, epochs: 15, learningRate: 0.001 }, // 익음도 기본 epoch 15(30으로 바꿔 봤으나 정확도 이득이 없고 학습 시간만 2배라 되돌림, 2026-10-18)
  },
};
/** 잎 클래스 이름: 인덱스가 곧 라벨 (0=건강, 1=병해) */
export const CLASS_NAMES = TASK_DEFS.leaf.classes.map((c) => c.name);

/** Ordinal classroom index: model class scores weighted by 0, 50, 100.
 * This is not a measurement of biological maturity or sugar content.
 * Keep the historical function name and stored “익음 정도 …%” format for saved-record compatibility. */
export function ripenessPercent(probs: number[]): number {
  return Math.round(probs.reduce((sum, p, i) => sum + p * [0, 50, 100][i], 0));
}

export const MODEL_SCORE_NOTE = {
  ko: "신뢰도는 모델이 낸 분류 점수예요. 실제 정답 확률이나 병의 확진을 뜻하지 않아요.",
  en: "Confidence is the model's classification score, not a calibrated probability of being correct or a disease diagnosis.",
} as const;

export const RIPENESS_INDEX_NOTE = {
  ko: "익음 분류 지수(0~100)는 세 단계의 모델 점수에 0·50·100을 곱해 더한 값이에요. 실제 숙도나 당도를 측정한 값이 아니에요.",
  en: "The ripeness classification index (0–100) weights the three class scores by 0, 50 and 100. It does not measure biological maturity or sugar content.",
} as const;

/** 옛 단일 슬롯(방마다 모델 하나) 메타 키 — lib/trainer 가 처음 읽을 때 그 메타의 모드 자리(taskMetaKey)로 옮긴다 */
export const modelMetaKey = (room: string) => `dg_leaf_model_meta:${room}`;
/** STEP 2 모드별 저장 모델 메타 키 — 잎·딸기 모델을 따로 둔다. lib/trainer 와, tfjs 없이 먼저 읽는 화면이 같이 쓴다 */
export const taskMetaKey = (room: string, task: TaskKey) => `dg_model_meta_${task}:${room}`;
