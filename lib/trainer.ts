"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 브라우저 안 "진짜" AI 학습 파이프라인 (STEP 2 · STEP 4 공용)
//
//   ▸ Teachable Machine 과 같은 원리의 전이학습(transfer learning):
//       ① 셀프호스팅한 MobileNet v2 특징 추출기(고정)로 이미지 → 1280차원 임베딩
//       ② 임베딩 위에 작은 dense 헤드(64 → 클래스 수)를 Python(Pyodide + NumPy, lib/trainPy.ts train.py)으로 학습하고
//          가중치를 tfjs 헤드에 옮긴다 — 판정·저장은 tfjs 그대로(Python 을 못 띄우는 PC 는 model.fit() 으로 학습)
//   ▸ 특징 추출기 가중치는 public/models/ 에 셀프호스팅 — 런타임에 외부
//     네트워크(tfhub/CDN)로 절대 나가지 않는다 (과학관 방화벽 안전).
//     출처: TF-Hub imagenet/mobilenet_v2_050_224/feature_vector/3 (float32, 약 2.7 MB)
//   ▸ 학습된 헤드는 방 번호·모드(잎·딸기)별 IndexedDB 에 저장 → 카메라 판정에서 재사용.
//   ▸ tfjs 는 이 모듈을 dynamic import 하는 페이지에서만 로드된다 (초기 번들 제외).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import * as tf from "@tensorflow/tfjs";
import { safeGet, safeSet, safeRemove } from "@/lib/sim";
import { bootPython, startPyModel, pyEpoch, pyWeights, freePyModel } from "./pyTrain";
import { HOLD_THRESHOLD, RANGE_MASS, CLASS_NAMES, modelMetaKey as metaKey, taskMetaKey, type TaskKey } from "./leafModelConstants";

export const IMG_SIZE = 224; // MobileNet 입력 크기
export const EMBED_DIM = 1280; // 특징 추출기 출력(임베딩) 차원
// lib/explain.ts 등 외부는 이 파일을 경유해 HOLD_THRESHOLD 를 가져온다 — 값의 정본은
// leafModelConstants.ts(tfjs 비의존)이고, 여기서는 재수출만 한다.
export { HOLD_THRESHOLD };

const MODEL_URL = "/models/mobilenet_v2_050_224/model.json";
const legacyHeadUrl = (room: string) => `indexeddb://dg-leaf-head:${room}`; // 옛 단일 슬롯
const headUrl = (room: string, mode: TaskKey) => `indexeddb://dg-head-${mode}:${room}`;

/** STEP 2 에서 저장하는 학습 모델 메타데이터 (STEP 4 표시용) */
export interface ModelMeta {
  task?: TaskKey;
  classNames: string[];
  accuracy: number; // ⑤ 시험 정확도(%, 시험 사진 = 홀드아웃). 예전 저장분도 같은 뜻(그때도 ⑤ 시험 문제 점수)
  samples: number; // 학습에 쓴 샘플 수
  epochs: number;
  savedAt: string; // ISO 시각
  scope?: ModelScope; // 학습 범위(없는 예전 모델은 getMeta 가 없는 것으로 본다)
  holdThreshold?: number; // 판단보류 기준(%, 0.1 단위). 「내 AI 성능 검토하기」가 고른 값, 없으면 HOLD_THRESHOLD
  reviewScore?: string; // 「내 AI 성능 검토하기」가 저장한 모델의 검토 점수(100점 환산, score100). 그 모델의 accuracy 는 ⑤ 시험 정확도가 아니라 검토 평가 사진 정확도
}

/** 학습 범위: 클래스별 평균 특징(정규화)과, 학습 사진이 그 평균과 닮은 정도의 하한(buildScope).
 *  분류 헤드는 모르는 장면에도 반드시 한 클래스를 고르므로(키트 장면을 「반쯤 익음 81%」,
 *  잎 모델은 키트를 99%로 「건강한 잎」), 학습 사진들과 이보다 덜 닮으면 판정하지 않는다.
 *  2026-10-17 측정(scratch ood_check·junk_check, 15~20회): 잎·열매·키트 장면 100% 걸러냄, 진짜
 *  시험 사진은 84~95%가 범위 안. */
export interface ModelScope {
  centroids: number[][];
  threshold: number;
}

