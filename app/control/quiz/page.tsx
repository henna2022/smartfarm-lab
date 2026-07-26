"use client";

// ━━━ 마무리 골든벨 퀴즈 (PC 레이아웃, 로컬 채점) ━━━
//   ▸ 4개 스테이션에서 배운 핵심 개념을 9문항으로 되짚어요.
//   ▸ 답을 고르고 "채점하기"를 누르면 자동 채점 + 해설이 공개돼요.
//   ▸ 점수는 방(room)별 실습 상태에 저장되어 교사확인 화면 배지에도 보여요.
import { useState } from "react";
import type { ReactNode } from "react";
import {
  useRoom,
  useRoomState,
  setQuizResult,
} from "@/lib/sim";
import {
  LabShell,
  LabColumns,
  RoomBadge,
  ProgressBadge,
  TeacherCheckButton,
  ConceptCard,
  StepTitle,
  DoneBanner,
  useRequireRoom,
} from "../shared";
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
  answer: string; // 정답(보기 문자열과 일치)
  explain: string;
};

const OX: [string, string] = ["O", "X"];

const QUIZZES: Quiz[] = [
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
      "STEP 3에서 LCD에 이름을 띄우고 GPIO 핀을 시험할 때 직접 타이핑한 문장이 update ... set ... where ... 예요. 새 줄을 추가하는 것은 INSERT예요.",
  },
  {
    type: "ox",
    q: "핀이 무슨 일을 하는지는 핀 번호가 정한다.",
    options: OX,
    answer: "X",
    explain:
      "18번이 LED, 19번이 팬, 23번이 펌프였던 것은 그렇게 배선했기 때문이에요. 26번과 27번처럼 아무것도 연결하지 않은 핀은 신호를 보내도 아무 일이 없어요. 배선도 없이 핀 번호만 보면 알 수 없으니까, 신호를 보내고 관찰하는 탐구를 한 거예요.",
  },
  {
    type: "ox",
    q: "AI 진단 신뢰도가 75% 미만이면, 앱은 함부로 단정하지 않고 판단을 보류하는 게 안전하다.",
    options: OX,
    answer: "O",
    explain: "확신이 낮을 때 억지로 단정하면 오히려 위험해요. 보류하고 사람이 다시 확인하는 게 안전해요.",
  },
  {
    type: "mc",
    q: "'토양수분이 40% 아래면 물을 준다'처럼 조건→행동을 묶은 것을 무엇이라 할까요?",
    options: ["데이터베이스", "자동화 규칙", "센서", "API"],
    answer: "자동화 규칙",
    explain: "조건(만약 ~하면)과 행동(~한다)을 묶은 것을 자동화 규칙이라고 해요. 스마트팜의 핵심이에요.",
  },
];

const TOTAL = QUIZZES.length;

function comment(score: number): ReactNode {
  if (score >= 8)
    return (
      <span className="inline-flex items-center justify-center gap-1.5">
        <Trophy className="w-4 h-4 shrink-0" /> 훌륭해요! 핵심을 확실히 이해했어요.
      </span>
    );
  if (score >= 5)
    return (
      <span className="inline-flex items-center justify-center gap-1.5">
        <ThumbsUp className="w-4 h-4 shrink-0" /> 좋아요! 조금만 더 다지면 완벽해요.
      </span>
    );
  return (
    <span className="inline-flex items-center justify-center gap-1.5">
      <BookOpen className="w-4 h-4 shrink-0" /> 복습해봐요. 스테이션을 다시 둘러보면 금방 익힐 수 있어요.
    </span>
  );
}

