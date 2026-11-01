import { test, expect } from "@playwright/test";
import Module from "node:module";
import { join } from "node:path";
import * as tf from "@tensorflow/tfjs";
import { binaryF1 } from "../lib/classificationMetrics";

// ━━━ AI 이론 회귀 (Node 함수 시험 — 서버·운영 DB 에 아무것도 보내지 않는다) ━━━
//   lib/trainer 가 쓰는 @/ 별칭을 Node 에서도 풀어 준다. Node 에는 Worker 가 없어 trainHead 는 tfjs 학습(폴백)으로 돈다.
type Resolve = (this: unknown, request: string, ...rest: unknown[]) => string;
const resolver = Module as unknown as { _resolveFilename: Resolve };
const originalResolve = resolver._resolveFilename;
resolver._resolveFilename = function (request, ...rest) {
  return originalResolve.call(this, request.startsWith("@/") ? join(process.cwd(), request.slice(2)) : request, ...rest);
};

test("AI 이론: 모두 틀림·양성 예측 없음·실제 양성 없음의 F1은 0", () => {
  expect(binaryF1(0, 4, 4)).toBe(0);
  expect(binaryF1(0, 0, 4)).toBe(0);
  expect(binaryF1(0, 4, 0)).toBe(0);
});

test("AI 이론: F1은 완전 정답과 조화평균을 계산하고 분모 0을 구분한다", () => {
  expect(binaryF1(5, 0, 0)).toBe(1);
  expect(binaryF1(2, 1, 3)).toBeCloseTo(0.5);
  expect(binaryF1(0, 0, 0)).toBeNull();
});

test("AI 이론: 학습 함수에서 검증 정답을 바꿔도 가중치는 같다", async () => {
  const { trainHead, disposeHead, EMBED_DIM } = await import("../lib/trainer");
  await tf.setBackend("cpu");
  const makeHead = () => {
    const head = tf.sequential({ layers: [tf.layers.dense({ inputShape: [EMBED_DIM], units: 2,
      activation: "softmax", kernelInitializer: "zeros", biasInitializer: "zeros" })] });
    head.compile({ optimizer: tf.train.sgd(0.1), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
    return head;
  };
  const a = makeHead(), b = makeHead();
  const sample = new Float32Array(EMBED_DIM); sample[0] = 1;
  try {
    const first = await trainHead(a, [sample], [0], 2, () => {}, { embeddings: [sample], labels: [0] }, 0);
    const second = await trainHead(b, [sample], [0], 2, () => {}, { embeddings: [sample], labels: [1] }, 0);
    expect(first.valAcc).toBe(1); expect(second.valAcc).toBe(0);
    expect(a.getWeights().map(w => Array.from(w.dataSync()))).toEqual(b.getWeights().map(w => Array.from(w.dataSync())));
  } finally { disposeHead(a); disposeHead(b); }
});

test("AI 이론: 비선형 헤드의 위치별 점수 평균은 원래 판정과 다르다(히트맵은 표준 CAM이 아니다)", async () => {
  const { createHead, disposeHead, EMBED_DIM } = await import("../lib/trainer");
  await tf.setBackend("cpu");
  const head = createHead(2);
  try {
    tf.tidy(() => {
      const firstWeights = new Float32Array(EMBED_DIM * 64); firstWeights[0] = 1;
      const firstBias = new Float32Array(64); firstBias[0] = -1;
      const finalWeights = new Float32Array(64 * 2); finalWeights[1] = 1;
      head.setWeights([tf.tensor2d(firstWeights, [EMBED_DIM, 64]), tf.tensor1d(firstBias),
        tf.tensor2d(finalWeights, [64, 2]), tf.zeros([2])]);
      const features = new Float32Array(2 * EMBED_DIM); features[EMBED_DIM] = 2;
      const local = tf.tensor2d(features, [2, EMBED_DIM]);
      const pooledScore = (head.predict(local.mean(0, true)) as tf.Tensor).dataSync()[1];
      const localScores = (head.predict(local) as tf.Tensor).dataSync();
      expect(pooledScore).toBeCloseTo(0.5);
      expect(Math.abs((localScores[1] + localScores[3]) / 2 - pooledScore)).toBeGreaterThan(0.1);
    });
  } finally { disposeHead(head); }
});