export interface Prediction {
  classIdx: number; // 0=건강한 잎, 1=병해 잎
  className: string;
  confidence: number; // 최고 클래스 확률(%) — 소수 1자리
  probs: number[]; // 클래스별 확률(0~1)
  hold: boolean; // 신뢰도가 기준(보통 75%, 검토에서 저장한 모델은 그 기준) 미만이거나 학습 범위 밖 → 판단보류 (구간 판정이어도 true — 보여 줄지는 range 를 보는 화면이 정한다)
  range?: [number, number]; // 3단계 모델이 범위 안에서 확신도는 낮지만 이웃 두 단계에 확률이 몰렸을 때 그 두 단계(0=덜~반쯤, 1=반쯤~다)
  outOfScope?: boolean; // 학습한 사진들과 너무 달라 판정하지 않음
  similarity?: number; // 가장 닮은 클래스 평균과의 코사인 유사도(0~1)
}

const unit = (v: ArrayLike<number>): number[] => {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  const n = Math.sqrt(s) || 1;
  return Array.from(v, (x) => x / n);
};
const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const scopeSimilarity = (scope: ModelScope, emb: ArrayLike<number>) => {
  const x = unit(emb);
  return Math.max(...scope.centroids.map((c) => cosine(x, c)));
};

/** 학습 사진으로 학습 범위를 만든다. 문턱은 학습 사진 자신의 유사도에서 아래로 튀는 값(Tukey
 *  울타리 Q1-1.5·IQR 밖)을 뺀 최솟값이다. 최솟값을 그대로 쓰면 ②에서 빈 키트를 찍은 사진 한 장만
 *  섞여도 범위가 넓어져 키트 장면을 76~83% 받아들였다(2026-10-17 scratch junk_check 15회).
 *  울타리로는 그 경우도 0%, 구도가 다른 잎 사진은 100% 판정. 진짜 딸기 시험 사진은 범위 안 84~94%.
 *  배수를 2.5로 넓히면 범위 안이 1~2%p 늘지만, 웹캠 빈 화면을 클래스마다 2장 섞었을 때 다른 과제
 *  사진이 6~15% 들어온다(2배 2~4%, 1.5배 0.1~0.3%, junk_check4 20회). 익음 모드 판단보류의 주원인은
 *  범위가 아니라 3단계 확신도 75% 기준(2026-10-25 측정: 시험 사진의 약 9.3% 보류, 9.2%는 구간 판정으로 답함)이다.
 *  ponytail: 엉뚱한 사진이 학습 사진의 25%를 넘으면(견본 100장이면 클래스당 25장쯤) Q1 이 그 묶음으로 내려가 다시
 *  넓어진다(junk_check2: 다른 과제 사진 86% 통과). 실물 웹캠 사진 분포를 재 보고 견본만으로 범위를
 *  잡을지 정할 것.
 *  익음(3단계)도 1.5배로 되돌렸다(2026-10-25): 견본 단계마다 50장 때(2026-10-23)는 IQR 이 0.051 로 좁아 2.6배를 썼는데,
 *  100장으로 늘리니 IQR 이 0.066 으로 다시 넓어져 2.6배면 견본만 문턱 0.599·② 문턱 0.499 로 내려가 잎 사진 560장 중
 *  26%가 ②를 통과했다. 1.5배면 문턱 0.671·② 0.571(안전선 0.56 위), 잎 사진 0.2% 통과, 견본 밖 열매 474장 범위 안 97.9%.
 *  docs/reports/모델_성능_측정_20261025.md
 *  판정 울타리는 2배로 넓혔다(2026-10-25, 같은 보고서 「학습 범위 검사」): 1.5배면 견본을 10~15도 돌리고 키운 사진 중 시험 사진의
 *  병해 잎 16%·덜 익음 17%가 범위 밖이었고, 2배면 9%·8%. 빈 화면·키트 조각·화면 캡처는 1.5~4배 모두 범위 안 0%(키트 조각의 가장
 *  높은 유사도 0.49 < 문턱 0.61 이상), 잎 모델에 딸기 열매 견본은 0.9 → 1.2%, 익음 모델에 잎 사진은 0%. 문턱은 학습 사진의 가장
 *  낮은 유사도 밑으로 내려가지 않는다(Math.max). ② 촬영 거르기는 1.5배 그대로(GATE_FENCE_K) — 넓히면 엉뚱한 사진이 학습에 들어온다. */
const FENCE_K = 2;
const GATE_FENCE_K = 1.5;
function buildScope(embeddings: Float32Array[], labels: number[], numClasses: number, fenceK: number = FENCE_K): ModelScope {
  const units = embeddings.map(unit);
  const centroids = Array.from({ length: numClasses }, (_, c) => {
    const sum = new Array(EMBED_DIM).fill(0);
    units.forEach((u, i) => {
      if (labels[i] === c) u.forEach((x, k) => (sum[k] += x));
    });
    return unit(sum).map((x) => Math.round(x * 1e5) / 1e5);
  });
  const scope = { centroids, threshold: 1 };
  const sims = embeddings.map((e) => scopeSimilarity(scope, e)).sort((a, b) => a - b);
  const q = (p: number) => sims[Math.floor((sims.length - 1) * p)];
  scope.threshold = Math.max(sims[0], q(0.25) - fenceK * (q(0.75) - q(0.25)));
  return scope;
}

