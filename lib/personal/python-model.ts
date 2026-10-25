import type { PythonResult } from "./python-curriculum";

export const MODEL_RUNTIME = "pyodide-314.0.7/cloudpickle-3.1.2";
export const MODEL_FEATURES = "mobilenet-v2-050-224/rgb-0-1/stretch224/v1";
export type SerializedPredictor = { pickle: string; probe: { X: number[][]; scores: number[][] } };
export type SavedPythonModel = {
  schema: 1; id: string; name: string; savedAt: string;
  runtime: typeof MODEL_RUNTIME; features: typeof MODEL_FEATURES;
  predictor: SerializedPredictor; code: string; result: PythonResult;
  trainIds: string[]; valIds: string[]; seenTestIds: string[]; digest: string;
};

// Only locally generated snapshots are supported. There is no external pickle import UI.
export const EXPORT_MODEL_PYTHON = `import base64
import cloudpickle
if cloudpickle.__version__ != "3.1.2":
    raise ValueError("모델 저장 환경 버전이 맞지 않아요.")
_model_probe = X_val[:3].copy() if "X_val" in globals() else np.asarray(_saved_model["probe"]["X"], dtype=float)
_model_before = checked_scores(_model_probe)
_model_bytes = cloudpickle.dumps(predict, protocol=5)
if len(_model_bytes) > 6 * 1024 * 1024:
    raise ValueError("모델이 너무 커요. 6MB 이하의 분류기를 저장할 수 있어요.")
_model_copy = cloudpickle.loads(_model_bytes)
_model_after = np.asarray(_model_copy(_model_probe.copy()), dtype=float)
if _model_after.shape != _model_before.shape or not np.allclose(_model_after, _model_before, rtol=1e-6, atol=1e-7):
    raise ValueError("저장한 모델의 예측이 달라져요. 무작위로 결과를 바꾸거나 저장할 수 없는 상태를 쓰는 predict인지 확인해 주세요.")
json.dumps({"pickle": base64.b64encode(_model_bytes).decode("ascii"), "probe": {"X": _model_probe.tolist(), "scores": _model_before.tolist()}}, allow_nan=False)
`;
export const RESTORE_MODEL_PYTHON = `import base64
import cloudpickle
if cloudpickle.__version__ != "3.1.2":
    raise ValueError("모델을 저장한 환경과 현재 환경이 달라요.")
_saved_model = json.loads(model_json)
predict = cloudpickle.loads(base64.b64decode(_saved_model["pickle"], validate=True))
if not callable(predict):
    raise ValueError("저장된 분류기를 읽을 수 없어요.")
_restored_scores = checked_scores(np.asarray(_saved_model["probe"]["X"], dtype=float))
if not np.allclose(_restored_scores, np.asarray(_saved_model["probe"]["scores"], dtype=float), rtol=1e-6, atol=1e-7):
    raise ValueError("저장 당시와 예측 결과가 달라요. 다시 학습해 주세요.")
print("저장한 가중치와 분류 함수를 복원했어요. train은 실행하지 않았어요.")
json.dumps({"restored": True})
`;
