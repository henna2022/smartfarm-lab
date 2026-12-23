// ━━━ STEP 2 학습 코드 train.py (Pyodide 안 진짜 Python + NumPy) ━━━
//   lib/pyTrain.ts 가 이 원문을 Worker 의 Python 에 그대로 실행시키고, STEP 2 ④ 「학습 코드 보기」가 같은 원문을 보여 준다.
//   구조·학습 방식은 lib/trainer.ts createHead() 와 같다 — 1280 → 64(ReLU) → dropout 0.25 → 클래스 수(softmax),
//   categorical cross-entropy, Adam(β1 0.9 · β2 0.999 · ε 1e-7, TensorFlow.js 기본값), 배치 16, epoch 마다 섞기.
//   학습이 끝난 가중치는 tfjs 헤드에 그대로 옮겨 ⑤ 채점부터 대결까지 같은 모델을 쓴다(lib/trainer.ts trainHead).
export const TRAIN_PY = `import numpy as np

# 사진 특징 1280개 -> 은닉층 64칸(ReLU) -> 클래스마다 확률(softmax)
HIDDEN = 64
BATCH_SIZE = 16   # 사진 16장마다 가중치를 한 번 고쳐요
DROPOUT = 0.25    # 학습할 때 은닉층 칸의 25%를 무작위로 꺼서 외우기를 줄여요
BETA1, BETA2, EPS = 0.9, 0.999, 1e-7  # Adam 설정


class Model:
    def __init__(self, n_features, n_classes, learning_rate):
        self.rng = np.random.default_rng()
        self.learning_rate = learning_rate

        def glorot(n_in, n_out):
            limit = np.sqrt(6 / (n_in + n_out))
            return self.rng.uniform(-limit, limit, (n_in, n_out)).astype(np.float32)

        self.params = [
            glorot(n_features, HIDDEN), np.zeros(HIDDEN, np.float32),
            glorot(HIDDEN, n_classes), np.zeros(n_classes, np.float32),
        ]
        self.m = [np.zeros_like(p) for p in self.params]
        self.v = [np.zeros_like(p) for p in self.params]
        self.step = 0

    def forward(self, X, training=False):
        W1, b1, W2, b2 = self.params
        h = np.maximum(X @ W1 + b1, 0)
        keep = None
        if training:
            keep = (self.rng.random(h.shape) >= DROPOUT) / (1 - DROPOUT)
            h = h * keep
        z = h @ W2 + b2
        z = z - z.max(axis=1, keepdims=True)
        p = np.exp(z)
        return h, keep, p / p.sum(axis=1, keepdims=True)

    def evaluate(self, X, y):
        p = self.forward(X)[2]
        loss = -np.log(np.clip(p[np.arange(len(y)), y], 1e-7, 1 - 1e-7)).mean()
        acc = (p.argmax(axis=1) == y).mean()
        return float(loss), float(acc)

    def train_one_epoch(self, X, y):
        order = self.rng.permutation(len(X))
        total_loss = total_correct = 0.0
        for start in range(0, len(X), BATCH_SIZE):
            idx = order[start:start + BATCH_SIZE]
            xb, yb = X[idx], y[idx]
            h, keep, p = self.forward(xb, training=True)
            total_loss -= np.log(np.clip(p[np.arange(len(yb)), yb], 1e-7, 1 - 1e-7)).sum()
            total_correct += (p.argmax(axis=1) == yb).sum()

            # 역전파: 손실을 줄이는 방향(기울기)을 뒤에서부터 구해요
            W1, b1, W2, b2 = self.params
            p_true = p[np.arange(len(yb)), yb]
            dz = p.copy()
            dz[np.arange(len(yb)), yb] -= 1
            # 손실은 확률을 1e-7 ~ 1-1e-7 로 잘라 계산해요(Keras와 같은 정의). 잘린 사진은 기울기가 0이에요
            dz *= ((p_true > 1e-7) & (p_true < 1 - 1e-7))[:, None]
            dz /= len(yb)
            dh = (dz @ W2.T) * keep * (h > 0)
            self.adam([xb.T @ dh, dh.sum(axis=0), h.T @ dz, dz.sum(axis=0)])
        return float(total_loss / len(X)), float(total_correct / len(X))

    def adam(self, grads):
        self.step += 1
        for i, g in enumerate(grads):
            self.m[i] = BETA1 * self.m[i] + (1 - BETA1) * g
            self.v[i] = BETA2 * self.v[i] + (1 - BETA2) * g * g
            m_hat = self.m[i] / (1 - BETA1 ** self.step)
            v_hat = self.v[i] / (1 - BETA2 ** self.step)
            self.params[i] -= (self.learning_rate * m_hat / (np.sqrt(v_hat) + EPS)).astype(np.float32)
`;
