"use client";

// ━━━ 마무리 골든벨 퀴즈 (PC 레이아웃, 로컬 채점) ━━━
//   ▸ 4개 스테이션에서 배운 핵심 개념을 10문항으로 되짚어요.
//   ▸ 답을 고르고 "채점하기"를 누르면 자동 채점 + 해설이 공개돼요.
//   ▸ 점수는 방(room)별 실습 상태에 최고 점수로 저장되어 교사확인 화면 배지에도 보여요(다시 풀어 낮게 나와도 남는다).
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  useRoom,
  useRoomState,
  setQuizResult,
  completedCount,
} from "@/lib/sim";
import { fetchStatus, inLab, needs } from "@/lib/v2/assessment";
import { AssessmentForm } from "../AssessmentForm";
import { MyReport } from "../MyReport";
import {
  ConceptCard,
  StepTitle,
  DoneBanner,
  useRequireRoom,
} from "../shared";
import { StationShell } from "../stationShell";
import { useLang } from "@/lib/lang";
import {
  Flag,
  CheckCircle2,
  RotateCcw,
  Lightbulb,
  Target,
  Home,
} from "lucide-react";

// ━━━ 문항 정의 ━━━
type Quiz = {
  type: "ox" | "mc";
  q: string;
  options: string[]; // OX는 ["O", "X"], 객관식은 보기 배열
  answer: string; // 정답(같은 언어의 보기 문자열과 일치해야 채점된다)
  explain: string;
};

const OX: [string, string] = ["O", "X"];

// ━━━ 10문항을 언어별로 완전히 이중화한다. options·answer·explain 모두 그 언어
//     안에서 자기완결적이어야 채점(picked === answer)이 맞는다. ━━━
const QUIZZES_KO: Quiz[] = [
  {
    type: "ox",
    q: "공공데이터 인증키는 다른 사람에게 알려줘도 안전하다.",
    options: OX,
    answer: "X",
    explain: "인증키는 출입증과 같아서 나만 써야 해요.",
  },
  {
    type: "mc",
    q: "AI에게 정답 사진을 여러 번 반복해 보여주는 횟수를 뭐라 할까요?",
    options: ["라벨", "epoch", "loss", "픽셀"],
    answer: "epoch",
    explain: "학습 데이터를 처음부터 끝까지 한 바퀴 보여주는 것을 1 epoch라고 해요.",
  },
  {
    type: "ox",
    q: "epoch를 무한정 늘리면 정확도도 계속 무한정 올라간다.",
    options: OX,
    answer: "X",
    explain: "어느 지점부터는 정확도가 거의 안 오르고, 과적합이 될 수도 있어요.",
  },
  {
    type: "mc",
    q: "건강한 잎을 'AI가 병이라고' 잘못 예측한 것을 무엇이라 할까요?",
    options: ["정탐", "오탐", "놓침", "정확도"], // 「놓침」은 ⑤ 혼동행렬과 같은 수업 용어
    answer: "오탐",
    explain: "오탐(FP)은 병이 아닌데 병이라고 알린 경우예요.",
  },
  {
    type: "mc",
    q: "센서 값을 재서 인터넷으로 DB에 보내는 작은 컴퓨터는?",
    options: ["GPU", "ESP32", "모니터", "스피커"],
    answer: "ESP32",
    explain: "ESP32는 센서 값을 인터넷으로 데이터베이스에 보내는 작은 컴퓨터예요.",
  },
  {
    type: "mc",
    q: "데이터베이스에 이미 있는 줄의 값을 바꾸는 명령은?",
    options: ["INSERT", "UPDATE", "SELECT", "DELETE"], // 수업 약속(키워드는 대문자)과 같게 쓴다
    answer: "UPDATE",
    explain:
      "UPDATE는 이미 있는 줄의 값을 바꾸고, INSERT는 새 줄을 넣어요. STEP 3의 UPDATE ... SET ... WHERE ... 문장이 UPDATE예요.",
  },
  {
    type: "ox",
    q: "핀이 무슨 일을 하는지는 핀 번호가 정한다.",
    options: OX,
    answer: "X",
    explain:
      "핀이 하는 일은 무엇을 연결했는지(배선)와 프로그램이 그 핀을 어떻게 쓰는지가 정해요. 18번이 LED, 19번이 팬, 23번이 펌프인 것도 그렇게 연결하고 프로그램을 짰기 때문이에요. 다만 35번처럼 읽기만 할 수 있는 핀도 있어 칩이 정해 둔 한계도 있어요.",
  },
  {
    type: "ox",
    q: "AI 진단 신뢰도가 75% 미만이면, 앱은 함부로 단정하지 않고 판단을 보류하는 게 안전하다.",
    options: OX,
    answer: "O",
    explain: "확신이 낮으면 보류하고 사람이 다시 확인하는 게 안전해요.",
  },
  {
    // 모든 판(기본·2시간·3시간)에서 하는 STEP 2 「데이터 편향 찾기」 — 익음 확장은 기본판·2시간판에서 안 해서 바꿨다(2026-10-18)
    type: "ox",
    q: "시험 문제 정확도가 높으면, 농장에서 새로 찍은 사진도 항상 잘 맞힌다.",
    options: OX,
    answer: "X",
    explain:
      "시험 문제도 같은 견본에서 골랐다면 같은 편향이 들어 있어 점수만 높게 나올 수 있어요. 데이터 편향 찾기에서 AI는 병 대신 사진을 찍은 구도를 보고 판정했어요.",
  },
  {
    // STEP 4 미니 캡스톤 자동화 — 옛 캡스톤 「자동화 규칙」 문항을 바꿨다(2026-10-21)
    type: "mc",
    q: "STEP 4 '흙 수분이 40%보다 낮으면 물을 줘요'에서 40처럼, 보드가 켤지 말지 가르는 값을 무엇이라 할까요?",
    options: ["기준값", "신뢰도", "epoch", "인증키"],
    answer: "기준값",
    explain: "보드는 측정값을 기준값과 비교해 LED·팬·펌프를 켜고 꺼요. 기준값을 바꿔 저장하면 보드가 다음 측정 때부터 그 값으로 판단해요.",
  },
];

