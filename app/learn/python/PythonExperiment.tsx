"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Code2, Download, Square } from "lucide-react";
import { STARTER_PYTHON, createNotebook, type PythonDataset, type PythonResult, type Evaluation, type PhotoBatch, type Prediction } from "@/lib/personal/python-curriculum";
import { prepareDataset, extractPhotos, isComplete } from "./dataset";
import { EMPTY_GROUPS, readPhotos, disposePhotos, type Photo, type PhotoGroups } from "./photos";
import { loadExamples } from "./examples";
import SavedModelPanel from "./SavedModelPanel";
import { readSavedModel, writeSavedModel, deleteSavedModel } from "./model-storage";
import { MODEL_FEATURES, MODEL_RUNTIME, type SavedPythonModel, type SerializedPredictor } from "@/lib/personal/python-model";
import PhotoDataset from "./PhotoDataset";
import styles from "./python.module.css";
import { CodeTrafficLights } from "../../control/shared";
import { PlayIcon, RefreshIcon } from "../../control/icons";

type CompletedRun = { result: PythonResult; code: string; dataset: PythonDataset | null; trainIds: string[]; valIds: string[]; restored?: boolean };
type TestedRun = { result: Evaluation; batch: PhotoBatch; reused: boolean };
type Action = "train" | "test" | "predict";

