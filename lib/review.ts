// ━━━ 챕터 끝 복습 문항(학습 성장 설계안 14-4): STEP 마다 3문항, 2시간판은 앞 2문항. 학생 화면용, 정답 없음 ━━━
//   정답과 해설(해설을 읽으면 정답이 보이므로)은 서버 파일(lib/server/v2/review.ts)에만, 낸 뒤 응답으로 받는다. R4 사전·사후(lib/r4.ts)와 같은 개념을 다른 문장·보기로 묻는다
//   (사후 문항을 그대로 쓰면 사후 점수가 외운 점수가 된다). 문장을 고치면 REVIEW_SET 이름을 바꿔 옛 응답과 섞지 않는다.

export const REVIEW_SET = "rv-v1";
export const REVIEW_STEPS = ["weather", "ai", "sensor", "auto"] as const;
export type ReviewStep = (typeof REVIEW_STEPS)[number];

type T = [string, string]; // [한국어, 영어]
export type ReviewText = T;
export interface ReviewItem {
  concept: T;
  q: T;
  options: [T, T, T, T];
}

export const REVIEW: Record<ReviewStep, ReviewItem[]> = {
  weather: [
    {
      concept: ["인증키", "API key"],
      q: ["공공데이터 인증키를 친구에게 빌려주면 안 되는 까닭은?", "Why shouldn't you lend your public-data API key to a friend?"],
      options: [
        ["키는 한 번만 쓸 수 있어서", "A key can be used only once"],
        ["친구가 쓴 요청도 내 키의 사용량과 책임으로 남아서", "Your friend's requests count against your key and you are responsible"],
        ["빌려주면 날씨가 틀리게 와서", "The weather comes back wrong"],
        ["키가 바로 만료돼서", "The key expires right away"],
      ],
    },
    {
      concept: [".env.local", ".env.local"],
      q: ["인증키를 코드가 아니라 .env.local 파일에 두는 까닭은?", "Why keep the key in .env.local instead of in the code?"],
      options: [
        ["파일이 작아 실행이 빨라져서", "The file is small, so things run faster"],
        ["인터넷 없이도 날씨를 받으려고", "To get weather without the internet"],
        ["코드를 나눠 봐도 키는 따라가지 않게 비밀 값을 따로 두려고", "To keep secrets apart so sharing the code does not share the key"],
        ["화면에 키가 크게 보이게 하려고", "To show the key in large type on screen"],
      ],
    },
    {
      concept: ["쿼리스트링", "Query string"],
      q: ["날씨 API 주소에서 물음표(?) 뒤의 serviceKey=…&nx=60 같은 부분은?", "In the weather API address, what is the part after ? such as serviceKey=…&nx=60?"],
      options: [
        ["요청에 붙여 보내는 값들(쿼리스트링)", "Values sent along with the request (query string)"],
        ["서버 컴퓨터의 이름(호스트)", "The server's name (host)"],
        ["서버가 돌려준 날씨 결과", "The weather result the server returned"],
        ["주소를 여는 규칙(프로토콜)", "The rule for opening the address (protocol)"],
      ],
    },
  ],
  ai: [
    {
      concept: ["검증 데이터", "Validation data"],
      q: ["사진을 학습용과 검증용으로 나누는 까닭은?", "Why split the photos into training and validation sets?"],
      options: [
        ["학습을 두 배 빠르게 하려고", "To train twice as fast"],
        ["학습에 쓰지 않은 사진으로 처음 보는 사진도 맞히는지 확인하려고", "To check, with unseen photos, whether it gets new photos right"],
        ["사진이 더 많아 보이게 하려고", "To make it look like there are more photos"],
        ["정확도를 100% 로 맞추려고", "To force the accuracy to 100%"],
      ],
    },
    {
      concept: ["과적합", "Overfitting"],
      q: ["반복(epoch)을 늘렸더니 학습 사진은 더 잘 맞히는데 검증 정확도는 떨어졌다. 무슨 일일까?", "With more epochs it gets the training photos right more often, but validation accuracy drops. What happened?"],
      options: [
        ["사진이 부족해 학습이 아예 안 됐다", "There were too few photos to learn anything"],
        ["판단보류가 늘었다", "The model said Not sure more often"],
        ["컴퓨터가 느려졌다", "The computer slowed down"],
        ["학습 사진만 외우기 시작했다(과적합)", "It started memorising the training photos (overfitting)"],
      ],
    },
    {
      concept: ["데이터 다양성", "Data variety"],
      q: ["빛·각도·배경이 다른 사진을 골고루 넣어 학습하면 좋은 점은?", "What do you gain by training on photos with varied light, angle and background?"],
      options: [
        ["처음 보는 환경에서 찍은 사진도 덜 틀린다", "It makes fewer mistakes on photos from new settings"],
        ["학습이 빨리 끝난다", "Training finishes sooner"],
        ["사진 수를 줄일 수 있다", "You can use fewer photos"],
        ["판단보류가 없어진다", "The model never says Not sure"],
      ],
    },
  ],
  sensor: [
    {
      concept: ["WHERE", "WHERE"],
      q: ["SELECT … FROM public.sensor_readings WHERE device_id = 'esp32-07' 에서 WHERE 의 일은?", "In SELECT … FROM public.sensor_readings WHERE device_id = 'esp32-07', what does WHERE do?"],
      options: [
        ["가져올 줄 수를 정한다", "Sets how many rows to fetch"],
        ["표 이름을 정한다", "Names the table"],
        ["가져올 줄을 고르는 조건을 단다", "Adds the condition that picks which rows"],
        ["줄을 정렬한다", "Sorts the rows"],
      ],
    },
    {
      concept: ["ORDER BY·LIMIT", "ORDER BY·LIMIT"],
      q: ["ORDER BY created_at DESC LIMIT 5 로 가져오는 것은?", "What does ORDER BY created_at DESC LIMIT 5 fetch?"],
      options: [
        ["가장 오래된 측정값 5줄", "The 5 oldest readings"],
        ["가장 최근 측정값 5줄", "The 5 most recent readings"],
        ["5번째 줄 하나", "Only the 5th row"],
        ["5초마다 새로 읽은 값", "A value re-read every 5 seconds"],
      ],
    },
    {
      concept: ["보드와 DB", "Board and database"],
      q: ["UPDATE 로 lcd_name 을 바꾸면 보드 LCD 가 바뀌는 까닭은?", "Why does the board's LCD change after you UPDATE lcd_name?"],
      options: [
        ["DB 와 보드가 전선으로 이어져 있어서", "The database is wired to the board"],
        ["LCD 가 스스로 인터넷을 봐서", "The LCD checks the internet by itself"],
        ["내 PC 가 USB 로 글자를 보내서", "Your PC sends the text over USB"],
        ["보드가 몇 초마다 서버에 내 줄을 물어 새 값을 읽어 가서", "The board asks the server for its row every few seconds and reads the new value"],
      ],
    },
  ],
  auto: [
    {
      concept: ["기준값", "Threshold"],
      q: ["「온도가 28도보다 높으면 팬을 켠다」에서 28 을 25 로 낮추면?", "In 'turn the fan on above 28 degrees', what happens if you lower 28 to 25?"],
      options: [
        ["팬이 더 낮은 온도에서부터 켜진다", "The fan starts at a lower temperature"],
        ["팬이 덜 켜진다", "The fan runs less often"],
        ["팬이 더 빨리 돈다", "The fan spins faster"],
        ["달라지는 것이 없다", "Nothing changes"],
      ],
    },
    {
      concept: ["자동 판단", "Automatic decision"],
      q: ["자동 모드에서 보드가 물을 줄지 정할 때 쓰는 것은?", "In auto mode, what does the board use to decide whether to water?"],
      options: [
        ["정해진 시각", "A fixed time of day"],
        ["방금 잰 흙 수분과 내가 정한 기준값", "The soil moisture it just measured and the threshold you set"],
        ["오늘 날씨 예보만", "Only today's forecast"],
        ["선생님이 누른 단추", "A button your teacher pressed"],
      ],
    },
    {
      concept: ["저장 뒤 적용", "When a change applies"],
      q: ["기준값을 바꿔 저장하면 보드는 언제부터 새 값으로 판단할까?", "After you save a new threshold, when does the board start using it?"],
      options: [
        ["보드를 껐다 켜야", "Only after a restart"],
        ["내일부터", "From tomorrow"],
        ["다음 측정 때부터", "From the next measurement"],
        ["지난 측정까지 거꾸로 다시 계산한다", "It recalculates past measurements"],
      ],
    },
  ],
};

/** 2시간판은 STEP 마다 2문항(설계안 14-9 E3) */
export const reviewCount = (classHours: number | null | undefined) => (classHours === 2 ? 2 : 3);

/** STEP 을 마친 뒤 갈 주소: 그 STEP 복습을 거쳐 next 로 */
export const reviewHref = (step: ReviewStep, next: string) => `/control/review?step=${step}&next=${encodeURIComponent(next)}`;