const QUIZZES_EN: Quiz[] = [
  {
    type: "ox",
    q: "It's safe to share your public-data API key with anyone else.",
    options: OX,
    answer: "X",
    explain: "An API key is like an ID badge, so only you should use it.",
  },
  {
    type: "mc",
    q: "What do we call the number of times you show the AI the labeled photos, start to finish, during training?",
    options: ["label", "epoch", "loss", "pixel"],
    answer: "epoch",
    explain: "Showing the training data once, start to finish, is called 1 epoch.",
  },
  {
    type: "ox",
    q: "Increasing the number of epochs without limit keeps raising accuracy without limit.",
    options: OX,
    answer: "X",
    explain: "Past a certain point, accuracy barely rises and the model can overfit.",
  },
  {
    type: "mc",
    q: "What do we call it when the AI wrongly predicts a healthy leaf as diseased?",
    options: ["true positive", "false positive", "miss", "accuracy"],
    answer: "false positive",
    explain: "A false positive (FP) flags a leaf as diseased when it isn't.",
  },
  {
    type: "mc",
    q: "What's the small computer that measures sensor values and sends them to a database over the internet?",
    options: ["GPU", "ESP32", "Monitor", "Speaker"],
    answer: "ESP32",
    explain: "ESP32 is a small computer that sends sensor readings to a database over the internet.",
  },
  {
    type: "mc",
    q: "Which command changes the value of a row that's already in the database?",
    options: ["INSERT", "UPDATE", "SELECT", "DELETE"],
    answer: "UPDATE",
    explain:
      "UPDATE changes a row that already exists; INSERT adds a new row. The UPDATE ... SET ... WHERE ... in STEP 3 was an UPDATE.",
  },
  {
    type: "ox",
    q: "The pin number itself determines what job a pin does.",
    options: OX,
    answer: "X",
    explain:
      "What a pin does is decided by what is connected to it (the wiring) and how the program uses it. Pin 18 is the LED, 19 the fan, and 23 the pump because that's how they were wired and programmed. Some pins, like 35, can only read signals, so the chip sets limits too.",
  },
  {
    type: "ox",
    q: "When the AI diagnosis confidence is below 75%, it's safer for the app to hold judgment instead of stating a firm conclusion.",
    options: OX,
    answer: "O",
    explain: "When confidence is low, it's safer to hold off and let a person double-check.",
  },
  {
    type: "ox",
    q: "If the test-question accuracy is high, the model will always do well on new photos from the farm too.",
    options: OX,
    answer: "X",
    explain:
      "If the test questions come from the same samples, they carry the same bias, so only the score looks high. In Find the bias, the AI judged by how the photos were framed, not by the disease.",
  },
  {
    type: "mc",
    q: "In STEP 4's 'If soil moisture is below 40%, water it', what do we call a value like 40 that decides whether the board switches something on?",
    options: ["Threshold", "Confidence", "epoch", "API key"],
    answer: "Threshold",
    explain: "The board compares each reading with the threshold to switch the LED, fan, and pump. Save a new threshold and the board uses it from the next reading.",
  },
];

