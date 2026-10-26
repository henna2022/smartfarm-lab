"use client";

// ━━━ Python 학습 엔진 연결 (lib/trainer.ts trainHead 전용) ━━━
//   public/py/train-worker.mjs 를 하나 띄워 두고 재사용한다. Pyodide·NumPy 는 public/pyodide 에 셀프호스팅이라
//   실행 중 외부 네트워크로 나가지 않는다(과학관 방화벽 안전). 첫 준비(약 16MB 받기·초기화)만 몇 초 걸리므로
//   STEP 2 가 열릴 때 bootPython() 으로 미리 데운다.
import { TRAIN_PY } from "./trainPy";

type Reply = { id: number; ok: boolean; result?: unknown; error?: string };

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let booted: Promise<void> | null = null;
let failed = false; // 한 번 준비에 실패한 PC 는 다시 기다리지 않고 바로 tfjs 로 학습한다(실행마다 최대 90초 멈춤 방지)

function reset(error: Error) {
  worker?.terminate();
  worker = null;
  booted = null;
  for (const w of waiting.values()) w.reject(error);
  waiting.clear();
}

function call<T>(type: string, msg: Record<string, unknown> = {}, transfer: Transferable[] = []): Promise<T> {
  if (!worker) {
    worker = new Worker("/py/train-worker.mjs", { type: "module", name: "step2-python" });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const w = waiting.get(data.id);
      if (!w) return;
      waiting.delete(data.id);
      if (data.ok) w.resolve(data.result);
      else w.reject(new Error(data.error ?? "Python error"));
    };
    worker.onerror = (e) => {
      e.preventDefault();
      reset(new Error(e.message || "Python worker failed"));
    };
  }
  const id = ++seq;
  const w = worker;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ id, type, ...msg }, transfer);
  });
}

const BOOT_TIMEOUT_MS = 90_000; // 느린 교실 PC·첫 받기까지 넉넉히. 넘기면 trainHead 가 tfjs 로 학습한다

/** Python(Pyodide)+NumPy 를 준비하고 train.py 를 올린다. 여러 번 불러도 한 번만 준비한다 */
export function bootPython(): Promise<void> {
  if (failed) return Promise.reject(new Error("Python unavailable on this PC"));
  if (!booted) {
    const ready = call<void>("boot", { source: TRAIN_PY });
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Python boot timed out")), BOOT_TIMEOUT_MS));
    booted = Promise.race([ready, timeout]).catch((err) => {
      failed = true;
      reset(err instanceof Error ? err : new Error(String(err)));
      throw err;
    });
  }
  return booted;
}

const flat = (embs: Float32Array[]) => {
  const dim = embs[0]?.length ?? 0;
  const out = new Float32Array(embs.length * dim);
  embs.forEach((e, i) => out.set(e, i * dim));
  return out;
};

/** train.py 의 Model 하나를 만들어 학습 데이터를 넘긴다. 돌려준 열쇠로 epoch·weights·free 를 부른다 */
export async function startPyModel(
  embeddings: Float32Array[],
  labels: number[],
  numClasses: number,
  learningRate: number,
  validation?: { embeddings: Float32Array[]; labels: number[] }
): Promise<string> {
  await bootPython();
  const key = `m${++seq}`;
  const X = flat(embeddings);
  const valX = validation?.embeddings.length ? flat(validation.embeddings) : null;
  await call(
    "start",
    {
      key,
      X,
      y: Int32Array.from(labels),
      numClasses,
      learningRate,
      valX,
      valY: valX ? Int32Array.from(validation!.labels) : null,
    },
    valX ? [X.buffer, valX.buffer] : [X.buffer]
  );
  return key;
}

/** epoch 하나 학습 — [loss, acc] 또는 검증이 있으면 [loss, acc, valLoss, valAcc] */
export const pyEpoch = (key: string) => call<number[]>("epoch", { key });
/** 학습된 가중치 W1·b1·W2·b2 를 이 순서로 이어 붙인 float32 */
export const pyWeights = (key: string) => call<Float32Array>("weights", { key });
export const freePyModel = (key: string) => (worker ? call<void>("free", { key }).catch(() => {}) : Promise.resolve()); // Worker 가 이미 내려갔으면 다시 띄우지 않는다
