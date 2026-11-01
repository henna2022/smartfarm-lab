"use client";

// STEP 2 실험 ③ 히트맵 — 교육용 특징 반응 지도와 가림 실험. lib/trainer.ts 의 특징 추출기·헤드를 재사용한다.
//
//   ▸ 1순위(특징 반응 지도, local-score): 풀링 직전 7×7×1280 특징맵의 칸(49개)을 하나씩
//     학생 헤드(비선형 Dense/ReLU/softmax)에 따로 넣은 대상 클래스 확률을 그린다. 빠르다(forward 2회).
//     표준 CAM/Grad-CAM이 아니다. head(mean(F)) 와 mean(head(F)) 는 일반적으로 같지 않으므로
//     원래 판정의 기여도, 물체·병든 위치, 인과적 판단 근거로 해석하지 않는다.
//     (특징맵을 공간 평균하면 embedImage() 임베딩과 최대 절대오차 6×10⁻⁸로 같다 — 같은 그래프의 AvgPool.)
//   ▸ 2순위(가림 실험, occlusion): 위 노드가 없거나 execute 가 실패하면 폴백한다 — 격자 칸을 회색으로
//     가리며 다시 판정해 점수가 얼마나 떨어지는지로 지도를 만든다. 느리므로 CPU 백엔드에서는 5×5.
//   ▸ 두 방식 모두 사진 안에서 0~1 min-max 정규화한다 — 다른 사진과 색의 절댓값을 견줄 수 없다.
//   ▸ tfjs 는 이 모듈을 dynamic import 하는 페이지에서만 로드된다(trainer.ts 와 같은 패턴).

import * as tf from "@tensorflow/tfjs";
import { IMG_SIZE, EMBED_DIM, embedImage, predictEmbedding } from "@/lib/trainer";

/** 풀링 직전 마지막 conv 출력 노드 — public/models/mobilenet_v2_050_224/model.json 의
 *  노드 목록에서 확인: module_apply_default/MobilenetV2/Logits/AvgPool 바로 앞. */
const FEATURE_MAP_NODE = "module_apply_default/MobilenetV2/Conv_1/Relu6";

export interface ExplainResult {
  /** grid[row][col] — 사진 안에서 0~1로 정규화된 상대 반응(인과적 중요도가 아님) */
  grid: number[][];
  method: "local-score" | "occlusion";
}

/** 0~1 min-max 정규화. 값이 전부 같으면(분산 없음) 가운데(0.5)로 채운다 — 색이
 *  한쪽으로 쏠려 "전부 빨강/전부 초록"으로 보이는 오해를 막는다. */