/** ② 촬영 거르기 폭 — 견본만으로 만든 학습 범위 문턱에서 이만큼 아래까지 받는다. 웹캠 빈 화면이 학습에 섞이면
 *  울타리가 넓어져 엉뚱한 사진이 확신 판정됐다(2026-10-18 e2e: 잎 사진을 「다 익음 97%」). 측정(scratch gate_check,
 *  견본 중심과 닮은 정도): 빈 화면·가짜 카메라·키트 조각 0.47 이하, 익음 모드의 잎 사진 0.55 이하, 웹캠처럼 바꾼 진짜
 *  잎 0.59 이상, 진짜 딸기는 대부분 0.5 이상. 폭 0.10(문턱 약 0.56): 엉뚱한 화면·잎(익음 모드) 0% 통과, 진짜 잎 100%,
 *  딸기 웹캠 느낌 97.5%·인쇄물 재촬영 느낌 90%·잎이 많이 섞인 먼 사진 68%.
 *  docs/reports/②_촬영거르기_측정_20261018.md */
export const CAPTURE_GATE_MARGIN = 0.1;

/** 견본 사진만으로 ② 촬영 거르기를 만든다 — 돌려준 함수가 거짓이면 그 사진은 학습 데이터에 넣지 않는다 */
export function captureGate(embeddings: Float32Array[], labels: number[], numClasses: number) {
  const scope = buildScope(embeddings, labels, numClasses, GATE_FENCE_K);
  const threshold = scope.threshold - CAPTURE_GATE_MARGIN;
  return (emb: ArrayLike<number>) => scopeSimilarity(scope, emb) >= threshold;
}

// 학습한 head 마다 학습 범위를 붙여 둔다(저장·불러오기 때 메타로 오간다)
const scopes = new WeakMap<tf.LayersModel, ModelScope>();
// 저장 메타에 판단보류 기준이 있는 head 는 그 기준으로 판정한다(AI 성능 대결 화면은 손대지 않고 고른 기준을 쓰게)
const thresholds = new WeakMap<tf.LayersModel, number>();

// ━━━ 특징 추출기 (앱 전체에서 1회만 로드) ━━━
let extractorPromise: Promise<tf.GraphModel> | null = null;

export function loadExtractor(): Promise<tf.GraphModel> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      await tf.ready(); // WebGL 불가 PC 는 자동으로 CPU 백엔드 폴백
      const model = await tf.loadGraphModel(MODEL_URL);
      // 워밍업 1회 — 첫 학생 클릭에서 셰이더 컴파일 지연이 없도록
      tf.tidy(() => model.predict(tf.zeros([1, IMG_SIZE, IMG_SIZE, 3])));
      return model;
    })().catch((e) => {
      extractorPromise = null; // 실패 시 다음 호출에서 재시도 가능
      throw e;
    });
  }
  return extractorPromise;
}

/** 캐시된 로딩 약속을 버린다 — 다음 loadExtractor() 가 처음부터 다시 받는다.
 *  교실 AP 에서 15대가 동시에 2.7MB 를 받다 한 대가 멈춰 서는 자리를 위한 재시도용.
 *  (멈춘 fetch 자체는 브라우저가 정리한다 — 여기서는 새 시도를 막지 않는 것이 목적이다) */
export function resetExtractor() {
  extractorPromise = null;
}

// ━━━ 이미지 → 임베딩 ━━━
export async function embedImage(
  src: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap
): Promise<Float32Array> {
  const model = await loadExtractor();
  const emb = tf.tidy(() => {
    const px = tf.browser.fromPixels(src).toFloat();
    // TF-Hub 이미지 모델 규약: [0,1] 정규화
    const input = tf.image
      .resizeBilinear(px as tf.Tensor3D, [IMG_SIZE, IMG_SIZE], true)
      .div(255)
      .expandDims(0);
    return (model.predict(input) as tf.Tensor).squeeze();
  });
  const data = (await emb.data()) as Float32Array;
  emb.dispose();
  return data;
}

