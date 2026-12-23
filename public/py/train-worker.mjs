// STEP 2 학습 Worker — 셀프호스팅 Pyodide(public/pyodide, 외부 네트워크 없음) 위에서 train.py(lib/trainPy.ts)를 돌린다.
//   lib/pyTrain.ts 가 띄우고 { id, type, ... } 메시지를 보낸다. 메시지는 받은 순서대로 하나씩 처리한다.
import { loadPyodide } from "/pyodide/pyodide.mjs";

// 화면과 주고받는 부분 — 학생이 보는 train.py 는 Model 만 담는다
const GLUE = `
import numpy as np
_models = {}

def start(key, X, y, n_classes, learning_rate, val_X, val_y):
    X = np.asarray(X.to_py(), dtype=np.float32).reshape(len(y), -1)
    y = np.asarray(y.to_py(), dtype=np.int64)
    val = None
    if val_y is not None and len(val_y):
        val = (np.asarray(val_X.to_py(), dtype=np.float32).reshape(len(val_y), -1), np.asarray(val_y.to_py(), dtype=np.int64))
    _models[key] = (Model(X.shape[1], n_classes, learning_rate), X, y, val)

def epoch(key):
    model, X, y, val = _models[key]
    loss, acc = model.train_one_epoch(X, y)
    if val is None:
        return [loss, acc]
    val_loss, val_acc = model.evaluate(*val)
    return [loss, acc, val_loss, val_acc]

def weights(key):
    return b"".join(p.astype(np.float32).tobytes() for p in _models[key][0].params)

def free(key):
    _models.pop(key, None)
`;

let boot = null;
let chain = Promise.resolve();

async function start(source) {
  // packageBaseUrl 까지 줘야 Pyodide 가 예비로 jsdelivr CDN 을 쓰지 않는다
  const base = new URL("/pyodide/", self.location.href).href;
  const py = await loadPyodide({ indexURL: base, packageBaseUrl: base });
  await py.loadPackage("numpy");
  await py.runPythonAsync(source, { filename: "train.py" });
  await py.runPythonAsync(GLUE, { filename: "glue.py" });
  // 함수 PyProxy 는 한 번만 잡아 둔다(메시지마다 globals.get 하면 그만큼 새 프록시가 생긴다)
  return { fn: Object.fromEntries(["start", "epoch", "weights", "free"].map((n) => [n, py.globals.get(n)])) };
}

function toJs(value) {
  if (value && typeof value.toJs === "function") {
    const out = value.toJs();
    value.destroy();
    return out;
  }
  return value;
}

async function handle({ id, type, ...msg }) {
  try {
    if (!boot) {
      if (!msg.source) throw new Error("Python is not ready"); // boot(train.py 원문)보다 먼저 온 요청
      boot = start(msg.source).catch((err) => { boot = null; throw err; });
    }
    const py = await boot;
    let result = true;
    // 검증이 없을 때는 undefined 로 넘긴다 — 이 Pyodide 에서 JS null 은 None 이 아니라 jsnull 이 된다
    if (type === "start") py.fn.start(msg.key, msg.X, msg.y, msg.numClasses, msg.learningRate, msg.valX ?? undefined, msg.valY ?? undefined);
    else if (type === "epoch") result = toJs(py.fn.epoch(msg.key));
    else if (type === "weights") result = new Float32Array(toJs(py.fn.weights(msg.key)).buffer);
    else if (type === "free") py.fn.free(msg.key);
    self.postMessage({ id, ok: true, result }, result instanceof Float32Array ? [result.buffer] : []);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err?.message ?? err) });
  }
}

self.onmessage = (e) => {
  chain = chain.then(() => handle(e.data));
};
