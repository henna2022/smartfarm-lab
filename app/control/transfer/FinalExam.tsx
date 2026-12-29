"use client";

import { useEffect, useRef, useState } from "react";
import { pick, type Lang } from "@/lib/lang";
import { TASK_DEFS, type TaskKey } from "@/lib/leafModelConstants";
import { FINAL_EXAM_COUNTS, FINAL_EXAM_VERSION, embeddingFingerprint, summarizeExam, type FinalExamResult } from "@/lib/finalExam";

type Loaded = NonNullable<Awaited<ReturnType<typeof import("@/lib/trainer")["loadHead"]>>>;
type Manifest = { version: string; tasks: Record<TaskKey, { file: string; label: string; sourceId: string }[]> };

export function FinalExam({ room, task, lang, onBusy, onResult }: {
  room: string; task: TaskKey; lang: Lang;
  onBusy: (busy: boolean) => void;
  onResult: (task: TaskKey, result: FinalExamResult) => void;
}) {
  const [model, setModel] = useState<Loaded | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<FinalExamResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stored, setStored] = useState(true);
  const generation = useRef(0);
  const expected = FINAL_EXAM_COUNTS[task];
  useEffect(() => {
    const run = ++generation.current;
    let release: (() => void) | undefined;
    import("@/lib/trainer").then(async t => {
      const loaded = await t.loadHead(room, task);
      if (loaded) release = () => t.releaseLoadedHead(loaded.head);
      return loaded;
    }).then(loaded => {
      if (generation.current !== run) { release?.(); return; }
      setModel(loaded); setReady(true);
      if (loaded?.meta.finalExam?.version === FINAL_EXAM_VERSION && loaded.meta.finalExam.total === expected) setResult(loaded.meta.finalExam);
    }).catch(() => { if (generation.current === run) setReady(true); });
    return () => {
      // 모델 로딩이나 시험이 뒤늦게 끝나도 결과를 반영하지 않는다.
      generation.current += 1;
      onBusy(false);
      release?.();
    };
  }, [room, task, expected, onBusy]);

  const runExam = async () => {
    if (!model || busy || !model.meta.trainingFingerprints?.length) return;
    const run = ++generation.current;
    const alive = () => generation.current === run;
    setBusy(true); onBusy(true); setProgress(0); setError(null);
    try {
      const t = await import("@/lib/trainer");
      const response = await fetch("/final-exam/manifest.json");
      if (!response.ok) throw new Error("photos");
      const manifest: Manifest = await response.json();
      const items = manifest.tasks?.[task];
      const classes = TASK_DEFS[task].classes;
      if (manifest.version !== FINAL_EXAM_VERSION || !items || items.length !== expected ||
          new Set(items.map(i => i.file)).size !== expected || new Set(items.map(i => i.sourceId)).size !== expected ||
          classes.some(c => items.filter(i => i.label === c.key).length !== expected / classes.length) ||
          items.some(i => !/^\/final-exam\/[a-z]+_\d+\.jpg$/.test(i.file))) throw new Error("photos");
      const training = new Set(model.meta.trainingFingerprints);
      const rows: { correct: boolean; hold: boolean }[] = [];
      for (const item of items) {
        const img = await t.loadImageEl(item.file);
        if (!alive()) return;
        const emb = await t.embedImage(img);
        if (!alive()) return;
        if (training.has(embeddingFingerprint(emb))) throw new Error("overlap");
        // Final photos receive the same scope/hold checks as a real camera photo.
        const pred = await t.predictEmbedding(model.head, emb, classes.map(c => c.name));
        if (!alive()) return;
        rows.push({ correct: classes[pred.classIdx].key === item.label, hold: pred.hold });
        setProgress(rows.length);
        await t.nextFrame();
      }
      const summary: FinalExamResult = { ...summarizeExam(rows), version: manifest.version,
        attempts: (result?.attempts ?? 0) + 1, at: new Date().toISOString() };
      if (!alive()) return;
      const persisted = t.saveFinalExam(room, task, model.meta.savedAt, summary);
      setStored(persisted); setResult(summary); onResult(task, summary);
    } catch (e) {
      if (!alive()) return;
      const reason = e instanceof Error ? e.message : "";
      setError(reason === "overlap"
        ? pick(lang, "최종 시험과 학습·검증에 같은 사진이 있어 점수를 저장하지 않았어요. 겹치는 사진을 빼고 다시 학습해 주세요.", "A final-exam photo overlaps training or validation. No score was saved. Remove it and retrain.")
        : reason === "model-changed"
        ? pick(lang, "다른 창에서 모델이 바뀌었어요. 새 모델로 다시 시험을 시작해 주세요.", "The model changed in another tab. Reload and test the new model.")
        : pick(lang, "시험 사진을 모두 확인하지 못해 점수를 저장하지 않았어요. 연결을 확인하고 다시 시도해 주세요.", "Not all exam photos could be checked. No score was saved. Check the connection and retry."));
    } finally { if (alive()) { setBusy(false); onBusy(false); } }
  };

  return <section aria-label={pick(lang, "별도 최종 시험", "Separate final exam")} className="rounded-xl border border-line bg-surface p-5 sm:p-6 space-y-3">
    <h2 className="text-xl font-bold text-label-normal">{pick(lang, `최종 시험 · ${expected}장`, `Final exam · ${expected} photos`)}</h2>
    <p className="text-sm text-label-neutral">{pick(lang,
      "학습·검증·보충 학습에 쓰지 않은 별도 사진이에요. 학습 설정을 확정한 뒤 시험을 시작하세요. 이 결과를 보고 다시 학습하면 다음 결과는 반복 시험 점수로 해석해요.",
      "These photos are separate from training, validation and extra training. Finalize your settings first. If you retrain after seeing this result, later scores are repeated-test scores.")}</p>
    {!ready ? <p>{pick(lang, "저장 모델 확인 중…", "Checking the saved model…")}</p> : !model ? <p>{pick(lang, "선택한 모델을 학습하고 검증 평가를 마쳐 주세요.", "Train the selected model and finish validation first.")}</p> : !model.meta.trainingFingerprints?.length ? <p>{pick(lang, "기존 모델에는 학습 사진 정보가 없어요. 중복을 확인할 수 있도록 새 견본으로 다시 학습해 주세요.", "This older model has no training-photo record. Retrain with the new samples so overlap can be checked.")}</p> : null}
    <button type="button" onClick={runExam} disabled={!ready || !model?.meta.trainingFingerprints?.length || busy}
      className="rounded-xl bg-primary-normal text-label-on-primary px-5 py-3 font-bold disabled:opacity-50">
      {busy ? pick(lang, `최종 시험 중 ${progress}/${expected}장`, `Testing ${progress}/${expected}`) : result ? pick(lang, "같은 최종 시험 다시 보기", "Repeat the same final exam") : pick(lang, "최종 시험 시작", "Start final exam")}
    </button>
    {busy && <p role="status" className="text-sm">{pick(lang, "사진을 불러와 판정하고 있어요. 모든 사진이 끝나야 점수가 저장돼요.", "Loading and checking photos. The score is saved only after every photo finishes.")}</p>}
    {error && <p role="alert" className="text-sm text-red">{error}</p>}
    {result && <div aria-label={pick(lang, "최종 시험 결과", "Final exam result")} className="rounded-xl bg-sub-normal p-4 space-y-2">
      <p className="text-lg font-bold text-label-normal">{pick(lang, `정답 ${result.correct}/${result.total}장 · 분류 정확도 ${result.accuracy}%`, `Correct ${result.correct}/${result.total} · Classification accuracy ${result.accuracy}%`)}</p>
      <p className="font-bold">{pick(lang, `판단보류 ${result.held}장 · 보류 없이 정답 ${result.automaticCorrect}/${result.total}장`, `Not sure ${result.held} · Answered and correct ${result.automaticCorrect}/${result.total}`)}</p>
      <p className="text-sm">{pick(lang, "분류 정확도는 보류 사진도 가장 높은 점수의 분류로 채점해요. 정답 장수와 판단보류 장수는 겹칠 수 있어요. 이 사진 묶음의 결과이며 실제 농장의 성능을 보장하지 않아요.", "Classification accuracy scores the top class even on Not sure photos, so correct and Not sure counts may overlap. This is a result on this photo set, not a guarantee of farm performance.")}</p>
      {result.attempts > 1 && <p className="text-sm">{pick(lang, `같은 모델로 ${result.attempts}회 평가했어요. 독립적인 새 시험이 아니에요.`, `Evaluated this model ${result.attempts} times. This is not a new independent test.`)}</p>}
      {!stored && <p role="alert">{pick(lang, "브라우저 저장이 제한되어 결과는 이 창에만 남아요.", "Browser storage is limited; the result stays in this window only.")}</p>}
    </div>}
  </section>;
}