const QUIZZES: Record<"ko" | "en", Quiz[]> = { ko: QUIZZES_KO, en: QUIZZES_EN };

const TOTAL = QUIZZES_KO.length;

const QUIZ_PAGE_COPY = {
  ko: {
    section: "마무리",
    title: "마무리 골든벨",
    intro: `오늘 배운 개념 ${TOTAL}문제`,
    bestScore: (score: number, total: number) => `최고 점수 ${score}/${total}`,
    howToTitle: "골든벨, 이렇게 풀어요",
    howToBody: (
      <>
        {TOTAL}문제의 답을 모두 고른 뒤 <b>채점하기</b>를 누르면 점수와 <b>해설</b>이 나와요.
      </>
    ),
    oxPrefix: "O/X · ",
    mcPrefix: "객관식 · ",
    correctAnswer: "✓ 정답",
    myAnswer: "✕ 내 답",
    correctBanner: "정답이에요",
    wrongBanner: (answer: string) => `정답은 '${answer}'`,
    grade: "채점하기",
    retry: "다시 풀기",
    answeredCount: (n: number, total: number) => `${n}/${total} 문제 선택됨`,
    answerAllHint: " · 모두 골라야 채점할 수 있어요",
    thisScore: "이번 점수",
    notGraded: "채점하면 여기에 점수가 나와요",
    toHub: "허브로",
    doneBanner: "골든벨을 마쳤어요.",
    // safeSet이 실패를 알려줬을 때만 쓴다 — 성공 문구를 그대로 보여주면
    // 학생·교사 둘 다 이 점수가 사라진 걸 새로고침 후에야 알게 된다.
    doneBannerFailed: "이 PC에 저장되지 않아 새로고침하면 점수가 사라져요. 선생님께 알려주세요.",
  },
  en: {
    section: "Wrap-up",
    title: "Final Golden Bell Quiz",
    intro: `${TOTAL} questions on today's ideas`,
    bestScore: (score: number, total: number) => `Best score ${score}/${total}`,
    howToTitle: "How to play the Golden Bell",
    howToBody: (
      <>
        Answer all {TOTAL}, then tap <b>Grade it</b> to see your score and <b>explanations</b>.
      </>
    ),
    oxPrefix: "True/False · ",
    mcPrefix: "Multiple choice · ",
    correctAnswer: "✓ Correct",
    myAnswer: "✕ My answer",
    correctBanner: "Correct",
    wrongBanner: (answer: string) => `The answer is '${answer}'`,
    grade: "Grade it",
    retry: "Try again",
    answeredCount: (n: number, total: number) => `${n}/${total} answered`,
    answerAllHint: " · Answer all questions to grade",
    thisScore: "This score",
    notGraded: "Grade to see your score here",
    toHub: "To hub",
    doneBanner: "You finished the Golden Bell.",
    doneBannerFailed: "Not saved on this PC, so the score will disappear on refresh. Please tell your teacher.",
  },
} as const;

