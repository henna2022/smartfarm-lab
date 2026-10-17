"use client";

// ━━━ 마무리 골든벨 퀴즈 (PC 레이아웃, 로컬 채점) ━━━
//   ▸ 4개 스테이션에서 배운 핵심 개념을 10문항으로 되짚어요.
//   ▸ 답을 고르고 "채점하기"를 누르면 자동 채점 + 해설이 공개돼요.
//   ▸ 점수는 방(room)별 실습 상태에 저장되어 교사확인 화면 배지에도 보여요.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  useRoom,
  useRoomState,
  setQuizResult,
} from "@/lib/sim";
import {
  LabColumns,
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
  PartyPopper,
  Lightbulb,
  Trophy,
  ThumbsUp,
  BookOpen,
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
    explain: "인증키는 '출입증'과 같아요. 남에게 알려주면 안 되고, 나만 써야 해요.",
  },
  {
    type: "mc",
    q: "AI에게 정답 사진을 여러 번 반복해 보여주는 횟수를 뭐라 할까요?",
    options: ["라벨", "epoch", "loss", "픽셀"],
    answer: "epoch",
    explain: "학습 데이터를 처음부터 끝까지 한 바퀴 보여주는 것을 1 epoch(에폭)이라고 해요.",
  },
  {
    type: "ox",
    q: "epoch를 무한정 늘리면 정확도도 계속 무한정 올라간다.",
    options: OX,
    answer: "X",
    explain: "어느 지점부터는 더 늘려도 정확도가 거의 안 올라요(수확체감). 오히려 과적합이 될 수도 있어요.",
  },
  {
    type: "mc",
    q: "건강한 잎을 'AI가 병이라고' 잘못 예측한 것을 무엇이라 할까요?",
    options: ["정탐", "오탐", "누락", "정확도"],
    answer: "오탐",
    explain: "오탐(거짓양성, FP)이에요. 병이 아닌데 병이라고 잘못 알린 경우예요.",
  },
  {
    type: "mc",
    q: "센서 값을 재서 인터넷으로 DB에 보내는 작은 컴퓨터는?",
    options: ["GPU", "ESP32", "모니터", "스피커"],
    answer: "ESP32",
    explain: "ESP32는 온습도 같은 센서 값을 인터넷으로 데이터베이스에 보내주는 작은 컴퓨터예요.",
  },
  {
    type: "mc",
    q: "데이터베이스에 이미 있는 줄의 값을 바꾸는 명령은?",
    options: ["INSERT", "UPDATE", "SELECT", "DELETE"],
    answer: "UPDATE",
    explain:
      "UPDATE는 이미 있는 줄의 값을 바꾸고, INSERT는 새 줄을 넣어요. 보드에 LCD 이름을 띄우고 GPIO 핀을 시험한 반은 update ... set ... where ... 를 직접 쳐 봤어요. 체험 모드로 한 자리는 그 문장을 판서에서 읽었고요. 측정값이 쌓이는 건 INSERT, 상태 한 줄을 바꾸는 건 UPDATE예요.",
  },
  {
    type: "ox",
    q: "핀이 무슨 일을 하는지는 핀 번호가 정한다.",
    options: OX,
    answer: "X",
    explain:
      "18번이 LED, 19번이 팬, 23번이 펌프인 건 그렇게 배선했기 때문이에요. 26번과 27번처럼 아무것도 연결하지 않은 핀은 신호를 보내도 아무 일이 없어요. 배선도 없이 핀 번호만 보면 알 수 없어요. 그래서 실물 보드가 있는 자리는 신호를 보내고 관찰해서 알아냈어요.",
  },
  {
    type: "ox",
    q: "AI 진단 신뢰도가 75% 미만이면, 앱은 함부로 단정하지 않고 판단을 보류하는 게 안전하다.",
    options: OX,
    answer: "O",
    explain: "확신이 낮을 때 억지로 단정하면 오히려 위험해요. 보류하고 사람이 다시 확인하는 게 안전해요.",
  },
  {
    type: "ox",
    q: "딸기 익음 모드에서 '익음 정도 52%'와 '신뢰도 96%'는 같은 것을 나타내는 숫자다.",
    options: OX,
    answer: "X",
    explain:
      "신뢰도는 AI가 고른 단계가 맞다고 얼마나 확신하는지예요. 익음 정도는 세 단계 확률에 0·50·100점을 매겨 평균 낸 값으로, 딸기가 얼마나 익었는지를 말해요. 그래서 '반쯤 익음'을 96% 확신해도 익음 정도는 52%가 나올 수 있어요.",
  },
  {
    type: "mc",
    q: "'토양수분이 40% 아래면 물을 준다'처럼 조건⁠→⁠행동을 묶은 것을 무엇이라 할까요?",
    options: ["데이터베이스", "자동화 규칙", "센서", "API(프로그램끼리 데이터를 주고받는 창구)"],
    answer: "자동화 규칙",
    explain: "조건(만약 ~하면)과 행동(~한다)을 묶은 것을 자동화 규칙이라고 해요. 스마트팜의 핵심이에요.",
  },
];