function normalize(values: number[][]): number[][] {
  let min = Infinity;
  let max = -Infinity;
  for (const row of values) {
    for (const v of row) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  const span = max - min;
  if (!(span > 1e-9)) return values.map((row) => row.map(() => 0.5));
  return values.map((row) => row.map((v) => (v - min) / span));
}

/** 특징 반응 지도 — 특징맵을 칸 위치별로 학생 헤드에 따로 넣은 대상 클래스 확률. 표준 CAM이 아님.
 *  노드가 없거나 execute 가 실패하면 null(호출부가 가림 실험으로 폴백). */
async function tryLocalScoreMap(
  extractor: tf.GraphModel,
  head: tf.LayersModel,
  src: HTMLImageElement | HTMLCanvasElement,
  classIdx: number
): Promise<number[][] | null> {
  let cell: tf.Tensor | null = null;
  try {
    cell = tf.tidy(() => {
      const px = tf.browser.fromPixels(src).toFloat();
      const input = tf.image
        .resizeBilinear(px as tf.Tensor3D, [IMG_SIZE, IMG_SIZE], true)
        .div(255)
        .expandDims(0);
      const featMap = extractor.execute(input, FEATURE_MAP_NODE) as tf.Tensor;
      // 제네릭 Tensor(랭크 미확정)의 shape 타입은 랭크별 튜플의 합집합이라 인덱싱이
      // number|undefined 로 좁혀진다 — 랭크를 이미 확인했으니 number[] 로 캐스트해 쓴다.
      const shape = featMap.shape as number[];
      if (featMap.rank !== 4 || shape[3] !== EMBED_DIM) {
        throw new Error(`예상 밖 특징맵 모양: ${shape.join("x")}`);
      }
      const gh = shape[1];
      const gw = shape[2];
      const flat = featMap.reshape([gh * gw, EMBED_DIM]);
      const probs = head.predict(flat) as tf.Tensor; // [gh*gw, numClasses]
      return probs.slice([0, classIdx], [gh * gw, 1]).reshape([gh, gw]);
    });
    return (await cell.array()) as number[][];
  } catch {
    return null;
  } finally {
    cell?.dispose();
  }
}

/** 가림 실험(occlusion) — 격자 칸을 회색으로 가리고 다시 판정해, 기준 확률(baseProb)
 *  대비 얼마나 떨어지는지로 지도를 만든다. 칸마다 embedImage 를 다시 뽑아야 해 특징 반응 지도보다
 *  느리다 — CPU 백엔드에서는 격자를 5×5로 줄인다. */
async function occlusionMap(
  head: tf.LayersModel,
  src: HTMLImageElement | HTMLCanvasElement,
  classIdx: number,
  baseProb: number,
  onProgress?: (done: number, total: number) => void
): Promise<number[][]> {
  const gridSize = tf.getBackend() === "cpu" ? 5 : 7;
  const base = document.createElement("canvas");
  base.width = IMG_SIZE;
  base.height = IMG_SIZE;
  const baseCtx = base.getContext("2d");
  if (!baseCtx) throw new Error("2D 캔버스를 만들 수 없어요");
  baseCtx.drawImage(src, 0, 0, IMG_SIZE, IMG_SIZE);
  const cell = IMG_SIZE / gridSize;
  const total = gridSize * gridSize;
  let done = 0;

  const drops: number[][] = [];
  for (let r = 0; r < gridSize; r++) {
    const row: number[] = [];
    for (let c = 0; c < gridSize; c++) {
      const patched = document.createElement("canvas");
      patched.width = IMG_SIZE;
      patched.height = IMG_SIZE;
      const pctx = patched.getContext("2d");
      if (!pctx) throw new Error("2D 캔버스를 만들 수 없어요");
      pctx.drawImage(base, 0, 0);
      pctx.fillStyle = "#808080";
      pctx.fillRect(c * cell, r * cell, cell, cell);
      const emb = await embedImage(patched);
      const pred = await predictEmbedding(head, emb);
      row.push(Math.max(0, baseProb - pred.probs[classIdx]));
      done++;
      onProgress?.(done, total); // CPU 폴백에서 칸마다 forward 1회 — 느리므로 진행률을 알린다
      await tf.nextFrame(); // 칸 사이 한 프레임 양보 — trainer.ts 의 nextFrame 과 같은 이유
    }
    drops.push(row);
  }
  return drops;
}

/**
 * 대상 클래스(classIdx — 보통 모델이 실제로 낸 판정 클래스)에 대해 사진 위 히트맵을
 * 만든다. 특징 반응 지도를 만들 수 없으면 가림 실험으로 폴백한다. 어느 쪽이든 grid 는
 * 0~1 로 정규화돼 있다 — 호출부는 색만 입히면 된다.
 */
export async function explainImage(
  extractor: tf.GraphModel,
  head: tf.LayersModel,
  src: HTMLImageElement | HTMLCanvasElement,
  classIdx: number,
  onProgress?: (done: number, total: number) => void
): Promise<ExplainResult> {
  const local = await tryLocalScoreMap(extractor, head, src, classIdx);
  if (local) return { grid: normalize(local), method: "local-score" };

  const emb = await embedImage(src);
  const basePred = await predictEmbedding(head, emb);
  const grid = await occlusionMap(head, src, classIdx, basePred.probs[classIdx], onProgress);
  return { grid: normalize(grid), method: "occlusion" };
}
