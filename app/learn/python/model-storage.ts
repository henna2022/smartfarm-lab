import { MODEL_FEATURES, MODEL_RUNTIME, type SavedPythonModel } from "@/lib/personal/python-model";

const DB = "smartfarm_personal_python_models";
const STORE = "models";
const KEY = "current";
const FAIL = "브라우저 저장소를 사용할 수 없어요. 비공개 모드·저장 공간·브라우저 설정을 확인해 주세요.";

async function digest(value: Omit<SavedPythonModel, "digest">) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}
function valid(value: unknown): value is SavedPythonModel {
  if (!value || typeof value !== "object") return false;
  const m = value as SavedPythonModel;
  const finiteArray = (v: unknown, size: number) => Array.isArray(v) && v.length === size && v.every(n => typeof n === "number" && Number.isFinite(n));
  const ids = (v: unknown, min: number, max: number) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(s => typeof s === "string" && /^[a-f0-9]{64}$/.test(s));
  return m.schema === 1 && typeof m.id === "string" && m.id.length < 80 && typeof m.name === "string" && m.name.length > 0 && m.name.length <= 60
    && typeof m.savedAt === "string" && Number.isFinite(Date.parse(m.savedAt)) && typeof m.code === "string" && m.code.length <= 20000
    && typeof m.digest === "string" && /^[a-f0-9]{64}$/.test(m.digest)
    && ids(m.trainIds, 100, 100) && ids(m.valIds, 100, 100) && ids(m.seenTestIds, 0, 10000)
    && new Set([...m.trainIds, ...m.valIds]).size === 200
    && typeof m.predictor?.pickle === "string" && m.predictor.pickle.length > 0 && m.predictor.pickle.length <= 8 * 1024 * 1024 && /^[A-Za-z0-9+/]+=*$/.test(m.predictor.pickle)
    && Array.isArray(m.predictor.probe?.X) && m.predictor.probe.X.length === 3 && m.predictor.probe.X.every(row => finiteArray(row, 1280))
    && Array.isArray(m.predictor.probe?.scores) && m.predictor.probe.scores.length === 3 && m.predictor.probe.scores.every(row => finiteArray(row, 2) && row.every(n => n >= 0 && n <= 1) && Math.abs(row[0] + row[1] - 1) < 1e-5)
    && m.result?.trainTotal === 100 && m.result?.valTotal === 100
    && [m.result.trainCorrect, m.result.valCorrect].every(n => Number.isInteger(n) && n >= 0 && n <= 100)
    && Array.isArray(m.result.losses) && m.result.losses.length >= 1 && m.result.losses.length <= 500 && m.result.losses.every(n => Number.isFinite(n) && n >= 0)
    && Array.isArray(m.result.confusion) && m.result.confusion.length === 2 && m.result.confusion.every(row => finiteArray(row, 2) && row.every(n => Number.isInteger(n) && n >= 0 && n <= 100))
    && m.result.confusion.flat().reduce((a, b) => a + b, 0) === 100;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error(FAIL)); return; }
    let done = false;
    const timer = setTimeout(() => { done = true; reject(new Error(FAIL)); }, 5000);
    let request: IDBOpenDBRequest;
    try { request = indexedDB.open(DB, 1); } catch { clearTimeout(timer); reject(new Error(FAIL)); return; }
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
    request.onsuccess = () => { clearTimeout(timer); if (done) request.result.close(); else { done = true; resolve(request.result); } };
    request.onerror = request.onblocked = () => { clearTimeout(timer); done = true; reject(new Error(FAIL)); };
  });
}
async function transact(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
  const db = await open();
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try { tx = db.transaction(STORE, mode); } catch { db.close(); reject(new Error(FAIL)); return; }
    let value: unknown;
    const timer = setTimeout(() => { try { tx.abort(); } catch {} db.close(); reject(new Error(FAIL)); }, 5000);
    tx.oncomplete = () => { clearTimeout(timer); db.close(); resolve(value); };
    tx.onabort = tx.onerror = () => { clearTimeout(timer); db.close(); reject(new Error(FAIL)); };
    try { const request = operation(tx.objectStore(STORE)); request.onsuccess = () => { value = request.result; }; }
    catch { clearTimeout(timer); try { tx.abort(); } catch {} db.close(); reject(new Error(FAIL)); }
  });
}
export async function readSavedModel(): Promise<SavedPythonModel | null> {
  const value = await transact("readonly", store => store.get(KEY));
  if (value === undefined) return null;
  if (!valid(value)) throw new Error("저장한 모델 데이터가 손상됐어요. 저장본을 삭제하거나 새 모델로 저장해 주세요.");
  if (value.runtime !== MODEL_RUNTIME || value.features !== MODEL_FEATURES) throw new Error("이 모델은 다른 버전에서 저장됐어요. 현재 버전으로 다시 학습해 저장해 주세요.");
  const { digest: expected, ...content } = value;
  if (await digest(content) !== expected) throw new Error("저장한 모델의 무결성 검사를 통과하지 못했어요. 새 모델로 저장해 주세요.");
  return value;
}
export async function writeSavedModel(content: Omit<SavedPythonModel, "digest">): Promise<SavedPythonModel> {
  const model = { ...content, digest: await digest(content) };
  if (!valid(model)) throw new Error("현재 모델을 저장할 수 없어요. 사진 구성과 학습 결과를 확인해 주세요.");
  await transact("readwrite", store => store.put(model, KEY));
  return model;
}
export async function deleteSavedModel() { await transact("readwrite", store => store.delete(KEY)); }