const QUIZZES_EN: Quiz[] = [
  {
    type: "ox",
    q: "It's safe to share your public-data API key with anyone else.",
    options: OX,
    answer: "X",
    explain: "An API key is like an ID badge. Never share it with anyone. Only you should use it.",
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
    explain:
      "Past a certain point, more epochs barely raise accuracy (diminishing returns): and can even lead to overfitting.",
  },
  {
    type: "mc",
    q: "What do we call it when the AI wrongly predicts a healthy leaf as diseased?",
    options: ["true positive", "false positive", "miss", "accuracy"],
    answer: "false positive",
    explain: "It's a false positive (FP). Flagging something as diseased when it actually isn't.",
  },
  {
    type: "mc",
    q: "What's the small computer that measures sensor values and sends them to a database over the internet?",
    options: ["GPU", "ESP32", "Monitor", "Speaker"],
    answer: "ESP32",
    explain:
      "ESP32 is a small computer that sends sensor readings like temperature and humidity to a database over the internet.",
  },
  {
    type: "mc",
    q: "Which command changes the value of a row that's already in the database?",
    options: ["INSERT", "UPDATE", "SELECT", "DELETE"],
    answer: "UPDATE",
    explain:
      "UPDATE changes a row that already exists; INSERT adds a brand-new row. In STEP 3, when you typed a command to show your name on the LCD and test the GPIO pins, that statement was update ... set ... where ... (if your seat ran in practice mode, you read the same statement from the whiteboard). Readings piling up is INSERT; changing one state value is UPDATE.",
  },
  {
    type: "ox",
    q: "The pin number itself determines what job a pin does.",
    options: OX,
    answer: "X",
    explain:
      "Pin 18 was the LED, 19 the fan, and 23 the pump only because that's how they were wired. Pins like 26 and 27, which aren't connected to anything, do nothing even if you send a signal. You can't tell just from the pin number without seeing the wiring. That's why we sent signals and watched what happened.",
  },
  {
    type: "ox",
    q: "When the AI diagnosis confidence is below 75%, it's safer for the app to hold judgment instead of stating a firm conclusion.",
    options: OX,
    answer: "O",
    explain:
      "Forcing a firm conclusion when confidence is low is actually risky. It's safer to hold off and let a person double-check.",
  },
  {
    type: "ox",
    q: "In strawberry ripeness mode, '52% ripe' and '96% confidence' are two numbers for the same thing.",
    options: OX,
    answer: "X",
    explain:
      "Confidence is how sure the AI is that the stage it picked is right. Ripeness scores the three stage probabilities as 0, 50 and 100 and averages them, so it tells how ripe the strawberry is. That's why the AI can be 96% sure of 'Half-ripe' while ripeness reads 52%.",
  },
  {
    type: "mc",
    q: "What do we call pairing a condition with an action, like 'if soil moisture drops below 40%, water the plants'?",
    options: ["Database", "Automation rule", "Sensor", "API (a channel where programs exchange data)"],
    answer: "Automation rule",
    explain:
      "Pairing a condition (if ~) with an action (~ happens) is called an automation rule. It's the heart of a smart farm.",
  },
];

const QUIZZES: Record<"ko" | "en", Quiz[]> = { ko: QUIZZES_KO, en: QUIZZES_EN };

const TOTAL = QUIZZES_KO.length;