export default function QuizPage() {
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);

  // 문항별 선택(보기 문자열). null = 아직 안 고름
  const [picks, setPicks] = useState<(string | null)[]>(() => QUIZZES.map(() => null));
  const [graded, setGraded] = useState(false);

  const answeredAll = picks.every((p) => p !== null);
  const score = picks.filter((p, i) => p === QUIZZES[i].answer).length;

  const pick = (qi: number, opt: string) => {
    if (graded) return; // 채점 후에는 잠금(다시 풀기로 초기화)
    setPicks((prev) => {
      const next = [...prev];
      next[qi] = opt;
      return next;
    });
  };

  const grade = () => {
    if (!answeredAll) return;
    setGraded(true);
    setQuizResult(room, score, TOTAL);
  };

  const retry = () => {
    setPicks(QUIZZES.map(() => null));
    setGraded(false);
  };

  return (
    <LabShell
      backHref="/control"
      right={
        <>
          <RoomBadge room={room} />
          <TeacherCheckButton room={room} state={state} />
        </>
      }
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      {/* 헤더 (스테이션 톤과 통일) */}
      <div className="flex items-start justify-between gap-4 mb-1">
        <div className="flex items-center gap-3">
          <Flag className="w-8 h-8 text-g1 shrink-0" />
          <div>
            <p className="text-xs font-extrabold text-g1">마무리</p>
            <h1 className="text-2xl font-extrabold leading-tight">마무리 골든벨</h1>
            <p className="text-sm text-txt2 mt-0.5">
              오늘 배운 핵심 개념을 {TOTAL}문제로 되짚어봐요
            </p>
          </div>
        </div>
        {state.quiz && (
          <span className="text-sm font-bold px-3 py-1 rounded-full bg-g3 text-g1 whitespace-nowrap">
            지난 점수 {state.quiz.score}/{state.quiz.total}
          </span>
        )}
      </div>

      <LabColumns
        left={
          <>
            {/* 이 화면은 위저드가 없어 h1 다음이 곧바로 이 카드다 — h2로 맞춰 제목 단계를 건너뛰지 않게 한다 */}
            <ConceptCard
              emoji={<Target className="w-5 h-5 text-g1" />}
              title="골든벨, 이렇게 풀어요"
              headingLevel={2}
            >
              각 문제에서 답을 하나씩 골라요. {TOTAL}문제를 모두 고른 뒤{" "}
              <b>채점하기</b>를 누르면 맞은 개수와 <b>해설</b>이 한꺼번에 공개돼요. 언제든
              다시 풀 수 있어요.
            </ConceptCard>

            {QUIZZES.map((quiz, qi) => {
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
                    {quiz.type === "ox" ? "O/X · " : "객관식 · "}
                    {quiz.q}
                  </StepTitle>

                  <fieldset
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
                          {graded && isAnswer && <span className="ml-auto">✓ 정답</span>}
                          {graded && isPicked && !isAnswer && (
                            <span className="ml-auto">✕ 내 답</span>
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
                            정답이에요! <PartyPopper className="w-4 h-4 shrink-0" />
                          </>
                        ) : (
                          `아쉬워요 — 정답은 '${quiz.answer}'`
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
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> 채점하기
                </button>
                <span className="text-xs font-bold text-txt3">
                  {picks.filter((p) => p !== null).length}/{TOTAL} 문제 선택됨
                  {!answeredAll ? " · 모두 골라야 채점할 수 있어요" : ""}
                </span>
              </div>
            ) : (
              <button
                onClick={retry}
                className="inline-flex items-center gap-2 bg-g3 text-g1 font-extrabold text-sm px-6 py-3 rounded-xl active:scale-[0.98] transition"
              >
                <RotateCcw className="w-4 h-4 shrink-0" /> 다시 풀기
              </button>
            )}
          </>
        }
        right={
          <>
            {graded ? (
              <div
                className="bg-bg-card border-2 border-g3 rounded-2xl p-6 text-center"
                style={{ animation: "simPop 0.5s ease-out" }}
              >
                <p className="text-xs font-bold text-txt3">이번 점수</p>
                <p className="text-6xl font-extrabold text-g1 leading-none my-2">
                  {score}
                  <span className="text-2xl text-txt3">/{TOTAL}</span>
                </p>
                <p className="text-sm font-bold text-txt2 mt-3 leading-relaxed">{comment(score)}</p>
              </div>
            ) : (
              <div className="bg-g5 border border-g4 rounded-2xl p-6 text-center">
                <Flag className="w-12 h-12 text-g1 mx-auto mb-2" />
                <p className="text-sm font-bold text-txt2 leading-relaxed">
                  {/* 두 줄 배치: 아랫줄이 윗줄보다 길게 끊는다 (한국어 조판 관례) */}
                  {TOTAL}문제를 모두 풀고
                  <br />
                  채점하면 여기에 점수가 나타나요!
                </p>
              </div>
            )}

            {graded && (
              <DoneBanner href="/control" cta={<span className="inline-flex items-center gap-1.5"><Home className="w-4 h-4" />허브로</span>}>
                수고했어요! 골든벨을 마쳤어요. ({score}/{TOTAL}점 · 방 {room}번에 저장됨)
              </DoneBanner>
            )}
          </>
        }
      />
    </LabShell>
  );
}