/** R4 사후 문항(S-12): 기관 수업이면 골든벨 앞에 먼저. 네 STEP 전이면 확인창(FRD S-04), 취소하면 허브로 */
export default function QuizPage() {
  const router = useRouter();
  const [room] = useRoom();
  const state = useRoomState(room);
  const [gate, setGate] = useState<"checking" | "post" | "report" | "bell">("checking");
  useEffect(() => {
    if (!inLab()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 기관 수업 여부는 브라우저 저장소로만 안다
      setGate("bell");
      return;
    }
    let active = true;
    void fetchStatus().then((status) => {
      if (!active) return;
      if (!needs("post", status)) return setGate("bell");
      if (completedCount(state) < 4 && !window.confirm("아직 끝나지 않은 STEP이 있어요. 마무리할까요?")) return router.replace("/control");
      setGate("post");
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 화면에 들어올 때 한 번
  }, []);
  if (gate === "checking") return null;
  if (gate === "post")
    return (
      <StationShell room={room} state={state}>
        <AssessmentForm phase="post" onDone={() => setGate("report")} />
      </StationShell>
    );
  // 사후를 낸 바로 뒤에만 내 리포트(설계안 14-5, E4: 골든벨 앞)
  if (gate === "report")
    return (
      <StationShell room={room} state={state}>
        <MyReport onDone={() => setGate("bell")} />
      </StationShell>
    );
  return <GoldenBell />;
}

function GoldenBell() {
  const lang = useLang();
  const c = QUIZ_PAGE_COPY[lang];
  const quizzes = QUIZZES[lang];
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);

  // 문항별 선택(보기 문자열). null = 아직 안 고름
  const [picks, setPicks] = useState<(string | null)[]>(() => quizzes.map(() => null));
  const [graded, setGraded] = useState(false);
  // setQuizResult가 실제로 이 PC에 저장했는지 — false면 "저장됨" 문구를 보여주면 안 된다.
  const [savedOk, setSavedOk] = useState(true);
  // 이번 채점 전에 기록이 있었나 — 첫 채점이면 최고 점수 배지가 이번 점수와 같아 숨긴다
  const [hadRecord, setHadRecord] = useState(false);

  // 언어를 퀴즈 도중 바꾸면 picks(선택한 문자열)가 다른 언어의 options 문자열과 더 이상
  // 일치하지 않는다 — 채점이 어긋나므로 lang이 바뀌면 선택·채점 상태를 초기화한다.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lang 전환 시 언어가 섞인 picks·채점 상태를 즉시 무효화하는 설계 의도
    setPicks(quizzes.map(() => null));
    setGraded(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- quizzes는 lang에서 파생되는 상수 배열이라 lang만 감시하면 충분하다
  }, [lang]);

  const answeredAll = picks.every((p) => p !== null);
  const score = picks.filter((p, i) => p === quizzes[i].answer).length;

  const pick = (qi: number, opt: string) => {
    if (graded) return; // 채점 후에는 잠금(다시 풀기로 초기화)
    setPicks((prev) => {
      const next = [...prev];
      next[qi] = opt;
      return next;
    });
  };

  // 채점·다시 풀기는 눌린 버튼 자체를 언마운트한다 — 그러면 포커스가 <body> 로 날아가,
  //   키보드 사용자는 결과를 보려고 헤더부터 10문항을 다시 Tab 해서 내려와야 한다.
  //   결과 패널로 포커스를 옮기고, 그 패널을 낭독에도 싣는다(role="status").
  const scorePanelRef = useRef<HTMLDivElement>(null);
  const firstQuestionRef = useRef<HTMLFieldSetElement>(null);
  const moveFocus = useRef<null | "score" | "first">(null);

  useEffect(() => {
    if (moveFocus.current === "score") scorePanelRef.current?.focus();
    else if (moveFocus.current === "first") firstQuestionRef.current?.focus();
    moveFocus.current = null;
  }, [graded]);

  const grade = () => {
    if (!answeredAll) return;
    moveFocus.current = "score";
    setGraded(true);
    const prev = state.quiz?.total === TOTAL ? state.quiz.score : 0;
    setHadRecord(state.quiz != null);
    setSavedOk(setQuizResult(room, Math.max(score, prev), TOTAL));
  };

  const retry = () => {
    moveFocus.current = "first";
    setPicks(quizzes.map(() => null));
    setGraded(false);
  };

  return (
    <StationShell room={room} state={state}>
      {/* 헤더 (스테이션 톤과 통일) */}
      <div className="flex items-start justify-between gap-4 mb-1">
        <div className="flex items-center gap-3">
          <Flag className="w-8 h-8 text-g1 shrink-0" />
          <div>
            <p className="text-xs font-bold text-g1">{c.section}</p>
            <h2 className="text-2xl font-bold leading-[1.4]">{c.title}</h2>
            <p className="font-medium text-xs text-txt2 mt-0.5">{c.intro}</p>
          </div>
        </div>
        {state.quiz && (!graded || hadRecord) && (
          <span className="text-sm font-bold px-3 py-1 rounded-full bg-g3 text-g1 whitespace-nowrap">
            {c.bestScore(state.quiz.score, state.quiz.total)}
          </span>
        )}
      </div>

      {/* 골든벨은 LabColumns 를 쓰지 않는다: 오른쪽 단이 점수 상자 하나라 넓은 화면에서 내내 비었다(A016).
          점수 상자는 풀이 방법 옆 맨 위 띠로, 문제는 전폭 두 단으로 */}
      <div className="space-y-5">
        {/* 위 줄과 아래 문제 두 단의 경계를 같은 두 칸으로 맞춘다 */}
        <div className="grid gap-5 lg:grid-cols-2">
            {/* 이 화면은 위저드가 없어 h1 다음이 곧바로 이 카드다 — h2로 맞춰 제목 단계를 건너뛰지 않게 한다 */}
            <ConceptCard
              emoji={<Target className="w-5 h-5 text-g1" />}
              title={c.howToTitle}
              headingLevel={2}
            >
              {c.howToBody}
            </ConceptCard>
          <div className="space-y-4 min-w-0">
            {graded ? (
              <div
                ref={scorePanelRef}
                tabIndex={-1}
                role="status"
                className="bg-surface border-2 border-primary-readable rounded-xl p-5 text-center focus-visible:ring-2 focus-visible:ring-g1 focus-visible:ring-offset-2"
                style={{ animation: "simPop 0.5s ease-out" }}
              >
                <p className="text-xs font-bold text-txt3">{c.thisScore}</p>
                <p className="text-6xl font-bold text-g1 leading-none my-2">
                  {score}
                  <span className="text-2xl text-txt3">/{TOTAL}</span>
                </p>
              </div>
            ) : (
              <div className="bg-g5 border border-g4 rounded-xl p-5 text-center">
                <Flag className="w-12 h-12 text-g1 mx-auto mb-2" />
                <p className="text-xs font-bold text-txt2 leading-[1.4]">{c.notGraded}</p>
              </div>
            )}

          </div>
        </div>
        {/* 끝 배너는 위 줄 밖 전폭 한 줄: 점수 상자 옆에 쌓으면 왼쪽 카드 아래가 비었다 */}
        {graded && (
          <DoneBanner
            href="/control"
            warn={!savedOk}
            cta={<span className="inline-flex items-center gap-1.5"><Home className="w-4 h-4" />{c.toHub}</span>}
          >
            {savedOk ? c.doneBanner : c.doneBannerFailed}
          </DoneBanner>
        )}


            {/* 문제는 lg 이상 두 단(앞 절반 | 뒤 절반). 단마다 따로 쌓아 읽는 순서와 화면 순서가 같다 */}
            <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
            {[0, Math.ceil(quizzes.length / 2)].map((start, ci, starts) => (
            <div key={start} className="space-y-5 min-w-0">
            {quizzes.slice(start, starts[ci + 1] ?? quizzes.length).map((quiz, j) => {
              const qi = start + j;
              const picked = picks[qi];
              const correct = graded && picked === quiz.answer;
              const wrong = graded && picked !== quiz.answer;
              return (
                <div
                  key={qi}
                  className={`bg-surface border rounded-xl p-5 transition ${
                    correct
                      ? "border-primary-readable bg-g5"
                      : wrong
                      ? "border-red bg-error-answer-bg"
                      : "border-brd"
                  }`}
                >
                  <StepTitle n={qi + 1}>
                    {quiz.type === "ox" ? c.oxPrefix : c.mcPrefix}
                    {quiz.q}
                  </StepTitle>

                  <fieldset
                    ref={qi === 0 ? firstQuestionRef : undefined}
                    tabIndex={qi === 0 ? -1 : undefined}
                    className={quiz.type === "ox" ? "flex gap-2.5" : "grid sm:grid-cols-2 gap-2.5"}
                  >
                    <legend className="sr-only">{quiz.q}</legend>
                    {quiz.options.map((opt) => {
                      const isPicked = picked === opt;
                      const isAnswer = opt === quiz.answer;
                      // 채점 후 색상: 정답 보기=초록, 내가 고른 오답=빨강
                      let cls =
                        "border-brd bg-bg-main text-txt2 hover:border-primary-readable hover:text-g1";
                      if (graded) {
                        if (isAnswer) cls = "border-primary-readable bg-g5 text-g1 font-bold";
                        else if (isPicked) cls = "border-red bg-error-answer-bg text-red";
                        else cls = "border-brd bg-bg-main text-txt3";
                      } else if (isPicked) {
                        cls = "border-g1 bg-g5 text-g1 font-bold";
                      }
                      return (
                        <label
                          key={opt}
                          className={`flex items-center gap-2.5 rounded-xl border-2 px-4 py-3 text-sm font-bold transition ${
                            graded ? "cursor-default" : "cursor-pointer active:scale-[0.99]"
                          } ${cls}`}
                        >
                          <input
                            type="radio"
                            name={`q${qi}`}
                            value={opt}
                            checked={isPicked}
                            disabled={graded}
                            onChange={() => pick(qi, opt)}
                            className="accent-g1"
                          />
                          <span>{opt}</span>
                          {graded && isAnswer && <span className="ml-auto">{c.correctAnswer}</span>}
                          {graded && isPicked && !isAnswer && (
                            <span className="ml-auto">{c.myAnswer}</span>
                          )}
                        </label>
                      );
                    })}
                  </fieldset>

                  {graded && (
                    <div
                      className="mt-3 rounded-xl bg-bg-main border border-brd px-4 py-3"
                      style={{ animation: "fadeIn 0.3s ease-out" }}
                    >
                      <p className={`text-sm font-bold flex items-center gap-1.5 ${correct ? "text-g1" : "text-red"}`}>
                        {correct ? (
                          <>
                            {c.correctBanner}
                          </>
                        ) : (
                          c.wrongBanner(quiz.answer)
                        )}
                      </p>
                      <p className="font-medium text-xs text-txt2 leading-[1.4] mt-1 flex items-start gap-1.5">
                        <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{quiz.explain}</span>
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
            </div>
            ))}
            </div>

            {/* 채점 / 다시 풀기 */}
            {!graded ? (
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  onClick={grade}
                  disabled={!answeredAll}
                  className="min-h-10 inline-flex items-center gap-2 bg-primary-normal text-label-on-primary font-semibold text-sm px-6 py-2 rounded-lg active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> {c.grade}
                </button>
                <span className="text-xs font-bold text-txt3">
                  {c.answeredCount(picks.filter((p) => p !== null).length, TOTAL)}
                  {!answeredAll ? c.answerAllHint : ""}
                </span>
              </div>
            ) : (
              <button
                onClick={retry}
                className="min-h-10 inline-flex items-center gap-2 bg-surface border border-line text-g1 font-semibold text-sm px-6 py-2 rounded-lg active:scale-[0.98] transition"
              >
                <RotateCcw className="w-4 h-4 shrink-0" /> {c.retry}
              </button>
            )}
      </div>
    </StationShell>
  );
}
