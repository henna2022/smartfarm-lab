// ━━━ 서버 전용 · 챕터 끝 복습 문항 정답·채점(설계안 14-4). 문항 문장은 lib/review.ts ━━━
import { REVIEW, REVIEW_STEPS, type ReviewStep, type ReviewText } from "../../review";

const KEY: Record<ReviewStep, number[]> = { weather: [1, 2, 0], ai: [1, 3, 0], sensor: [2, 1, 3], auto: [0, 1, 2] };

export const isReviewStep = (v: unknown): v is ReviewStep => REVIEW_STEPS.includes(v as ReviewStep);

/** 앞 count 문항의 답(0~3 정수)만 받는다. 맞으면 { correct, total, key }, 아니면 null */
export function gradeReview(step: ReviewStep, answers: unknown, count: number) {
  const n = Math.min(count, REVIEW[step].length);
  if (!Array.isArray(answers) || answers.length !== n || !answers.every((a) => Number.isInteger(a) && a >= 0 && a <= 3)) return null;
  const key = KEY[step].slice(0, n);
  return { correct: answers.filter((a, i) => a === key[i]).length, total: n, key };
}

export const reviewKey = (step: ReviewStep, n: number) => KEY[step].slice(0, n);
export const reviewExplain = (step: ReviewStep, n: number) => EXPLAIN[step].slice(0, n);

// 틀렸을 때 보이는 해설 [한국어, 영어]. 정답이 드러나므로 낸 뒤에만 응답에 싣는다
const EXPLAIN: Record<ReviewStep, ReviewText[]> = {
  weather: [
    [
      "인증키는 출입증처럼 주인을 가려요. 누가 쓰든 사용량과 책임은 키 주인에게 남아요.",
      "A key identifies its owner like an ID badge. Whoever uses it, the usage and responsibility stay with the owner.",
    ],
    [
      ".env.local 은 비밀 값만 모아 두는 파일이에요. 코드를 친구와 나눠도 키는 내 PC 에 남아요.",
      ".env.local holds only secret values. Even if you share the code, the key stays on your PC.",
    ],
    [
      "물음표부터는 쿼리스트링이에요. 이름=값 을 & 로 이어 서버에 조건을 알려 줘요.",
      "From the question mark on is the query string: name=value pairs joined by & that tell the server what you want.",
    ],
  ],
  ai: [
    [
      "검증 사진은 학습에 넣지 않아요. 그래서 검증 정확도가 「처음 보는 사진」에서의 실력을 보여 줘요.",
      "Validation photos are kept out of training, so validation accuracy shows how it does on photos it has never seen.",
    ],
    [
      "반복을 너무 늘리면 학습 사진의 겉모습까지 외워 새 사진에서 더 틀려요. 이것을 과적합이라고 해요.",
      "Too many epochs make the model memorise the training photos, so it gets new photos wrong more often. That is overfitting.",
    ],
    [
      "한 가지 방식으로만 찍은 사진으로 배우면 병 대신 구도나 배경을 배울 수 있어요. 골고루 넣으면 그런 치우침이 줄어요.",
      "Photos taken one way can teach the model the framing or background instead of the disease. Variety reduces that bias.",
    ],
  ],
  sensor: [
    [
      "WHERE 는 조건에 맞는 줄만 고르게 해요. 여기서는 내 보드(esp32-07)의 측정값만 가져와요.",
      "WHERE keeps only rows that match the condition. Here it fetches only your board's (esp32-07) readings.",
    ],
    [
      "DESC 는 큰 값(최근 시각)부터 내림차순, LIMIT 5 는 앞에서 5줄만이에요.",
      "DESC sorts from the largest (most recent time) down, and LIMIT 5 keeps the first five rows.",
    ],
    [
      "보드는 인터넷으로 자기 줄을 주기적으로 읽어요. 그래서 DB 값만 바꿔도 잠시 뒤 LCD 가 따라 바뀌어요.",
      "The board regularly reads its own row over the internet, so changing the database value updates the LCD shortly after.",
    ],
  ],
  auto: [
    [
      "기준값은 켜고 끄는 경계예요. 경계를 낮추면 더 낮은 온도에서도 조건을 넘어 팬이 켜져요.",
      "The threshold is the on/off boundary. Lowering it means the condition is met at lower temperatures, so the fan turns on sooner.",
    ],
    [
      "보드는 측정값을 기준값과 비교해 기계를 켜고 꺼요. 사람이 하던 판단을 규칙으로 맡긴 것이에요.",
      "The board compares each reading with the threshold and switches devices on or off: a rule doing what a person used to decide.",
    ],
    [
      "보드는 저장된 기준값을 읽어 와 다음 측정부터 그 값으로 비교해요.",
      "The board reads the saved threshold and compares with it from the next measurement on.",
    ],
  ],
};