const QUIZ_PAGE_COPY = {
  ko: {
    section: "마무리",
    title: "마무리 골든벨",
    intro: `오늘 배운 핵심 개념을 ${TOTAL}문제로 되짚어봐요`,
    lastScore: (score: number, total: number) => `지난 점수 ${score}/${total}`,
    howToTitle: "골든벨, 이렇게 풀어요",
    howToBody: (
      <>
        각 문제에서 답을 하나씩 골라요. {TOTAL}문제를 모두 고른 뒤{" "}
        <b>채점하기</b>를 누르면 맞은 개수와 <b>해설</b>이 한꺼번에 공개돼요. 언제든
        다시 풀 수 있어요.
      </>
    ),
    oxPrefix: "O/X · ",
    mcPrefix: "객관식 · ",
    correctAnswer: "✓ 정답",
    myAnswer: "✕ 내 답",
    correctBanner: "정답이에요!",
    wrongBanner: (answer: string) => `아쉬워요. 정답은 '${answer}'`,
    grade: "채점하기",
    retry: "다시 풀기",
    answeredCount: (n: number, total: number) => `${n}/${total} 문제 선택됨`,
    answerAllHint: " · 모두 골라야 채점할 수 있어요",
    thisScore: "이번 점수",
    notGraded: (
      <>
        {TOTAL}문제를 모두 풀고
        <br />
        채점하면 여기에 점수가 나타나요!
      </>
    ),
    toHub: "허브로",
    doneBanner: (score: number, room: string) =>
      `수고했어요! 골든벨을 마쳤어요. (${score}/${TOTAL}점 · 방 ${room}번에 저장됨)`,
    // safeSet이 실패를 알려줬을 때만 쓴다 — 성공 문구("저장됨")를 그대로 보여주면
    // 학생·교사 둘 다 이 점수가 사라진 걸 새로고침 후에야 알게 된다.
    doneBannerFailed: (score: number) =>
      `수고했어요! 골든벨을 마쳤어요. (${score}/${TOTAL}점): 이 PC에는 저장되지 않았어요. 새로고침하면 이 점수가 사라져요. 선생님께 알려주세요.`,
  },
  en: {
    section: "Wrap-up",
    title: "Final Golden Bell Quiz",
    intro: `Let's review today's key ideas with ${TOTAL} questions`,
    lastScore: (score: number, total: number) => `Last score ${score}/${total}`,
    howToTitle: "How to play the Golden Bell",
    howToBody: (
      <>
        Pick one answer for each question. After answering all {TOTAL}, tap{" "}
        <b>Grade it</b> to reveal your score and <b>explanations</b> all at once. You can retry
        anytime.
      </>
    ),
    oxPrefix: "True/False · ",
    mcPrefix: "Multiple choice · ",
    correctAnswer: "✓ Correct",
    myAnswer: "✕ My answer",
    correctBanner: "Correct!",
    wrongBanner: (answer: string) => `Not quite: the answer is '${answer}'`,
    grade: "Grade it",
    retry: "Try again",
    answeredCount: (n: number, total: number) => `${n}/${total} answered`,
    answerAllHint: " · Answer all questions to grade",
    thisScore: "This score",
    notGraded: (
      <>
        Answer all {TOTAL} questions
        <br />
        and grade to see your score here!
      </>
    ),
    toHub: "To hub",
    doneBanner: (score: number, room: string) =>
      `Nice work! You finished the Golden Bell. (${score}/${TOTAL} points · saved to room ${room})`,
    doneBannerFailed: (score: number) =>
      `Nice work! You finished the Golden Bell. (${score}/${TOTAL} points). This wasn't saved on this PC. It will disappear on refresh. Please tell your teacher.`,
  },
} as const;

function comment(score: number, lang: "ko" | "en"): ReactNode {
  if (score >= 8)
    return (
      <span className="inline-flex items-center justify-center gap-1.5">
        <Trophy className="w-4 h-4 shrink-0" />{" "}
        {lang === "en" ? "Excellent! You've got the core ideas down." : "훌륭해요! 핵심을 확실히 이해했어요."}
      </span>
    );
  if (score >= 5)
    return (
      <span className="inline-flex items-center justify-center gap-1.5">
        <ThumbsUp className="w-4 h-4 shrink-0" />{" "}
        {lang === "en" ? "Good job! A little more review and you'll have it perfect." : "좋아요! 조금만 더 다지면 완벽해요."}
      </span>
    );
  return (
    <span className="inline-flex items-center justify-center gap-1.5">
      <BookOpen className="w-4 h-4 shrink-0" />{" "}
      {lang === "en"
        ? "Time to review. Revisit the stations and it'll click quickly."
        : "복습해봐요. 스테이션을 다시 둘러보면 금방 익힐 수 있어요."}
    </span>
  );
}