/** 여러 장을 한 번에 임베딩한다 — 장마다 embedImage 와 같은 전처리(224 축소·0~1)를 한 뒤 묶어서 MobileNet 을 한 번 돌린다.
 *  견본 100장을 한 장씩 돌리던 것보다 빠르고(장마다 predict·data() 왕복과 화면 갱신이 줄어든다), 값은 한 장씩 돌린 것과 같다
 *  (2026-10-25 측정: docs/reports/모델_성능_측정_20261025.md). */
export async function embedImages(
  srcs: readonly (HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap)[]
): Promise<Float32Array[]> {
  if (srcs.length === 0) return [];
  const model = await loadExtractor();
  const out = tf.tidy(() => {
    const batch = tf.stack(
      srcs.map((src) =>
        tf.image.resizeBilinear(tf.browser.fromPixels(src).toFloat() as tf.Tensor3D, [IMG_SIZE, IMG_SIZE], true).div(255)
      )
    );
    return model.predict(batch) as tf.Tensor;
  });
  const data = (await out.data()) as Float32Array;
  out.dispose();
  return srcs.map((_, i) => data.slice(i * EMBED_DIM, (i + 1) * EMBED_DIM));
}

/** 견본처럼 주소로 받는 사진을 몇 장씩 묶어 내려받고(동시에) 임베딩한다 — 묶음마다 onBatch 로 돌려준다 */
export const EMBED_BATCH = 10;
export async function embedUrls(
  urls: readonly string[],
  onBatch: (items: { url: string; emb: Float32Array }[]) => void | Promise<void>
): Promise<void> {
  for (let i = 0; i < urls.length; i += EMBED_BATCH) {
    const part = urls.slice(i, i + EMBED_BATCH);
    const imgs = await Promise.all(part.map((u) => loadImageEl(u)));
    const embs = await embedImages(imgs);
    await onBatch(part.map((url, k) => ({ url, emb: embs[k] })));
  }
}

// ━━━ 분류 헤드 생성 ━━━
//   learningRate — STEP 2 ④ 학습 설정 코드 셀(F3)에서 파싱·클램프한 값을 그대로 받는다.
//   기본값 0.001은 기존 고정값과 동일 — 코드 셀을 쓰지 않는 호출(⑥ 비교 실험 등)은
//   그대로 이 기본값으로 학습해 실험 조건이 흔들리지 않는다.
export function createHead(
  numClasses: number = CLASS_NAMES.length,
  learningRate: number = 0.001
): tf.Sequential {
  const head = tf.sequential({
    layers: [
      tf.layers.dense({ inputShape: [EMBED_DIM], units: 64, activation: "relu" }),
      tf.layers.dropout({ rate: 0.25 }), // 샘플이 적으므로 과적합 방지
      tf.layers.dense({ units: numClasses, activation: "softmax" }),
    ],
  });
  head.compile({
    optimizer: tf.train.adam(learningRate),
    loss: "categoricalCrossentropy",
    metrics: ["accuracy"],
  });
  learningRates.set(head, learningRate);
  return head;
}
const learningRates = new WeakMap<tf.LayersModel, number>(); // trainHead 가 Python 학습에 같은 학습률을 넘긴다

// ━━━ 헤드 학습 — epoch 마다 loss/accuracy 콜백 (UI 그래프·로그용) ━━━

/** model.fit() 이 epoch 마다 실제로 계산한 값 — UI 는 이 숫자를 그대로 그린다 */
export interface EpochStats {
  loss: number;
  acc: number; // 0~1
  valLoss?: number; // validation 데이터를 준 경우에만
  valAcc?: number; // 0~1
}

/** epoch 하나가 화면에서 차지하는 최소 시간(ms) — 임베딩 위 dense 헤드는 실제
 *  계산이 수십 ms 만에 끝나 곡선이 한 번에 튀어 오른다. 계산을 마친 뒤 남는
 *  시간만큼 기다려 곡선·로그가 눈으로 따라갈 리듬으로 그려지게 한다.
 *  그리는 속도만 늦출 뿐, 값은 전부 학습이 실제로 계산한 그대로다.
 *  (STEP 4 판정·견본 임베딩 단계와는 무관 — trainHead 에서만 적용) */
const MIN_EPOCH_MS = 500;

/**
 * Python(train.py)이 epoch 하나씩 학습하고, 끝나면 가중치를 이 tfjs 헤드에 옮긴다.
 * validation 을 주면 검증 샘플은 가중치 학습에 전혀 쓰이지 않고, epoch 마다 점수만 매긴다.
 * (STEP 2 는 ③에서 나눈 검증 묶음을 넘겨 val 곡선을 그린다. 시험 묶음은 ⑤ 채점에만 쓴다)
 *
 * minEpochMs — epoch 하나의 최소 표시 시간(ms). 본 학습은 기본값(500ms)으로
 * 곡선을 눈으로 따라갈 리듬을 만들고, STEP 2 의 비교 실험(데이터 양·라벨 오염)은
 * 더 짧은 값(예: 150ms)으로 빠르게 돌린다. 어느 쪽이든 값은 실측치 그대로다.
 */
