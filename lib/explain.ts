"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STEP 2 실험 ③ 「AI는 어디를 봤을까」 — 판정에 사진의 어느 자리가 크게 쓰였는지
// 보여주는 히트맵. lib/trainer.ts 의 특징 추출기·헤드를 그대로 재사용한다.
//
//   ▸ 1순위(CAM): 풀링(Logits/AvgPool) 직전의 7×7×1280 특징맵 노드를
//     model.execute()로 뽑아, 칸(49개) 전부를 한 번에 학생 헤드(head.predict)에
//     통과시켜 대상 클래스 확률 7×7 지도를 만든다. 사진 한 장에 forward 2회
//     (특징맵 1회 + 헤드 배치 1회)뿐이라 빠르다.
//       확인됨 — 이 특징맵을 공간축으로 평균 풀링하면 trainer.ts 의 embedImage()가
//       내놓는 임베딩과 근사 일치한다(같은 그래프의 AvgPool 이 하는 일과 같으므로).
//       실측: 같은 입력에서 두 값의 최대 절대오차 6×10⁻⁸(float32 반올림 수준).
//   ▸ 2순위(가림 실험, occlusion): 위 노드가 없거나 execute 가 실패하면(다른 모델로
//     교체된 경우 등) 폴백한다 — 격자 칸을 회색으로 가리며 다시 판정해, 그 자리를
//     가렸을 때 점수가 얼마나 떨어지는지로 지도를 만든다. 칸마다 forward 가 한 번씩
//     더 필요해 느리므로, CPU 백엔드(WebGL 이 안 되는 PC의 폴백)에서는 격자를
//     5×5로 줄여 부담을 낮춘다.
//   ▸ 두 방식 모두 반환 전에 0~1로 min-max 정규화한다 — 방식마다 값의 범위(확률 vs
//     점수 하락폭)가 달라도 화면은 같은 색 스케일로 칠하면 된다.
//   ▸ tfjs 는 이 모듈을 dynamic import 하는 페이지에서만 로드된다(trainer.ts 와 같은 패턴).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import * as tf from "@tensorflow/tfjs";
import { IMG_SIZE, EMBED_DIM, embedImage, predictEmbedding } from "@/lib/trainer";

/** 풀링 직전 마지막 conv 출력 노드 — public/models/mobilenet_v2_050_224/model.json 의
 *  노드 목록에서 확인: module_apply_default/MobilenetV2/Logits/AvgPool 바로 앞. */
const FEATURE_MAP_NODE = "module_apply_default/MobilenetV2/Conv_1/Relu6";

export interface ExplainResult {
  /** grid[row][col] — 0~1로 정규화된 중요도(1에 가까울수록 이 판정에 크게 쓰인 자리) */
  grid: number[][];
  method: "cam" | "occlusion";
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

/** CAM — 특징맵을 칸 위치별로 학생 헤드에 통과시켜 대상 클래스 확률 지도를 만든다.
 *  노드가 없거나 execute 가 실패하면 null(호출부가 가림 실험으로 폴백). */
async function tryCam(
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
 *  대비 얼마나 떨어지는지로 지도를 만든다. 칸마다 embedImage 를 다시 뽑아야 해 CAM보다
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
 * 만든다. CAM 이 되면 그 결과를, 안 되면 가림 실험으로 폴백한다. 어느 쪽이든 grid 는
 * 0~1 로 정규화돼 있다 — 호출부는 색만 입히면 된다.
 */
export async function explainImage(
  extractor: tf.GraphModel,
  head: tf.LayersModel,
  src: HTMLImageElement | HTMLCanvasElement,
  classIdx: number,
  onProgress?: (done: number, total: number) => void
): Promise<ExplainResult> {
  const cam = await tryCam(extractor, head, src, classIdx);
  if (cam) return { grid: normalize(cam), method: "cam" };

  const emb = await embedImage(src);
  const basePred = await predictEmbedding(head, emb);
  const grid = await occlusionMap(head, src, classIdx, basePred.probs[classIdx], onProgress);
  return { grid: normalize(grid), method: "occlusion" };
}
