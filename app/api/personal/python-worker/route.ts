import { PREPARE_PYTHON, SCORING_PYTHON, TRAIN_PYTHON, EVALUATE_PYTHON, TEST_PYTHON, PREDICT_PYTHON } from "@/lib/personal/python-curriculum";

import { EXPORT_MODEL_PYTHON, RESTORE_MODEL_PYTHON } from "@/lib/personal/python-model";

export function GET() {
  const source = `
let py;
let trained = false;
let busy = false;
self.onmessage = async ({ data }) => {
  if (busy) return;
  busy = true;
  let outputCount = 0;
  const log = text => { if (outputCount++ < 100) self.postMessage({ type: 'log', text: String(text).slice(0, 1500) }); };
  try {
    if (data.action === 'train') {
      trained = false;
      self.postMessage({ type: 'status', text: 'Python과 NumPy를 준비하고 있어요. 첫 실행은 인터넷 연결이 필요해요.' });
      const { loadPyodide } = await import('https://cdn.jsdelivr.net/pyodide/v314.0.7/full/pyodide.mjs');
      py = await loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/' });
      py.setStdout({ batched: log }); py.setStderr({ batched: log });
      await py.loadPackage('numpy');
      py.globals.set('dataset_json', JSON.stringify({ trainX: data.dataset.trainX, trainY: data.dataset.trainY }));
      await py.runPythonAsync(${JSON.stringify(PREPARE_PYTHON)});
      self.postMessage({ type: 'status', text: '학습 사진 100장으로 Python 가중치를 갱신하고 있어요.' });
      await py.runPythonAsync(data.code, { filename: 'my_classifier.py' });
      await py.runPythonAsync(${JSON.stringify(TRAIN_PYTHON)}, { filename: 'train.py' });
      // Validation is introduced only after training. Test photos stay in the main page until requested.
      py.globals.set('validation_json', JSON.stringify({ valX: data.dataset.valX, valY: data.dataset.valY }));
      const result = await py.runPythonAsync(${JSON.stringify(EVALUATE_PYTHON)}, { filename: 'validate.py' });
      trained = true;
      self.postMessage({ type: 'trained', result: JSON.parse(result) });
    } else if (data.action === 'restore') {
      trained = false;
      self.postMessage({ type: 'status', text: '저장한 모델의 실행 환경을 준비하고 있어요. 재학습하지 않아요.' });
      const { loadPyodide } = await import('https://cdn.jsdelivr.net/pyodide/v314.0.7/full/pyodide.mjs');
      py = await loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/' });
      py.setStdout({ batched: log }); py.setStderr({ batched: log });
      await py.loadPackage(['numpy', 'cloudpickle']);
      await py.runPythonAsync(${JSON.stringify(SCORING_PYTHON)});
      py.globals.set('model_json', JSON.stringify(data.predictor));
      const result = await py.runPythonAsync(${JSON.stringify(RESTORE_MODEL_PYTHON)}, { filename: 'restore_model.py' });
      trained = true;
      self.postMessage({ type: 'restored', result: JSON.parse(result) });
    } else if (data.action === 'save') {
      if (!trained) throw new Error('먼저 모델을 학습하거나 불러와 주세요.');
      py.setStdout({ batched: log }); py.setStderr({ batched: log });
      await py.loadPackage('cloudpickle');
      const result = await py.runPythonAsync(${JSON.stringify(EXPORT_MODEL_PYTHON)}, { filename: 'save_model.py' });
      self.postMessage({ type: 'exported', result: JSON.parse(result) });
    } else {
      if (!trained) throw new Error('먼저 모델을 학습해 주세요.');
      py.setStdout({ batched: log }); py.setStderr({ batched: log });
      py.globals.set('batch_json', JSON.stringify(data.batch));
      const script = data.action === 'test' ? ${JSON.stringify(TEST_PYTHON)} : ${JSON.stringify(PREDICT_PYTHON)};
      const result = await py.runPythonAsync(script, { filename: 'new_photos.py' });
      self.postMessage({ type: data.action === 'test' ? 'tested' : 'predicted', result: JSON.parse(result) });
    }
  } catch (error) {
    self.postMessage({ type: 'error', text: String(error.message || error).slice(-6000) });
  } finally { busy = false; }
};`;
  return new Response(source, { headers: {
    "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; script-src https://cdn.jsdelivr.net 'wasm-unsafe-eval' 'unsafe-eval'; connect-src https://cdn.jsdelivr.net; worker-src 'none'",
  } });
}
