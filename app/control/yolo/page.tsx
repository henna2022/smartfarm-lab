"use client";

// ━━━ STEP 2 — AI 비전(YOLO) 학습 (PC 레이아웃) ━━━
import { useEffect, useRef, useState } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import {
  useRoom,
  useRoomState,
  insertDiagnosis,
  activateStation,
  deactivateStation,
  addYoloRun,
  clearYoloRuns,
  addYoloTest,
  clearYoloTests,
  setReflection,
} from "@/lib/sim";
import {
  LabShell,
  LabColumns,
  RoomBadge,
  ProgressBadge,
  StationTitle,
  ConceptCard,
  StepTitle,
  SupabasePanel,
  DoneBanner,
  fmtTime,
  Term,
} from "../shared";
import {
  Camera,
  Leaf,
  Hand,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Rocket,
  Target,
  Eye,
  Check,
  X,
  FlaskConical,
  MessageSquareText,
  Search,
  Brain,
  Smartphone,
} from "lucide-react";

// glyph: 색약 학생도 구분할 수 있도록 색 테두리에 병기하는 모양 기호 (● / ▲ / ✕)
// 흰 글자 배지·범례 칩 배경으로도 쓰이므로 4.5:1 이상 대비의 진한 톤 (axe color-contrast)
const CLASSES = [
  { name: "건강한 잎", color: "#2D7A5F", glyph: "●", weight: 0.5 },
  { name: "병해 의심", color: "#C0392B", glyph: "▲", weight: 0.3 },
  { name: "해충 흔적", color: "#B45309", glyph: "✕", weight: 0.2 },
];
const CROPS = ["토마토", "고추", "상추", "딸기", "오이"];
// 판단보류 기준 — 실제 닥터그린 앱과 동일하게, 신뢰도가 이 값 미만이면 단정하지 않는다.
// (화면 안내문·마무리 골든벨 6번 문항에서 가르치는 75%와 같은 값)
const HOLD_THRESHOLD = 75;
const HOLD_LABEL = "판단보류";
const W_COLS = 10;
const W_CELLS = W_COLS * 5;