export async function trainHead(
  head: tf.Sequential,
  embeddings: Float32Array[],
  labels: number[],
  epochs: number,
  onEpoch: (epoch: number, stats: EpochStats) => void,
  validation?: { embeddings: Float32Array[]; labels: number[] },
  minEpochMs: number = MIN_EPOCH_MS
): Promise<EpochStats> {
  const numClasses = head.outputs[0].shape[1]!;
  let key: string;
  try {
    key = await startPyModel(embeddings, labels, numClasses, learningRates.get(head) ?? 0.001, validation);
  } catch (err) {
    // ponytail: Python 을 못 띄우면(옛 브라우저·메모리 부족) 같은 구조를 tfjs model.fit() 으로 학습한다. 수업이 멈추지 않는 쪽을 골랐다
    console.warn("[trainer] Python 학습을 시작하지 못해 tfjs 로 학습합니다", err);
    return trainHeadTf(head, embeddings, labels, epochs, onEpoch, validation, minEpochMs);
  }
  try {
    let last: EpochStats = { loss: 0, acc: 0 };
    for (let epoch = 1; epoch <= epochs; epoch++) {
      const epochStart = performance.now();
      const [loss, acc, valLoss, valAcc] = await pyEpoch(key);
      last = { loss, acc, valLoss, valAcc };
      onEpoch(epoch, last);
      await nextFrame();
      // 실제 계산이 minEpochMs 보다 빨리 끝났으면 남는 시간만큼 기다린다(값은 Python 이 계산한 그대로)
      const remain = minEpochMs - (performance.now() - epochStart);
      if (remain > 0) await new Promise((r) => setTimeout(r, remain));
    }
    const w = await pyWeights(key);
    const hidden = head.layers[0].getWeights()[1].shape[0];
    let off = 0;
    const take = (n: number) => w.subarray(off, (off += n)); // train.py params 순서: W1·b1·W2·b2
    const ts = [
      tf.tensor2d(take(EMBED_DIM * hidden), [EMBED_DIM, hidden]),
      tf.tensor1d(take(hidden)),
      tf.tensor2d(take(hidden * numClasses), [hidden, numClasses]),
      tf.tensor1d(take(numClasses)),
    ];
    head.layers[0].setWeights(ts.slice(0, 2)); // layers[1] 은 dropout(가중치 없음)
    head.layers[2].setWeights(ts.slice(2));
    tf.dispose(ts);
    scopes.set(head, buildScope(embeddings, labels, numClasses));
    return last;
  } finally {
    void freePyModel(key);
  }
}

/** STEP 2 가 열릴 때 Python 학습 환경을 미리 준비한다(실패해도 조용히 — trainHead 가 tfjs 로 학습한다) */
export function warmTrainer(): void {
  bootPython().catch((err) => console.warn("[trainer] Python 준비 실패, tfjs 로 학습합니다", err));
}

async function trainHeadTf(
  head: tf.Sequential,
  embeddings: Float32Array[],
  labels: number[],
  epochs: number,
  onEpoch: (epoch: number, stats: EpochStats) => void,
  validation?: { embeddings: Float32Array[]; labels: number[] },
  minEpochMs: number = MIN_EPOCH_MS
): Promise<EpochStats> {
  const toXs = (embs: Float32Array[]) => {
    const flat = new Float32Array(embs.length * EMBED_DIM);
    embs.forEach((e, i) => flat.set(e, i * EMBED_DIM));
    return tf.tensor2d(flat, [embs.length, EMBED_DIM]);
  };
  const toYs = (lab: number[]) => {
    const t = tf.tensor1d(lab, "int32");
    const ys = tf.oneHot(t, head.outputs[0].shape[1]!);
    t.dispose();
    return ys;
  };
  const xs = toXs(embeddings);
  const ys = toYs(labels);
  const hasVal = !!validation && validation.embeddings.length > 0;
  const valXs = hasVal ? toXs(validation!.embeddings) : null;
  const valYs = hasVal ? toYs(validation!.labels) : null;
  try {
    let last: EpochStats = { loss: 0, acc: 0 };
    let epochStart = performance.now();
    await head.fit(xs, ys, {
      epochs,
      batchSize: 16,
      shuffle: true,
      ...(valXs && valYs
        ? { validationData: [valXs, valYs] as [tf.Tensor, tf.Tensor] }
        : {}),
      callbacks: {
        onEpochEnd: async (epoch, logs) => {
          last = {
            loss: logs?.loss ?? 0,
            acc: logs?.acc ?? logs?.accuracy ?? 0,
            valLoss: logs?.val_loss,
            valAcc: logs?.val_acc ?? logs?.val_accuracy,
          };
          onEpoch(epoch + 1, last);
          // UI(그래프·로그)가 epoch 마다 실시간으로 갱신되도록.
          // 배경 탭에서는 rAF 가 멈추므로 nextFrame() 이 매크로태스크로 갈아탄다(아래 정의).
          await nextFrame();
          // 실제 계산이 MIN_EPOCH_MS 보다 빨리 끝났으면 남는 시간만큼 기다린다
          // (느린 PC 에서 계산이 이미 그보다 오래 걸렸으면 추가 대기 없음)
          const remain = minEpochMs - (performance.now() - epochStart);
          if (remain > 0) await new Promise((r) => setTimeout(r, remain));
          epochStart = performance.now();
        },
      },
    });
    scopes.set(head, buildScope(embeddings, labels, head.outputs[0].shape[1]!));
    return last;
  } finally {
    xs.dispose();
    ys.dispose();
    valXs?.dispose();
    valYs?.dispose();
  }
}