// compact: 기관 수업 4시간판 STEP 2 에 넣을 때(app/control/transfer/PythonStep). 예제 사진만 쓰고 모델 저장·내 사진 올리기·설명 칸을 뺀다
export default function PythonExperiment({ onResult, compact = false }: { onResult: (result: string) => void; compact?: boolean }) {
  const [savedModel, setSavedModel] = useState<SavedPythonModel | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [storageIssue, setStorageIssue] = useState("");
  const [modelName, setModelName] = useState("나의 잎 분류기");
  const [modelAction, setModelAction] = useState<"save" | "restore" | "delete" | null>(null);
  const [modelMessage, setModelMessage] = useState("저장한 모델을 확인하고 있어요.");
  const modelAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    readSavedModel().then(model => {
      if (!active) return;
      setSavedModel(model); if (model) setModelName(model.name);
      setModelMessage(model ? "저장한 모델을 불러오면 재학습 없이 예측할 수 있어요." : "학습을 마친 뒤 모델 저장을 눌러 주세요.");
    }).catch(cause => { if (active) setStorageIssue(cause instanceof Error ? cause.message : "저장소를 읽지 못했어요."); })
      .finally(() => { if (active) setStorageReady(true); });
    return () => { active = false; modelAbort.current?.abort(); modelAbort.current = null; };
  }, []);
  const [groups, setGroups] = useState<PhotoGroups>(EMPTY_GROUPS);
  const [uploading, setUploading] = useState(false);
  const [exampleLoading, setExampleLoading] = useState(false);
  const [exampleProgress, setExampleProgress] = useState(0);
  const [replacePrompt, setReplacePrompt] = useState<"examples" | "clear" | null>(null);
  const [code, setCode] = useState(STARTER_PYTHON);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("기본 예제 300장으로 바로 시작하거나 내 사진을 올려 주세요. 시험 100장은 학습 후에만 평가해요.");
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<CompletedRun | null>(null);
  const [tested, setTested] = useState<TestedRun | null>(null);
  const [previous, setPrevious] = useState<PythonResult | null>(null);
  const [single, setSingle] = useState<Photo | null>(null);
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const worker = useRef<Worker | null>(null);
  const abort = useRef<AbortController | null>(null);
  const importAbort = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const dataCache = useRef<PythonDataset | null>(null);
  const running = useRef(false);
  const lastSuccess = useRef<PythonResult | null>(null);
  const seenTestPhotos = useRef(new Set<string>());
  const photoRefs = useRef({ groups, single });
  useEffect(() => { photoRefs.current = { groups, single }; }, [groups, single]);

  function release() {
    abort.current?.abort(); abort.current = null;
    worker.current?.terminate(); worker.current = null;
    running.current = false;
  }
  useEffect(() => () => {
    generation.current++; release(); importAbort.current?.abort(); importAbort.current = null;
    disposePhotos(Object.values(photoRefs.current.groups).flat());
    if (photoRefs.current.single) disposePhotos([photoRefs.current.single]);
  }, []);

  function invalidate() {
    generation.current++; release(); setCompleted(null); setTested(null); setPrediction(null); onResult("");
  }
  function replaceAll(next: PhotoGroups) {
    invalidate(); dataCache.current = null; lastSuccess.current = null;
    setPrevious(null); setLogs([]); setError("");
    disposePhotos(Object.values(groups).flat());
    if (single) disposePhotos([single]);
    setSingle(null); setGroups(next); setReplacePrompt(null);
  }
  async function importExamples() {
    if (running.current || uploading || importAbort.current) return;
    const controller = new AbortController(); importAbort.current = controller;
    const timer = setTimeout(() => controller.abort(new Error("예제 준비 시간이 초과됐어요. 연결 상태를 확인해 주세요.")), 120000);
    setReplacePrompt(null); setUploading(true); setExampleLoading(true); setExampleProgress(0); setError("");
    try {
      const next = await loadExamples(controller.signal, setExampleProgress);
      if (controller.signal.aborted) { disposePhotos(Object.values(next).flat()); return; }
      replaceAll(next);
      setStatus("기본 예제 준비 완료 · 학습 100장 / 검증 100장 / 시험 100장. 파이썬 학습 실행을 눌러 주세요.");
    } catch (cause) {
      if (importAbort.current === controller) {
        const message = controller.signal.aborted ? controller.signal.reason : cause;
        if (message instanceof Error) setError(message.message);
        setStatus("예제 불러오기를 완료하지 못했어요. 기존 사진과 학습 결과는 그대로 유지했어요.");
      }
    } finally {
      clearTimeout(timer);
      if (importAbort.current === controller) { importAbort.current = null; setUploading(false); setExampleLoading(false); }
    }
  }
  function requestExamples() {
    if (Object.values(groups).some(photos => photos.length)) setReplacePrompt("examples");
    else void importExamples();
  }
  function changeCode(next: string) {
    invalidate(); setCode(next); setError("");
    setStatus("코드를 바꿨어요. 다시 학습해야 새 사진을 평가할 수 있어요.");
  }
  function changeGroups(group: keyof PhotoGroups, photos: Photo[]) {
    setGroups(current => ({ ...current, [group]: photos }));
    if (single) disposePhotos([single]);
    setSingle(null); setPrediction(null);
    setError(""); setTested(null); onResult("");
    if (group !== "test") {
      invalidate(); dataCache.current = null; lastSuccess.current = null; setPrevious(null);
      setStatus("학습·검증 사진이 바뀌었어요. 새로 학습해 주세요.");
    } else setStatus("시험 사진을 바꿨어요. 학습이 끝나면 별도로 시험해 주세요.");
  }
  function cancel() {
    invalidate(); setBusy(false);
    setStatus("실행을 중지했어요. 모델을 다시 학습한 뒤 시험할 수 있어요.");
  }

  function communicate(instance: Worker, payload: object, signal: AbortSignal): Promise<PythonResult | Evaluation | Prediction | SerializedPredictor | { restored: true }> {
    return new Promise((resolve, reject) => {
      const cleanup = () => { signal.removeEventListener("abort", stop); instance.onmessage = null; instance.onerror = null; };
      const stop = () => { cleanup(); reject(signal.reason ?? new Error("실행을 중지했어요.")); };
      if (signal.aborted) { stop(); return; }
      signal.addEventListener("abort", stop, { once: true });
      instance.onerror = () => { cleanup(); reject(new Error("Python 실행 환경을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.")); };
      instance.onmessage = ({ data }) => {
        if (data.type === "status") setStatus(data.text);
        else if (data.type === "log") setLogs(lines => [...lines, String(data.text)].slice(-100));
        else if (data.type === "error") { cleanup(); reject(new Error(data.text)); }
        else if (["trained", "tested", "predicted", "exported", "restored"].includes(data.type)) { cleanup(); resolve(data.result); }
      };
      instance.postMessage(payload);
    });
  }

  async function run(action: Action) {
    if (running.current || uploading || modelAction) return;
    if (action === "train" && (!isComplete(groups.train) || !isComplete(groups.validation) || !code.trim())) return;
    if (action !== "train" && (!completed || !worker.current)) return;
    if (action === "test" && !isComplete(groups.test)) return;
    if (action === "predict" && !single) return;
    if (action !== "train" && completed) {
      const known = new Set([...completed.trainIds, ...completed.valIds]);
      const photos = action === "test" ? groups.test : [single!];
      if (photos.some(photo => known.has(photo.id))) {
        setError("선택한 사진에 현재 모델의 학습·검증에 사용한 사진이 있어요. 다른 사진으로 바꿔 주세요.");
        return;
      }
    }
    if (action === "train") release();
    running.current = true;
    const id = ++generation.current;
    const controller = new AbortController(); abort.current = controller;
    const timer = setTimeout(() => controller.abort(new Error("3분이 지나 실행을 종료했어요. 연결 상태나 끝나지 않는 반복문을 확인해 주세요.")), 180000);
    const active = () => generation.current === id;
    setBusy(true); setError(""); setLogs([]);
    if (action === "train") { setPrevious(lastSuccess.current); setCompleted(null); setTested(null); setPrediction(null); onResult(""); }
    if (action === "test") { setTested(null); onResult(""); }
    if (action === "predict") setPrediction(null);
    try {
      if (action === "train") {
        setStatus("학습·검증 사진 200장의 특징을 준비하고 있어요.");
        const dataset = dataCache.current ?? await prepareDataset(groups.train, groups.validation, controller.signal, n => {
          if (active()) setStatus(`사진 특징 읽기 · ${n} / 200장`);
        });
        if (!active()) return;
        dataCache.current = dataset;
        const instance = new Worker("/api/personal/python-worker", { type: "module", name: "personal-python-lesson" });
        worker.current = instance;
        const result = await communicate(instance, { action, dataset, code }, controller.signal) as PythonResult;
        if (!active()) return;
        setCompleted({ result, code, dataset, trainIds: groups.train.map(p => p.id), valIds: groups.validation.map(p => p.id) }); lastSuccess.current = result;
        setStatus(`학습 완료 · 학습 ${result.trainCorrect}/${result.trainTotal} · 검증 ${result.valCorrect}/${result.valTotal}. 새 사진 100장으로 시험해 주세요.`);
      } else {
        const photos = action === "test" ? groups.test : [single!];
        setStatus(`새 사진의 특징을 읽고 있어요 · 0 / ${photos.length}장`);
        const batch = await extractPhotos(photos, controller.signal, n => { if (active()) setStatus(`새 사진의 특징 읽기 · ${n} / ${photos.length}장`); });
        if (!active()) return;
        const result = await communicate(worker.current!, { action, batch }, controller.signal);
        if (!active()) return;
        if (action === "test") {
          const evaluation = result as Evaluation;
          const reused = photos.some(photo => seenTestPhotos.current.has(photo.id));
          photos.forEach(photo => seenTestPhotos.current.add(photo.id));
          setTested({ result: evaluation, batch, reused });
          setStatus(`새 사진 시험 완료 · ${evaluation.correct}/${evaluation.total} 정답 · 재학습 없음`);
          onResult(`Python · 사진 학습 ${completed!.result.trainCorrect}/${completed!.result.trainTotal} · 검증 ${completed!.result.valCorrect}/${completed!.result.valTotal} · 시험 ${evaluation.correct}/${evaluation.total} (${percent(evaluation.correct, evaluation.total)}%) · ${completed!.result.losses.length}회 가중치 갱신${completed!.restored ? " · 저장 모델 복원" : ""} · 현재 화면 사진: 예제 ${Object.values(groups).flat().filter(photo => photo.example).length}장 / 직접 올린 사진 ${Object.values(groups).flat().filter(photo => !photo.example).length}장. ${reused ? "이 화면에서 이미 시험한 사진을 재사용했으므로 독립 시험이 아니에요." : "학습·검증과 다른 사진 파일을 사용했어요. 비슷한 잎·연속 촬영의 독립성은 직접 확인해야 해요."}`);
        } else { setPrediction(result as Prediction); setStatus("새 사진 한 장을 예측했어요. 정답이 없는 한 장의 점수는 정확도가 아니에요."); }
      }
    } catch (cause) {
      if (active()) {
        release(); setCompleted(null); setTested(null); setPrediction(null); onResult("");
        setError(cause instanceof Error ? cause.message : "실행을 완료하지 못했어요.");
        setStatus("오류를 확인하고 다시 학습해 주세요.");
      }
    } finally {
      clearTimeout(timer);
      if (active()) { running.current = false; abort.current = null; setBusy(false); }
    }
  }

  async function chooseSingle(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []); event.target.value = "";
    if (!files.length || busy || uploading || modelAction) return;
    const controller = new AbortController(); importAbort.current = controller;
    setUploading(true); setError("");
    try {
      const photos = await readPhotos(files.slice(0, 1), 0, [...Object.values(groups).flat(), ...(completed ? [...completed.trainIds, ...completed.valIds].map(id => ({ id })) : [])], controller.signal);
      if (controller.signal.aborted) { disposePhotos(photos); return; }
      if (single) disposePhotos([single]);
      setSingle(photos[0]); setPrediction(null);
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "사진을 읽지 못했어요."); }
    finally { if (!controller.signal.aborted) setUploading(false); importAbort.current = null; }
  }
  async function manageModel(action: "save" | "restore" | "delete") {
    if (busy || uploading || modelAbort.current) return;
    if (action === "save" && (!completed || !worker.current || !modelName.trim())) return;
    const controller = new AbortController(); modelAbort.current = controller;
    const timer = setTimeout(() => controller.abort(new Error("모델 작업 시간이 초과됐어요. 연결 상태를 확인해 주세요.")), 180000);
    let candidate: Worker | null = null;
    const active = () => modelAbort.current === controller;
    setModelAction(action); setStorageIssue("");
    try {
      if (action === "delete") {
        await deleteSavedModel();
        if (!active()) return;
        setSavedModel(null); setModelMessage("저장본을 삭제했어요. 현재 실행 중인 모델은 계속 사용할 수 있어요.");
      } else if (action === "save") {
        const predictor = await communicate(worker.current!, { action: "save" }, controller.signal) as SerializedPredictor;
        controller.signal.throwIfAborted();
        const record = await writeSavedModel({ schema: 1, id: crypto.randomUUID(), name: modelName.trim(), savedAt: new Date().toISOString(), runtime: MODEL_RUNTIME, features: MODEL_FEATURES, predictor, code: completed!.code, result: completed!.result, trainIds: completed!.trainIds, valIds: completed!.valIds, seenTestIds: [...seenTestPhotos.current].slice(-10000) });
        if (!active()) return;
        setSavedModel(record); setModelMessage("모델 저장 완료 · 다음 접속에서 재학습 없이 불러올 수 있어요.");
      } else {
        const record = await readSavedModel();
        controller.signal.throwIfAborted();
        if (!record) throw new Error("저장본이 없어요. 다른 창에서 삭제했는지 확인해 주세요.");
        candidate = new Worker("/api/personal/python-worker", { type: "module", name: "personal-python-saved-model" });
        await communicate(candidate, { action: "restore", predictor: record.predictor }, controller.signal);
        if (!active()) { candidate.terminate(); return; }
        // Switch only after a successful restore; failures leave the active model intact.
        release(); worker.current = candidate; candidate = null;
        // Keep user-selected photos. Evaluation checks them against restored fingerprints.
        setPrediction(null); setTested(null); onResult("");
        dataCache.current = null; setPrevious(null); setCode(record.code); setModelName(record.name); setError("");
        setCompleted({ result: record.result, code: record.code, dataset: null, trainIds: record.trainIds, valIds: record.valIds, restored: true });
        lastSuccess.current = record.result; seenTestPhotos.current = new Set(record.seenTestIds);
        setSavedModel(record); setReplacePrompt(null);
        setModelMessage("모델 불러오기 완료 · 재학습하지 않았어요. 선택한 사진은 유지했으며, 아래에서 새 사진을 바로 예측할 수 있어요.");
        setStatus("저장한 모델이 준비됐어요. 새 사진 한 장 또는 시험 사진 100장으로 테스트할 수 있어요.");
      }
    } catch (cause) {
      candidate?.terminate();
      if (active()) {
        if (action === "save" && controller.signal.aborted) invalidate();
        setStorageIssue(cause instanceof Error ? cause.message : "모델 작업을 완료하지 못했어요.");
        setModelMessage("작업을 완료하지 못했어요. 기존 저장본은 변경하지 않았어요.");
      }
    } finally {
      clearTimeout(timer);
      if (active()) { modelAbort.current = null; setModelAction(null); }
    }
  }
  function download() {
    if (!completed?.dataset) return;
    const notebook = createNotebook(completed.dataset, completed.code, tested?.batch);
    const url = URL.createObjectURL(new Blob([JSON.stringify(notebook, null, 2)], { type: "application/x-ipynb+json" }));
    const link = document.createElement("a"); link.href = url; link.download = "smartfarm-python-ai.ipynb"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const locked = busy || uploading || !!modelAction;
  const exampleCount = Object.values(groups).flat().filter(photo => photo.example).length;
  return <div className={styles.lab}>
    {!compact && <div className={styles.banner}><Code2 size={20}/><div><strong>사진으로 Python AI 학습</strong><p>학습 100장 · 검증 100장 · 새 사진 시험 100장</p></div></div>}
    {!compact && <ol className={styles.pipeline} aria-label="파이썬 실습 흐름"><li><b>01 예제 또는 내 사진</b><span>건강·병해 정답 나누기</span></li><li><b>02 Python 학습</b><span>100장 학습 + 100장 검증</span></li><li><b>03 새 사진 시험</b><span>다른 100장 · 재학습 없음</span></li></ol>}
    {!compact && <SavedModelPanel saved={savedModel} issue={storageIssue} ready={storageReady} locked={locked} active={!!completed} name={modelName} setName={setModelName} action={modelAction} message={modelMessage} onSave={() => void manageModel("save")} onRestore={() => void manageModel("restore")} onDelete={() => void manageModel("delete")}/>}
    <section className={styles.examplePanel} aria-label="기본 예제 사진">
      {!compact && <h3>사진 준비 없이, 예제로 시작해요</h3>}
      {!compact && <p>딸기 잎 예제 300장을 한 번에 준비해요. 학습·검증·시험에 각각 건강 50장과 병해 50장이 들어 있어요.</p>}
      <div className="button-row"><button className="learn-primary" disabled={locked} onClick={requestExamples}>기본 예제 300장 불러오기</button><button className="learn-secondary" disabled={locked || !Object.values(groups).some(photos => photos.length)} onClick={() => setReplacePrompt("clear")}>모든 사진 비우기</button>{exampleLoading && <button className="learn-secondary" onClick={() => importAbort.current?.abort("사용자가 예제 불러오기를 중지했어요.")}>예제 불러오기 중지</button>}</div>
      {exampleLoading && <p role="status">예제 준비 중 · {exampleProgress} / 300장</p>}
      {replacePrompt && <div className={styles.confirm} role="group" aria-label="사진 교체 확인"><p>현재 선택한 사진과 학습 결과를 지우고 {replacePrompt === "examples" ? "기본 예제로 바꿀까요?" : "직접 사진을 올릴까요?"} 편집한 Python 코드는 유지해요.</p><div className="button-row"><button className="learn-primary" disabled={locked} onClick={() => { if (replacePrompt === "examples") void importExamples(); else { replaceAll({ train: [], validation: [], test: [] }); setStatus("사진을 비웠어요. 아래에서 내 사진을 올릴 수 있어요."); } }}>{replacePrompt === "examples" ? "현재 사진을 예제로 바꾸기" : "사진을 비우고 직접 올리기"}</button><button className="learn-secondary" onClick={() => setReplacePrompt(null)}>계속 내 사진 사용</button></div></div>}
      {!compact && !!exampleCount && <p className="lesson-note">현재 예제 {exampleCount}장 · 직접 올린 사진 {Object.values(groups).flat().length - exampleCount}장. 아래에서 묶음별로 비워 내 사진으로 교체할 수 있어요.</p>}
      {!compact && <details className={styles.guide}><summary>예제 출처와 점수 해석</summary><p>기존 AI Hub 딸기 잎 교육 자료에서 선정했어요. 학습·검증·시험 사이에 같은 파일과 확인 가능한 원본이 겹치지 않도록 나눴어요. 학습 묶음에는 같은 원본에서 잘라낸 잎 사진이 포함되며 일부 초기 사진의 개별 원본 매핑은 남아 있지 않아요.</p><p>앞뒷면·배경 등 촬영 편향이 있고 농장·개체·촬영일 전체가 독립된 외부 시험은 아니에요. 다른 미션에서 이 사진을 봤거나 반복 실험했다면 처음 보는 시험셋으로 해석하지 마세요.</p><a href="/personal-python-examples/README.md" target="_blank" rel="noreferrer">사진 출처·분리 기준 자세히 보기</a></details>}
    </section>
    {!compact && <PhotoDataset groups={groups} onChange={changeGroups} onBusy={setUploading} disabled={locked} reservedIds={completed ? [...completed.trainIds, ...completed.valIds] : []}/>}
    {!compact && <details className={styles.guide} open><summary>정확도 100%는 어떻게 해석하나요?</summary><p>정확도는 <strong>맞힌 사진 수 ÷ 평가한 사진 수 × 100</strong>이에요. 100장을 모두 맞히면 100%가 맞아요. 점수를 임의로 낮추지 않아요. 다만 배경이 비슷하거나 구분이 쉬운 사진만 있다면 새 환경의 성능을 과대평가할 수 있어요.</p><p>학습 정확도는 이미 배운 사진의 점수, 검증 정확도는 설정 비교용, 시험 정확도는 별도 사진의 점수예요. 100장에서는 한 장 차이가 1%p예요. 시험 결과를 보고 개선했다면 다음 최종 평가에는 새 사진을 준비하세요.</p></details>}
    {!compact && <details className={styles.guide}><summary>처음 쓰는 Python, 여기부터</summary><p><code>epochs</code>는 가중치를 고치는 횟수, <code>learning_rate</code>는 한 번에 고치는 크기예요. <code>#</code> 뒤는 설명이며 <code>for</code>·<code>def</code> 안의 들여쓰기를 맞춰 주세요.</p><p>먼저 60회로 실행한 뒤 20회로 바꿔 검증 결과를 비교하세요. 설정을 결정한 뒤 새 사진 시험을 진행해요. MobileNet의 사진 특징 추출은 JavaScript, 분류기 학습·평가는 실제 Python + NumPy예요.</p></details>}
    <div className={styles.editorHeader}><label htmlFor="python-code">나의 Python 코드</label><span>train → predict, history</span></div>
    <div className="lab-code-view"><div className="lab-code-heading"><CodeTrafficLights /><span className="lab-file-tab">train.py</span></div>
    <textarea id="python-code" className={styles.editor} value={code} onChange={event => changeCode(event.target.value)} disabled={locked} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-describedby="python-editor-help" maxLength={20000}/></div>
    {!compact && <p id="python-editor-help" className="lesson-note">Python 원문을 실행해요. train은 predict 함수와 손실 목록을 반환해야 해요. 사진은 페이지를 나가면 초기화돼요. 모델 저장을 누르면 학습된 분류기와 코드·학습 기록을 다음 접속에 불러올 수 있어요.</p>}
    <div className="button-row lab-code-actions rounded-xl"><button className="learn-primary" onClick={() => run("train")} disabled={locked || !code.trim() || !isComplete(groups.train) || !isComplete(groups.validation)}><PlayIcon/>파이썬 학습 실행</button>{busy && <button className="learn-secondary" onClick={cancel}><Square size={14}/>실행 중지</button>}<button className="learn-secondary" onClick={() => changeCode(STARTER_PYTHON)} disabled={locked}><RefreshIcon/>기본 코드 복원</button></div>
    {(!isComplete(groups.train) || !isComplete(groups.validation)) && <p className="lesson-note">학습과 검증에 각각 건강 50장·병해 50장을 채우면 학습할 수 있어요.</p>}
    <p role="status" className={styles.status}>{status}</p>
    {error && <div role="alert" className={styles.error}><strong>코드 또는 연결 상태를 확인해 주세요</strong><pre>{error}</pre><p>SyntaxError는 문법·들여쓰기, NameError는 변수 이름을 확인하세요. 실행 오류 후에는 다시 학습해 주세요.</p></div>}
    <details className={styles.output} open><summary>Python 실행 기록</summary><pre aria-label="Python 실행 기록">{logs.join("\n") || "실제 Python 출력과 학습 손실이 여기에 표시돼요."}</pre></details>
    {previous && <p className="lesson-note">직전 실행 · 학습 {previous.trainCorrect}/{previous.trainTotal} · 검증 {previous.valCorrect}/{previous.valTotal} · {previous.losses.length}회 · 마지막 loss {previous.losses.at(-1)!.toFixed(4)}</p>}
    {completed && <section className={styles.results} aria-label="Python 학습 결과"><h3>{completed.restored ? "불러온 모델 · 저장 당시 학습 기록" : "내 코드로 만든 분류기"}</h3><div className={styles.metrics}><Metric title="학습 정확도" correct={completed.result.trainCorrect} total={completed.result.trainTotal}/><Metric title="검증 정확도" correct={completed.result.valCorrect} total={completed.result.valTotal}/></div><LossChart values={completed.result.losses}/><Confusion title="검증 혼동 행렬" matrix={completed.result.confusion}/>{!compact && <p className="lesson-note">학습·검증 각각 100장으로 계산했어요. 새 사진 시험 전까지 미션은 완료되지 않아요.</p>}<button className="learn-secondary" disabled={locked || !completed.dataset} onClick={download}><Download size={15}/>Jupyter 노트북 다운로드</button>{!compact && <p className="lesson-note">코드·사진 파일명·추출 특징·사용자 정답을 담아요. 시험을 마치면 시험 데이터도 포함돼요. 원본 사진·모델 가중치 파일은 아니에요. {completed.restored && "불러온 모델에는 원래의 전체 사진 특징이 없어 노트북 다운로드를 제공하지 않아요."}</p>}</section>}
    <section className={styles.results} aria-label="새 사진 시험"><h3>학습하지 않은 100장으로 시험하기</h3>{!compact && <p>시험 사진은 위에서 선택해요. 현재 학습된 모델로만 평가하며 가중치를 다시 고치지 않아요.</p>}<button className="learn-primary" onClick={() => run("test")} disabled={locked || !completed || !isComplete(groups.test)}>새 사진 100장 시험</button>{!completed && <p className="lesson-note">먼저 학습을 완료해 주세요.</p>}{!isComplete(groups.test) && <p className="lesson-note">시험 사진 {groups.test.length}/100장 · 건강 50장과 병해 50장이 필요해요.</p>}{tested && <div aria-label="100장 시험 결과" role="region"><div className={styles.metrics}><Metric title="시험 정확도" correct={tested.result.correct} total={tested.result.total}/></div><Confusion title="시험 혼동 행렬" matrix={tested.result.confusion}/><p className={styles.status}>{tested.reused ? "이미 시험한 사진을 다시 사용했어요. 독립적인 최종 시험 점수로 해석하지 마세요." : "학습·검증과 중복되지 않는 파일 100장으로 평가했어요. 다른 잎·촬영 환경에서의 성능도 따로 확인해야 해요."}</p><details className={styles.guide}><summary>사진별 정답과 예측 확인</summary><div className={styles.tableScroll}><table className="data-table"><thead><tr><th scope="col">사진</th><th scope="col">내 정답</th><th scope="col">예측</th><th scope="col">결과</th></tr></thead><tbody>{tested.batch.files.map((name, i) => <tr key={i}><td>{name}</td><td>{label(tested.batch.y[i])}</td><td>{label(tested.result.predictions[i])}</td><td>{tested.batch.y[i] === tested.result.predictions[i] ? "맞음" : "틀림"}</td></tr>)}</tbody></table></div></details></div>}</section>
    {!compact && <section className={styles.results} aria-label="사진 한 장 예측"><h3>새 사진 한 장도 살펴보기</h3><p>정답을 모르는 한 장에는 정확도를 표시하지 않아요. 모델의 분류 점수만 보여줘요.</p><label className="field-label">새 사진 한 장<input type="file" accept="image/jpeg,image/png,image/webp" disabled={locked || !completed} onChange={chooseSingle}/></label>{single && <Image unoptimized className={styles.singleImage} src={single.preview} alt={`새 잎 사진: ${single.name}`} width={112} height={112}/>}<div className="button-row"><button className="learn-secondary" disabled={locked || !completed || !single} onClick={() => run("predict")}>새 사진 1장 예측</button></div>{prediction && <div className={styles.status} role="region" aria-label="한 장 예측 결과"><strong>모델 예측: {label(prediction.label)}</strong><p>건강 점수 {(prediction.scores[0] * 100).toFixed(1)}% · 병해 점수 {(prediction.scores[1] * 100).toFixed(1)}%</p><p>분류 점수는 실제 정답 확률이 아니며, 작물 진단을 보장하지 않아요.</p></div>}</section>}
    {!compact && <details className={styles.guide}><summary>실행 환경과 학습 범위</summary><p>Python은 Pyodide로 내 브라우저의 별도 작업 공간에서 실행돼요. 첫 실행 시 인터넷으로 Python·NumPy를 받아요. 사진·코드는 서버에 보내지 않아요. 실행 중지·3분 제한·페이지 이탈 시 실행 중인 모델은 종료돼요. 저장본이 있으면 다시 불러올 수 있어요. 브라우저 저장본에는 분류 함수와 가중치, 복원 검사용 특징 3장, 학습 기록·사진 지문을 담고 원본 사진은 넣지 않아요.</p><p>NumPy 선형 분류기 실습이며 MobileNet 자체를 재학습하거나 실물 키트를 제어하지 않아요. 검증 사진은 가중치 학습이 끝난 뒤, 시험 사진은 시험 버튼을 누른 뒤에만 Python에 전달돼요.</p></details>}
  </div>;
}
function label(value: number) { return value === 0 ? "건강" : "병해"; }
function percent(correct: number, total: number) { return (correct / total * 100).toFixed(1); }
function Metric({ title, correct, total }: { title: string; correct: number; total: number }) {
  return <div><span>{title}</span><strong>{percent(correct, total)}%</strong><small>정답 {correct} / {total}장</small></div>;
}
function Confusion({ title, matrix }: { title: string; matrix: number[][] }) {
  return <table className="data-table"><caption>{title} · 행은 정답, 열은 예측</caption><thead><tr><th scope="col">정답 / 예측</th><th scope="col">건강</th><th scope="col">병해</th></tr></thead><tbody>{["건강", "병해"].map((name, i) => <tr key={name}><th scope="row">{name}</th><td>{matrix[i][0]}</td><td>{matrix[i][1]}</td></tr>)}</tbody></table>;
}
function LossChart({ values }: { values: number[] }) {
  const max = Math.max(...values, 0.001);
  const points = values.map((value, index) => `${20 + index / Math.max(values.length - 1, 1) * 440},${105 - value / max * 85}`).join(" ");
  return <figure className={styles.chart}><figcaption>학습 손실 · {values[0].toFixed(4)} → {values.at(-1)!.toFixed(4)}</figcaption><svg viewBox="0 0 480 135" role="img" aria-label={`${values.length}회 학습의 손실 변화. 첫 손실 ${values[0].toFixed(4)}, 마지막 손실 ${values.at(-1)!.toFixed(4)}`}><path d="M20 15V105H460" fill="none" stroke="var(--color-line)"/><polyline points={points} stroke="var(--color-primary-readable)" strokeWidth="3" fill="none"/><circle cx={values.length === 1 ? 20 : 460} cy={105 - values.at(-1)! / max * 85} r="4" fill="var(--color-primary-readable)"/><text x="20" y="125">1회</text><text x="415" y="125">{values.length}회</text></svg><small>각 가중치 갱신 직전의 학습 손실 · 검증 손실이 아니에요.</small></figure>;
}