type Phase = "idle" | "prep" | "train" | "infer" | "done";
type Curve = { epoch: number; loss: number; acc: number };
type Thumb = { tone: number; sick: boolean; cls: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const genWeights = () => Array.from({ length: W_CELLS }, () => Math.random());

const SAMPLE_COUNT = 100; // 학습용 샘플 잎 사진 장수 (10×10 그리드)

function genThumbs(): Thumb[] {
  return Array.from({ length: SAMPLE_COUNT }, () => {
    const cls = Math.random() < 0.5 ? 0 : Math.random() < 0.6 ? 1 : 2;
    return { tone: 0.55 + Math.random() * 0.4, sick: cls !== 0, cls };
  });
}
function pickClass(): number {
  const r = Math.random();
  let acc = 0;
  for (let i = 0; i < CLASSES.length; i++) {
    acc += CLASSES[i].weight;
    if (r <= acc) return i;
  }
  return 0;
}

// ━━━ ✋ 직접 라벨링 체험 ━━━
// 학생이 잎 6장에 직접 '건강/병' 정답(라벨)을 붙여보는 미니 퀴즈.
type QuizLeaf = { tone: number; sick: boolean; ambiguous: boolean };
type Guess = "건강" | "병" | null;
const QUIZ_COUNT = 6;

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function genQuiz(): QuizLeaf[] {
  // 건강 3 · 병 3 을 섞고, 병 잎 중 1~2장은 힌트(🟤)를 흐리게 만들어 헷갈리게 함
  const sickFlags = shuffle([false, false, false, true, true, true]);
  const sickIdx = sickFlags.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
  const ambCount = 1 + (Math.random() < 0.5 ? 1 : 0); // 1~2장 애매
  const ambSet = new Set(shuffle(sickIdx).slice(0, ambCount));
  return sickFlags.map((sick, i) => ({
    tone: 0.55 + Math.random() * 0.4,
    sick,
    ambiguous: sick && ambSet.has(i),
  }));
}

export default function YoloStationPage() {
  const [room] = useRoom();
  const state = useRoomState(room);
  const active = state.stations.yolo.active;

  const [thumbs, setThumbs] = useState<Thumb[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [epochs, setEpochs] = useState(15);
  const [labeled, setLabeled] = useState(0);
  const [curve, setCurve] = useState<Curve[]>([]);
  const [feedIdx, setFeedIdx] = useState(-1);
  const [weights, setWeights] = useState<number[]>(genWeights);
  const runId = useRef(0);

  // ✋ 직접 라벨링 체험 (페이지 로컬 상태 — sim.ts 영구저장 없음)
  const [quiz, setQuiz] = useState<QuizLeaf[]>(genQuiz);
  const [guesses, setGuesses] = useState<Guess[]>(() => Array(QUIZ_COUNT).fill(null));
  const [graded, setGraded] = useState(false);

  const resetQuiz = () => {
    setQuiz(genQuiz());
    setGuesses(Array(QUIZ_COUNT).fill(null));
    setGraded(false);
  };
  const allLabeled = guesses.every((g) => g !== null);
  const labelScore = quiz.reduce(
    (n, q, i) => n + (guesses[i] === (q.sick ? "병" : "건강") ? 1 : 0),
    0
  );

  useEffect(() => () => { runId.current++; }, []);

  const accuracy = curve.length ? curve[curve.length - 1].acc : 0;
  const lastLoss = curve.length ? curve[curve.length - 1].loss : 0;
  const running = phase === "prep" || phase === "train" || phase === "infer";

  const loadSamples = () => {
    runId.current++;
    setThumbs(genThumbs());
    setPhase("idle");
    setLabeled(0);
    setCurve([]);
    setFeedIdx(-1);
    setWeights(genWeights());
    resetQuiz(); // 새 샘플을 불러오면 라벨링 체험도 초기화
  };

  const train = async () => {
    if (thumbs.length === 0) return;
    const my = ++runId.current;
    const alive = () => my === runId.current;
    setCurve([]); setFeedIdx(-1);

    setPhase("prep"); setLabeled(0);
    for (let i = 0; i < thumbs.length; i++) {
      if (!alive()) return;
      setLabeled(i + 1);
      await sleep(100); // 100장 × 100ms ≈ 10초 (총 10~12초 유지)
    }
    await sleep(400);

    if (!alive()) return;
    setPhase("train");
    let finalAcc = 0;
    for (let e = 1; e <= epochs; e++) {
      if (!alive()) return;
      // epoch가 정확도에 "실제로" 영향 — 수확체감(diminishing returns) 곡선
      const loss = 2.6 * Math.exp(-0.12 * e) + Math.random() * 0.06;
      const acc = Math.min(
        98.5,
        (0.45 + 0.52 * (1 - Math.exp(-0.12 * e))) * 100 + Math.random() * 1.2
      );
      finalAcc = +acc.toFixed(1);
      setCurve((c) => [...c, { epoch: e, loss: +loss.toFixed(3), acc: finalAcc }]);
      setFeedIdx(e % thumbs.length);
      setWeights(genWeights());
      await sleep(230);
    }
    await sleep(350);

    if (!alive()) return;
    setFeedIdx(-1);
    setPhase("infer");
    await sleep(700);
    if (!alive()) return;
    setPhase("done");
    // 실험 로그: 이 epoch로 학습한 최종 정확도를 기록(전원 심화)
    addYoloRun(room, { epoch: epochs, accuracy: Math.round(finalAcc) });
    activateStation(room, "yolo", { accuracy: Math.round(finalAcc), images: thumbs.length });
  };

  const diagnose = () => {
    const crop = CROPS[Math.floor(Math.random() * CROPS.length)];
    // 약 25% 확률로 낮은 구간에서 신뢰도를 뽑는다 — toFixed 반올림 때문에 60.0~75.0이 나올 수
    // 있으며(74.95 이상 → 75.0), 판단보류 여부는 아래 confidence < HOLD_THRESHOLD 비교로만
    // 최종 결정된다. 나머지 구간은 75.0~97.0 — 전체 범위 60~97%.
    const lowBand = Math.random() < 0.25;
    const confidence = +(lowBand ? 60 + Math.random() * 15 : 75 + Math.random() * 22).toFixed(1);
    if (confidence < HOLD_THRESHOLD) {
      // 판정 대신 판단보류로 기록 (작물·신뢰도는 그대로 남긴다)
      insertDiagnosis(room, { crop, label: HOLD_LABEL, confidence });
    } else {
      const cls = pickClass();
      insertDiagnosis(room, { crop, label: CLASSES[cls].name, confidence });
    }
  };

  // 방금 진단한 결과 (④ 카드의 결과 표시용)
  const lastDiag = state.diagnoses[state.diagnoses.length - 1];

  // 방금 학습한 모델의 "실제" 정확도(0~1) — 마지막 실험 로그 우선, 없으면 곡선 최종값
  const doneAcc =
    state.yolo_runs.length > 0
      ? state.yolo_runs[state.yolo_runs.length - 1].accuracy
      : accuracy;

  const testLeaf = () => {
    if (state.yolo_tests.length >= 12) return;
    const truth: "건강" | "병" = Math.random() < 0.5 ? "건강" : "병";
    const p = doneAcc / 100; // 정확도가 높을수록 맞힐 확률↑
    const pred: "건강" | "병" =
      Math.random() < p ? truth : truth === "건강" ? "병" : "건강";
    addYoloTest(room, { truth, pred });
  };

  // 미니 혼동행렬 집계 (병=양성)
  const tests = state.yolo_tests;
  const TP = tests.filter((t) => t.truth === "병" && t.pred === "병").length;
  const FP = tests.filter((t) => t.truth === "건강" && t.pred === "병").length; // 오탐
  const FN = tests.filter((t) => t.truth === "병" && t.pred === "건강").length; // 놓침
  const TN = tests.filter((t) => t.truth === "건강" && t.pred === "건강").length;
  const precision = TP + FP > 0 ? Math.round((TP / (TP + FP)) * 100) : null;

  return (
    <LabShell
      backHref="/control"
      right={<RoomBadge room={room} />}
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      <StationTitle
        step={2}
        emoji={<Search className="w-8 h-8 text-g1" />}
        title="AI 비전(YOLO) 학습"
        sub="병해충을 찾는 AI를 직접 학습시켜요"
        active={active}
      />

      <LabColumns
        left={
          <>
            <ConceptCard emoji={<Brain className="w-5 h-5 text-g1" />} title="AI는 어떻게 병든 잎을 알까요?">
              정답을 네모로 표시하는{" "}
              <Term
                word="라벨링"
                desc="사진 속 정답 위치를 네모로 표시해 AI에게 알려주는 작업이에요."
              />
              된 사진을 잔뜩 보여주면, AI가 수없이 반복(
              <Term
                word="epoch"
                desc="AI에게 정답 사진을 여러 번 반복해서 보여주는 그 반복 횟수예요."
              />
              )하며 틀린 만큼(
              <Term
                word="loss"
                desc="AI가 얼마나 틀렸는지를 숫자로 나타낸 거예요. 작아질수록 더 잘 맞히고 있다는 뜻이에요."
              />
              ) 내부 숫자(가중치)를 조금씩 고쳐요. 그래서{" "}
              <b>
                loss는 내려가고{" "}
                <Term
                  word="정확도"
                  desc="AI가 얼마나 정답을 잘 맞히는지 백분율(%)로 나타낸 값이에요."
                />
                는 올라가요.
              </b>
            </ConceptCard>

            {/* ① 샘플 + 데이터셋 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={1}>학습용 사진 준비</StepTitle>
              <button
                onClick={loadSamples}
                disabled={running}
                className="inline-flex items-center gap-2 bg-bg-main border-2 border-brd text-txt2 font-bold text-sm px-5 py-2.5 rounded-xl mb-4 disabled:opacity-50 hover:border-g3"
              >
                <Camera className="w-4 h-4 shrink-0" /> 샘플 잎 사진 100장 불러오기
              </button>

              {thumbs.length > 0 && (
                <>
                  {/* 스크롤 영역 키보드 접근 (axe scrollable-region-focusable) */}
                  <div
                    className="grid grid-cols-10 gap-1 max-h-[380px] overflow-y-auto thin-scroll pr-1"
                    role="region"
                    aria-label="샘플 잎 사진 100장 목록"
                    tabIndex={0}
                  >
                    {thumbs.map((t, i) => {
                      const show =
                        i < labeled || phase === "train" || phase === "infer" || phase === "done";
                      const feeding = phase === "train" && i === feedIdx;
                      return (
                        <div
                          key={i}
                          className={`relative rounded-md overflow-hidden border aspect-square flex items-center justify-center ${
                            feeding ? "ring-2 ring-g1 border-g1" : "border-brd"
                          }`}
                          style={{
                            background: `linear-gradient(135deg, hsl(${95 + t.tone * 35} 45% ${
                              40 + t.tone * 18
                            }%), hsl(110 35% 30%))`,
                          }}
                        >
                          <Leaf className="w-4 h-4 text-white opacity-90" />
                          {t.sick && (
                            <span className="absolute bottom-0 right-0.5 inline-block w-1.5 h-1.5 rounded-full bg-[#8B5A2B]" />
                          )}
                          {show && (
                            <>
                              <span
                                className="absolute inset-1 border-2 rounded-sm"
                                style={{ borderColor: CLASSES[t.cls].color }}
                              />
                              {/* 색약 대응: 클래스별 모양 기호를 모서리에 병기 — 색 없이도 구분 */}
                              <span
                                aria-hidden
                                className="absolute top-0 left-0 rounded-br-md bg-white/85 px-[3px] text-[7px] leading-[10px] font-bold"
                                style={{ color: CLASSES[t.cls].color }}
                              >
                                {CLASSES[t.cls].glyph}
                              </span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3">
                    {CLASSES.map((c) => (
                      <span key={c.name} className="flex items-center gap-1.5 text-[11px] font-bold text-txt2">
                        {/* 색상 견본 + 모양 기호 병기 (색약 대응) */}
                        <span
                          className="w-3.5 h-3.5 rounded-sm shrink-0 flex items-center justify-center text-[8px] leading-none text-white"
                          style={{ background: c.color }}
                        >
                          {c.glyph}
                        </span>
                        {c.name}
                      </span>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* ✋ 직접 라벨링 체험 (샘플 로드 후) */}
            {thumbs.length > 0 && (
              <div className="bg-bg-card border border-brd rounded-2xl p-5">
                <div className="flex items-center gap-2 mb-3">
                  <span className="w-6 h-6 rounded-full bg-g1 text-white flex items-center justify-center shrink-0">
                    <Hand className="w-3.5 h-3.5" />
                  </span>
                  <h2 className="text-base font-extrabold">직접 라벨링 체험</h2>
                </div>
                <p className="text-sm text-txt2 mb-4">
                  AI에게 정답을 알려주는 게 <b>라벨링</b>이에요. 잎 6장을 보고 직접
                  <b> 건강 / 병</b> 라벨을 붙여보세요.{" "}
                  <span className="inline-block w-2 h-2 rounded-full bg-[#8B5A2B] align-middle mx-0.5" />{" "}
                  자국이 있으면 병든 잎이에요.
                </p>

                <div className="grid grid-cols-3 gap-3">
                  {quiz.map((q, i) => {
                    const truth: "건강" | "병" = q.sick ? "병" : "건강";
                    const mine = guesses[i];
                    const correct = graded && mine === truth;
                    return (
                      <div key={i} className="flex flex-col gap-1.5">
                        <div
                          className="relative rounded-lg overflow-hidden border border-brd aspect-square flex items-center justify-center"
                          style={{
                            background: `linear-gradient(135deg, hsl(${
                              95 + q.tone * 35
                            } 45% ${40 + q.tone * 18}%), hsl(110 35% 30%))`,
                          }}
                        >
                          <Leaf className="w-8 h-8 text-white opacity-90" />
                          {q.sick && (
                            <span
                              className={`absolute bottom-1 right-1.5 inline-block rounded-full bg-[#8B5A2B] ${
                                q.ambiguous ? "w-1.5 h-1.5 opacity-30" : "w-2.5 h-2.5"
                              }`}
                            />
                          )}
                          {graded && (
                            <span
                              className={`absolute top-1 left-1.5 ${
                                correct ? "text-g1" : "text-red"
                              }`}
                            >
                              {correct ? (
                                <Check className="w-6 h-6" strokeWidth={3} />
                              ) : (
                                <X className="w-6 h-6" strokeWidth={3} />
                              )}
                            </span>
                          )}
                        </div>
                        <div className="flex gap-1">
                          {(["건강", "병"] as const).map((opt) => {
                            const selected = mine === opt;
                            return (
                              <button
                                key={opt}
                                onClick={() =>
                                  setGuesses((g) =>
                                    g.map((v, j) => (j === i ? opt : v))
                                  )
                                }
                                disabled={graded}
                                className={`flex-1 text-xs font-bold py-1.5 rounded-lg border-2 transition disabled:opacity-70 ${
                                  selected
                                    ? opt === "병"
                                      ? "bg-red text-white border-red"
                                      : "bg-g1 text-white border-g1"
                                    : "bg-bg-main text-txt2 border-brd hover:border-g3"
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {graded && (
                          <p className="text-[11px] text-txt3 text-center">
                            정답: <b className={q.sick ? "text-red" : "text-g1"}>{truth}</b>
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {!graded ? (
                  <button
                    onClick={() => setGraded(true)}
                    disabled={!allLabeled}
                    className="mt-4 inline-flex items-center justify-center gap-2 bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50"
                  >
                    {allLabeled ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 shrink-0" /> 채점하기
                      </>
                    ) : (
                      `라벨을 모두 붙여주세요 (${guesses.filter((g) => g !== null).length}/${QUIZ_COUNT})`
                    )}
                  </button>
                ) : (
                  <div className="mt-4">
                    <p className="text-sm font-extrabold mb-1">
                      라벨 정확도{" "}
                      <span className={labelScore <= 4 ? "text-red" : "text-g1"}>
                        {labelScore}/{QUIZ_COUNT}
                      </span>
                    </p>
                    <p className="text-sm text-txt2 leading-relaxed">
                      정답을 정확히 붙일수록 AI가 더 잘 배워요. 라벨(정답)이 틀리면 AI도
                      틀리게 배워요.
                    </p>
                    {labelScore <= 4 && (
                      <p className="text-sm text-red font-bold mt-1.5 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" /> 라벨이 정확해야 좋은 AI가 돼요 — 데이터 품질!
                      </p>
                    )}
                    <button
                      onClick={resetQuiz}
                      className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2 hover:border-g3"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" /> 다시 하기 (새 6장)
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ② 학습 설정 + 가중치 + 시작 */}
            {thumbs.length > 0 && (
              <div className="bg-bg-card border border-brd rounded-2xl p-5">
                <StepTitle n={2}>학습 시작</StepTitle>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-bold">반복 횟수 (epoch)</span>
                  <span className="text-base font-extrabold text-g1">{epochs}</span>
                </div>
                <input
                  type="range" min={5} max={30} value={epochs}
                  disabled={running}
                  aria-label="반복 횟수 epoch (5~30회)"
                  onChange={(e) => setEpochs(+e.target.value)}
                  className="w-full accent-g1 mb-2"
                />
                <p className="text-xs text-txt3 mb-4">
                  많이 반복할수록 정확도가 오르지만 <b>어느 순간부터 거의 안 올라요(수확체감)</b>.
                  epoch를 바꿔 직접 비교해보세요.
                </p>
                {graded && (
                  <p className="text-xs text-g1 font-bold mb-4">
                    방금 라벨 정확도 {labelScore}/{QUIZ_COUNT} — 정답을 정확히 붙일수록 실제 학습도 잘 돼요.
                  </p>
                )}

                <p className="text-xs font-bold text-txt2 mb-2">
                  모델 가중치{" "}
                  {phase === "train" ? `· epoch ${curve.length}/${epochs} 조정 중…` : ""}
                </p>
                <div
                  className="grid gap-[3px] mb-4"
                  style={{ gridTemplateColumns: `repeat(${W_COLS}, 1fr)` }}
                >
                  {weights.map((w, i) => (
                    <div
                      key={i}
                      className="aspect-square rounded-[2px] transition-colors duration-200"
                      style={{
                        background: `rgba(78,202,160,${phase === "idle" ? 0.15 : 0.2 + w * 0.8})`,
                      }}
                    />
                  ))}
                </div>

                <button
                  onClick={train}
                  disabled={running}
                  className="inline-flex items-center justify-center gap-2 bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50"
                >
                  {running
                    ? phase === "prep"
                      ? `라벨링 중… ${labeled}/${thumbs.length}`
                      : phase === "train"
                      ? "학습 진행 중…"
                      : "인식(추론) 중…"
                    : phase === "done"
                    ? "다시 학습"
                    : (
                      <>
                        <Rocket className="w-4 h-4 shrink-0" /> 학습 시작
                      </>
                    )}
                </button>
              </div>
            )}

            {/* ③ 실험 기록 (전원 심화) */}
            {state.yolo_runs.length > 0 && (
              <div className="bg-bg-card border border-brd rounded-2xl p-5">
                <StepTitle n={3}>실험 기록 — epoch별 정확도 비교</StepTitle>
                <p className="text-sm text-txt2 mb-3 flex items-start gap-1.5">
                  <Target className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>미션: epoch를 <b>5, 15, 30</b>으로 각각 학습시켜 정확도를 비교해보세요.</span>
                </p>
                <div className="overflow-hidden rounded-xl border border-brd">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-txt3 bg-[#F7F7F4]">
                        <th className="text-left font-semibold px-3 py-2">#</th>
                        <th className="text-left font-semibold px-3 py-2">epoch(반복)</th>
                        <th className="text-left font-semibold px-3 py-2">정확도</th>
                      </tr>
                    </thead>
                    <tbody>
                      {state.yolo_runs.map((r, i) => {
                        const isLast = i === state.yolo_runs.length - 1;
                        return (
                          <tr
                            key={i}
                            className={`border-t border-brd ${isLast ? "bg-g5" : ""}`}
                          >
                            <td className="px-3 py-2 font-mono text-txt3">{i + 1}</td>
                            <td className="px-3 py-2 font-mono font-bold text-txt2">{r.epoch}</td>
                            <td
                              className={`px-3 py-2 font-mono font-extrabold ${
                                isLast ? "text-g1" : "text-txt2"
                              }`}
                            >
                              {r.accuracy}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {state.yolo_runs.length >= 2 && (
                  <p className="text-xs text-txt3 mt-3 flex items-start gap-1.5">
                    <Eye className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      epoch를 2배로 늘려도 정확도는 조금밖에 안 올랐죠? 이게 바로{" "}
                      <b>수확체감</b>이에요.
                    </span>
                  </p>
                )}
                <button
                  onClick={() => clearYoloRuns(room)}
                  className="mt-3 text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2 hover:border-g3"
                >
                  기록 지우기
                </button>
              </div>
            )}

            {/* ④ 진단 */}
            {(phase === "done" || active) && (
              <div className="bg-bg-card border border-brd rounded-2xl p-5">
                <StepTitle n={4}>새 사진으로 진단하기</StepTitle>
                <p className="text-sm text-txt2 mb-3">
                  학습된 모델에 새 잎을 넣으면 <b>종류와 확률</b>로 답해요. 단, 신뢰도가{" "}
                  <b>{HOLD_THRESHOLD}% 미만</b>이면 함부로 단정하지 않고{" "}
                  <b>{HOLD_LABEL}</b>해요. 결과는 DB에 저장돼요.
                </p>
                <button
                  onClick={diagnose}
                  className="inline-flex items-center gap-2 bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition"
                >
                  <Leaf className="w-4 h-4 shrink-0" /> 새 잎 사진 진단하기
                </button>

                {/* 방금 진단 결과 — 신뢰도가 기준 미만이면 판정 대신 '판단보류' */}
                {lastDiag && (
                  <div
                    className="mt-4 rounded-xl border border-brd bg-bg-main p-4"
                    style={{ animation: "fadeIn 0.3s ease-out" }}
                  >
                    {lastDiag.label === HOLD_LABEL ? (
                      <>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[12px] font-extrabold px-2.5 py-1 rounded-full bg-[#F2F2EE] text-txt2 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {HOLD_LABEL}
                          </span>
                          <span className="text-sm font-extrabold text-txt3">
                            {lastDiag.crop} · 신뢰도 {lastDiag.confidence}%
                          </span>
                        </div>
                        <p className="text-sm text-txt2 leading-relaxed">
                          신뢰도 {lastDiag.confidence}% — <b>{HOLD_THRESHOLD}% 미만</b>이라 판정을
                          보류했어요. 좋은 AI는 모를 때 &lsquo;모른다&rsquo;고 말해요.
                        </p>
                      </>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span
                          className="text-[12px] font-extrabold px-2.5 py-1 rounded-full text-white"
                          style={{
                            background:
                              CLASSES.find((c) => c.name === lastDiag.label)?.color ?? "#999",
                          }}
                        >
                          {lastDiag.label}
                        </span>
                        <span className="text-sm font-extrabold text-g1">
                          {lastDiag.crop} · 신뢰도 {lastDiag.confidence}%
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ⑤ 테스트 잎으로 정밀도 확인 — 미니 혼동행렬 (전원 심화) */}
            {phase === "done" && (
              <div className="bg-bg-card border border-brd rounded-2xl p-5">
                <StepTitle n={5}>테스트 잎으로 정밀도 확인</StepTitle>
                <p className="text-sm text-txt2 mb-3">
                  정답을 숨긴 테스트 잎을 넣어 모델이 얼마나 정확히 맞히는지 세어봐요.
                  낮은 epoch로 학습하면 <b>오탐</b>이 늘어나는 걸 직접 확인해보세요.
                </p>
                <button
                  onClick={testLeaf}
                  disabled={tests.length >= 12}
                  className="inline-flex items-center gap-2 bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50 mb-4"
                >
                  <FlaskConical className="w-4 h-4 shrink-0" /> 테스트 잎 진단 ({tests.length}/12)
                </button>

                {tests.length > 0 && (
                  <>
                    <div className="overflow-hidden rounded-xl border border-brd">
                      <table className="w-full text-sm text-center">
                        <thead>
                          <tr className="text-txt3 bg-[#F7F7F4]">
                            <th className="px-3 py-2 font-semibold text-left">실제 \ 예측</th>
                            <th className="px-3 py-2 font-semibold">건강</th>
                            <th className="px-3 py-2 font-semibold">병</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="border-t border-brd">
                            <td className="px-3 py-2 font-semibold text-txt2 text-left bg-[#F7F7F4]">건강</td>
                            <td className="px-3 py-2 font-mono font-bold text-g1">{TN}</td>
                            <td className="px-3 py-2 font-mono font-bold text-red">{FP}</td>
                          </tr>
                          <tr className="border-t border-brd">
                            <td className="px-3 py-2 font-semibold text-txt2 text-left bg-[#F7F7F4]">병</td>
                            <td className="px-3 py-2 font-mono font-bold text-txt2">{FN}</td>
                            <td className="px-3 py-2 font-mono font-bold text-g1">{TP}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 mt-3 text-sm">
                      <span>
                        정밀도(precision){" "}
                        <b className="text-g1">{precision == null ? "—" : `${precision}%`}</b>
                      </span>
                      <span>
                        오탐(FP) <b className="text-red">{FP}개</b>
                      </span>
                    </div>

                    <p className="text-xs text-txt3 mt-3 leading-relaxed">
                      정확도가 낮으면 <b>오탐(건강한 잎을 병이라고 오해)</b>이 늘어요 — 농부가
                      멀쩡한 작물에 약을 치는 헛수고를 하게 되죠. 그래서 실제 앱은 신뢰도{" "}
                      <b>{HOLD_THRESHOLD}% 미만이면 판단을 보류</b>해요. 위 ④의 진단하기에서도
                      똑같이 동작해요.
                    </p>
                    <button
                      onClick={() => clearYoloTests(room)}
                      className="mt-3 text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2 hover:border-g3"
                    >
                      기록 지우기
                    </button>
                  </>
                )}
              </div>
            )}

            {/* ⑥ 생각 정리 (전원) */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={6}>생각 정리</StepTitle>
              <p className="text-sm text-txt2 mb-3 flex items-start gap-1.5">
                <MessageSquareText className="w-4 h-4 shrink-0 mt-0.5" />
                <span>AI 정확도를 높이려면 어떻게 해야 할까요? (epoch 실험에서 알게 된 점을 적어보세요)</span>
              </p>
              <textarea
                value={state.reflections["yolo"] ?? ""}
                onChange={(e) => setReflection(room, "yolo", e.target.value)}
                rows={3}
                placeholder="예: epoch를 늘리면 정확도가 오르지만 어느 순간부터는 거의 안 올랐다…"
                className="w-full rounded-xl border border-brd bg-bg-main p-3 text-sm text-txt2 resize-y focus:border-g1 focus:outline-none"
              />
              {(state.reflections["yolo"] ?? "").trim().length > 0 && (
                <p className="text-xs text-g1 font-bold mt-2">✓ 저장됨</p>
              )}
            </div>
          </>
        }
        right={
          <>
            {curve.length > 0 && (
              <div className="bg-bg-card border border-brd rounded-2xl p-4">
                <div className="flex gap-5 text-sm mb-2 px-1">
                  <span>
                    loss(점선) <b className="text-red">{lastLoss}</b>
                  </span>
                  <span>
                    정확도(실선) <b className="text-g1">{accuracy}%</b>
                  </span>
                  <span className="text-txt3 ml-auto">
                    epoch {curve.length}/{epochs}
                  </span>
                </div>
                <ResponsiveContainer width="100%" height={170}>
                  <LineChart data={curve}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="epoch" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    {/* 색약 대응: loss는 점선으로 — 색이 없어도 정확도(실선)와 구분된다 */}
                    <Line type="monotone" dataKey="loss" stroke="#F08080" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="acc" stroke="#4ECAA0" strokeWidth={2} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
            <SupabasePanel
              table="diagnoses"
              columns={[
                { key: "id", label: "id" },
                { key: "crop", label: "crop" },
                { key: "label", label: "label" },
                { key: "confidence", label: "conf" },
                { key: "created_at", label: "created_at" },
              ]}
              rows={state.diagnoses}
              emptyHint="모델을 학습시키고 '진단하기'를 누르면 결과가 쌓여요."
              format={(k, v) =>
                k === "created_at" ? fmtTime(v) : k === "confidence" ? `${v}%` : String(v ?? "—")
              }
            />
            {active && (
              <>
                <DoneBanner href="/control/app" cta={<span className="inline-flex items-center gap-1.5"><Smartphone className="w-4 h-4" />내 앱에서 확인</span>}>
                  AI 진단 기능이 켜졌어요! (정확도{" "}
                  {String(state.stations.yolo.payload.accuracy ?? "")}%)
                </DoneBanner>
                <button
                  onClick={() => deactivateStation(room, "yolo")}
                  className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2"
                >
                  연결 해제
                </button>
              </>
            )}
          </>
        }
      />
    </LabShell>
  );
}