/** 학습이 끝난 헤드를 완전히 해제 — 모델 가중치뿐 아니라 model.fit()이 만든
 *  옵티마이저 슬롯 변수(adam 모멘트 등)까지 함께 dispose 한다.
 *  (LayersModel.dispose()는 옵티마이저 변수를 해제하지 않아, "다시 학습"을
 *   반복할 때마다 텐서가 ~10개씩 새는 원인이었다) */
export function disposeHead(head: tf.LayersModel): void {
  try {
    head.optimizer?.dispose();
  } catch {
    /* compile 전이거나 이미 해제된 경우 — 가중치 해제는 계속 진행 */
  }
  head.dispose();
}

/** 무거운 연산(임베딩 추출 등) 사이에 브라우저가 한 프레임 그릴 틈을 준다.
 *  CPU 백엔드 폴백 PC에서는 임베딩 1장이 수백 ms 메인스레드를 점유하므로,
 *  장 사이마다 이걸 기다려야 진행 표시·썸네일이 실제로 화면에 그려진다.
 *
 *  ⚠️ tf.nextFrame() 은 requestAnimationFrame 이라 **탭이 배경으로 가면 멈춘다.**
 *  학생이 견본 32장을 불러 두고 다른 탭(판서·활동지 PDF)으로 옮기면 로딩이 사실상
 *  정지한다 — 실측 1장 36.4초·286초(앞에 있을 때는 0.65~1.0초). 그 자리에서는
 *  rAF 를 기다리지 말고 매크로태스크로 양보한다. 그리면 안 되는 상태이므로
 *  UI 갱신 목적은 어차피 사라지고, 계산은 계속 진행된다. */
export function nextFrame(): Promise<void> {
  if (typeof document !== "undefined" && document.hidden) {
    return new Promise((r) => setTimeout(r, 0));
  }
  return tf.nextFrame();
}

