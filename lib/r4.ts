// ━━━ R4 지표: 사전·사후 문항(학생 화면용, 정답 없음)과 준비시간 항목 ━━━
//   정답은 서버 파일(lib/server/v2/assessment.ts)에만 둔다. 문장을 고치면 ITEM_SET 이름을 바꿔 옛 응답과 섞지 않는다.
//   설계: Desktop/MAKENEW/스마트팜/개발/설계/R4_사전사후문항(2026.11) 2절. 모든 문항 끝에 「모르겠어요」(번호 4)가 붙는다.

export const ITEM_SET = "r4-v1";
export const UNKNOWN = 4;
export const UNKNOWN_LABEL = "모르겠어요";

export interface Item {
  q: string;
  options: [string, string, string, string];
  concept: string; // 선생님 요약 표의 문항 이름
  code?: boolean; // 보기를 고정폭 글꼴로
}

export const ITEMS: Item[] = [
  { concept: "인증키", q: "인증키를 .env.local 파일에 적는 한 줄로 알맞은 것은?", code: true,
    options: ["kma_service_key = abc123", "KMA-SERVICE-KEY: abc123;", "KMA_SERVICE_KEY=abc123", "\"KMA_SERVICE_KEY\"=\"abc123\""] },
  { concept: "epoch", q: "학습 설정 epochs: 15 의 뜻은?",
    options: ["학습 사진 전체를 처음부터 끝까지 15번 본다", "사진 15장만 골라 학습한다", "15초 동안 학습한다", "정확도 15%가 되면 멈춘다"] },
  { concept: "오탐", q: "병든 잎을 찾는 AI가 건강한 잎 3장을 「병」이라고 판정했다. 이 3장은?",
    options: ["정탐", "오탐", "놓침", "판단보류"] },
  { concept: "판단보류", q: "AI 신뢰도가 기준(75%)보다 낮게 나왔다. 가장 안전한 처리는?",
    options: ["점수가 가장 높은 답으로 확정한다", "기준을 낮춰 어떻게든 판정한다", "신뢰도를 정답일 확률로 보고 그대로 알린다", "판정하지 않고 사람이 다시 확인한다"] },
  { concept: "데이터 편향", q: "시험 정확도가 98%인 AI가 농장에서 새로 찍은 잎은 자주 틀렸다. 가장 그럴듯한 까닭은?",
    options: ["시험 사진이 너무 많았다", "새 사진이 너무 선명했다", "학습·시험 사진이 같은 방식으로 찍혀 병 대신 구도를 배웠다", "판단보류 기준이 너무 높았다"] },
  { concept: "UPDATE", q: "데이터베이스 표에 이미 있는 줄의 값(예: LCD 이름)을 바꾸는 명령은?",
    options: ["SELECT", "UPDATE", "INSERT", "DELETE"] },
  { concept: "GPIO", q: "이 키트에서 18번 핀이 LED를 켜는 까닭은?",
    options: ["18이라는 번호가 LED를 뜻해서", "모든 보드에서 18번은 LED로 정해져 있어서", "핀 번호가 클수록 전기가 세서", "LED를 18번 핀에 연결했고 프로그램이 그 핀을 LED로 쓰기 때문에"] },
  { concept: "기준값", q: "「흙 수분이 40%보다 낮으면 물을 준다」에서 40을 70으로 바꾸면?",
    options: ["물을 더 자주 준다", "물을 덜 자주 준다", "한 번에 주는 물이 늘어난다", "달라지는 것이 없다"] },
];

export type Phase = "pre" | "post";

/** 첫 수업 준비시간 항목(T-07). 합계가 prep_logs.minutes */
export const PREP_PARTS = [
  { key: "read", name: "교안·설명서 읽기" },
  { key: "training", name: "연수" },
  { key: "kit", name: "키트 설치·점검" },
  { key: "rehearsal", name: "리허설(테스트 모드)" },
  { key: "other", name: "기타" },
] as const;
export type PrepPart = (typeof PREP_PARTS)[number]["key"];