export default function QuizPage() {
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
    setSavedOk(setQuizResult(room, score, TOTAL));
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
            <p className="text-xs font-extrabold text-g1">{c.section}</p>
            <h1 className="text-2xl font-extrabold leading-tight">{c.title}</h1>
            <p className="text-sm text-txt2 mt-0.5">{c.intro}</p>
          </div>
        </div>
        {state.quiz && (
          <span className="text-sm font-bold px-3 py-1 rounded-full bg-g3 text-g1 whitespace-nowrap">
            {c.lastScore(state.quiz.score, state.quiz.total)}
          </span>
        )}
      </div>

      <LabColumns
        left={
          <>
            {/* 이 화면은 위저드가 없어 h1 다음이 곧바로 이 카드다 — h2로 맞춰 제목 단계를 건너뛰지 않게 한다 */}
            <ConceptCard
              emoji={<Target className="w-5 h-5 text-g1" />}
              title={c.howToTitle}
              headingLevel={2}
            >
              {c.howToBody}
            </ConceptCard>

            {quizzes.map((quiz, qi) => {
              const picked = picks[qi];
              const correct = graded && picked === quiz.answer;
              const wrong = graded && picked !== quiz.answer;
              return (
                <div
                  key={qi}
                  className={`bg-bg-card border rounded-2xl p-5 transition ${
                    correct
                      ? "border-g3 bg-g5"
                      : wrong
                      ? "border-red bg-[#FDECEC]"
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
                        "border-brd bg-bg-main text-txt2 hover:border-g3 hover:text-g1";
                      if (graded) {
                        if (isAnswer) cls = "border-g3 bg-g5 text-g1 font-extrabold";
                        else if (isPicked) cls = "border-red bg-[#FDECEC] text-red";
                        else cls = "border-brd bg-bg-main text-txt3";
                      } else if (isPicked) {
                        cls = "border-g1 bg-g5 text-g1 font-extrabold";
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
                      <p className={`text-sm font-extrabold flex items-center gap-1.5 ${correct ? "text-g1" : "text-red"}`}>
                        {correct ? (
                          <>
                            {c.correctBanner} <PartyPopper className="w-4 h-4 shrink-0" />
                          </>
                        ) : (
                          c.wrongBanner(quiz.answer)
                        )}
                      </p>
                      <p className="text-sm text-txt2 leading-relaxed mt-1 flex items-start gap-1.5">
                        <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{quiz.explain}</span>
                      </p>
                    </div>
                  )}
                </div>
              );
            })}

            {/* 채점 / 다시 풀기 */}
            {!graded ? (
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  onClick={grade}
                  disabled={!answeredAll}
                  className="inline-flex items-center gap-2 bg-g1 text-white font-extrabold text-sm px-6 py-3 rounded-xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed"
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
                className="inline-flex items-center gap-2 bg-g3 text-g1 font-extrabold text-sm px-6 py-3 rounded-xl active:scale-[0.98] transition"
              >
                <RotateCcw className="w-4 h-4 shrink-0" /> {c.retry}
              </button>
            )}
          </>
        }
        right={
          <>
            {graded ? (
              <div
                ref={scorePanelRef}
                tabIndex={-1}
                role="status"
                className="bg-bg-card border-2 border-g3 rounded-2xl p-6 text-center focus-visible:ring-2 focus-visible:ring-g1 focus-visible:ring-offset-2 rounded-2xl"
                style={{ animation: "simPop 0.5s ease-out" }}
              >
                <p className="text-xs font-bold text-txt3">{c.thisScore}</p>
                <p className="text-6xl font-extrabold text-g1 leading-none my-2">
                  {score}
                  <span className="text-2xl text-txt3">/{TOTAL}</span>
                </p>
                <p className="text-sm font-bold text-txt2 mt-3 leading-relaxed">{comment(score, lang)}</p>
              </div>
            ) : (
              <div className="bg-g5 border border-g4 rounded-2xl p-6 text-center">
                <Flag className="w-12 h-12 text-g1 mx-auto mb-2" />
                <p className="text-sm font-bold text-txt2 leading-relaxed">
                  {/* 두 줄 배치: 아랫줄이 윗줄보다 길게 끊는다 (한국어 조판 관례) */}
                  {c.notGraded}
                </p>
              </div>
            )}

            {graded && (
              <DoneBanner
                href="/control"
                warn={!savedOk}
                cta={<span className="inline-flex items-center gap-1.5"><Home className="w-4 h-4" />{c.toHub}</span>}
              >
                {savedOk ? c.doneBanner(score, room) : c.doneBannerFailed(score)}
              </DoneBanner>
            )}
          </>
        }
      />
    </StationShell>
  );
}