// ━━━ 판정 ━━━
//   skipScope — 학습 범위 검사를 건너뛴다. 견본에서 뗀 시험 사진처럼 학습 사진과 같은 데이터에서 온 것이 확실한
//   사진만 넘긴다(2026-10-18: 견본만 학습하면 그 시험 사진의 14.2%가 범위 밖으로 걸렸다). 실험 ③(학습 묶음 사진)과
//   STEP 4 체험 모드(견본 사진)도 넘긴다. 웹캠·업로드 사진, STEP 4 실물, 공통 시험은 넘기지 않는다(엉뚱한 장면을 거르는 검사라서).
export async function predictEmbedding(
  head: tf.LayersModel,
  emb: Float32Array,
  classNames: readonly string[] = CLASS_NAMES,
  opts: { skipScope?: boolean; threshold?: number } = {}
): Promise<Prediction> {
  // 기준은 0.1% 단위: 신뢰도(소수 1자리 %)와 정수 천분율로 비교해 부동소수 오차가 없게 한다(STEP 2 ⑦ 과 같은 규칙)
  const thr10 = Math.round((opts.threshold ?? thresholds.get(head) ?? HOLD_THRESHOLD) * 10);
  const out = tf.tidy(
    () => head.predict(tf.tensor2d(emb, [1, EMBED_DIM])) as tf.Tensor
  );
  const probs = Array.from(await out.data());
  out.dispose();
  let classIdx = 0;
  probs.forEach((p, i) => {
    if (p > probs[classIdx]) classIdx = i;
  });
  // 99.9% 가 상한 — 반올림해 「100%」로 보이면 틀릴 수 없는 판정처럼 읽힌다
  const confidence = Math.min(99.9, Math.round(probs[classIdx] * 1000) / 10);
  const scope = scopes.get(head);
  const similarity = scope ? scopeSimilarity(scope, emb) : undefined;
  // 범위를 모르는 헤드, 유사도가 NaN 인 경우도 판정하지 않는다(비교가 거짓이면 범위 밖)
  const outOfScope = opts.skipScope ? false : scope ? !(similarity! >= scope.threshold) : true;
  // 3단계(덜~반쯤~다 익음) 모델: 확신도는 낮아도 이웃 두 단계에 확률이 몰렸으면 구간으로 답한다.
  // 두 구간의 합이 모두 0.9 이상이면 반쯤 확률이 0.8 이상이라 확신도 미달이 아니므로 둘 중 하나만 걸린다.
  // ponytail: 클래스 3개면 순서형(익음)이라고 본다. 다른 3클래스 모델이 생기면 task 로 가를 것.
  let range: [number, number] | undefined;
  if (probs.length === 3 && !outOfScope && Math.round(confidence * 10) < thr10) {
    if (probs[0] + probs[1] >= RANGE_MASS) range = [0, 1];
    else if (probs[1] + probs[2] >= RANGE_MASS) range = [1, 2];
  }
  return {
    classIdx,
    className: classNames[classIdx] ?? `클래스 ${classIdx}`,
    confidence,
    probs,
    hold: !(Math.round(confidence * 10) >= thr10) || outOfScope, // NaN 이면 보류(실패 시 닫힘)
    range,
    outOfScope,
    similarity: similarity == null ? undefined : Math.round(similarity * 1000) / 1000,
  };
}

export async function predictImage(
  head: tf.LayersModel,
  src: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap,
  classNames: readonly string[] = CLASS_NAMES,
  opts: { skipScope?: boolean; threshold?: number } = {}
): Promise<Prediction> {
  return predictEmbedding(head, await embedImage(src), classNames, opts);
}

// ━━━ 방 번호·모드별 모델 저장/불러오기 (IndexedDB) ━━━
//   잎 질병·딸기 익음 모델을 모드마다 따로 둔다 — 모드를 바꿔도 다른 모드의 모델이 지워지지 않는다.

/** STEP 2 학습 모드 — 모델 저장 자리를 가른다 */
export type VisionMode = TaskKey;

// 메모리 폴백 — IndexedDB가 막힌 PC(키오스크·시크릿 모드 등)에서도 "같은 탭" 안에서는
// 학습 → 카메라 판정이 끊기지 않도록, 모드별 마지막 학습 head를 모듈에 보관한다.
// (dynamic import 모듈은 탭 안에서 1회만 로드되므로 페이지 이동에도 유지된다)
const headsInMemory = new Map<string, { head: tf.LayersModel; meta: ModelMeta }>();
const memKey = (room: string, mode: VisionMode) => `${mode}:${room}`;

// 옛 단일 슬롯(방마다 모델 하나)에 저장된 모델 — 그 메타의 모드 자리로 한 번 옮긴다(방마다 탭에서 한 번).
//   모드 자리에 이미 모델이 있으면 옛것은 버린다. IndexedDB 에 모델이 없어도(저장이 막혔던 PC) 메타는 옮겨
//   예전과 같이 「메타는 있는데 모델을 못 불러옴」으로 보이게 한다.
const legacyMode = (raw: string): VisionMode => {
  try {
    return JSON.parse(raw)?.task === "ripeness" ? "ripeness" : "leaf";
  } catch {
    return "leaf";
  }
};
const migrations = new Map<string, Promise<void>>();
function migrateLegacy(room: string): Promise<void> {
  let p = migrations.get(room);
  if (!p) {
    p = (async () => {
      const raw = safeGet(metaKey(room));
      if (!raw) return;
      const mode = legacyMode(raw);
      if (!safeGet(taskMetaKey(room, mode))) {
        try {
          await tf.io.moveModel(legacyHeadUrl(room), headUrl(room, mode));
        } catch {
          /* 옛 모델이 IndexedDB 에 없음 — 메타만 옮긴다 */
        }
        safeSet(taskMetaKey(room, mode), raw);
      } else {
        await tf.io.removeModel(legacyHeadUrl(room)).catch(() => undefined);
      }
      safeRemove(metaKey(room));
    })();
    migrations.set(room, p);
  }
  return p;
}

