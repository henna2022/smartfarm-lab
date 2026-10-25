import type { PythonDataset, PhotoBatch } from "@/lib/personal/python-curriculum";
import type { Photo } from "./photos";

export function isComplete(photos: Photo[]) {
  return photos.length === 100 && photos.filter(p => p.label === 0).length === 50 && photos.filter(p => p.label === 1).length === 50;
}

export async function extractPhotos(photos: Photo[], signal: AbortSignal, progress: (loaded: number) => void): Promise<PhotoBatch> {
  const engine = await import("@/lib/trainer");
  signal.throwIfAborted();
  await engine.loadExtractor();
  signal.throwIfAborted();
  const batch: PhotoBatch = { X: [], y: [], files: [], sources: [] };
  for (const [index, photo] of photos.entries()) {
    signal.throwIfAborted();
    const image = await engine.loadImageEl(photo.preview);
    signal.throwIfAborted();
    const vector = Array.from(await engine.embedImage(image));
    signal.throwIfAborted();
    batch.X.push(vector); batch.y.push(photo.label); batch.files.push(photo.name);
    batch.sources!.push(photo.example ? { kind: "example", ...photo.example } : { kind: "upload" });
    progress(index + 1);
    await engine.nextFrame();
  }
  return batch;
}

export async function prepareDataset(train: Photo[], validation: Photo[], signal: AbortSignal, progress: (loaded: number) => void): Promise<PythonDataset> {
  if (!isComplete(train) || !isComplete(validation)) throw new Error("학습·검증에 각각 건강 50장, 병해 50장을 준비해 주세요.");
  const training = await extractPhotos(train, signal, progress);
  const checking = await extractPhotos(validation, signal, n => progress(100 + n));
  return { trainX: training.X, trainY: training.y, trainFiles: training.files, valX: checking.X, valY: checking.y, valFiles: checking.files, trainSources: training.sources, valSources: checking.sources };
}
