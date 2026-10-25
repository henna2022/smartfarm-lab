// The same Python sources run in Pyodide and in the exported Jupyter notebook.
export const STARTER_PYTHON = `import numpy as np

# 한 번에 하나씩 바꾸며 결과를 비교하세요.
epochs = 60
learning_rate = 0.5

# X_train: 사진 100장의 특징, y_train: 정답 (0=건강, 1=병해)
# 검증 사진은 아래 학습 함수에 전달하지 않아요.
def train(X_train, y_train):
    if not 1 <= epochs <= 500:
        raise ValueError("epochs는 1~500으로 설정하세요.")
    if not 0 < learning_rate <= 5:
        raise ValueError("learning_rate는 0 초과 5 이하로 설정하세요.")

    # 사진마다 특징 벡터의 길이를 1로 맞춰요.
    def normalize(X):
        return X / np.maximum(np.linalg.norm(X, axis=1, keepdims=True), 1e-8)

    def softmax(scores):
        exp = np.exp(scores - scores.max(axis=1, keepdims=True))
        return exp / exp.sum(axis=1, keepdims=True)

    X = normalize(X_train)
    target = np.eye(2)[y_train]
    W = np.zeros((X.shape[1], 2))
    b = np.zeros(2)
    history = []

    for epoch in range(epochs):
        scores = softmax(X @ W + b)
        loss = -np.mean(np.log(np.maximum(scores[np.arange(len(X)), y_train], 1e-8)))
        history.append(float(loss))
        # 경사 하강법: 오차를 줄이는 방향으로 가중치 갱신
        error = (scores - target) / len(X)
        W -= learning_rate * (X.T @ error)
        b -= learning_rate * error.sum(axis=0)
        if epoch == 0 or (epoch + 1) % 10 == 0 or epoch + 1 == epochs:
            print(f"epoch {epoch + 1:3d} | 학습 loss {loss:.4f}")

    def predict(X_new):
        return softmax(normalize(X_new) @ W + b)

    # 학습된 분류 함수와 실제 손실 기록을 반환해요.
    return predict, history
`;

export const PREPARE_PYTHON = `import json
import numpy as np
dataset = json.loads(dataset_json)
X_train = np.asarray(dataset["trainX"], dtype=float)
y_train = np.asarray(dataset["trainY"], dtype=int)
if X_train.shape != (100, 1280) or sorted(y_train.tolist()) != [0]*50 + [1]*50:
    raise ValueError("학습 사진은 건강 50장, 병해 50장이어야 해요.")
`;

export const SCORING_PYTHON = `import json
import numpy as np
def checked_scores(X):
    scores = np.asarray(predict(X.copy()), dtype=float)
    if scores.shape != (len(X), 2) or not np.all(np.isfinite(scores)):
        raise ValueError("predict는 사진 수 × 2 크기의 유한한 분류 점수를 반환해야 해요.")
    if np.any(scores < 0) or np.any(scores > 1) or not np.allclose(scores.sum(axis=1), 1):
        raise ValueError("각 사진의 분류 점수는 0~1이며 합이 1이어야 해요.")
    return scores

def evaluate_batch(X, y):
    if X.shape != (100, 1280) or sorted(y.tolist()) != [0]*50 + [1]*50:
        raise ValueError("평가 사진은 건강 50장, 병해 50장이어야 해요.")
    scores = checked_scores(X)
    predicted = scores.argmax(axis=1)
    matrix = np.zeros((2, 2), dtype=int)
    for actual, prediction in zip(y, predicted):
        matrix[actual, prediction] += 1
    return {"correct": int((predicted == y).sum()), "total": len(y),
            "confusion": matrix.tolist(), "predictions": predicted.tolist(), "scores": scores.tolist()}
`;

export const TRAIN_PYTHON = `
# 아직 검증·시험 사진은 Python에 전달되지 않았어요.
predict, history = train(X_train.copy(), y_train.copy())
losses = np.asarray(history, dtype=float)
if losses.ndim != 1 or not 1 <= len(losses) <= 500 or not np.all(np.isfinite(losses)) or np.any(losses < 0):
    raise ValueError("history에는 1~500개의 유한한 음이 아닌 손실값을 담아 주세요.")

${SCORING_PYTHON}

train_evaluation = evaluate_batch(X_train, y_train)
`;

export const EVALUATE_PYTHON = `
validation = json.loads(validation_json)
X_val = np.asarray(validation["valX"], dtype=float)
y_val = np.asarray(validation["valY"], dtype=int)
val_evaluation = evaluate_batch(X_val, y_val)
result = {
    "trainCorrect": train_evaluation["correct"], "trainTotal": train_evaluation["total"],
    "valCorrect": val_evaluation["correct"], "valTotal": val_evaluation["total"],
    "losses": losses.tolist(), "confusion": val_evaluation["confusion"],
    "predictions": val_evaluation["predictions"], "scores": val_evaluation["scores"]
}
print(f"학습 {result['trainCorrect']}/{result['trainTotal']} · 검증 {result['valCorrect']}/{result['valTotal']}")
print("학습 정확도는 새 사진 성능이 아니며, 검증은 설정 비교에 사용하는 점수입니다.")
json.dumps(result, allow_nan=False)
`;