export async function saveHead(
  room: string,
  head: tf.LayersModel,
  meta: ModelMeta,
  mode: VisionMode
): Promise<void> {
  await migrateLegacy(room); // 옛 슬롯이 같은 모드면 새 모델을 덮어쓰지 않게 먼저 옮긴다
  // IndexedDB 성공 여부와 무관하게 메모리·메타부터 남긴다 (같은 탭 폴백 + 화면 안내용)
  const scope = scopes.get(head);
  meta = { ...meta, task: mode, ...(scope && !meta.scope ? { scope } : {}) };
  if (meta.holdThreshold != null) thresholds.set(head, meta.holdThreshold);
  else thresholds.delete(head);
  headsInMemory.set(memKey(room, mode), { head, meta });
  safeSet(taskMetaKey(room, mode), JSON.stringify(meta));
  await head.save(headUrl(room, mode)); // 실패 시 throw — 호출부가 조용히 넘겨도 폴백은 이미 확보됨
}

export function getMeta(room: string, mode: VisionMode): ModelMeta | null {
  try {
    // 아직 옮기지 않은 옛 단일 슬롯도 같은 모드면 읽는다(옮기기는 loadHead 가 한다)
    const old = safeGet(metaKey(room));
    const raw = safeGet(taskMetaKey(room, mode)) ?? (old && legacyMode(old) === mode ? old : null);
    const meta = raw ? (JSON.parse(raw) as ModelMeta) : null;
    // 학습 범위가 없는 예전 모델은 모르는 장면도 판정해 버리므로 없는 것으로 보고 다시 학습하게 한다
    return meta?.scope ? meta : null;
  } catch {
    return null;
  }
}

export async function loadHead(
  room: string,
  mode: VisionMode
): Promise<{ head: tf.LayersModel; meta: ModelMeta } | null> {
  await migrateLegacy(room);
  const meta = getMeta(room, mode);
  if (meta) {
    try {
      const head = await tf.loadLayersModel(headUrl(room, mode));
      if (meta.scope) scopes.set(head, meta.scope);
      if (meta.holdThreshold != null) thresholds.set(head, meta.holdThreshold);
      return { head, meta };
    } catch {
      /* IndexedDB 가 지워졌거나 접근 불가 — 아래 메모리 폴백으로 */
    }
  }
  // 같은 탭에서 학습을 마친 경우 — IndexedDB 없이도 메모리의 head를 그대로 쓴다
  const mem = headsInMemory.get(memKey(room, mode));
  if (mem) {
    try {
      mem.head.getWeights(); // 재학습 등으로 dispose 됐으면 여기서 throw
      return { head: mem.head, meta: mem.meta };
    } catch {
      headsInMemory.delete(memKey(room, mode));
    }
  }
  return null;
}

export async function deleteHead(room: string, mode: VisionMode): Promise<void> {
  await migrateLegacy(room); // 옛 슬롯이 남아 있으면 지운 모델이 getMeta 로 되살아난다
  try {
    await tf.io.removeModel(headUrl(room, mode));
  } catch {
    /* 저장된 모델이 없으면 무시 */
  }
  headsInMemory.delete(memKey(room, mode));
  safeRemove(taskMetaKey(room, mode));
}

// ━━━ 유틸: URL → HTMLImageElement ━━━
// 교실 와이파이가 "끊김"이 아니라 "응답만 하염없이 안 오는" 상태(높은 지연·
// 패킷 손실)가 되면 <img> 의 onload/onerror 어느 쪽도 영원히 안 불릴 수 있다.
// 이 시간을 넘기면 스스로 실패로 처리해 호출부의 catch/finally 가 로딩중
// 플래그(loadingCls/uploadingCls/judging 등)를 반드시 원위치시킬 수 있게 한다.
const IMAGE_LOAD_TIMEOUT_MS = 20_000;

export function loadImageEl(
  url: string,
  timeoutMs: number = IMAGE_LOAD_TIMEOUT_MS
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      img.onload = null;
      img.onerror = null;
      img.src = ""; // 진행 중인 요청 취소 시도
      reject(new Error(`이미지 로드 시간초과(${timeoutMs}ms): ${url}`));
    }, timeoutMs);
    img.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`이미지 로드 실패: ${url}`));
    };
    img.src = url;
  });
}

/** 비디오/이미지의 중앙 정사각형을 224×224 캔버스로 잘라낸다 (웹캠 캡처·판정용) */
export function snapshotToCanvas(
  src: HTMLVideoElement | HTMLImageElement,
  size: number = IMG_SIZE
): HTMLCanvasElement {
  const w = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
  const h = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
  const side = Math.min(w, h) || size;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  return canvas;
}