export const TEST_PYTHON = `
test_batch = json.loads(batch_json)
X_test = np.asarray(test_batch["X"], dtype=float)
y_test = np.asarray(test_batch["y"], dtype=int)
# train을 다시 호출하지 않고, 현재 학습된 predict로만 평가합니다.
test_result = evaluate_batch(X_test, y_test)
print(f"새 사진 시험 {test_result['correct']}/{test_result['total']} · 가중치 갱신 없음")
json.dumps(test_result, allow_nan=False)
`;
export const PREDICT_PYTHON = `
new_photo = np.asarray(json.loads(batch_json)["X"], dtype=float)
if new_photo.shape != (1, 1280):
    raise ValueError("새 사진 한 장의 특징이 필요해요.")
new_scores = checked_scores(new_photo)[0]
json.dumps({"label": int(new_scores.argmax()), "scores": new_scores.tolist()}, allow_nan=False)
`;

export type PhotoSource = { kind: "example" | "upload"; sourceId?: string; url?: string };
export type PythonDataset = {
  trainX: number[][]; trainY: number[]; valX: number[][]; valY: number[];
  trainFiles: string[]; valFiles: string[]; trainSources?: PhotoSource[]; valSources?: PhotoSource[];
};
export type PhotoBatch = { X: number[][]; y: number[]; files: string[]; sources?: PhotoSource[] };
export type Evaluation = { correct: number; total: number; confusion: number[][]; predictions: number[]; scores: number[][] };
export type PythonResult = {
  trainCorrect: number; trainTotal: number; valCorrect: number; valTotal: number; losses: number[];
  confusion: number[][]; predictions: number[]; scores: number[][];
};
export type Prediction = { label: number; scores: number[] };

export function createNotebook(data: PythonDataset, code: string, test?: PhotoBatch) {
  const markdown = (source: string) => ({ cell_type: "markdown", metadata: {}, source });
  const cell = (source: string) => ({ cell_type: "code", metadata: {}, source, execution_count: null, outputs: [] });
  // JSON strings are decoded by Python json.loads, not interpolated as Python objects.
  const jsonVariable = (name: string, value: unknown) => `${name} = ${JSON.stringify(JSON.stringify(value))}\n`;
  return {
    nbformat: 4, nbformat_minor: 5,
    metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python" } },
    cells: [
      markdown("# 예제·내 잎 사진으로 학습하는 Python 분류기\nJupyter·Colab에서 순서대로 실행하세요. 로컬 준비: `python -m pip install numpy notebook`, 실행: `jupyter notebook`.\n\n선택한 사진의 파일명·추출 특징·정답·출처 구분과 코드가 들어 있습니다. sources의 example은 기본 예제, upload는 직접 올린 사진입니다. 기본 예제는 기존 AI Hub 153/71451 딸기 잎 교육자료이며, 일부 학습 사진은 같은 원본에서 잘라낸 크롭입니다. 초기 정상 16개는 개별 원본 매핑이 불완전합니다. 농장·개체·촬영일 독립성을 보장하지 않으며 다른 미션이나 반복 실험에서 이미 본 사진일 수 있습니다. 원본 사진이나 모델 가중치 저장 파일은 아닙니다. 다른 사람에게 공유하기 전에 내용을 확인하세요.\n\n사진을 방향 보정·224×224 변환한 뒤 고정 MobileNet V2(050/224)에서 추출한 1280개 특징입니다. 분류기의 가중치 학습과 평가는 Python/NumPy로 수행합니다. 학습·검증 각각 100장(건강 50/병해 50)이며, 시험도 별도의 100장입니다. 정확도는 정답 수/실제 평가 수로 계산합니다. 100%도 가능하지만 실제 농장 전체 성능을 보장하지 않습니다. 비슷한 잎·연속 촬영은 직접 분리해야 합니다. 검증 또는 시험 결과를 보고 코드를 개선했다면 그 사진은 더 이상 독립적인 최종 시험셋이 아닙니다."),
      cell(jsonVariable("dataset_json", { trainX: data.trainX, trainY: data.trainY, trainFiles: data.trainFiles, trainSources: data.trainSources }) + PREPARE_PYTHON),
      markdown("## 1. 학습 사진 100장으로 가중치 갱신\nepochs 또는 learning_rate를 한 번에 하나씩 바꾸세요."),
      cell(code + "\n" + TRAIN_PYTHON),
      markdown("## 2. 검증 사진 100장\n가중치를 갱신하지 않습니다. 행=정답, 열=예측. 0=건강, 1=병해."),
      cell(jsonVariable("validation_json", { valX: data.valX, valY: data.valY, valFiles: data.valFiles, valSources: data.valSources }) + EVALUATE_PYTHON + '\nprint("검증 혼동 행렬:", result["confusion"])'),
      ...(test ? [markdown("## 3. 별도 시험 사진 100장\n같은 predict로 평가하며 train은 다시 호출하지 않습니다. 이 결과를 보고 설정을 수정하면 이후에는 새로운 시험 사진이 필요합니다."), cell(jsonVariable("batch_json", test) + TEST_PYTHON + '\nprint("시험 혼동 행렬:", test_result["confusion"])')] : []),
    ].map((entry, i) => ({ ...entry, id: `smartfarm-${i}` })),
  };
}
