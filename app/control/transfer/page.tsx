"use client";

// ━━━ STEP 2 — AI 전이학습 (PC 레이아웃) ━━━
//
//   ▸ 시뮬레이션이 아니라 "진짜" 학습: 브라우저 안 TensorFlow.js 전이학습.
//     (Teachable Machine 과 같은 원리 — 파이프라인은 lib/trainer.ts)
//   ▸ 특징 추출기(MobileNet v2)는 public/models/ 셀프호스팅 — 외부 네트워크 없음.
//   ▸ 견본 이미지 출처: AI Hub 71451 「시설작물 질병 진단 이미지」 딸기(설향) 샘플의
//     대상 위치 라벨 박스를 잘라낸 것 (scripts/make_train_samples.py 로 생성,
//     public/train-samples/ 에 커밋). 건강한 잎=정상(0) 박스, 병해 잎=역병·시들음병·
//     잎끝마름·황화 박스 중 증상이 또렷한 것.
//   ▸ 잎 질병·딸기 익음 두 모드 중 하나를 골라 독립적으로 학습·판정한다. 모델은 방·모드별 IndexedDB 저장이라
//     모드를 바꿔도 다른 모드의 모델은 남는다(lib/trainer). 위저드 위치도 모드마다 따로 둔다.
//   ▸ 화면 구성: StepWizard(공용) — 세부 단계를 한 화면에 하나씩 크게 보여준다.
//     잎: ① 견본 데이터 → ② 웹캠으로 내 사진 찍기(필수 · 건강한 잎 4장) → ③ 시험 문제 고르기 → ④ 학습
//     → ⑤ 홀드아웃 평가 → ⑥ 데이터 품질 실험(양·라벨 오염 비교) → ⑦ 판단보류 기준 실험 → ⑧ 진단
//     → ⑨ 데이터 편향 찾기 → ⑩ 카메라 판정
//     딸기: ① ~ ⑤(② 는 단계마다 2장) → ⑥ 카메라 판정 — 데이터 실험은 시간상 잎 모드에서만 한다
//   ▸ 마지막 카메라 판정(CameraJudge)은 선택한 모델만 사용한다. 그 모델의 ⑤ 평가 + 카메라 판정이면 STEP 2 완료다.
//   ▸ ③에서 학생이 직접 고른 홀드아웃(시험 문제)을 ④가 그대로 분할에 쓴다 — "공부한
//     문제로 시험 보면 반칙"이라 반드시 학습 전에 고른다. 선택을 바꾸면(학습·평가 후)
//     그 결과는 더 이상 유효하지 않으므로 하류 결과를 전부 지운다.
//   ▸ ⑥⑦의 비교 학습은 전부 임시 헤드로만 돈다 — ⑤에서 저장한 내 모델(IndexedDB)은
//     절대 덮어쓰지 않고, 숫자만 읽은 뒤 즉시 dispose 한다.
//   ▸ ⑤ 평가 후 방의 최고 검증 정확도를 room_scores 에 upsert — 테이블이 없는 DB는
//     조용히 건너뛴다 (lib/eduSupabase.ts 의 기능 감지 패턴).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useClassHours, useShortClass } from "@/lib/v2/classHours";
import {
  useRoom,
  useRoomState,
  insertDiagnosis,
  activateStation,
  addTransferRun,
  clearTransferRuns,
  addTransferTest,
  clearTransferTests,
  addTransferQuality,
  clearTransferQuality,
  addTransferLossRun,
  clearTransferLossRuns,
  setLastTransferLossRunHoldout,
  wizardKey,
  safeGet,
  safeSet,
} from "@/lib/sim";
import { upsertRoomScoreIfBetter } from "@/lib/eduSupabase";
import { useLang, pick, type Lang } from "@/lib/lang";
import { HOLD_THRESHOLD, HOLD_LABEL, OUT_OF_SCOPE_LABEL, OUT_OF_SCOPE_NOTE, MODEL_SCORE_NOTE, RIPENESS_INDEX_NOTE, RANGE_LABEL_RE, TASK_DEFS, rangeLabel, ripenessPercent, judgementLabel, taskMetaKey, type TaskKey, type ClassDef } from "@/lib/leafModelConstants";
import { useTestAnswers, useTestFill, useTestMode } from "@/lib/testMode";
import {
  StationTitle,
  ConceptCard,
  SupabasePanel,
  DoneNote,
  Term,
  useRequireRoom,
  CAM_FIRST_FRAME_MS,
  CodeCell,
  CodeView,
} from "../shared";
import { type WizardSubStep } from "../stepWizard";
import { TransferWizard } from "./TransferWizard";
import { ChevronDownIcon, CircleInfoIcon, TuneIcon } from "../icons";
import { ConfigSyntax } from "./ConfigSyntax";
import "./transfer.css";
import { StationShell } from "../stationShell";
import { aiLabelText, diagCellText } from "../displayMaps";
import { CameraJudge } from "./CameraJudge";
import { ModelModes } from "./ModelModes";
import { FinalExam } from "./FinalExam";
import { type FinalExamResult } from "@/lib/finalExam";
import { binaryF1 } from "@/lib/classificationMetrics";
import { bundledEmbedding } from "@/lib/bundledEmbeddings";
import {
  MIN_PER_CLASS,
  EPOCHS_MIN,
  EPOCHS_MAX,
  LR_MIN,
  LR_MAX,
  THRESH_MIN_PCT,
  THRESH_MAX_PCT,
  thresholdRatioText,
  parseConfigCell,
  parseMetricCell,
  parseThresholdCell,
  defaultHoldCount,
  METRIC_JS_HINT,
} from "./parseCells";
import { type Curve, LossChart, AccChart, EvalAccChart, EpochLogPanel } from "./charts";
import {
  Camera,
  Leaf,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Rocket,
  Target,
  Eye,
  Check,
  X,
  FlaskConical,
  Search,
  Brain,
  Video,
  VideoOff,
  Trash2,
  Upload,
  Lightbulb,
} from "lucide-react";

// 타입만 가져온다 — tfjs/trainer 코드는 dynamic import 로 이 페이지에서만 로드됨
type Trainer = typeof import("@/lib/trainer");
type Head = ReturnType<Trainer["createHead"]>;
type Prediction = import("@/lib/trainer").Prediction;
// 실험③ 전용 — lib/explain.ts 도 trainer.ts 와 같은 이유로 dynamic import 만 쓴다
type Explainer = typeof import("@/lib/explain");

// glyph: 색약 학생도 구분할 수 있도록 색에 병기하는 모양 기호 (● / ▲)
// TASK_DEFS의 name은 saveHead meta·STEP 4 판정에 저장되는 데이터라 값은 그대로
// 둔다. nameEn 은 화면 표시 전용(en) 맵 — 저장/비교 로직은 절대 nameEn 을 보지 않는다.
type ClassKey = string;
const clsName = (c: ClassDef, lang: Lang) => (lang === "en" ? c.nameEn : c.name);
// 방별로 고른 학습 모드(잎/익음). `dg_*:<방>` 꼴이라 방 초기화가 함께 지운다
const taskKey = (room: string) => `dg_transfer_task:${room}`;
// 브라우저 「뒤로」 이탈 확인용으로 쌓은 같은 주소 기록의 표시(history.state 칸)
const LEAVE_GUARD = "dgLeaveGuard";
// 위저드 위치는 모드마다 따로 — 단계 수가 달라(잎 10·딸기 6) 키를 나눠 쓰면 모드를 바꿀 때 위치가 잘린다.
//   잎은 예전 키 그대로, 딸기는 `:ripeness` 꼬리(방 초기화 스윕의 `:<방>:` 중간 일치에 걸린다). 방 미정이면 빈 키
const transferWizardKey = (room: string, task: TaskKey) => {
  const k = wizardKey("transfer", room);
  return k && task === "ripeness" ? `${k}:ripeness` : k;
};
// 데이터 실험 단계 — 시간상 잎 모드에서만 한다(딸기는 ①~⑤ 뒤 바로 카메라 판정).
// 2시간판(lib/v2/classHours useShortClass)은 잎 모드에서도 빼고 ⑤ 시험 평가 뒤 바로 카메라 판정. 내용은 강사 시연으로
const LEAF_ONLY_STEPS = new Set(["quality", "threshold", "diagnose", "bias"]);
// 4시간판 「파이썬」 단계. Pyodide·예제 사진은 이 단계를 열 때만 받는다
const PythonStep = dynamic(() => import("./PythonStep"), { ssr: false });

const HOLD_LABEL_EN = "Hold judgment";
/** 화면에 보여줄 판단보류 문구만 lang 을 따른다 (저장 값은 항상 HOLD_LABEL) */
const holdLabelText = (lang: Lang) => (lang === "en" ? HOLD_LABEL_EN : HOLD_LABEL);

/** ⑧ 진단 한 건의 저장 라벨과 익음 정도(%). 익음 모드는 확신도가 낮아도 이웃 두 단계에 몰렸으면
 *  판단보류 대신 「A~B 사이」+ 익음 정도로 남긴다(pred.range). 학습 범위 밖·그 밖의 보류는 그대로 보류. */
function diagnosisOf(pred: Prediction, isRipeness: boolean, classNames: readonly string[]) {
  const label = judgementLabel(pred, isRipeness, classNames);
  const percent = isRipeness && (!pred.hold || pred.range) ? ripenessPercent(pred.probs) : null; // 판단보류면 익음 정도를 보이지 않는다
  return { label: percent === null ? label : `${label} · 익음 정도 ${percent}%`, percent };
}
// ② 웹캠 단계에서 클래스마다 직접 찍어야 하는 장수 — 전원이 데이터 만드는 과정을
// 손으로 겪게 하려고 둔 게이트다(견본만으로는 통과되지 않는다). 0 이면 그 클래스는 직접 찍지 않는다.
//   잎 모드는 건강한 잎만 4장: 학생에게 있는 건 건강한 모종뿐이라 병해 칸을 자기 모종으로 채우면
//   라벨이 틀리고, STEP 4 에서 그 모종을 병해로 잡는다. 병해는 견본으로 배운다.
//   (2026-10-17 측정 30회, ⑨ 뒤 모델, 웹캠처럼 바꾼 AI Hub 건강한 잎: 모종을 건강으로 46~57% → 87~89%,
//   병해 오판 7.5~14.8% → 0.3~1.2%. docs/reports/잎_병해_모종판정_측정_20261017.md)
const camQuota = (isRipeness: boolean, key: ClassKey) => (isRipeness ? 2 : key === "healthy" ? 4 : 0);
// ② 견본과 너무 다른 사진(빈 화면·키트 등)이 연속으로 이만큼 막히면 견본으로 이어 가게 잠금을 푼다 — 수업이 멈추지 않게.
//   진짜 사진이 연속 5번 막힐 확률은 측정상 0.3% 남짓(잎이 많이 섞인 먼 딸기 사진이 한 번 막힐 확률 32%)
const CAM_MISS_LIMIT = 5;
// ② 촬영 거르기는 모드의 견본(고정 파일)으로만 정해져 방·새로 그리기와 상관없이 같다 — 모드별로 한 번 만든다.
//   (함수를 담은 useRef 를 부르면 React Compiler 가 이 화면 메모이제이션을 포기해 모듈에 둔다)
const captureGates = new Map<TaskKey, (emb: Float32Array) => boolean>();
// AI 엔진 로딩이 이만큼 넘으면 "오래 걸린다"고 알리고 다시 받을 길을 준다 (로딩은 계속 돈다)
const AI_SLOW_MS = 20_000;
const EXP_PER_CLASS = 4; // 실험 ①-A(데이터 양): 클래스당 이만큼만 남기고 학습
const EXP_EPOCH_MS = 150; // 비교 실험 페이싱 — 본 학습(500ms)보다 빠르게, 값은 실측치 그대로
const LR_DEFAULT = 0.001; // F3 config 셀·슬라이더의 learningRate 초기값(허용 범위는 parseCells.ts)
// F3 config 셀의 처음 뜨는 문구 — useState 초기값과 테스트 모드 채우기(blank 판정)가 같은 값을 본다
const CONFIG_TEMPLATE = "const config = { epochs: ___, learningRate: 0.001 };";

type Phase = "idle" | "train" | "done";
// source — 이 사진이 어디서 왔는지. 썸네일 배지로 보여줘서 학생이 "내가 넣은 것"과
// "미리 들어 있던 것"을 구분할 수 있게 한다.
// 보충 = ⑨ 편향 찾기에서 건강한 잎 상자에 더한, 여러 모양으로 찍힌 건강한 잎 사진
type SampleSource = "견본" | "웹캠" | "업로드" | "보충";
type Sample = { id: number; thumb: string; emb: Float32Array; source: SampleSource };
// source(데이터)는 그대로 두고, 썸네일 배지 글자만 lang 을 따른다 (캠→cam, 내→mine)
const SOURCE_BADGE: Partial<Record<SampleSource, string>> = { 웹캠: "캠", 업로드: "내", 보충: "보충" };
const SOURCE_BADGE_EN: Partial<Record<SampleSource, string>> = { 웹캠: "cam", 업로드: "mine", 보충: "added" };
const sourceBadgeText = (source: SampleSource, lang: Lang) =>
  lang === "en" ? SOURCE_BADGE_EN[source] : SOURCE_BADGE[source];
type Held = { key: ClassKey; sample: Sample };
// 딸기 익음 인쇄 사진(docs/print/딸기익음_사진.html) 9장: 시험 문제 자동 선택에서 뺀다.
//   학생이 이 종이를 웹캠으로 찍으면 비슷한 사진이 학습에 들어가 시험과 섞인다. 인쇄물이 바뀌면 같이 고친다.
const PRINTED_SAMPLES = new Set(
  ["unripe/unripe_05", "unripe/unripe_13", "unripe/unripe_19", "half/half_09", "half/half_14", "half/half_18", "ripe/ripe_09", "ripe/ripe_13", "ripe/ripe_20"].map(
    (f) => `/train-samples/${f}.jpg`
  )
);
type EvalResult = { sample: Sample; truthKey: ClassKey; pred: Prediction };
// 비교 실험(⑥)에서 홀드아웃 한 장씩 채점한 결과 — 화면의 O/X 그리드·분수가
// runQualityExp 안에서 실제로 판정한 값과 반드시 같도록, 이 결과에서 acc 를 계산한다.
type ExpResult = { thumb: string; truthKey: ClassKey; classIdx: number; ok: boolean };
// ⑨ 편향 찾기: 비스듬히 찍힌 건강한 잎 새 사진을 판정한 결과. correct = 건강한 잎으로 맞힌 장수,
//   acc = 그 판정을 한 모델의 ⑤ 시험 문제 정확도(전후 비교가 다른 모델 숫자와 섞이지 않게 함께 둔다)
type BiasRun = { results: ExpResult[]; correct: number; acc: number | null };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function shuffle<T>(arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ━━━ addTransferQuality 의 kind/detail — 저장 데이터는 그대로, 화면 표시만 lang 을 따른다 ━━━
//   kind: "양"(실험 ①-A)/"라벨"(실험 ①-B). detail 은 장수가 들어간 문장이라 고정 맵 대신
//   패턴을 그대로 다시 조립한다 (예: "클래스당 4장" → "4 per class").
const qualityKindText = (kind: "양" | "라벨", lang: Lang) =>
  lang === "en"
    ? kind === "양"
      ? "A: data volume"
      : "B: label noise"
    : kind === "양"
    ? "A 데이터 양"
    : "B 라벨 오염";
function qualityDetailText(detail: string, lang: Lang): string {
  if (lang !== "en") return detail;
  const perClass = detail.match(/^클래스당 (\d+)장$/);
  if (perClass) return `${perClass[1]} per class`;
  const labelNoise = detail.match(/^라벨 (\d+)장 오염$/);
  if (labelNoise) return `${labelNoise[1]} label(s) flipped`;
  return detail;
}

// ━━━ 렌더 비용이 큰 서브트리는 memo 로 분리 ━━━
//   학습 epoch·채점·타이핑 등으로 페이지가 리렌더될 때마다 썸네일 100장·recharts·
//   테이블까지 전부 다시 그리면 저사양 PC에서 눈에 띄게 버벅인다. props(배열 참조)가
//   바뀔 때만 다시 그리도록 잘라낸다.

/** 클래스별 샘플 썸네일 그리드 — samples[key] 배열이 바뀔 때만 리렌더 */
const SampleThumbGrid = memo(function SampleThumbGrid({
  list,
  name,
  lang,
  isRipeness = false,
}: {
  list: Sample[];
  name: string;
  lang: Lang;
  isRipeness?: boolean;
}) {
  return (
    <div
      className={`${isRipeness ? "flex flex-wrap items-start" : "grid grid-cols-8 sm:grid-cols-10 items-start"} gap-1.5 max-h-[320px] overflow-y-auto thin-scroll`}
      role="region"
      aria-label={pick(lang, `${name} 샘플 목록`, `${name} sample list`)}
      tabIndex={0}
    >
      {list.map((s) => (
        <div
          key={s.id}
          className={`flex flex-col rounded-sm overflow-hidden border border-line${isRipeness ? " w-16 shrink-0" : ""}`}
        >
          {/* 임베딩까지 끝난 실제 학습 샘플 썸네일 */}
          {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 견본/웹캠/업로드 dataURL 썸네일 */}
          <img src={s.thumb} alt="" loading="lazy" decoding="async" className="w-full aspect-square object-cover" />
          {/* 출처 배지는 사진 아래 줄: 사진 위에 두면 좁은 칸에서 사진을 절반 가까이 덮었다 */}
          {sourceBadgeText(s.source, lang) && (
            <span className="bg-txt2 text-white text-xs font-bold leading-4 text-center truncate">
              {sourceBadgeText(s.source, lang)}
            </span>
          )}
        </div>
      ))}
    </div>
  );
});

/** ③ 시험 문제 고르기 — 썸네일 클릭으로 홀드아웃 토글. list/selected 참조가 바뀔 때만 리렌더 */
const HoldoutPickerGrid = memo(function HoldoutPickerGrid({
  list,
  name,
  selected,
  onToggle,
  lang,
}: {
  list: Sample[];
  name: string;
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  lang: Lang;
}) {
  return (
    <div
      className="grid grid-cols-6 sm:grid-cols-8 items-start gap-1.5 max-h-[200px] overflow-y-auto thin-scroll"
      role="region"
      aria-label={pick(lang, `${name} 시험 문제 고르기`, `${name} pick test questions`)}
      tabIndex={0}
    >
      {list.map((s) => {
        const held = selected.has(s.id);
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onToggle(s.id)}
            aria-pressed={held}
            aria-label={
              held
                ? pick(lang, `${name} 샘플: 시험 문제에서 빼고 학습용으로 쓰기`, `${name} sample: remove from test set, use for training`)
                : pick(lang, `${name} 샘플: 시험 문제로 숨기기`, `${name} sample: hide as a test question`)
            }
            className={`flex flex-col rounded-sm overflow-hidden border-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-g1 ${
              held ? "border-[#B45309]" : "border-line"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 견본/웹캠/업로드 dataURL 썸네일 */}
            <img src={s.thumb} alt="" loading="lazy" decoding="async" className="w-full aspect-square object-cover" />
            {/* 띠는 사진 아래 줄에: 사진 위 7px 글자는 읽을 수 없었다 */}
            {held && (
              <span className="bg-[#B45309] text-white text-xs font-bold text-center leading-4 py-0.5">
                {pick(lang, "시험", "test")}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
});

/** 실험③ — 히트맵을 볼 사진 한 장을 고른다(단일 선택). list/selectedId 참조가 바뀔 때만 리렌더.
 *  HoldoutPickerGrid 와 같은 카드 문법(썸네일 버튼 그리드 + aria-pressed) — 다만 여기는 여러 장이
 *  아니라 한 장만 고른다. */
const CamPickerGrid = memo(function CamPickerGrid({
  list,
  selectedId,
  onSelect,
  lang,
  classes: CLASS_DEFS,
  disabled = false,
}: {
  list: (Sample & { key: ClassKey })[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  lang: Lang;
  classes: ClassDef[];
  /** 히트맵 계산 중(camRunning)에는 다른 사진을 고르지 못하게 막는다 — 계산 도중 사진을
   *  바꾸면 그리드는 새로 고른 사진을 가리키는데 결과 카드는 계산을 시작할 때 골랐던
   *  (이미 안 보이는) 옛 사진 것으로 나와, 그리드와 결과가 서로 어긋난 채로 남는다. */
  disabled?: boolean;
}) {
  return (
    <div
      className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 max-h-[168px] overflow-y-auto thin-scroll"
      role="region"
      aria-label={pick(lang, "히트맵을 볼 사진 고르기", "Pick a photo to see the heatmap")}
      tabIndex={0}
    >
      {list.map((s) => {
        const selected = s.id === selectedId;
        const cls = CLASS_DEFS.find((c) => c.key === s.key);
        const name = cls ? clsName(cls, lang) : "";
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onSelect(s.id)}
            disabled={disabled}
            aria-pressed={selected}
            aria-label={
              selected
                ? pick(lang, `${name} 사진: 지금 고른 사진`, `${name} photo: currently selected`)
                : pick(lang, `${name} 사진: 이 사진으로 히트맵 만들기`, `${name} photo: build a heatmap from this one`)
            }
            className={`relative rounded-sm overflow-hidden border-2 aspect-square focus-visible:outline focus-visible:outline-2 focus-visible:outline-g1 disabled:opacity-40 disabled:cursor-not-allowed ${
              selected ? "border-inverse-bg" : "border-line"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 견본/웹캠/업로드 dataURL·URL 썸네일 */}
            <img src={s.thumb} alt="" className="w-full h-full object-cover" />
          </button>
        );
      })}
    </div>
  );
});

// 실험③ 히트맵 색 — 초록(#2D7A5F)→호박(#B45309)→빨강(#C0392B). CLASS_DEFS(건강/병해)·
// 판단보류 배지와 같은 계열 색이라 "빨강=병해/의심 쪽에 크게 쓴 자리"라는 기존 색 감각을 그대로 탄다.
const HEAT_STOPS: [number, number, number][] = ["#2D7A5F", "#B45309", "#C0392B"].map((hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
});
function heatColor(v: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, v));
  const seg = t < 0.5 ? 0 : 1;
  const local = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
  const [r1, g1, b1] = HEAT_STOPS[seg];
  const [r2, g2, b2] = HEAT_STOPS[seg + 1];
  return [r1 + (r2 - r1) * local, g1 + (g2 - g1) * local, b1 + (b2 - b1) * local];
}
// 히트맵을 그리는 캔버스의 내부 해상도 — trainer.ts 의 IMG_SIZE(224)와 같은 값을 여기 독립
// 상수로 둔다(정적 import 로 trainer.ts/tfjs 를 이 페이지 초기 번들에 끌어들이지 않기 위해).
const CAM_CANVAS_SIZE = 224;

// 히트맵에서 주목도가 가장 높은 칸의 위치를 말로 바꾼다 — 캔버스는 색(초록→호박→빨강)
// 으로만 정보를 담아 적록색약 학생은 구분이 어렵고, 스크린리더에는 아무 위치 정보도
// 전달되지 않는다(role="img" aria-label이 예측 클래스·신뢰도만 말했다). 격자 해상도와
// 무관하게 3×3 영역(위/가운데/아래 × 왼쪽/가운데/오른쪽)으로 설명한다.
function hottestRegionLabel(grid: number[][], lang: Lang): string {
  const values = grid.flat();
  if (!values.length || Math.max(...values) - Math.min(...values) < 1e-9)
    return pick(lang, "위치별 차이 없음", "no spatial differences");
  let best = { r: 0, c: 0, v: -Infinity };
  grid.forEach((row, r) =>
    row.forEach((v, c) => {
      if (v > best.v) best = { r, c, v };
    })
  );
  const rows = grid.length || 1;
  const cols = grid[0]?.length || 1;
  const vBand = best.r < rows / 3 ? 0 : best.r < (rows * 2) / 3 ? 1 : 2;
  const hBand = best.c < cols / 3 ? 0 : best.c < (cols * 2) / 3 ? 1 : 2;
  const V_KO = ["위쪽", "가운데", "아래쪽"];
  const H_KO = ["왼쪽", "가운데", "오른쪽"];
  const V_EN = ["top", "middle", "bottom"];
  const H_EN = ["left", "center", "right"];
  return pick(
    lang,
    vBand === 1 && hBand === 1 ? "사진 한가운데" : `사진 ${V_KO[vBand]} ${H_KO[hBand]}`,
    vBand === 1 && hBand === 1 ? "the center of the photo" : `the ${V_EN[vBand]}-${H_EN[hBand]} of the photo`
  );
}

/** 실험③ 결과 — 사진 위에 히트맵을 그린다. thumb/grid/opacity 가 바뀔 때마다 다시 그린다.
 *  캔버스는 시각 정보라 role="img"+aria-label 로 같은 내용을 글로도 전달한다. */
function HeatmapCanvas({
  thumb,
  grid,
  opacity,
  label,
}: {
  thumb: string;
  grid: number[][];
  opacity: number; // 0~100
  label: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (cancelled) return;
      canvas.width = CAM_CANVAS_SIZE;
      canvas.height = CAM_CANVAS_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, CAM_CANVAS_SIZE, CAM_CANVAS_SIZE);
      ctx.drawImage(img, 0, 0, CAM_CANVAS_SIZE, CAM_CANVAS_SIZE);
      const gridSize = grid.length;
      const cell = CAM_CANVAS_SIZE / gridSize;
      const alpha = opacity / 100;
      for (let r = 0; r < gridSize; r++) {
        for (let c = 0; c < gridSize; c++) {
          const v = Math.min(1, Math.max(0, grid[r]?.[c] ?? 0));
          const [cr, cg, cb] = heatColor(v);
          // 색약 대응: 색조(초록↔빨강) 차이만으로는 적록색약에서 구분이 어려우므로,
          // 칸의 불투명도도 주목도(v)에 비례해 바꾼다 — 주목도가 낮은 칸은 원본
          // 사진이 더 비쳐 보이고, 높은 칸일수록 진하게 덮여 밝기 축으로도 구분된다.
          const cellAlpha = alpha * (0.15 + 0.85 * v);
          ctx.fillStyle = `rgba(${Math.round(cr)}, ${Math.round(cg)}, ${Math.round(cb)}, ${cellAlpha})`;
          ctx.fillRect(c * cell, r * cell, cell, cell);
        }
      }
    };
    img.src = thumb;
    return () => {
      cancelled = true;
    };
  }, [thumb, grid, opacity]);
  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className="w-full max-w-[224px] aspect-square rounded-xl border border-line"
    />
  );
}

/** 채점 결과 썸네일 그리드 — evalResults 배열이 바뀔 때만 리렌더 */
const EvalResultsGrid = memo(function EvalResultsGrid({
  results,
  lang,
  classes: CLASS_DEFS,
}: {
  results: EvalResult[];
  lang: Lang;
  classes: ClassDef[];
}) {
  return (
    <div className="grid grid-cols-4 sm:grid-cols-8 items-start gap-1.5 mb-4">
      {results.map((r, i) => {
        const ok = CLASS_DEFS.findIndex((c) => c.key === r.truthKey) === r.pred.classIdx;
        return (
          <div key={i} className="relative flex flex-col rounded-md overflow-hidden border border-line">
            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 썸네일 */}
            <img src={r.sample.thumb} alt="" className="w-full aspect-square object-cover" />
            <span
              className={`absolute top-0.5 left-0.5 rounded-full bg-white/90 p-0.5 ${
                ok ? "text-label-normal" : "text-red"
              }`}
            >
              {ok ? (
                <Check className="w-3.5 h-3.5" strokeWidth={3} />
              ) : (
                <X className="w-3.5 h-3.5" strokeWidth={3} />
              )}
            </span>
            {r.pred.hold && (
              <span className="bg-[#B45309] text-white text-xs font-bold text-center leading-4 py-0.5 px-0.5 break-keep [text-wrap:balance]">
                {/* 구간 판정은 ⑧ 진단과 같은 이름으로 보인다(점수·장수는 보류로 센다). 띠는 사진 아래 줄 */}
                {/* 좁은 칸에서 「반쯤 익음~ / 다 익음 사이」로 갈리지 않게 「~」 앞뒤를 이음(U+2060) */}
                {r.pred.range ? aiLabelText(rangeLabel(CLASS_DEFS.map((c) => c.name), r.pred.range), lang).replace("~", "\u2060~\u2060") : holdLabelText(lang)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
});


/** ⑥ 비교 실험(A·B) 홀드아웃 채점 결과 — O/X 그리드. runQualityExp 안에서 실제
 *  predictEmbedding 으로 매긴 결과 그대로라, 옆의 분수·CompareStat 숫자와 항상 일치한다 */
const ExpResultsGrid = memo(function ExpResultsGrid({ results }: { results: ExpResult[] }) {
  return (
    <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 mb-2">
      {results.map((r, i) => (
        <div key={i} className="relative rounded-md overflow-hidden border border-line aspect-square">
          {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 썸네일 */}
          <img src={r.thumb} alt="" className="w-full h-full object-cover" />
          <span
            className={`absolute top-0.5 left-0.5 rounded-full bg-white/90 p-0.5 ${
              r.ok ? "text-label-normal" : "text-red"
            }`}
          >
            {r.ok ? (
              <Check className="w-3.5 h-3.5" strokeWidth={3} />
            ) : (
              <X className="w-3.5 h-3.5" strokeWidth={3} />
            )}
          </span>
        </div>
      ))}
    </div>
  );
});

/** 비교 실험 결과 — 기준(전체 데이터)과 실험 조건의 검증 정확도를 나란히 (전부 실측치) */
function CompareStat({
  baseLabel,
  baseAcc,
  baseCorrect,
  expLabel,
  expAcc,
  expResults,
  lang,
}: {
  baseLabel: string;
  baseAcc: number;
  baseCorrect: number;
  expLabel: string;
  /** 없으면 비교 학습 중 — 오른쪽 칸을 「학습 중…」으로 채운다 */
  expAcc?: number;
  /** 같은 시험 문제를 채점한 결과 — 차이는 반올림한 % 끼리 빼지 않고 맞힌 장수 차로 낸다(91.7−83.3 = 8.4 가 아니라 실제 차이 8.3) */
  expResults?: ExpResult[];
  lang: Lang;
}) {
  const expCorrect = expResults?.filter((r) => r.ok).length ?? 0;
  const delta = Math.round(((baseCorrect - expCorrect) / Math.max(1, expResults?.length ?? 0)) * 1000) / 10;
  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-3 max-w-md">
        <div className="rounded-xl bg-bg-alt p-4">
          <p className="text-xs font-bold text-label-alternative">{baseLabel}</p>
          <p className="text-3xl font-bold text-label-normal leading-none mt-1.5">{baseAcc}%</p>
        </div>
        <div className="rounded-xl bg-bg-alt p-4">
          <p className="text-xs font-bold text-label-alternative">{expLabel}</p>
          {expResults ? (
            <p className="text-3xl font-bold text-label-neutral leading-none mt-1.5">{expAcc}%</p>
          ) : (
            <p className="text-xl font-bold text-label-alternative leading-[30px] mt-1.5">{pick(lang, "학습 중…", "Training…")}</p>
          )}
        </div>
      </div>
      {expResults && <p className="text-xs text-label-alternative mt-2">
        {delta > 0
          ? pick(lang, `검증 정확도가 ${delta}%p 떨어졌어요.`, `Validation accuracy dropped by ${delta} points.`)
          : delta < 0
          ? pick(
              lang,
              `오히려 ${Math.abs(delta)}%p 올랐어요. 무작위로 뽑다 보면 이런 판도 나와요.`,
              `It actually rose ${Math.abs(delta)} points. Random sampling can turn out this way.`
            )
          : pick(lang, "점수가 같았어요.", "The scores were the same.")}
      </p>}
    </div>
  );
}

// ⑥ 비교 학습 진행 — epoch n/N 만큼 채운다(버튼 글자의 「epoch n/N」과 같은 값)
function EpochBar({ done, total, lang }: { done: number; total: number; lang: Lang }) {
  return (
    <div
      role="progressbar"
      aria-label={pick(lang, "비교 학습 진행", "Comparison training progress")}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      className="mt-3 h-2 w-full max-w-xl overflow-hidden rounded-full bg-sub-normal"
    >
      <div className="h-full rounded-full bg-dark-accent-light transition-[width] duration-300" style={{ width: `${total > 0 ? (done / total) * 100 : 0}%` }} />
    </div>
  );
}

// 실험에 넣은 사진 줄 — ⑥ ①-B 라벨을 뒤집은 사진, ⑨ 건강한 잎 상자에 더한 사진. 사진 아래 띠에 붙은 라벨을 적는다
function TaggedThumbs({ title, thumbs, tag, color }: { title: string; thumbs: readonly string[]; tag: string; color: string }) {
  return (
    <div className="mt-4">
      <p className="text-xs font-bold text-label-alternative mb-1.5">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {thumbs.map((thumb, i) => (
          <div key={i} className="flex w-14 flex-col rounded-md overflow-hidden border-2" style={{ borderColor: color }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 썸네일 */}
            <img src={thumb} alt="" className="w-full h-[52px] object-cover" />
            <span className="flex-1 text-white text-xs font-bold text-center leading-4 py-0.5 break-keep" style={{ background: color }}>
              {tag}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ━━━ 단계를 떠나면 웹캠을 끈다 ━━━
//   위저드는 단계 내용만 갈아끼우고 페이지는 그대로 마운트돼 있다. 그래서 웹캠 단계를
//   벗어나도 <video> 만 사라지고 MediaStream 은 살아 있어, 카메라 표시등이 계속 켜진 채
//   남는다(학생은 껐다고 생각한다). 이 컴포넌트가 단계 언마운트에 맞춰 스트림을 끊는다.
function StopWebcamOnLeave({ stop, aliveRef }: { stop: () => void; aliveRef: { current: boolean } }) {
  const ref = useRef(stop);
  useEffect(() => {
    ref.current = stop;
  }, [stop]);
  // 언마운트(= 단계 이탈·페이지 이동) 시점에만 끈다. aliveRef 는 권한 창 대기 중에 떠난 경우 뒤늦게 온 스트림을 버리게 한다
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      ref.current();
    };
  }, [aliveRef]);
  return null;
}

// 실습용 Supabase 패널 — props(rows 참조)가 안 바뀌면 리렌더 생략.
// columns/format 이 매 렌더마다 새 참조면 memo 가 무력화되므로 모듈 상수로 둔다.
const MemoSupabasePanel = memo(SupabasePanel);
const DIAG_COLUMNS = [
  { key: "id", label: "id" },
  { key: "crop", label: "crop" },
  { key: "label", label: "label" },
  { key: "confidence", label: "conf" },
  { key: "created_at", label: "created_at" },
];

export default function TransferStationPage() {
  const [revision, setRevision] = useState(0);
  const [chosenTask, setChosenTask] = useState<TaskKey | null>(null);
  return <TransferStationBody key={revision} chosenTask={chosenTask} onTaskChange={(task) => {
    setChosenTask(task);
    setRevision((n) => n + 1);
  }} />;
}
function TransferStationBody({ chosenTask, onTaskChange }: { chosenTask: TaskKey | null; onTaskChange: (task: TaskKey) => void }) {
  const lang = useLang();
  const [room] = useRoom();
  const [task, setTask] = useState<TaskKey>(chosenTask ?? "leaf");
  const taskDef = TASK_DEFS[task];
  const CLASS_DEFS = taskDef.classes;
  const classNames = useMemo(() => CLASS_DEFS.map((c) => c.name), [CLASS_DEFS]);
  const isRipeness = task === "ripeness";
  const hours = useClassHours();
  const testMode = useTestMode();
  const short = useShortClass(); // 2시간판. 테스트 모드 띠 「빠진 단계 보기」를 켠 강사 PC만 줄이지 않는다
  const [diagPercent, setDiagPercent] = useState<number | null>(null);
  // 마지막 진단이 학습 범위 밖이라 보류됐는지(보류 이유 문구를 고른다)
  const [diagOutOfScope, setDiagOutOfScope] = useState(false);
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const active = state.stations.transfer.active;
  // diagFormat 은 lang 에 따라 표시만 달라진다 — rows 참조가 그대로면
  // MemoSupabasePanel 이 계속 memo 되도록 lang 이 바뀔 때만 새로 만든다.
  const diagFormat = useCallback(
    (k: string, v: unknown, row?: object) =>
      diagCellText(k, v, lang, row),
    [lang]
  );

  // ── AI 엔진(특징 추출기) ──
  const trainerRef = useRef<Trainer | null>(null);
  const explainerRef = useRef<Explainer | null>(null); // 실험③ 전용 — lib/explain.ts
  const [aiStatus, setAiStatus] = useState<"loading" | "ready" | "error">("loading");
  // AI 엔진(MobileNet 2.7MB)이 오래 걸리는 자리 — 교실 AP 에서 15대가 동시에 받으면 흔하다.
  //   상한이 없던 동안에는 「AI 엔진 준비 중…」 한 줄만 남고 ① 견본 불러오기 버튼이
  //   영영 안 열려 STEP 2(33분, 수업의 핵심)가 통째로 멈췄다. 오래 걸린다는 사실을 말하고
  //   다시 받을 길을 준다(진행 중인 로딩은 그대로 두므로, 곧 끝나면 그대로 열린다).
  const [aiSlow, setAiSlow] = useState(false);
  // ⑤ 평가에서 IndexedDB 저장이 실제로 됐는가 — 실패해도 화면이 "저장됐어요"라고
  //   단언하던 자리를 사실대로 가른다(T7·S5). null = 아직 평가 전.
  const [modelSaved, setModelSaved] = useState<boolean | null>(null);
  const initializedRoom = useRef<string | null>(null);
  const [aiTry, setAiTry] = useState(0); // 「다시 시도」 누를 때마다 로딩 효과를 다시 돌린다

  // ── ① 샘플 수집 ──
  const [samples, setSamples] = useState<Record<ClassKey, Sample[]>>(Object.fromEntries(CLASS_DEFS.map((c) => [c.key, []])));
  const [loadingCls, setLoadingCls] = useState<ClassKey | null>(null);
  const [loadProgress, setLoadProgress] = useState<[number, number]>([0, 0]);
  // 견본 로드 상태 — 네트워크 순단으로 일부만 로드되면 "partial"로 두고 이어받기 허용.
  // manifest 장수를 전부 채웠을 때만 "done"(버튼 잠금) 판정한다.
  const [bundled, setBundled] = useState<Record<ClassKey, "none" | "partial" | "done">>(Object.fromEntries(CLASS_DEFS.map((c) => [c.key, "none" as const])));
  // 미리 뽑아 둔 특징으로 견본을 넣은 클래스(lib/bundledEmbeddings) — 완료 줄에 그렇다고 알린다
  const [preEmbedded, setPreEmbedded] = useState<Partial<Record<ClassKey, boolean>>>({});
  // 학습·캡처·판정 실패를 침묵시키지 않기 위한 한 줄 오류 배너
  const [opError, setOpError] = useState<string | null>(null);
  const idSeq = useRef(0);

  // ── 내 사진 올리기 ──
  const [uploadingCls, setUploadingCls] = useState<ClassKey | null>(null);
  const [uploadProgress, setUploadProgress] = useState<[number, number]>([0, 0]);

  // ── 웹캠 캡처 ──
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [webcam, setWebcam] = useState<"off" | "on" | "error">("off");
  const camAliveRef = useRef(false); // 웹캠 단계에 있는지(StopWebcamOnLeave 가 켜고 끈다)
  const camStartingRef = useRef(false); // getUserMedia 대기 중인지
  // 첫 프레임이 실제로 도착했는지 — 도착 전에 캡처하면 빈 화면이 찍히므로 버튼을 잠근다
  const [camReady, setCamReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  // 카메라를 아예 열 수 없는 자리(권한 거부·장치 없음)인지 — 한 번 실패하면 계속 남는다.
  // ② 웹캠 단계는 전원이 하는 필수 단계지만, 기자재 고장으로 반 전체가 멈추면 안 되므로
  // 이 경우에만 잠금이 풀린다. 학생이 스스로 고르는 '건너뛰기'는 없다.
  const [camBlocked, setCamBlocked] = useState(false);
  // 카메라 권한 거부(NotAllowedError)일 때만 「권한이 막혀」라고 말한다. 카메라 없음·사용 중은 다른 원인
  const [camDenied, setCamDenied] = useState(false);
  // ② 견본과 너무 다른 사진(lib/trainer.ts captureGate)은 학습에 넣지 않는다 — 연속으로 막힌 수, 그래서 견본으로 이어 가는가
  const [camMiss, setCamMiss] = useState(0);
  const [camGaveUp, setCamGaveUp] = useState(false);

  // ── ③ 시험 문제 고르기 — 학습 전에 학생이 직접 고른 홀드아웃(Sample.id 기준) ──
  //   ▸ 메모리만(새로고침에 안 남음) — 어차피 샘플 임베딩 자체가 새로고침에 안 남는다.
  //   ▸ 유효 선택이 없는 클래스는 defaultHoldCount() 로 자동 채운다 (아래 effect).
  const [heldSel, setHeldSel] = useState<ReadonlySet<number>>(new Set());
  // 시험 문제를 바꿔서 이전 학습·평가 결과를 지웠을 때만 뜨는 한 줄 안내
  const [holdoutNotice, setHoldoutNotice] = useState<string | null>(null);

  // ── ④ 학습 ──
  const [epochs, setEpochs] = useState(TASK_DEFS[chosenTask ?? "leaf"].reference.epochs); // 모드마다 기본 epoch 를 따로 둔다(지금은 잎·익음 모두 15)
  const [sliderOpen, setSliderOpen] = useState(false); // ④ 「슬라이더로」 접힘 칸이 열렸는가(막힘 이유를 한 번만 보이게)
  // F3 — 코드 셀에서 편집하는 학습률. trainer.ts의 createHead(numClasses, learningRate)로
  // 그대로 전달된다(고정값 tf.train.adam(0.001) 대신 파라미터화).
  const [learningRate, setLearningRate] = useState(LR_DEFAULT);
  const [configCode, setConfigCode] = useState(CONFIG_TEMPLATE);
  const [configError, setConfigError] = useState<string | null>(null);
  // 파싱은 통과했지만 범위를 벗어나 클램프했을 때만 뜨는 한 줄 안내(오류 아님)
  const [configNotice, setConfigNotice] = useState<string | null>(null);
  const ta = useTestAnswers();
  // 테스트 모드 정답의 epochs 도 이 모드의 기본값으로 맞춘다(⑤ 참고 수치와 같은 조건)
  useTestFill(configCode, setConfigCode, ta?.["transfer.config"]?.replace(/epochs: \d+/, `epochs: ${taskDef.reference.epochs}`), CONFIG_TEMPLATE);
  // 이번 모델이 실제로 학습한 epoch — 학습 완료 후 슬라이더를 미리 움직여도(다음 실험
  // 준비) 실험 기록·저장 메타는 이 스냅샷 값으로 남는다
  const trainedEpochs = useRef(epochs);
  // ⑤ 참고 수치와 같은 설정으로 학습했는지 가르는 데 쓴다(렌더에서 읽으므로 ref 가 아니라 state)
  const [trainedSetup, setTrainedSetup] = useState({ epochs, learningRate });
  const [phase, setPhase] = useState<Phase>("idle");
  const [curve, setCurve] = useState<Curve[]>([]);
  // 로그의 "Epoch n/총횟수" 표기용 — 학습 시작 시점의 epoch 스냅샷 (렌더에서 ref를 읽지 않기 위한 상태)
  const [curveTotal, setCurveTotal] = useState(epochs);
  const headRef = useRef<Head | null>(null);
  // headRef.current 가 saveHead() 로 lib/trainer.ts 의 메모리 폴백(headsInMemory) 에 이미 붙잡혔는가.
  // 붙잡히기 전(학습만 하고 ⑤ 평가 없이 페이지를 떠나는 경우) 언마운트 시 이 헤드를
  // dispose 해 주는 코드가 이 컴포넌트 안 어디에도 없었다 — 아래 마운트 effect의
  // cleanup 에서 이 플래그로 "아직 안 붙잡힌" 헤드만 안전하게 정리한다.
  const headSavedRef = useRef(false);
  const [holdout, setHoldout] = useState<Held[]>([]);
  const [trainCount, setTrainCount] = useState(0);
  const runId = useRef(0);

  // ── ⑤ 평가 ──
  const [evaluating, setEvaluating] = useState(false);
  const [evaluated, setEvaluated] = useState(false);
  const [evalResults, setEvalResults] = useState<EvalResult[]>([]);
  const [finalAcc, setFinalAcc] = useState<number | null>(null);

  // ── F4(심화 · 전원 공통) 지표 계산 코드 셀 3종 — 정밀도·재현율·F1 ──
  //   tp/fp/fn은 실측 혼동행렬 값을 주석으로 자동 주입한다.
  //   정답을 프리필하지 않는다: 주석의 실측값·목표 수식만 안내하고 식은 학생이 직접 친다.
  //   테스트 모드에서 교사가 「정답 채우기」를 누를 때만 서버가 준 정답을 채운다.
  //   세 셀을 나란히 두는 이유 — 정밀도만으로는 '놓친 병'이 보이지 않는다는 것이
  //   재현율을 손으로 계산해 봐야 비로소 눈에 들어오기 때문이다(F1은 그 둘의 짝꿍).
  const [precisionCode, setPrecisionCode] = useState("");
  const [precisionError, setPrecisionError] = useState<string | null>(null);
  const [precisionChecked, setPrecisionChecked] = useState(false);
  const [recallCode, setRecallCode] = useState("");
  const [recallError, setRecallError] = useState<string | null>(null);
  const [recallChecked, setRecallChecked] = useState(false);
  const [f1Code, setF1Code] = useState("");
  const [f1Error, setF1Error] = useState<string | null>(null);
  const [f1Checked, setF1Checked] = useState(false);
  useTestFill(precisionCode, setPrecisionCode, ta?.["transfer.precision"]);
  useTestFill(recallCode, setRecallCode, ta?.["transfer.recall"]);
  useTestFill(f1Code, setF1Code, ta?.["transfer.f1"]);

  // ── ⑥ 데이터 품질 실험 (임시 헤드로만 학습 — 저장 모델은 안 건드림) ──
  const [expPhase, setExpPhase] = useState<null | "A" | "B">(null);
  const [expBN, setExpBN] = useState(0); // 지금 돌고 있는 ①-B 의 오염 장수
  const expRunId = useRef(0);
  const [expProgress, setExpProgress] = useState<[number, number]>([0, 0]);
  const [expA, setExpA] = useState<{
    acc: number;
    trainThumbs: { thumb: string; classIdx: number }[];
    results: ExpResult[];
  } | null>(null);
  const [expB, setExpB] = useState<{
    acc: number;
    nBad: number;
    thumbs: string[];
    results: ExpResult[];
  } | null>(null);

  // ── ⑦ 판단보류 기준 실험 (⑤ 홀드아웃 결과를 기준만 바꿔 다시 채점) ──
  const [threshold, setThreshold] = useState(HOLD_THRESHOLD);
  const [thresholdMoved, setThresholdMoved] = useState(false);
  // 실험④ 기록표 공지는 이 화면에서 새로 학습했을 때만 — 다시 들어오면 저장된 행만 보이고 공지는 비운다
  const [lossRunAdded, setLossRunAdded] = useState(false);
  // 마지막 학습이 학습률 과대 실험(임시 학습)이었나 — ④에 「내 모델은 그대로」를 알린다
  const [trialRun, setTrialRun] = useState(false);
  // F5(심화) — 슬라이더 옆 코드 셀. const threshold = 0.75; 형태를 %로 환산해 같은 재채점을 돌린다
  const [thresholdCode, setThresholdCode] = useState("const threshold = 0.75;");
  const [thresholdCodeError, setThresholdCodeError] = useState<string | null>(null);
  const [thresholdCodeNotice, setThresholdCodeNotice] = useState<string | null>(null);
  useTestFill(thresholdCode, setThresholdCode, ta?.["transfer.threshold"], "const threshold = 0.75;");

  // ── 실험 ③ 「AI는 어디를 봤을까」(순수 추가 — 실험①·②와 같은 카드 문법·게이트) ──
  //   ▸ 학생이 자기 학습 데이터(견본+내 사진) 중 한 장을 골라 실행 → lib/explain.ts 가
  //     특징 반응 지도(되면)/가림 실험(안 되면)으로 히트맵을 만든다. ⑥·⑦처럼 evaluated 가 열림 조건.
  const [camPickId, setCamPickId] = useState<number | null>(null);
  const [camRunning, setCamRunning] = useState(false);
  // CPU 폴백(가림 실험)에서 칸마다 forward 1회라 수 초 걸릴 수 있어 진행률을 보여준다.
  // 특징 반응 지도 경로(빠름)에서는 채워지지 않으므로 [0,0]으로 남아 있으면 진행률 문구를 안 보여준다.
  const [camProgress, setCamProgress] = useState<[number, number]>([0, 0]);
  const [camResult, setCamResult] = useState<{
    grid: number[][];
    method: "local-score" | "occlusion";
    pred: Prediction;
    thumb: string;
  } | null>(null);
  const [camOpacity, setCamOpacity] = useState(65); // 0~100 — 오버레이 투명도 슬라이더

  // ── 리더보드 — 이번 평가로 방 최고 기록이 실제로 올라갔을 때만 true ──
  const [scorePosted, setScorePosted] = useState(false);

  // ── ⑧ 진단 체험 ──
  const [judging, setJudging] = useState(false);
  const [lastDiagThumb, setLastDiagThumb] = useState<string | null>(null);
  // 이 PC에 저장된 지금 모드의 모델 정보 (새로 고침 뒤 화면 상태와 실제를 구분하기 위해)
  const [savedMeta, setSavedMeta] = useState<{ accuracy: number } | null>(null);
  // 두 모드의 저장 모델 정확도 — 모드 버튼 옆에 함께 보인다(없으면 그 모드는 모델 없음)
  const [modelAcc, setModelAcc] = useState<Partial<Record<TaskKey, number>>>({});
  const [modelExams, setModelExams] = useState<Partial<Record<TaskKey, FinalExamResult>>>({});
  const onFinalExam = useCallback((mode: TaskKey, result: FinalExamResult) => {
    setModelExams(previous => ({ ...previous, [mode]: result }));
  }, []);

  const ensureTrainer = useCallback(async (): Promise<Trainer> => {
    if (!trainerRef.current) {
      // tfjs(약 1MB gzip)는 이 페이지에 처음 들어왔을 때만 별도 청크로 로드
      trainerRef.current = await import("@/lib/trainer");
    }
    return trainerRef.current;
  }, []);

  // 실험③ 전용 모듈 — trainer.ts 와 같은 이유로 별도 청크(dynamic import)
  const ensureExplainer = useCallback(async (): Promise<Explainer> => {
    if (!explainerRef.current) {
      explainerRef.current = await import("@/lib/explain");
    }
    return explainerRef.current;
  }, []);

  // 마운트 시 특징 추출기 준비 (셀프호스팅 /models/ 에서 로드 — 외부 요청 없음)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const t = await ensureTrainer();
        // 이전에 학습해 저장해 둔 모델이 있는지 먼저 확인한다 (새로 고침 복귀용)
        if (alive) {
          // 고른 모드는 방별로 저장해 새로고침·스테이션 이동 뒤에도 유지한다(키는 방 초기화 스윕 대상)
          const initialTask: TaskKey = chosenTask ?? (safeGet(taskKey(room)) === "ripeness" ? "ripeness" : "leaf");
          setSavedMeta(t.getMeta(room, initialTask));
          setModelAcc({ leaf: t.getMeta(room, "leaf")?.accuracy, ripeness: t.getMeta(room, "ripeness")?.accuracy });
          setModelExams({ leaf: t.getMeta(room, "leaf")?.finalExam, ripeness: t.getMeta(room, "ripeness")?.finalExam });
          if (initializedRoom.current !== room) {
            initializedRoom.current = room;
            setTask(initialTask);
            setEpochs(TASK_DEFS[initialTask].reference.epochs);
            setSamples(Object.fromEntries(TASK_DEFS[initialTask].classes.map((c) => [c.key, []])));
            setBundled(Object.fromEntries(TASK_DEFS[initialTask].classes.map((c) => [c.key, "none" as const])));
          }
        }
        await t.loadExtractor();
        if (alive) {
          setAiStatus("ready");
          setAiSlow(false);
        }
      } catch {
        if (alive) setAiStatus("error");
      }
    })();
    return () => {
      alive = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- DOM 노드가 아니라 진행 중인 학습/평가 루프를 무효화하는 취소 카운터·스트림 핸들 (언마운트 시 최신 값이 맞음)
      runId.current++;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    };
  }, [ensureTrainer, room, aiTry, chosenTask]);

  // 진짜 언마운트(스테이션 이동 등)에서만 도는 정리 — 위 effect는 aiTry(재시도 클릭)
  // 마다도 cleanup 이 도므로 여기 쓰면 학습 중간에 헤드가 지워질 수 있다. 빈 배열이라
  // 이 effect 의 cleanup 은 오직 컴포넌트가 실제로 사라질 때만 실행된다.
  //   ▸ 학습만 하고 ⑤ 평가(saveHead) 없이 떠나면 headRef.current 의 텐서(옵티마이저
  //     변수 포함)를 해제할 코드가 이 컴포넌트 안에 이것뿐이었다 — 여기서 정리한다.
  //   ▸ 이미 saveHead() 로 lib/trainer.ts 의 메모리 폴백(headsInMemory) 에 붙잡힌 헤드는 STEP 4
  //     에서 다시 쓰므로 절대 dispose 하지 않는다(headSavedRef 로 구분).
  useEffect(() => {
    return () => {
      if (headRef.current && !headSavedRef.current) {
        trainerRef.current?.disposeHead(headRef.current);
      }
      headRef.current = null;
    };
  }, []);

  // 로딩이 AI_SLOW_MS 를 넘기면 "오래 걸린다"고 말해 준다 (로딩은 계속 돈다)
  useEffect(() => {
    if (aiStatus !== "loading") return;
    const t = setTimeout(() => setAiSlow(true), AI_SLOW_MS);
    return () => clearTimeout(t);
  }, [aiStatus, aiTry]);

  // 「다시 시도」 — 캐시된 로딩 약속을 버리고 처음부터 다시 받는다
  const retryAi = useCallback(async () => {
    setAiSlow(false);
    setAiStatus("loading");
    const t = await ensureTrainer();
    t.resetExtractor();
    setAiTry((n) => n + 1);
  }, [ensureTrainer]);

  // 웹캠 켜짐 → <video> 에 스트림 연결
  // (위저드에서 웹캠 단계를 떠났다 돌아오면 <video> 가 새로 마운트되므로,
  //  ref 콜백에서도 같은 연결을 수행한다 — 아래 attachVideo)
  useEffect(() => {
    if (webcam === "on" && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => undefined);
    }
  }, [webcam]);

  const attachVideo = (el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      el.play().catch(() => undefined);
    }
  };

  // ── ⑨ 데이터 편향 찾기 (잎 모드만) ──
  //   견본의 건강한 잎은 잎 한 장을 반듯하게, 병해 잎은 병든 부분을 가까이·비스듬히 찍은 사진이 많아
  //   모델이 병의 흔적보다 찍은 모양으로 가른다. ① 비스듬히 찍힌 건강한 잎 새 사진(bias_test)을
  //   판정해 병해라고 틀리는 걸 보고 → ② 이유를 생각하고 → ③ 여러 모양의 건강한 잎(bias_fix)을
  //   건강한 잎 상자에 더해 내 모델을 다시 학습·채점한다(⑤와 같은 저장 모델).
  const [biasBefore, setBiasBefore] = useState<BiasRun | null>(null);
  const [biasAfter, setBiasAfter] = useState<BiasRun | null>(null);
  const [biasReveal, setBiasReveal] = useState(false);
  const [biasBusy, setBiasBusy] = useState<null | "test" | "fix">(null);
  const [biasFixProgress, setBiasFixProgress] = useState<[number, number]>([0, 0]);
  const biasTestSet = useRef<{ thumb: string; emb: Float32Array }[] | null>(null);

  const [finalTesting, setFinalTesting] = useState(false);
  const running =
    finalTesting ||
    phase === "train" ||
    evaluating ||
    biasBusy !== null ||
    loadingCls !== null ||
    uploadingCls !== null ||
    expPhase !== null ||
    camRunning; // 실험③ 계산 중에도 "학습 시작"을 막는다 — 안 그러면 옛 head가 도중에 dispose된다
  const totalSamples = Object.values(samples).reduce((n, list) => n + list.length, 0);
  const biasFixCount = (samples.healthy ?? []).filter((s) => s.source === "보충").length;
  // 새로고침 뒤 샘플 유실 안내 — 샘플(견본·웹캠 사진)은 메모리에만 있어 새로고침에 지워지는데,
  //   위저드는 저장된 단계로 돌아오므로 ②~④에서 「전체 샘플 0장」인 채 ① 칩만 ✓로 남았다(베타 12회차).
  //   저장된 단계가 ② 이상이고 샘플이 0장이면 그 사실과 갈 곳(①)을 한 줄로 말한다.
  const [wizardResumed, setWizardResumed] = useState(false);
  useEffect(() => {
    try {
      const raw = safeGet(transferWizardKey(room, task));
      const i = raw ? ((JSON.parse(raw) as { i?: number }).i ?? 0) : 0;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트·방 전환 시 저장된 위저드 단계를 한 번 읽는 의도된 동기화
      setWizardResumed(i >= 1);
    } catch {
      setWizardResumed(false);
    }
  }, [room, task]);
  const refreshLostSamples = wizardResumed && totalSamples === 0;
  // ③ 시험 문제 게이트와 같은 조건 — 클래스마다 시험 문제 ≥1장, 남는 학습용 ≥MIN_PER_CLASS-1(=3)장.
  // ⑤ 칩을 furthest 로 건너뛰어 재방문한 뒤 ③으로 되돌아가 시험 문제를 전부 해제하고
  // ④로 점프해도, 여기서 학습 자체를 막아 holdout=[] 로 "학습 완료"가 되는 경로를 원천 차단한다.
  const holdoutReadyForTrain = CLASS_DEFS.every((c) => {
    const list = samples[c.key];
    const held = list.filter((s) => heldSel.has(s.id)).length;
    return held >= 1 && list.length - held >= MIN_PER_CLASS - 1;
  });
  const canTrain =
    aiStatus === "ready" &&
    !running &&
    CLASS_DEFS.every((c) => samples[c.key].length >= MIN_PER_CLASS) &&
    holdoutReadyForTrain;

  // ━━━ ① 견본 불러오기 (이미지 → 임베딩 추출까지) ━━━
  //   네트워크 순단으로 중간에 실패해도: 이미 로드된 파일은 스킵하고 이어받고,
  //   manifest 장수를 다 못 채웠으면 완료 판정하지 않는다 (버튼 재활성 → 재시도 가능).
  const loadBundled = async (key: ClassKey) => {
    if (aiStatus !== "ready" || running || bundled[key] === "done") return;
    setLoadingCls(key);
    setOpError(null);
    // 이어받기: 이미 성공한 견본(썸네일 URL = 원본 URL)은 다시 받지 않는다
    const already = new Set(
      samples[key].filter((s) => s.source === "견본").map((s) => s.thumb)
    );
    let loaded = already.size;
    let total = 0;
    try {
      const t = await ensureTrainer();
      const res = await fetch("/train-samples/manifest.json");
      if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
      const manifest = (await res.json()) as Record<ClassKey, string[]>;
      const files = manifest[CLASS_DEFS.find((c) => c.key === key)!.sampleKey] ?? [];
      total = files.length;
      setLoadProgress([loaded, total]);
      // 미리 뽑아 둔 특징이 있는 견본은 한 번에 넣는다(딸기 익음 786장). 없는 사진만 아래에서 한 장씩 뽑는다
      const pre = await Promise.all(files.map((file) => bundledEmbedding(`/train-samples/${key}/${file}`)));
      const quick: Sample[] = files.flatMap((file, i) => {
        const url = `/train-samples/${key}/${file}`, emb = pre[i];
        return emb && !already.has(url) ? [{ id: ++idSeq.current, thumb: url, emb, source: "견본" as const }] : [];
      });
      setPreEmbedded((p) => ({ ...p, [key]: quick.length > 0 }));
      if (quick.length) {
        setSamples((s) => ({ ...s, [key]: [...s[key], ...quick] }));
        quick.forEach((s) => already.add(s.thumb));
        loaded += quick.length;
        setLoadProgress([loaded, total]);
      }
      for (const file of files) {
        const url = `/train-samples/${key}/${file}`;
        if (already.has(url)) continue; // 이미 로드됨 — 스킵
        const img = await t.loadImageEl(url);
        const emb = await t.embedImage(img); // 견본 1장 → 1280차원 임베딩
        const sample: Sample = { id: ++idSeq.current, thumb: url, emb, source: "견본" };
        setSamples((s) => ({ ...s, [key]: [...s[key], sample] }));
        loaded++;
        setLoadProgress([loaded, total]);
        // CPU 백엔드 PC에서는 임베딩 1장이 수백 ms 메인스레드를 점유한다 —
        // 장 사이에 한 프레임 양보해야 진행 표시·썸네일이 실제로 그려진다.
        await t.nextFrame();
      }
    } catch {
      /* 아래에서 부분 로드 여부로 판정 — 버튼이 다시 활성화되므로 이어받기 가능 */
    }
    if (total > 0 && loaded >= total) {
      setBundled((b) => ({ ...b, [key]: "done" }));
    } else if (loaded > 0) {
      setBundled((b) => ({ ...b, [key]: "partial" }));
    } else {
      setOpError(pick(lang, "견본을 불러오지 못했어요. 네트워크를 확인하고 다시 눌러보세요.", "Couldn't load the samples: check your network and try again."));
    }
    setLoadingCls(null);
  };

  const clearClass = (key: ClassKey) => {
    if (running) return;
    setSamples((s) => ({ ...s, [key]: [] }));
    setBundled((b) => ({ ...b, [key]: "none" }));
    setPhase("idle");
    setBiasBefore(null); // ⑨ 비교는 지운 데이터로 만든 모델 기준이라 처음부터
    setBiasAfter(null);
    setBiasReveal(false);
    // 지워진 샘플 기준의 옛 시험 문제·성적이 남지 않도록 평가 상태도 초기화
    // (이 클래스의 시험 문제 선택 id는 아래 stale 정리 effect가 samples 변화를 보고 지운다)
    setHoldout([]);
    setEvalResults([]);
    setEvaluated(false);
    setFinalAcc(null);
    setExpA(null);
    setExpB(null);
    setScorePosted(false);
    setHoldoutNotice(null);
  };

  // ━━━ ③ 시험 문제(홀드아웃) 선택 정리 ━━━
  //   샘플 구성이 바뀔 때마다(추가·비우기) 돈다: 사라진 샘플의 선택은 지우고, 선택이
  //   하나도 안 남은 클래스는 옛 train() 이 쓰던 공식(defaultHoldCount)으로 자동
  //   채운다. 그래서 학생이 손대지 않아도 위저드는 평소처럼 바로 다음으로 넘어간다.
  //   ▸ 견본 불러오기·내 사진 올리기는 샘플을 한 장씩 순차로 추가한다(loadBundled·
  //     addFiles) — 그 도중에 자동 선택을 돌리면 "1장뿐일 때" 기준으로 뽑혀 버리고,
  //     그 뒤로는 "이미 유효 선택 있음"으로 취급돼 50장이 다 찬 뒤에도 안 늘어난다.
  //     그래서 해당 클래스가 로딩 중(loadingCls/uploadingCls)이면 자동 선택을 미루고,
  //     로딩이 끝나 목록이 확정된 다음(의존성 배열의 상태가 바뀔 때) 한 번에 뽑는다.
  //   ▸ 어느 반이든 불러오는 동안에는 아예 돌지 않는다. 한 장마다 값이 그대로인 setHeldSel 이라도
  //     React 는 effect 안 갱신으로 세어, 100장을 이어 받으면 「Maximum update depth exceeded」가
  //     났다(2026-11-03). 불러오는 동안은 running 이라 지우기·시험 문제 변경도 막혀 있어 미뤄도 같다.
  useEffect(() => {
    if (loadingCls || uploadingCls) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 샘플/로딩 상태가 바뀔 때만 시험 문제 선택을 정리/자동 채움하는 의도된 동기화 (사용자 입력이 아니라 데이터 변화에 대한 반응)
    setHeldSel((prev) => {
      let changed = false;
      const next = new Set(prev);
      const allIds = new Set<number>();
      CLASS_DEFS.forEach((c) => samples[c.key].forEach((s) => allIds.add(s.id)));
      for (const id of next) {
        if (!allIds.has(id)) {
          next.delete(id);
          changed = true;
        }
      }
      CLASS_DEFS.forEach((cls) => {
        if (loadingCls === cls.key || uploadingCls === cls.key) return; // 아직 불러오는 중
        const list = samples[cls.key];
        if (list.length === 0) return;
        if (list.some((s) => next.has(s.id))) return; // 이미 유효 선택이 있음
        shuffle(list.filter((s) => !PRINTED_SAMPLES.has(s.thumb)))
          .slice(0, defaultHoldCount(list.length))
          .forEach((s) => {
            next.add(s.id);
            changed = true;
          });
      });
      return changed ? next : prev;
    });
  }, [samples, loadingCls, uploadingCls, CLASS_DEFS]);

  // 시험 문제 선택을 바꿀 때, 학습·평가를 이미 마쳤다면(phase done 또는 evaluated) 그
  // 결과는 더 이상 "이번 시험 문제"의 성적이 아니다 — 하류 결과를 전부 지운다.
  const invalidateAfterHoldoutChange = useCallback(() => {
    setPhase("idle");
    setBiasBefore(null);
    setBiasAfter(null);
    setBiasReveal(false);
    setCurve([]);
    setHoldout([]);
    setEvalResults([]);
    setEvaluated(false);
    setFinalAcc(null);
    setExpA(null);
    setExpB(null);
    setScorePosted(false);
    clearTransferTests(room);
    // 실험④ 기록표(transfer_loss_runs)도 "이번 시험 문제" 기준으로 쌓인 것이라 함께 지운다 —
    // 안 지우면 서로 다른 홀드아웃으로 만든 회차가 같은 표에서 나란히 비교되며 최저/최고
    // 배지·반전 문구가 이질적인 행들을 같은 실험처럼 취급해 버린다. 실험④는 잎 모드 것이라 딸기에서는 두고 간다.
    if (!isRipeness) clearTransferLossRuns(room);
    setHoldoutNotice(
      pick(
        lang,
        "시험 문제를 바꿔서 이전 학습·평가 결과를 지웠어요. 다시 학습해요.",
        "The test questions changed, so the previous training/evaluation results were cleared. Let's train again."
      )
    );
  }, [room, lang, isRipeness]);

  // 썸네일 클릭 — 시험 문제로 넣거나 뺀다
  const toggleHeld = useCallback(
    (id: number) => {
      setHeldSel((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      if (phase === "done" || evaluated) invalidateAfterHoldoutChange();
    },
    [phase, evaluated, invalidateAfterHoldoutChange]
  );

  // 클래스 하나의 시험 문제를 무작위로 다시 뽑는다 (기존 선택은 버림)
  const rerollHeld = useCallback(
    (key: ClassKey, list: Sample[]) => {
      setHeldSel((prev) => {
        const next = new Set(prev);
        list.forEach((s) => next.delete(s.id));
        shuffle(list.filter((s) => !PRINTED_SAMPLES.has(s.thumb))) // 자동 선택과 같이 인쇄 사진은 뺀다
          .slice(0, defaultHoldCount(list.length))
          .forEach((s) => next.add(s.id));
        return next;
      });
      if (phase === "done" || evaluated) invalidateAfterHoldoutChange();
    },
    [phase, evaluated, invalidateAfterHoldoutChange]
  );

  // ━━━ 웹캠 켜기/끄기/캡처 ━━━
  const stopWebcam = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setWebcam("off");
    setCamReady(false);
  };

  // 카메라가 **열리기는 했는데 프레임이 안 오는** 자리 — getUserMedia 가 성공했으니
  // camBlocked 가 서지 않고, 첫 프레임(onLoadedData)이 없어 캡처 버튼도 안 열린다.
  // ②는 필수 단계라 그대로 두면 학생이 영구히 멈춘다(교사도 테스트 모드 말고는 못 푼다).
  // 다른 프로그램이 카메라를 잡고 있거나 가상 카메라 장치가 물린 자리에서 실제로 난다.
  // 정해진 시간 안에 첫 프레임이 안 오면 기자재 사정으로 보고 잠금을 푼다.
  useEffect(() => {
    if (webcam !== "on" || camReady) return;
    const t = setTimeout(() => setCamBlocked(true), CAM_FIRST_FRAME_MS);
    return () => clearTimeout(t);
  }, [webcam, camReady]);

  const startWebcam = async () => {
    if (streamRef.current || camStartingRef.current) return;
    camStartingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
      });
      if (!camAliveRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      // USB가 뽑히는 등 트랙이 끊기면(수동 stop()은 ended를 발생시키지 않음) 웹캠을 정리
      stream.getVideoTracks().forEach((tr) => {
        tr.onended = () => stopWebcam();
      });
      streamRef.current = stream;
      setWebcam("on");
      setCamBlocked(false);
    } catch (e) {
      setWebcam("error");
      setCamBlocked(true);
      setCamDenied(e instanceof DOMException && e.name === "NotAllowedError");
    } finally {
      camStartingRef.current = false;
    }
  };

  const captureTo = async (key: ClassKey) => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || capturing) return;
    setCapturing(true);
    setOpError(null);
    try {
      const t = await ensureTrainer();
      const canvas = t.snapshotToCanvas(video); // 중앙 정사각형 224×224
      const emb = await t.embedImage(canvas);
      if (!(await ensureCaptureGate())(emb)) {
        // 견본과 너무 다르다 — 넣으면 학습 범위가 넓어져 엉뚱한 사진까지 판정한다
        const miss = camMiss + 1;
        setCamMiss(miss);
        if (miss >= CAM_MISS_LIMIT) setCamGaveUp(true);
        return;
      }
      setCamMiss(0);
      const thumb = canvas.toDataURL("image/jpeg", 0.85);
      setSamples((s) => ({
        ...s,
        [key]: [...s[key], { id: ++idSeq.current, thumb, emb, source: "웹캠" }],
      }));
    } catch {
      setOpError(pick(lang, "웹캠 캡처에 실패했어요. 다시 눌러보세요.", "Webcam capture failed: try again."));
    } finally {
      setCapturing(false);
    }
  };

  // ━━━ 내 사진 올리기 — 파일을 골라 학습 데이터에 넣는다 ━━━
  //   ▸ 웹캠 캡처와 같은 경로를 탄다: 중앙 정사각형 224×224 로 자르고 임베딩을 뽑는다.
  //   ▸ 사진은 어디로도 전송되지 않는다 — 브라우저 안에서만 읽고 계산한다.
  //   ▸ 임베딩은 장당 수십~수백 ms 라 장 사이에 한 프레임 양보해야 진행 표시가 그려진다.
  const addFiles = async (key: ClassKey, files: FileList | null) => {
    if (!files || files.length === 0 || running) return;
    const list = [...files].filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) {
      setOpError(pick(lang, "이미지 파일만 넣을 수 있어요 (jpg·png 등).", "Only image files are allowed (jpg, png, etc.)."));
      return;
    }
    setUploadingCls(key);
    setOpError(null);
    setUploadProgress([0, list.length]);
    let added = 0;
    let failed = 0;
    let rejected = 0;
    try {
      const t = await ensureTrainer();
      // ② 촬영과 같은 기준 — 견본과 너무 다른 사진(빈 화면·키트·다른 과제 사진)이 섞이면 학습 범위가 넓어진다
      const gate = await ensureCaptureGate();
      for (const file of list) {
        const url = URL.createObjectURL(file);
        try {
          const img = await t.loadImageEl(url);
          const canvas = t.snapshotToCanvas(img); // 중앙 정사각형 224×224
          const emb = await t.embedImage(canvas);
          if (gate(emb)) {
            const thumb = canvas.toDataURL("image/jpeg", 0.85);
            const sample: Sample = { id: ++idSeq.current, thumb, emb, source: "업로드" };
            setSamples((s) => ({ ...s, [key]: [...s[key], sample] }));
            added++;
          } else rejected++;
        } catch {
          failed++; // 깨진 파일 한 장 때문에 나머지를 멈추지 않는다
        } finally {
          URL.revokeObjectURL(url);
        }
        setUploadProgress([added + failed + rejected, list.length]);
        await t.nextFrame();
      }
    } catch {
      setOpError(pick(lang, "사진을 불러오지 못했어요. 다시 시도해 보세요.", "Couldn't load the photos: try again."));
    }
    if (failed > 0 && added === 0 && rejected === 0) {
      setOpError(pick(lang, "고른 사진을 열지 못했어요. 다른 파일로 시도해 보세요.", "Couldn't open the photos you picked: try different files."));
    } else if (failed > 0 || rejected > 0) {
      const ko = [
        added > 0 && `${added}장을 넣었어요.`,
        rejected > 0 && `${rejected}장은 견본과 너무 달라 넣지 않았어요.`,
        failed > 0 && `${failed}장은 열지 못해 건너뛰었어요.`,
      ];
      const en = [
        added > 0 && `Added ${added}.`,
        rejected > 0 && `Left out ${rejected} that looked too different from the samples.`,
        failed > 0 && `Skipped ${failed} that couldn't be opened.`,
      ];
      setOpError(pick(lang, ko.filter(Boolean).join(" "), en.filter(Boolean).join(" ")));
    }
    setUploadingCls(null);
  };

  // ━━━ ② 학습 — 임베딩 위 dense 헤드를 model.fit() 으로 진짜 학습 ━━━
  //   F3 — 코드 셀(config)에서 방금 파싱·클램프한 값을 그대로 넘겨 시작할 수 있도록
  //   epochs/learningRate를 선택 인자로 받는다(생략하면 현재 상태값 — 슬라이더 폴백용).
  //   ⚠ onClick={train}처럼 그대로 이벤트 핸들러로 넘기면 클릭 이벤트가 첫 인자로 들어와
  //   버리므로, 슬라이더 쪽 버튼은 반드시 onClick={() => train()}로 감싼다.
  // 성공하면 이번 시험 문제·학습 장수를 돌려준다. ⑨에서 곧바로 evaluate() 에 넘기려고(상태 반영 전)
  const train = async (epochsArg?: number, lrArg?: number): Promise<{ held: Held[]; trainCount: number } | null> => {
    if (!canTrain) return null;
    const useEpochs = epochsArg ?? epochs;
    const useLr = lrArg ?? learningRate;
    const my = ++runId.current;
    const alive = () => my === runId.current;
    const t = await ensureTrainer();
    // 학습률 과대 실험: ⑤ 채점까지 마친 뒤 learningRate 를 기본값보다 올려 다시 학습하면 ⑥⑦처럼 임시 학습이다.
    //   곡선만 보여 주고 헤드는 버려, ⑤에서 채점·저장한 내 모델과 ⑤~⑨ 결과·단계 잠금은 그대로 둔다.
    //   (예전엔 이 학습이 ⑤를 지워 19장 바로 다음 ⑨가 잠기고, 그대로 채점하면 망가진 모델이 STEP 4 로 갔다)
    const trial = evaluated && useLr > LR_DEFAULT;

    setPhase("train");
    setOpError(null);
    setCurve([]);
    setTrialRun(trial);
    if (!trial) {
      setEvalResults([]);
      setEvaluated(false);
      setFinalAcc(null);
      setExpA(null); // 비교 실험 결과는 기준(이번 모델)이 바뀌면 무효
      setExpB(null);
      setScorePosted(false);
      setHoldoutNotice(null); // 지금 이 선택으로 새로 학습하니 "결과를 지웠다" 안내는 더 안 필요
      setBiasAfter(null); // ⑨ 「고친 뒤」는 이번 학습이 끝난 뒤 retrainForBias 가 다시 채운다
      clearTransferTests(room); // 혼동행렬은 "이번 모델"의 성적표만 담는다
    }

    // 홀드아웃 분리 — ③에서 학생이 직접 고른 시험 문제(heldSel)를 그대로 쓴다.
    // "공부한 문제로 시험 보면 반칙"이라 여기선 무작위로 다시 뽑지 않는다.
    const held: Held[] = [];
    const trainEmb: Float32Array[] = [];
    const trainLabels: number[] = [];
    const valEmb: Float32Array[] = [];
    const valLabels: number[] = [];
    CLASS_DEFS.forEach((cls, idx) => {
      samples[cls.key].forEach((s) => {
        if (heldSel.has(s.id)) {
          held.push({ key: cls.key, sample: s });
          valEmb.push(s.emb);
          valLabels.push(idx);
        } else {
          trainEmb.push(s.emb);
          trainLabels.push(idx);
        }
      });
    });

    if (!trial) {
      trainedEpochs.current = useEpochs; // 지금 이 값으로 학습 — 기록·저장 메타도 이 값
      setTrainedSetup({ epochs: useEpochs, learningRate: useLr });
    }
    setCurveTotal(useEpochs);

    try {
      const head = t.createHead(CLASS_DEFS.length, useLr);
      // 실험④ 기록표용 — model.fit()이 이번 학습의 마지막 epoch에 실제로 낸 loss/valAcc.
      // curve(state)는 비동기라 이 함수 안에서 바로 못 읽으므로, trainHead()의 반환값을 쓴다.
      let finalStats: Awaited<ReturnType<Trainer["trainHead"]>> | null = null;
      try {
        finalStats = await t.trainHead(
          head,
          trainEmb,
          trainLabels,
          useEpochs,
          (epoch, s) => {
            if (!alive()) return;
            setCurve((c) => [
              ...c,
              {
                epoch,
                loss: +s.loss.toFixed(3),
                acc: +(s.acc * 100).toFixed(1),
                valLoss: s.valLoss != null ? +s.valLoss.toFixed(3) : undefined,
                valAcc: s.valAcc != null ? +(s.valAcc * 100).toFixed(1) : undefined,
              },
            ]);
          },
          { embeddings: valEmb, labels: valLabels }
        );
      } catch (err) {
        // 학습 실패 시 방금 만든 헤드(옵티마이저 변수 포함)를 즉시 해제 — 재시도마다 텐서가 새지 않게
        t.disposeHead(head);
        throw err;
      }
      if (!alive()) {
        t.disposeHead(head);
        return null;
      }
      if (trial) {
        t.disposeHead(head);
        setPhase("done");
        return null;
      }
      // dispose()만으로는 옵티마이저 변수(adam 모멘트)가 안 지워져 재학습마다 텐서가 샌다
      if (headRef.current) t.disposeHead(headRef.current);
      headRef.current = head;
      headSavedRef.current = false; // 새 헤드는 아직 saveHead() 로 붙잡히지 않았다
      const heldShuffled = shuffle(held);
      setHoldout(heldShuffled);
      setTrainCount(trainEmb.length);
      setPhase("done");
      // 실험④ 「loss를 더 낮춰 보기」 — 코드 셀이든 슬라이더 폴백이든, 학습이 성공적으로
      // 끝날 때마다 한 행을 자동으로 쌓는다. 학생이 따로 적을 필요가 없다.
      if (!isRipeness && finalStats && finalStats.valAcc != null) {
        addTransferLossRun(room, {
          epochs: useEpochs,
          learningRate: useLr,
          trainLoss: +finalStats.loss.toFixed(3),
          valAcc: +(finalStats.valAcc * 100).toFixed(1),
        });
        setLossRunAdded(true);
      }
      return { held: heldShuffled, trainCount: trainEmb.length };
    } catch {
      if (alive()) {
        setPhase(trial ? "done" : "idle"); // 실험 학습이 실패해도 내 모델은 그대로다
        setOpError(pick(lang, "학습이 중단됐어요. 다시 시도해 보세요.", "Training was interrupted: try again."));
      }
      return null;
    }
  };

  // F3 — 학습 설정 코드 셀 실행: 파싱·클램프를 통과하면 그 값으로 바로 학습을 시작한다
  const runConfigCell = () => {
    const res = parseConfigCell(configCode, lang, taskDef.reference.epochs);
    if (!res.ok) {
      setConfigError(res.error);
      setConfigNotice(null);
      return;
    }
    setConfigError(null);
    setConfigNotice(res.notice);
    setEpochs(res.epochs); // 슬라이더 폴백도 같은 값을 보여주도록 상태를 맞춰 둔다
    setLearningRate(res.learningRate);
    train(res.epochs, res.learningRate); // 상태 반영을 기다리지 않고 파싱된 값을 바로 넘겨 시작
  };

  // ━━━ ⑤ 홀드아웃 평가 — 혼동행렬 + 정확도, 모델 저장, 스테이션 연결 ━━━
  //   ⑨처럼 학습 직후 바로 부를 때는 train() 이 돌려준 값을 넘긴다(holdout·trainCount 상태는 아직 옛 값)
  const evaluate = async (fresh?: { held: Held[]; trainCount: number }) => {
    const head = headRef.current;
    const holdoutList = fresh?.held ?? holdout;
    const nTrain = fresh?.trainCount ?? trainCount;
    if (!head || evaluating || holdoutList.length === 0) return null;
    const my = ++runId.current;
    const alive = () => my === runId.current;
    const t = await ensureTrainer();

    setEvaluating(true);
    setOpError(null);
    setEvalResults([]);
    setScorePosted(false);
    clearTransferTests(room);
    try {
      let correct = 0;
      const results: EvalResult[] = [];
      for (const { key, sample } of holdoutList) {
        const pred = await t.predictEmbedding(head, sample.emb, classNames, { skipScope: sample.source === "견본" });
        if (!alive()) {
          // 채점 도중 다른 실행(재학습·실험)이 끼어들면 여기서 빠져나온다. 부분 결과를
          // 그대로 두면 O/X 그리드는 반쯤 찬 채 '다음'이 잠겨 있고 이유는 어디에도 없다.
          setEvalResults([]);
          setOpError(
            pick(lang, "채점이 중단됐어요. 다시 눌러 주세요.", "Grading was interrupted: press the button again.")
          );
          return null;
        }
        const truth = key === taskDef.positiveKey ? taskDef.positive : taskDef.negative;
        const predLabel = CLASS_DEFS[pred.classIdx].key === taskDef.positiveKey ? taskDef.positive : taskDef.negative;
        addTransferTest(room, { truth, pred: predLabel, hold: pred.hold });
        if (CLASS_DEFS.findIndex((c) => c.key === key) === pred.classIdx) correct++;
        results.push({ sample, truthKey: key, pred });
        setEvalResults([...results]);
        await sleep(180); // 한 장씩 채점되는 게 보이도록
      }
      // 소수 1자리 — 학습 곡선의 검증(val_acc) 마지막 값과 같은 문제·같은 정밀도로
      // 표기해, 두 화면의 숫자가 눈으로도 일치하게 한다 (예: 87.5%)
      const accuracy = Math.round((correct / holdoutList.length) * 1000) / 10;
      setFinalAcc(accuracy);
      if (!isRipeness) {
        addTransferRun(room, { epoch: trainedEpochs.current, accuracy }); // 실험 로그 (epoch별 비교) — 실험은 잎 모드만
        // 실험④ 기록표 — 방금 학습(④)이 남긴 마지막 행에 이번 홀드아웃 실측 정확도를 채운다
        setLastTransferLossRunHoldout(room, accuracy);
      }
      let savedOk = false;
      // lib/trainer.ts의 saveHead()는 IndexedDB 쓰기를 시도하기 전에 먼저 모듈 전역
      // 메모리 폴백(headsInMemory)에 이 head 를 담아 둔다(성공·실패와 무관하게) — 그 순간부터
      // 이 head 는 페이지 밖에서도 붙잡혀 있으므로, 아래 언마운트 정리가 dispose 하면 안 된다.
      headSavedRef.current = true;
      try {
        // 방·모드별 IndexedDB 저장 — 마지막 카메라 판정에서 이 모델을 다시 불러 쓴다
        // (IndexedDB 가 막힌 PC 도 같은 탭이면 trainer 의 메모리 폴백으로 이어진다)
        await t.saveHead(room, head, {
          task,
          classNames,
          accuracy,
          samples: nTrain,
          epochs: trainedEpochs.current,
          savedAt: new Date().toISOString(),
        }, task);
        savedOk = true;
      } catch {
        // IndexedDB 저장 실패 — 같은 탭이면 trainer 의 메모리 폴백으로 STEP 4 까지 이어진다.
        //   문제는 침묵이었다: 실패해도 바로 아래 화면이 「이 PC 브라우저(IndexedDB)에
        //   저장됐어요」라고 단언해, 탭을 닫아도 되는 줄 알고 닫은 학생이 STEP 4 에서
        //   모델을 잃는다. 사실대로 말하고 탭을 닫지 말라고 알린다.
        savedOk = false;
      }
      setModelSaved(savedOk);
      if (savedOk) setSavedMeta({ accuracy }); // ⑤·⑧·⑨ 저장 모델 안내가 옛 정확도를 보이지 않게
      // 메타는 저장 실패여도 남고 같은 탭 메모리 폴백으로 카메라 판정에 쓰인다 — 모드 버튼 상태도 그대로 맞춘다.
      //   STEP 2 완료(activateStation)는 여기서 하지 않는다: 선택한 모델 ⑤ 평가 뒤 카메라 판정 한 번(onCameraJudged)
      setModelAcc((a) => ({ ...a, [task]: accuracy }));
      setModelExams((a) => ({ ...a, [task]: undefined }));
      setOpError(null); // 앞선 중단 안내가 남아 있었다면 성공과 함께 걷어낸다
      setEvaluated(true);
      // 방의 최고 기록일 때만 리더보드(room_scores)에 upsert — 테이블이 없는 DB나
      // 네트워크 실패는 helper 가 조용히 false 를 돌려준다 (오류 UI 없음, 수업 흐름 우선)
      const posted = task === "leaf" && await upsertRoomScoreIfBetter(
        parseInt(room, 10),
        accuracy,
        nTrain
      );
      if (posted && alive()) setScorePosted(true);
      return accuracy;
    } catch {
      if (alive()) setOpError(pick(lang, "채점 중 문제가 생겼어요. 다시 시도해 보세요.", "A problem occurred while grading: try again."));
      return null;
    } finally {
      setEvaluating(false);
    }
  };

  // F4(심화) — 지표 계산 코드 셀 실행: 식의 형태만 검사(값은 실측치로 이미 고정)
  const runPrecisionCell = () => {
    const res = parseMetricCell(precisionCode, lang, "precision", "tp / (tp + fp)");
    setPrecisionError(res.ok ? null : res.error);
    setPrecisionChecked(res.ok);
  };
  const runRecallCell = () => {
    const res = parseMetricCell(recallCode, lang, "recall", "tp / (tp + fn)");
    setRecallError(res.ok ? null : res.error);
    setRecallChecked(res.ok);
  };
  const runF1Cell = () => {
    const res = parseMetricCell(f1Code, lang, "f1", "2 * precision * recall / (precision + recall)");
    setF1Error(res.ok ? null : res.error);
    setF1Checked(res.ok);
  };

  // ━━━ ⑥ 데이터 품질 실험 — 같은 홀드아웃(③ 시험 문제)으로 조건만 바꿔 다시 학습 ━━━
  //   ▸ mode "A": 학습 데이터를 클래스당 EXP_PER_CLASS 장만 남긴다 (데이터 양)
  //   ▸ mode "B": 무작위 nBad 장의 라벨을 반대로 뒤집는다 (라벨 오염) — 이 실험
  //     안에서만 뒤집을 뿐, 진짜 샘플·저장 모델(IndexedDB)은 절대 바꾸지 않는다
  //   ▸ 임시 헤드로만 학습하고, dispose 전에 홀드아웃을 한 장씩 직접 채점해 acc를
  //     낸다 (model.fit() 의 val_acc 대신) — 그래야 O/X 그리드·분수와 숫자가 일치한다
  //   ▸ 임시 헤드로만 학습하고 숫자만 읽은 뒤 즉시 dispose — ⑤의 내 모델은 그대로
  const runQualityExp = async (mode: "A" | "B", nBad = 0) => {
    if (!evaluated || running || heldSel.size === 0 || finalAcc == null) return;
    const my = ++runId.current;
    const alive = () => my === runId.current;
    // 실험 전용 카운터 — 뒤이어 **다른 실험**이 시작됐을 때만 이 실행이 화면 상태를
    // 건드리지 않게 한다. runId 하나로 판단하면, ⑤에서 「다시 채점하기」를 눌러
    // runId 가 올라간 순간 아래 finally 의 setExpPhase(null) 이 건너뛰어져
    // 버튼이 "비교 학습 중…" 에 영구히 붙는다(새로고침 말고 탈출로가 없었다).
    const myExp = ++expRunId.current;
    const t = await ensureTrainer();

    setExpPhase(mode);
    if (mode === "B") setExpBN(nBad);
    setOpError(null);
    const epochsUsed = trainedEpochs.current; // 본 학습과 같은 반복 횟수로 공정 비교
    setExpProgress([0, epochsUsed]);

    // ③에서 고른 것과 정확히 같은 분할 — 홀드아웃은 그대로 시험 문제로만 쓴다
    const heldList: Held[] = [];
    const valEmb: Float32Array[] = [];
    const valLabels: number[] = [];
    const pool: { emb: Float32Array; label: number; thumb: string }[] = [];
    CLASS_DEFS.forEach((cls, idx) => {
      samples[cls.key].forEach((s) => {
        if (heldSel.has(s.id)) {
          heldList.push({ key: cls.key, sample: s });
          valEmb.push(s.emb);
          valLabels.push(idx);
        } else {
          pool.push({ emb: s.emb, label: idx, thumb: s.thumb });
        }
      });
    });

    let picked: { emb: Float32Array; label: number; thumb: string }[];
    let badThumbs: string[] = [];
    if (mode === "A") {
      // 실험 ①-A: 클래스당 EXP_PER_CLASS 장만 무작위로 남긴다 (홀드아웃은 이미 제외됨)
      picked = CLASS_DEFS.flatMap((_, idx) =>
        shuffle(pool.filter((p) => p.label === idx)).slice(0, EXP_PER_CLASS)
      );
    } else {
      // 실험 ①-B: 무작위 nBad 장의 라벨을 다음 클래스로 바꾼다.
      const bad = new Set(shuffle(pool).slice(0, nBad));
      badThumbs = [...bad].map((p) => p.thumb);
      picked = pool.map((p) => (bad.has(p) ? { ...p, label: (p.label + 1) % CLASS_DEFS.length } : p));
    }

    // 학습률은 **본 학습(⑤에서 채점한 내 모델)과 같은 값**을 쓴다 — 고정 0.001 로 돌리면 "학습 데이터만
    // 바꿨다"는 이 실험의 전제가 깨진다. 입력칸 값이 아니라 trainedSetup 이라 학습률 과대 실험(임시 학습) 뒤에도 같다.
    const head = t.createHead(CLASS_DEFS.length, trainedSetup.learningRate);
    try {
      await t.trainHead(
        head,
        picked.map((p) => p.emb),
        picked.map((p) => p.label),
        epochsUsed,
        (epoch) => {
          if (alive()) setExpProgress([epoch, epochsUsed]);
        },
        { embeddings: valEmb, labels: valLabels },
        EXP_EPOCH_MS // 비교 실험은 빠른 페이싱 — 값은 model.fit() 실측치 그대로
      );
      // 홀드아웃을 한 장씩 직접 채점 — dispose 전에, ④ 평가와 같은 방식으로
      const results: ExpResult[] = [];
      let correct = 0;
      for (const h of heldList) {
        const pred = await t.predictEmbedding(head, h.sample.emb, classNames, { skipScope: h.sample.source === "견본" });
        if (!alive()) break;
        const ok = CLASS_DEFS.findIndex((c) => c.key === h.key) === pred.classIdx;
        if (ok) correct++;
        results.push({ thumb: h.sample.thumb, truthKey: h.key, classIdx: pred.classIdx, ok });
      }
      const acc = results.length > 0 ? Math.round((correct / results.length) * 1000) / 10 : null;
      if (alive() && acc != null) {
        if (mode === "A") {
          const trainThumbs = picked.map((p) => ({ thumb: p.thumb, classIdx: p.label }));
          setExpA({ acc, trainThumbs, results });
          // 학습 풀이 EXP_PER_CLASS 보다 적게 남아 있으면 실제로는 그보다 적게 학습된다
          // (slice(0, EXP_PER_CLASS)는 있는 만큼만 반환) — 기록표는 상수가 아니라 이번에
          // 실제로 학습에 쓴 장수(picked)를 그대로 적는다.
          const perClassPicked = CLASS_DEFS.map((_, idx) => picked.filter((p) => p.label === idx).length);
          const detailCount = perClassPicked.every((n) => n === perClassPicked[0])
            ? String(perClassPicked[0])
            : `${Math.min(...perClassPicked)}~${Math.max(...perClassPicked)}`;
          addTransferQuality(room, {
            kind: "양",
            detail: `클래스당 ${detailCount}장`,
            baseAcc: finalAcc,
            expAcc: acc,
            at: new Date().toISOString(),
          });
        } else {
          setExpB({ acc, nBad, thumbs: badThumbs, results });
          addTransferQuality(room, {
            kind: "라벨",
            detail: `라벨 ${nBad}장 오염`,
            baseAcc: finalAcc,
            expAcc: acc,
            at: new Date().toISOString(),
          });
        }
      }
    } catch {
      if (alive()) setOpError(pick(lang, "비교 학습이 중단됐어요. 다시 시도해 보세요.", "The comparison training was interrupted: try again."));
    } finally {
      // 임시 헤드는 옵티마이저 변수까지 즉시 해제 — ⑤에서 저장한 headRef 는 그대로
      t.disposeHead(head);
      // 뒤에 다른 실험이 시작된 경우에만 화면 상태를 그 실험에 넘긴다. 그 밖의 중단
      // (⑤ 재채점·재학습이 끼어든 경우)에서는 반드시 여기서 풀어 준다.
      if (myExp === expRunId.current) {
        setExpPhase(null);
        if (!alive())
          setOpError(
            pick(
              lang,
              "비교 학습이 중단됐어요. 다시 눌러 주세요.",
              "The comparison training was interrupted. Press it again."
            )
          );
      }
    }
  };

  // ━━━ ⑧ 진단 체험 — 시험 문제 중 한 장을 무작위로 진단해 DB 에 기록 ━━━
  // ━━━ ⑨ 데이터 편향 찾기 ━━━
  //   bias_test(판정만)와 bias_fix(학습에 더함)는 서로 다른 사진이다. 공부한 사진으로 시험 보지 않게.
  //   ② 촬영 거르기도 이 함수로 견본(클래스 키)을 받는다.
  const loadManifestImages = async (key: string, onProgress?: (done: number, total: number) => void) => {
    const t = await ensureTrainer();
    const res = await fetch("/train-samples/manifest.json");
    if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
    const files = ((await res.json()) as Record<string, string[]>)[key] ?? [];
    if (files.length === 0) throw new Error(`manifest has no ${key}`);
    const out: { thumb: string; emb: Float32Array }[] = [];
    onProgress?.(0, files.length);
    for (const file of files) {
      const url = `/train-samples/${key}/${file}`;
      out.push({ thumb: url, emb: await t.embedImage(await t.loadImageEl(url)) });
      onProgress?.(out.length, files.length);
      await t.nextFrame();
    }
    return out;
  };

  // ② 촬영 거르기 — 이 모드의 견본만으로 만든다. 견본을 다 불러오지 않은 클래스는 따로 받아 쓴다(학습 데이터에는 안 넣음).
  const ensureCaptureGate = async () => {
    const cached = captureGates.get(task);
    if (cached) return cached;
    const t = await ensureTrainer();
    const embs: Float32Array[] = [];
    const labels: number[] = [];
    for (let i = 0; i < CLASS_DEFS.length; i++) {
      const c = CLASS_DEFS[i];
      const list =
        bundled[c.key] === "done"
          ? samples[c.key].filter((s) => s.source === "견본").map((s) => s.emb)
          : (await loadManifestImages(c.sampleKey)).map((x) => x.emb);
      list.forEach((e) => {
        embs.push(e);
        labels.push(i);
      });
    }
    const gate = t.captureGate(embs, labels, CLASS_DEFS.length);
    captureGates.set(task, gate);
    return gate;
  };

  const runBiasTest = async (which: "before" | "after", acc: number | null) => {
    const head = headRef.current;
    if (!head) return;
    setBiasBusy("test");
    setOpError(null);
    try {
      const t = await ensureTrainer();
      biasTestSet.current ??= await loadManifestImages("bias_test");
      const healthyIdx = CLASS_DEFS.findIndex((c) => c.key === "healthy");
      const results: ExpResult[] = [];
      for (const s of biasTestSet.current) {
        const { classIdx } = await t.predictEmbedding(head, s.emb, classNames);
        results.push({ thumb: s.thumb, truthKey: "healthy", classIdx, ok: classIdx === healthyIdx });
      }
      const run = { results, correct: results.filter((r) => r.ok).length, acc };
      if (which === "before") setBiasBefore(run);
      else setBiasAfter(run);
    } catch {
      biasTestSet.current = null;
      setOpError(pick(lang, "새 사진을 불러오지 못했어요. 다시 눌러 주세요.", "Couldn't load the new photos. Press the button again."));
    } finally {
      setBiasBusy(null);
    }
  };

  const addBiasFix = async () => {
    setBiasBusy("fix");
    setBiasFixProgress([0, 0]);
    setOpError(null);
    try {
      const fix = await loadManifestImages("bias_fix", (done, total) => setBiasFixProgress([done, total]));
      setSamples((s) => ({
        ...s,
        healthy: [
          ...(s.healthy ?? []),
          ...fix.map((f): Sample => ({ id: ++idSeq.current, thumb: f.thumb, emb: f.emb, source: "보충" })),
        ],
      }));
    } catch {
      setOpError(pick(lang, "보충 사진을 불러오지 못했어요. 다시 눌러 주세요.", "Couldn't load the extra photos. Press the button again."));
    } finally {
      setBiasBusy(null);
    }
  };

  // 내 모델(⑤에서 저장한 것)을 그대로 다시 학습 → 같은 시험 문제로 채점·저장 → 새 사진 재판정
  const retrainForBias = async () => {
    // 데이터만 바꿔 다시 학습한다 — 설정은 내 모델 그대로(학습률 과대 실험으로 입력칸이 0.1 이어도 0.001)
    const fresh = await train(trainedSetup.epochs, Math.min(trainedSetup.learningRate, LR_DEFAULT));
    if (!fresh) return;
    const acc = await evaluate(fresh);
    if (acc != null) await runBiasTest("after", acc);
  };

  // ⑧ 진단 — 시험 문제 한 장(무작위) 또는 웹캠 한 장. 웹캠은 ② 촬영과 같은 스트림·전처리(중앙 정사각형 224×224)이고,
  //   ⑩ 카메라 판정처럼 학습 범위 검사를 한다(학습 사진과 너무 다르면 「학습 범위 밖」 보류). 사진은 이 컴퓨터 밖으로 나가지 않는다.
  const diagnose = async (fromCam: boolean) => {
    const head = headRef.current;
    const video = videoRef.current;
    if (!head || judging || (fromCam ? !video || video.videoWidth === 0 : holdout.length === 0)) return;
    setJudging(true);
    setOpError(null);
    try {
      const t = await ensureTrainer();
      let pred: Prediction;
      let thumb: string;
      if (fromCam) {
        const canvas = t.snapshotToCanvas(video!);
        pred = await t.predictImage(head, canvas, classNames);
        thumb = canvas.toDataURL("image/jpeg", 0.85);
      } else {
        const { sample } = holdout[Math.floor(Math.random() * holdout.length)];
        pred = await t.predictEmbedding(head, sample.emb, classNames, { skipScope: sample.source === "견본" });
        thumb = sample.thumb;
      }
      const d = diagnosisOf(pred, isRipeness, classNames);
      setDiagPercent(d.percent);
      setDiagOutOfScope(!!pred.outOfScope);
      insertDiagnosis(room, { crop: "딸기", label: d.label, confidence: pred.outOfScope ? null : pred.confidence });
      setLastDiagThumb(thumb);
    } catch {
      setOpError(pick(lang, "판정에 실패했어요. 다시 눌러보세요.", "Diagnosis failed: try again."));
    }
    setJudging(false);
  };

  // ━━━ 실험 ③ 「AI는 어디를 봤을까」 ━━━
  //   ▸ 고를 사진 풀 — 이번 시간에 모은 견본+웹캠+업로드 전부, 두 클래스 합쳐서 한 그리드로.
  const camPool = useMemo(
    () => CLASS_DEFS.flatMap((c) => samples[c.key].map((s) => ({ ...s, key: c.key }))),
    [samples, CLASS_DEFS]
  );

  //   ▸ 고른 사진 하나로 판정(같은 모델 headRef)과 히트맵을 새로 낸다.
  //     대상 클래스는 스펙대로 "모델의 판정 클래스"(pred.classIdx) — 학생이 매긴 정답이 아니다.
  const runExplain = useCallback(async () => {
    const head = headRef.current;
    const chosen = camPool.find((s) => s.id === camPickId);
    if (!head || !chosen || camRunning) return;
    setCamRunning(true);
    setCamProgress([0, 0]);
    setOpError(null);
    try {
      const t = await ensureTrainer();
      const ex = await ensureExplainer();
      const extractor = await t.loadExtractor(); // 이미 로드돼 있으면 캐시된 것을 그대로 받는다
      const img = await t.loadImageEl(chosen.thumb);
      const pred = await t.predictImage(head, img, classNames, { skipScope: true }); // camPool 은 학습 묶음 사진뿐
      const { grid, method } = await ex.explainImage(extractor, head, img, pred.classIdx, (done, total) =>
        setCamProgress([done, total])
      );
      setCamResult({ grid, method, pred, thumb: chosen.thumb });
    } catch {
      setOpError(pick(lang, "히트맵을 만들지 못했어요. 다시 눌러보세요.", "Couldn't build the heatmap: try again."));
    } finally {
      setCamRunning(false);
    }
  }, [camPool, camPickId, camRunning, ensureTrainer, ensureExplainer, lang, classNames]);

  // 실험 ③ 판정 이름: ⑧ 진단과 같은 이름(「병해 의심」, 구간은 「A~B 사이」). 구간 판정의 신뢰도는 한 단계 확률이라 숨긴다
  const camPredText = !camResult ? "" : aiLabelText(judgementLabel(camResult.pred, isRipeness, classNames), lang);
  const camConf = camResult && !camResult.pred.range ? camResult.pred.confidence : null;
  const lastDiag = state.diagnoses[state.diagnoses.length - 1];
  const lastDiagRange = !!lastDiag && RANGE_LABEL_RE.test(lastDiag.label.split(" · 익음 정도 ")[0]); // 구간 판정(「반쯤 익음~다 익음 사이」)
  const lastLoss = curve.length ? curve[curve.length - 1].loss : 0;
  const lastAcc = curve.length ? curve[curve.length - 1].acc : 0;
  // 대표 숫자는 검증(홀드아웃) 정확도 — 훈련 정확도는 외운 문제 점수라 부풀 수 있다
  const lastValAcc = curve.length ? curve[curve.length - 1].valAcc ?? null : null;
  // 미션(심화)에서 learningRate 를 크게 올리면(예: 0.1) 검증 점수가 반반(50%, 2지선다
  // 무작위 수준)에 붙어버린다 — 이 상태로 ⑤ 홀드아웃을 채점하면 그 결과가 그대로
  // saveHead() 로 저장되어 STEP 4·캡스톤까지 그대로 이어진다. 다음 버튼은 막지 않고
  // (진짜 어려운 데이터로 자연스럽게 낮게 나올 수도 있으므로) ⑤ 채점 버튼 앞에
  // 안내만 띄운다.
  const lastValAccNearChance = lastValAcc != null && lastValAcc <= (isRipeness ? 100 / CLASS_DEFS.length + 5 : 55);
  // learningRate가 기본값(정규 트랙 정답, F3 코드 셀 템플릿에서 항상 0.001로 고정)보다
  // 높을 때만 "learningRate를 너무 크게 준 판"이라고 안내한다 — 정규 트랙 학생은
  // learningRate를 건드릴 방법이 없어 애초에 기본값 그대로이므로, 이 경우 점수가
  // 낮은 진짜 이유는 다른 데 있다(어려운 시험 문제·홀드아웃 표본이 적어 생기는 우연
  // 등). 원인이 아닌 것을 원인이라 단정하지 않기 위한 분기.
  const lastValAccLrElevated = learningRate > LR_DEFAULT;
  // learningRate 를 올린 판이 수렴하지 않고 오르내렸는가 — 검증 점수가 앞선 최고점에서 떨어진 가장 큰 폭(%p).
  //   마지막 점수만 보면 50→70.8→58.3→50→87.5% 같은 판이 경고 없이 채점·저장됐다. 기본 학습률에서도 13~20%p는
  //   흔해(2026-10-17 30회: 잎 최대 16.7%p, 익음 20%p 이상 2/30) 학습률을 올린 판에서만 본다.
  let valTop = -1;
  let valSwing = 0;
  for (const p of curve) {
    if (p.valAcc == null) continue;
    if (valTop >= 0) valSwing = Math.max(valSwing, valTop - p.valAcc);
    valTop = Math.max(valTop, p.valAcc);
  }
  const lastValAccUnstable = lastValAccLrElevated && !lastValAccNearChance && valSwing >= 20;

  // ━━━ 실험 ④ 「loss를 더 낮춰 보기」 — train()이 쌓아 둔 기록표 파생값 ━━━
  const lossRuns = state.transfer_loss_runs ?? [];
  const minLossIdx = lossRuns.length
    ? lossRuns.reduce((best, r, i) => (r.trainLoss < lossRuns[best].trainLoss ? i : best), 0)
    : -1;
  // 검증 정확도는 시험 문제 25장 남짓이라 4%p 단위로 동점이 잦다 — 동점이면 「최고」를 loss 최저 판에 붙인다
  const maxValAcc = Math.max(...lossRuns.map((r) => r.valAcc));
  const maxValAccIdx =
    minLossIdx >= 0 && lossRuns[minLossIdx].valAcc === maxValAcc ? minLossIdx : lossRuns.findIndex((r) => r.valAcc === maxValAcc);
  // loss 최저 판의 검증 정확도가 최고보다 엄격히 낮을 때만 "반전을 발견했다"고 말한다(거짓을 참으로 말하지 않는다)
  const lossReversalFound = lossRuns.length > 0 && minLossIdx !== maxValAccIdx;

  // ⑤ 채점이 진행되는 동안(또는 끝난 뒤) 실시간으로 보여줄 분수 — "맞음 n장 ÷ 시험 m장"
  const gradedCount = evalResults.length;
  const gradedCorrect = evalResults.filter(
    (r) => CLASS_DEFS.findIndex((c) => c.key === r.truthKey) === r.pred.classIdx
  ).length;
  const gradedAutomaticCorrect = evalResults.filter(
    (r) => !r.pred.hold && CLASS_DEFS.findIndex((c) => c.key === r.truthKey) === r.pred.classIdx
  ).length;
  const gradedPct = gradedCount > 0 ? Math.round((gradedCorrect / gradedCount) * 1000) / 10 : 0;
  // 기본 학습 설정. 과거 견본의 최저 점수로 현재 모델의 이상 여부를 판정하지 않는다.
  const ref = taskDef.reference;
  const setupDiffers = trainedSetup.epochs !== ref.epochs || trainedSetup.learningRate !== ref.learningRate;
  // 누적 정확도 곡선 — x=채점한 장수, y=그 시점까지의 누적 정확도(%). evalResults가
  // 한 장씩 늘 때만 다시 계산한다 (memo 컴포넌트로 넘길 안정된 배열 참조)
  const cumAccCurve = useMemo(() => {
    let ok = 0;
    return evalResults.map((r, i) => {
      if (CLASS_DEFS.findIndex((c) => c.key === r.truthKey) === r.pred.classIdx) ok++;
      return { n: i + 1, acc: +((100 * ok) / (i + 1)).toFixed(1) };
    });
  }, [evalResults, CLASS_DEFS]);

  // 혼동행렬 집계: 모드별 양성 기준, 행=실제, 열=AI 판정
  const tests = state.transfer_tests;
  const TP = tests.filter((t) => t.truth === taskDef.positive && t.pred === taskDef.positive).length;
  const FP = tests.filter((t) => t.truth === taskDef.negative && t.pred === taskDef.positive).length; // 오탐
  const FN = tests.filter((t) => t.truth === taskDef.positive && t.pred === taskDef.negative).length; // 놓침
  const TN = tests.filter((t) => t.truth === taskDef.negative && t.pred === taskDef.negative).length;
  const precision = TP + FP > 0 ? Math.round((TP / (TP + FP)) * 100) : null;
  const f1 = binaryF1(TP, FP, FN);
  const holdCount = evalResults.filter((r) => r.pred.hold).length;
  const rangeCount = evalResults.filter((r) => r.pred.range).length; // 판단보류 장수에 들어 있는 구간 판정

  const samplesReady = CLASS_DEFS.every((c) => samples[c.key].length >= MIN_PER_CLASS);

  // ② 게이트 — 클래스마다 내가 웹캠으로 찍은 사진 ≥camQuota 장.
  //   전원이 라벨링부터 진단까지 전 과정을 직접 하도록 필수 단계로 둔다. 카메라를
  //   아예 열 수 없는 자리(camBlocked)에서만 잠금이 풀린다 — 학생 선택이 아니라 기자재 사정.
  const camShots = (key: ClassKey) =>
    samples[key].filter((s) => s.source === "웹캠").length;
  const camShotsMet = CLASS_DEFS.every((c) => camShots(c.key) >= camQuota(isRipeness, c.key));
  const webcamReady = camBlocked || camGaveUp || camShotsMet;
  // 직접 찍는 클래스만(잎 모드는 건강한 잎 하나) — 진행 배지·캡처 버튼이 이것만 보여 준다
  const camClasses = CLASS_DEFS.filter((c) => camQuota(isRipeness, c.key) > 0);

  // ③ 게이트 — 클래스마다 시험 문제 ≥1장, 남는 학습용 ≥MIN_PER_CLASS-1(=3)장
  // (canTrain 위에서 계산한 holdoutReadyForTrain 과 동일 조건 — 하나로 유지)
  const holdoutReady = holdoutReadyForTrain;

  // ⑥ 실험 ①-A(데이터 양) 미리 보기: runQualityExp 의 slice(0, EXP_PER_CLASS)와 같은 계산.
  //   견본 50장 같은 통상 경로에서는 항상 EXP_PER_CLASS 그대로지만, 학습 풀이 그보다
  //   적게 남는 조합(최소 업로드 + 시험 문제를 많이 뺀 경우 등)에서는 실제로 남는
  //   장수가 더 적다 — 화면 문구·기록표가 실제로 학습에 쓰일 장수와 어긋나지 않도록
  //   버튼·안내문은 이 값을 쓴다(2050행 근처 runQualityExp 의 picked 계산과 동일 로직).
  const expAPlannedPerClass = CLASS_DEFS.map((c) => {
    const list = samples[c.key];
    const held = list.filter((s) => heldSel.has(s.id)).length;
    return Math.min(EXP_PER_CLASS, Math.max(0, list.length - held));
  });
  const expAPlannedMin = Math.min(...expAPlannedPerClass);
  const expAPlannedLabel =
    expAPlannedPerClass.every((n) => n === expAPlannedPerClass[0])
      ? String(expAPlannedMin)
      : `${expAPlannedMin}~${Math.max(...expAPlannedPerClass)}`;
  // 실행 뒤에는 실제로 학습에 쓰인 장수(expA.trainThumbs)를 그대로 센다 — 위 미리보기값과
  // 달리 여기는 추정이 아니라 그 실행의 실측이라, 결과 카드는 항상 이 값을 보여준다.
  const expAActualPerClass = expA
    ? CLASS_DEFS.map((_, idx) => expA.trainThumbs.filter((t) => t.classIdx === idx).length)
    : null;
  const expAActualLabel = expAActualPerClass
    ? expAActualPerClass.every((n) => n === expAActualPerClass[0])
      ? String(expAActualPerClass[0])
      : `${Math.min(...expAActualPerClass)}~${Math.max(...expAActualPerClass)}`
    : null;

  // ⑥ 게이트: 실험 ①-A 를 한 번이라도 돌렸는가 (기록은 방별 스토어에 저장 → 새로고침에도 유지)
  const qualityRuns = state.transfer_quality ?? [];
  const qualityDone = qualityRuns.some((q) => q.kind === "양");

  // ⑦ 판단보류 기준 실험 — ⑤ 홀드아웃 평가에서 내 모델이 실제로 낸 장별 신뢰도
  // (evalResults의 pred.confidence)를 기준(threshold)만 바꿔 다시 채점한다
  const thresholdStats = (() => {
    if (evalResults.length === 0) return null;
    const total = evalResults.length;
    // 학습 범위 밖은 기준과 상관없이 보류 — ⑤의 판단보류 장수와 같은 규칙(pred.hold)으로 센다
    // 기준은 0.1% 단위 — 신뢰도(소수 1자리 %)와 정수 천분율로 비교해 부동소수 오차가 없게 한다
    const judged = evalResults.filter(
      (r) => !r.pred.outOfScope && Math.round(r.pred.confidence * 10) >= Math.round(threshold * 10)
    );
    const correct = judged.filter(
      (r) => CLASS_DEFS.findIndex((c) => c.key === r.truthKey) === r.pred.classIdx
    ).length;
    return {
      total,
      judged: judged.length,
      coverage: Math.round((judged.length / total) * 100),
      accJudged:
        judged.length > 0 ? Math.round((correct / judged.length) * 1000) / 10 : null,
    };
  })();

  // F5(심화) — 임계값 코드 셀 실행: %로 환산해 슬라이더와 같은 상태(threshold)를 바꾼다
  const runThresholdCell = () => {
    const res = parseThresholdCell(thresholdCode, lang);
    if (!res.ok) {
      setThresholdCodeError(res.error);
      setThresholdCodeNotice(null);
      return;
    }
    setThresholdCodeError(null);
    setThresholdCodeNotice(res.notice);
    setThreshold(res.pct);
    setThresholdMoved(true);
  };
  // 슬라이더·−/+ 버튼 공용 — 0.1% 단위로 반올림·끝값에서 멈추고 코드 칸에 같은 값을 쓴다
  const moveThreshold = (pct: number) => {
    const v = Math.min(THRESH_MAX_PCT, Math.max(THRESH_MIN_PCT, Math.round(pct * 10) / 10));
    setThreshold(v);
    setThresholdMoved(true);
    setThresholdCode(`const threshold = ${thresholdRatioText(v)};`);
    setThresholdCodeError(null);
    setThresholdCodeNotice(null);
  };

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  // 새로 고침 뒤 — 화면의 학습 상태(견본·모델)는 메모리라 사라졌지만 저장된 모델은 남아 있다.
  //   ⑤·⑧·⑨가 "아직 안 했어요"라고 사실과 다르게 말하지 않고, 지금 실제로 할 수 있는 일을 말한다.
  //   ⑤·⑨는 이번 시간에 학습을 시작하면(phase 가 idle 이 아니면) 원래 안내로 돌아간다.
  const savedModelCard = savedMeta && (
    <div className="bg-surface rounded-xl p-5 shadow-none">
      <p className="text-sm sm:text-base text-label-neutral leading-[1.4]">
        {pick(
          lang,
          <>
            학습해 둔 모델(홀드아웃 정확도 {savedMeta.accuracy}%)은 <b>카메라 판정</b>에서 그대로 쓸 수 있어요.
          </>,
          <>
            <b>Camera check</b> can still use the trained model (holdout accuracy {savedMeta.accuracy}%).
          </>
        )}
      </p>
      <p className="text-sm text-label-alternative leading-[1.4] mt-2.5">
        {pick(
          lang,
          <>
            새로고침하면 견본과 학습 상태가 지워져요. 이 단계를 다시 하려면 <b>① 견본 데이터</b>부터
            학습·평가를 다시 해요.
          </>,
          <>
            Refreshing clears the samples and training. To redo this step, train and evaluate again
            from <b>step 1 (Samples)</b>.
          </>
        )}
      </p>
    </div>
  );

  const trainingBlockedReason = (
    !canTrain && phase === "idle" && aiStatus === "ready" && !running && (
      <p className="text-sm font-bold text-label-neutral mt-2 break-keep">
        {/* canTrain은 샘플 수·홀드아웃 두 조건을 모두 봐서 막는다(1543행) — 안내도
            실제로 막고 있는 조건을 짚어야 한다. 샘플은 이미 충분한데 홀드아웃만
            비어 있는 상태(예: ③으로 돌아가 시험 문제를 전부 해제한 뒤 ④로 칩
            점프)에서 샘플 문구만 보이면, 그 안내를 따라도(사진을 더 모아도)
            버튼은 계속 잠겨 있어 학생이 스스로 원인을 못 찾는다. */}
        {!samplesReady
          ? pick(
              lang,
              `1단계 견본 데이터에서 클래스마다 샘플을 ${MIN_PER_CLASS}장 이상 모으면 시작할 수 있어요.`,
              `Collect ${MIN_PER_CLASS}+ samples per class in step 1 Samples to start.`
            )
          : pick(
              lang,
              "3단계 시험 문제에서 클래스마다 시험 문제 1장 이상, 학습용 3장 이상을 남기면 시작할 수 있어요.",
              "In step 3 Test set, leave at least 1 test photo and 3 training photos per class to start."
            )}
      </p>
    )
  );

  // 한 모드만으로 STEP 2를 마칠 수 있다. 다른 모드의 완료·정확도는 보존한다.
  const cameraTasks = (state.stations.transfer.payload.cameraTasks ?? {}) as Partial<Record<TaskKey, boolean>>;
  const taskComplete = cameraTasks[task] === true || (active && !state.stations.transfer.payload.cameraTasks);
  const onCameraJudged = (mode: TaskKey, accuracy: number) =>
    activateStation(room, "transfer", {
      ...state.stations.transfer.payload,
      [mode === "leaf" ? "accuracy" : "ripenessAccuracy"]: accuracy,
      cameraTasks: { ...cameraTasks, [mode]: true },
    });

  // 저장 안 한 작업 — 불러온·찍은 사진과 학습은 메모리라 모드를 바꾸거나 페이지를 떠나면 사라진다. ⑤ 평가로 저장했으면 묻지 않는다
  const unsavedWork = totalSamples > 0 && !(evaluated && modelSaved === true);

  // 모드 바꾸기 — 저장된 모델·기록은 그대로 두고 화면만 그 모드로 다시 그린다. 바꿨으면 true
  const pickTask = (key: TaskKey) => {
    if (key === task) return false;
    if (
      unsavedWork &&
      !window.confirm(
        savedMeta
          ? pick(
              lang,
              `${isRipeness ? "딸기 익음" : "잎"} 모델은 저장돼 있어요.\n모드를 바꾸면 불러온 사진과 학습 화면이 지워져요. 바꿀까요?`,
              `The ${isRipeness ? "strawberry ripeness" : "leaf"} model is saved.\nChanging modes clears the loaded photos and training screen. Continue?`
            )
          : pick(
              lang,
              "모드를 바꾸면 불러온 사진과 학습 화면이 지워져요. 저장된 모델은 남아요. 바꿀까요?",
              "Changing modes clears the loaded photos and training screen. Saved models stay. Continue?"
            )
      )
    )
      return false;
    safeSet(taskKey(room), key);
    onTaskChange(key);
    return true;
  };

  // 페이지를 떠날 때도 묻는다(H3). 앱 안 링크(뒤로·로고·머리글)는 공용 머리글을 고치지 않고 문서 캡처 단계에서 가로채고,
  //   새로고침·탭 닫기는 beforeunload 로 막는다. 묻지 않고 넘기는 건 새 탭으로 여는 클릭과 같은 페이지 주소뿐
  //   브라우저 「뒤로」(C6): 같은 주소 기록을 하나 더 쌓아 두고, 거기서 물러나는 popstate 때 묻는다. 취소면 다시 쌓아 그 자리에 머물고,
  //   확인이면 한 번 더 뒤로 가 진짜로 나간다. history.pushState 는 Next 가 감싸 둔 것이라 라우터 상태(__NA·tree)가 함께 복사된다.
  //   남는 한계: 저장한 뒤나 이 화면에서 새로고침한 뒤에는 쌓아 둔 기록 때문에 「뒤로」를 한 번 더 눌러야 나갈 수 있다
  const leaveMsg = pick(
    lang,
    "페이지를 나가면 불러온 사진과 학습 화면이 지워져요. 저장된 모델은 남아요. 나갈까요?",
    "Leaving this page clears the loaded photos and training screen. Saved models stay. Leave?"
  );
  useEffect(() => {
    if (!unsavedWork) return;
    let leaving = false;
    const pushGuard = () => history.pushState({ [LEAVE_GUARD]: true }, "", location.href);
    if (!(history.state as Record<string, unknown> | null)?.[LEAVE_GUARD]) pushGuard();
    const onPopState = (e: PopStateEvent) => {
      if (leaving || (e.state as Record<string, unknown> | null)?.[LEAVE_GUARD]) return;
      e.stopImmediatePropagation(); // 주소가 그대로라 Next 라우터가 할 일이 없다(캡처 단계라 Next 의 popstate 보다 먼저 온다)
      if (window.confirm(leaveMsg)) {
        leaving = true;
        history.back();
      } else pushGuard();
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      if (!window.confirm(leaveMsg)) {
        e.preventDefault();
        e.stopPropagation(); // next/link 의 클라이언트 이동까지 막는다
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (leaving) return; // 「뒤로」에서 이미 물었다
      e.preventDefault();
      e.returnValue = ""; // 옛 크롬은 이 값이 있어야 묻는다
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState, true);
    };
  }, [unsavedWork, leaveMsg]);

  const steps: WizardSubStep[] = [
    // ── ① 견본 데이터 불러오기 ──
    {
      key: "samples",
      label: pick(lang, "견본 데이터", "Samples"),
      title: pick(lang, "견본 데이터 불러오기", "Load sample data"),
      sub: pick(lang, "사진을 클래스 상자에 넣어 정답을 붙여요. 이게 라벨링이에요", "Put photos into class boxes to tag the answer. That's labeling"),
      ready: samplesReady,
      readyHint: pick(
        lang,
        `클래스마다 샘플을 ${MIN_PER_CLASS}장 이상 모으면 다음으로 갈 수 있어요.`,
        `Collect ${MIN_PER_CLASS}+ samples per class to move on.`
      ),
      content: (
        <div className="space-y-5">
          <ConceptCard
            emoji={<Brain className="w-5 h-5 text-label-normal" />}
            title={pick(lang, "이번엔 진짜 학습이에요: 전이학습", "This time it's real training: transfer learning")}
          >
            {pick(
              lang,
              <>
                ImageNet으로 사전 학습된 <b>MobileNet</b>이 사진의 특징을{" "}
                <Term
                  word="임베딩"
                  desc="사진의 특징을 나타내는 숫자 목록(여기선 1,280개)이에요. 모델이 비슷하게 표현하는 사진은 가까운 특징값을 가질 수 있지만, 사람이 보는 유사성과 항상 같지는 않아요."
                />
                으로 바꿔주면, 그 위에 우리만의 작은 판별기를{" "}
                <Term
                  word="epoch"
                  desc="1 epoch는 학습 데이터 전체를 한 번 사용하는 과정이에요. epochs는 이를 몇 번 반복할지 정하는 값이에요."
                />
                 만큼 반복 학습시켜요. 견본 {isRipeness ? "단계마다 200~300장, 모두 786장" : "200장"} 중 검증용을 뺀 사진으로 학습해요. 적은 데이터로 실습할 수 있지만 높은 성능이 보장되지는 않아요.
              </>,
              <>
                <b>MobileNet</b>, pretrained on ImageNet, turns each photo&apos;s
                features into an{" "}
                <Term
                  word="embedding"
                  desc="A list of 1,280 feature values. Photos the model represents similarly may have nearby features, but this need not match human judgments of similarity."
                />
                . On top of that we train our own small classifier for a number of{" "}
                <Term
                  word="epochs"
                  desc="One epoch is one pass through all training data. Epochs specifies how many passes to make."
                />
                . We train on the {isRipeness ? "200 to 300 samples per stage, 786 in all" : "200 samples"} after setting aside validation photos. Small-data training is possible, but high accuracy is not guaranteed.
              </>
            )}
          </ConceptCard>

          <p className="text-sm text-label-neutral leading-[1.4] rounded-xl border border-line bg-surface p-4">
            {pick(lang, "이 실습은 사진 한 장을 분류하는 전이학습이에요. MobileNet의 특징 추출기는 고정하고, 선택한 대상의 분류기만 학습해요. 사진 가운데의 잎이나 열매 하나를 대상으로 분류해요.", "This exercise classifies one photo using transfer learning. MobileNet stays fixed while the selected task's classifier learns. Frame one leaf or strawberry in the center for classification.")}
          </p>
          <div className={`grid gap-5 items-start ${isRipeness ? "lg:grid-cols-3" : "sm:grid-cols-2"}`}>
            {CLASS_DEFS.map((cls) => {
              const list = samples[cls.key];
              const loading = loadingCls === cls.key;
              const bundledState = bundled[cls.key];
              const name = clsName(cls, lang);
              return (
                <div
                  key={cls.key}
                  className="bg-surface rounded-xl border-2 p-5 shadow-none"
                  style={{ borderColor: cls.color }}
                >
                  <div className="flex items-center gap-2.5 mb-3">
                    <span
                      className="w-7 h-7 rounded-lg shrink-0 flex items-center justify-center text-xs leading-none text-white"
                      style={{ background: cls.color }}
                    >
                      {cls.glyph}
                    </span>
                    <span className="text-base sm:text-lg font-bold">{name}</span>
                    <span className="text-sm font-bold text-label-alternative ml-auto">
                      {pick(lang, `${list.length}장`, String(list.length))}
                    </span>
                    {list.length > 0 && (
                      <button
                        onClick={() => clearClass(cls.key)}
                        disabled={running}
                        aria-label={pick(lang, `${name} 샘플 비우기`, `Clear ${name} samples`)}
                        className="text-label-alternative hover:text-red disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <button
                    onClick={() => loadBundled(cls.key)}
                    disabled={aiStatus !== "ready" || running || bundledState === "done"}
                    aria-label={pick(lang, `${name} 견본 불러오기`, `Load ${name} samples`)}
                    aria-describedby={`bundled-status-${cls.key}`}
                    className="w-full inline-flex items-center justify-center gap-2 bg-bg-alt border-2 border-line text-label-neutral font-bold text-sm px-4 py-3 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed hover:border-line mb-3"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    {bundledState === "partial" && !loading
                      ? pick(lang, "일부만 불러왔어요. 다시 눌러 이어받기", "Only some loaded: tap again to resume")
                      : isRipeness ? pick(lang, "견본 불러오기 (딸기 열매)", "Load samples (strawberry fruit)") : pick(lang, "견본 불러오기 (딸기 잎 100장)", "Load samples (100 strawberry leaves)")}
                  </button>
                  {/* 진행·완료는 버튼 밖 상태 줄에: 꺼진 버튼 안 글자는 흐려 읽기 어렵다 */}
                  <p
                    id={`bundled-status-${cls.key}`}
                    role="status"
                    className={`-mt-1 mb-3 text-sm font-bold leading-[1.4] empty:hidden ${loading || bundledState === "done" ? "text-label-normal" : "text-label-neutral"}`}
                  >
                    {loading
                      ? pick(lang, `사진 특징(임베딩) 뽑는 중… ${loadProgress[0]}/${loadProgress[1]}`, `Extracting embeddings… ${loadProgress[0]}/${loadProgress[1]}`)
                      : loadingCls !== null && bundledState !== "done"
                      ? pick(lang, "다른 클래스의 견본을 불러오는 중이에요", "Loading another class’s samples")
                      : bundledState === "done" && preEmbedded[cls.key]
                      ? pick(lang, "견본 불러오기 완료: 사진 특징은 같은 AI로 미리 뽑아 둔 것을 썼어요", "Samples loaded: their features were extracted ahead of time by the same AI")
                      : bundledState === "done"
                      ? pick(lang, "견본 불러오기 완료", "Samples loaded")
                      : ""}
                  </p>

                  {/* 내 사진 올리기 — 파일 입력을 label 로 감싸 버튼처럼 보이게 한다
                      (input 자체는 sr-only, 키보드로도 label 을 통해 열린다) */}
                  <label
                    className={`w-full inline-flex items-center justify-center gap-2 border-2 border-dashed border-line text-label-neutral font-bold text-sm px-4 py-3 rounded-xl mb-3 transition ${
                      aiStatus !== "ready" || running
                        ? "opacity-50 cursor-not-allowed"
                        : "cursor-pointer hover:border-line hover:text-label-normal"
                    }`}
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    {uploadingCls === cls.key
                      ? pick(lang, `내 사진 넣는 중… ${uploadProgress[0]}/${uploadProgress[1]}`, `Adding your photos… ${uploadProgress[0]}/${uploadProgress[1]}`)
                      : pick(lang, "내 사진 올리기", "Upload my photos")}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={aiStatus !== "ready" || running}
                      className="sr-only"
                      onChange={(e) => {
                        void addFiles(cls.key, e.target.files);
                        e.target.value = ""; // 같은 파일을 다시 골라도 onChange 가 뜨도록
                      }}
                    />
                  </label>

                  {list.length > 0 && <SampleThumbGrid list={list} name={name} lang={lang} isRipeness={isRipeness} />}
                </div>
              );
            })}
          </div>
        </div>
      ),
    },

    // ── ② 웹캠으로 내 데이터 추가 (선택) ──
    {
      key: "webcam",
      label: pick(lang, "내 사진 찍기", "Shoot your own"),
      title: pick(lang, "웹캠으로 내 데이터 만들기", "Make your own data with the webcam"),
      // 카메라를 아예 열 수 없는 자리(camBlocked)에서는 "직접 찍어라"를 요구하지 않는다 —
      //   그 학생은 잠금이 이미 풀려 있는데 부제만 계속 못 하는 일을 시켰다.
      sub: camBlocked
        ? pick(
            lang,
            "이 자리는 카메라를 쓸 수 없어 견본으로 이어가요.",
            "This seat can't use a camera, so we carry on with the samples."
          )
        : isRipeness
        ? pick(
            lang,
            "클래스마다 2장씩 직접 찍어 학습 데이터에 더해요.",
            "Shoot 2 photos per class yourself and add them to the training data."
          )
        : pick(
            lang,
            "내 딸기 모종을 4장 찍어 건강한 잎에 더해요. 병해 잎은 견본으로 배워요.",
            "Shoot 4 photos of your strawberry plant and add them to Healthy leaf. Diseased leaves come from the samples."
          ),
      ready: webcamReady,
      readyHint: isRipeness
        ? pick(lang, "클래스마다 2장씩 직접 찍으면 다음으로 갈 수 있어요.", "Shoot 2 photos per class to move on.")
        : pick(lang, "건강한 잎을 4장 찍으면 다음으로 갈 수 있어요.", "Shoot 4 healthy-leaf photos to move on."),
      content: (
        <div className="bg-surface rounded-xl p-5 shadow-none grid min-w-0 gap-5 break-keep lg:grid-cols-2 lg:items-start">
          <StopWebcamOnLeave stop={stopWebcam} aliveRef={camAliveRef} />
          <div className="min-w-0">
            {/* 내가 찍은 장수 진행 표시 — 게이트가 무엇을 세는지 눈으로 보이게 한다 */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-3">
              <span className="inline-flex items-center gap-1.5 text-sm text-label-neutral">
                <Video className="w-4 h-4 shrink-0" />
                {pick(lang, "내가 찍은 사진:", "Photos I shot:")}
              </span>
              {camClasses.map((cls) => {
                const n = camShots(cls.key);
                const ok = n >= camQuota(isRipeness, cls.key);
                return (
                  <span
                    key={cls.key}
                    className={`text-sm font-bold rounded-full px-2.5 py-0.5 ${
                      ok ? "bg-sub-normal text-label-normal" : "bg-bg-alt text-label-alternative border border-line"
                    }`}
                  >
                    {clsName(cls, lang)} {n}/{camQuota(isRipeness, cls.key)}
                  </span>
                );
              })}
            </div>
            <p className="text-sm text-label-neutral mb-3">
              {pick(
                lang,
                <>
                  지금까지 모은 전체 샘플:{" "}
                  {CLASS_DEFS.map((cls, i) => (
                    <span key={cls.key} className="font-bold">
                      {i > 0 && " · "}
                      {clsName(cls, lang)} {samples[cls.key].length}장
                    </span>
                  ))}
                </>,
                <>
                  All samples so far:{" "}
                  {CLASS_DEFS.map((cls, i) => (
                    <span key={cls.key} className="font-bold">
                      {i > 0 && " · "}
                      {clsName(cls, lang)} {samples[cls.key].length}
                    </span>
                  ))}
                </>
              )}
            </p>
            {webcam === "off" && (
              <button
                onClick={startWebcam}
                disabled={running}
                className="inline-flex items-center justify-center bg-primary-normal text-label-on-primary text-base font-bold rounded-xl px-6 py-3.5 active:scale-[0.98] transition disabled:bg-brd disabled:text-label-neutral disabled:cursor-not-allowed"
              >
                {pick(lang, "웹캠 켜기", "Turn on webcam")}
              </button>
            )}
            {webcam === "error" && (
              <div className="space-y-2">
                <p className="text-sm text-red font-bold">
                  {camDenied
                    ? pick(lang, "카메라 권한이 막혀 웹캠을 열 수 없어요. 선생님께 알려 주세요.", "Camera permission is blocked, so the webcam can't open. Tell your teacher.")
                    : pick(lang, "웹캠을 열 수 없어요. 선생님께 알려 주세요.", "Couldn't open the webcam. Tell your teacher.")}
                </p>
                <button
                  onClick={startWebcam}
                  disabled={running}
                  className="text-sm font-bold text-label-neutral border-2 border-line rounded-xl px-5 py-3 hover:border-line disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {pick(lang, "웹캠 다시 켜기", "Try the webcam again")}
                </button>
                {/* 이 시점에는 camBlocked 가 서서 ② 잠금이 이미 풀려 있다. 그 사실을 알려주지
                    않으면 학생은 멈춘 줄 알고 기다린다 — "옆자리에서 찍고 와요"는 샘플이 이 PC에만
                    쌓이므로 실행할 수 없는 안내였다. */}
                <p className="text-xs text-label-alternative">
                  {pick(
                    lang,
                    "다음 단계는 열려 있어요. 견본 사진으로 이어서 해요.",
                    "The next step is unlocked. Continue with the sample photos."
                  )}
                </p>
              </div>
            )}
            {/* 카메라가 열렸는데 프레임이 안 오는 자리 — 여기서도 잠금이 풀린다(아래 effect) */}
            {webcam === "on" && !camReady && camBlocked && (
              <p className="text-sm text-label-alternative mb-3">
                {pick(
                  lang,
                  "카메라가 켜졌는데 화면이 안 들어와요. 다른 프로그램이 카메라를 쓰고 있을 수 있어요. 다음 단계는 열려 있으니 견본 사진으로 이어서 하고, 선생님께 알려 주세요.",
                  "The camera turned on but no picture is coming through. Another app may be using it. The next step is unlocked, so continue with the sample photos and let your teacher know."
                )}
              </p>
            )}
            {webcam === "on" && (
              <>
                <p className="text-xs text-label-alternative mb-3">
                  {pick(
                    lang,
                    (isRipeness ? "딸기와 각도를 바꿔 가며 찍어요." : "잎과 각도를 바꿔 가며 찍어요."),
                    (isRipeness ? "Vary the strawberry and angle as you shoot." : "Vary the leaf and angle as you shoot.")
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  {camClasses.map((cls) => (
                    <button
                      key={cls.key}
                      onClick={() => captureTo(cls.key)}
                      disabled={running || capturing || !camReady}
                      className="flex-1 text-sm font-bold text-white rounded-xl px-3 py-3 disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{ background: cls.color }}
                    >
                      {cls.glyph} {pick(lang, `${clsName(cls, lang)}으로 캡처`, `Capture as ${clsName(cls, lang)}`)}
                    </button>
                  ))}
                  <button
                    onClick={stopWebcam}
                    aria-label={pick(lang, "웹캠 끄기", "Turn off webcam")}
                    className="text-label-alternative border border-line rounded-xl px-3 py-3 hover:border-line"
                  >
                    <VideoOff className="w-4 h-4" />
                  </button>
                </div>
              </>
            )}
            {camGaveUp ? (
              <p role="status" className="text-xs text-label-alternative mt-3">
                {pick(
                  lang,
                  "다음 단계는 열려 있어요. 견본 사진으로 이어서 하고, 선생님께 알려 주세요.",
                  "The next step is unlocked. Continue with the sample photos and let your teacher know."
                )}
              </p>
            ) : (
              camMiss > 0 && (
                <p role="status" className="text-sm font-bold text-[#B45309] mt-3">
                  {isRipeness
                    ? pick(lang, "딸기가 화면을 채우게 다시 찍어요.", "Fill the frame with the strawberry and shoot again.")
                    : pick(lang, "잎이 화면을 채우게 다시 찍어요.", "Fill the frame with the leaf and shoot again.")}
                </p>
              )
            )}
          </div>
          <div className="min-w-0">
            {webcam === "on" ? (
              <video
                ref={attachVideo}
                autoPlay
                playsInline
                muted
                onLoadedData={() => setCamReady(true)} // 첫 프레임 도착 → 캡처 버튼 활성화
                aria-label={pick(lang, "웹캠 미리보기", "Webcam preview")}
                className="w-full rounded-xl border border-line bg-txt aspect-video object-cover"
              />
            ) : (
              // 꺼져 있을 때도 STEP 4 미리보기와 같은 모양의 자리를 둔다(좁은 화면에서는 위아래로 빈 칸이 생겨 감춘다)
              <div className="hidden lg:flex w-full aspect-video rounded-xl bg-inverse-bg flex-col items-center justify-center text-code-muted">
                <Video className="w-8 h-8 mb-1" />
                <p className="text-xs">{pick(lang, "웹캠이 꺼져 있어요", "The webcam is off")}</p>
              </div>
            )}
          </div>
        </div>
      ),
    },

    // ── ③ 시험 문제 고르기 ──
    {
      key: "holdout",
      label: pick(lang, "시험 문제", "Test set"),
      title: pick(lang, "시험 문제 고르기", "Pick the test questions"),
      sub: pick(lang, "학습 전에 어떤 사진을 시험(홀드아웃)으로 숨길지 직접 골라요", "Before training, choose which photos to hide as the test (holdout) set"),
      ready: holdoutReady,
      readyHint: pick(lang, "클래스마다 시험 문제 1장 이상, 학습용 3장 이상을 남겨야 해요.", "Leave at least 1 test photo and 3 training photos per class."),
      content: (
        <div className="space-y-5">
          <ConceptCard
            emoji={<Target className="w-5 h-5 text-label-normal" />}
            title={pick(lang, "공부한 문제로 시험 보면 반칙이에요", "Testing on what you studied is cheating")}
          >
            {pick(
              lang,
              <>
                클릭한 사진마다 <b>시험</b> 배지가 붙고, 그 사진은 학습에서 빠져요.
                <br />같은 잎·열매의 연속 사진이 학습과 시험에 나뉘면 너무 비슷한 문제를 풀게 돼요.
                가능하면 식물 개체·촬영 날짜를 달리한 사진을 시험용으로 따로 모아요. 이 화면은 사진을 하나씩 나누므로 직접 확인해야 해요.
              </>,
              <>
                Each photo you click gets a <b>test</b> badge and is excluded from training.
                <br />Near-identical shots of the same leaf or fruit can make evaluation too easy if split across training and testing.
                Collect test photos from different plants or dates where possible. This screen splits individual photos, so check this yourself.
              </>
            )}
          </ConceptCard>

          {holdoutNotice && (
            <p className="text-sm font-bold text-[#B45309] bg-[#FEF6E9] rounded-xl px-4 py-3">
              {holdoutNotice}
            </p>
          )}

          <div className={`grid gap-5 items-start ${isRipeness ? "lg:grid-cols-3" : "sm:grid-cols-2"}`}>
            {CLASS_DEFS.map((cls) => {
              const list = samples[cls.key];
              const heldCount = list.filter((s) => heldSel.has(s.id)).length;
              const name = clsName(cls, lang);
              return (
                <div
                  key={cls.key}
                  className="bg-surface rounded-xl border-2 p-5 shadow-none"
                  style={{ borderColor: cls.color }}
                >
                  <div className="flex items-center gap-2.5 mb-3 flex-wrap">
                    <span
                      className="w-7 h-7 rounded-lg shrink-0 flex items-center justify-center text-xs leading-none text-white"
                      style={{ background: cls.color }}
                    >
                      {cls.glyph}
                    </span>
                    <span className="text-base sm:text-lg font-bold">{name}</span>
                    <span className="text-sm font-bold text-label-alternative ml-auto">
                      {pick(
                        lang,
                        `시험 ${heldCount}장 · 학습 ${list.length - heldCount}장`,
                        `Test ${heldCount} · Train ${list.length - heldCount}`
                      )}
                    </span>
                  </div>

                  {list.length === 0 ? (
                    <p className="text-sm text-label-alternative">
                      {pick(lang, "아직 샘플이 없어요. ① 견본 데이터 단계에서 먼저 모아주세요.", "No samples yet: collect some in step 1 (Samples) first.")}
                    </p>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => rerollHeld(cls.key, list)}
                        className="text-xs font-bold text-label-alternative border border-line rounded-xl px-3 py-1.5 mb-3 hover:border-line"
                      >
                        {pick(lang, "무작위로 다시 뽑기", "Re-pick randomly")}
                      </button>
                      <HoldoutPickerGrid
                        list={list}
                        name={name}
                        selected={heldSel}
                        onToggle={toggleHeld}
                        lang={lang}
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ),
    },

    // ── ④ 학습 ──
    {
      key: "train",
      label: pick(lang, "학습", "Training"),
      title: pick(lang, "학습 사진으로 AI를 학습시켜요", "Train AI with your training photos"),
      sub: pick(lang, "학습 사진으로 모델을 학습하고, 검증 사진으로 epoch마다 성능을 확인해요", "Train with training photos and check performance on validation photos each epoch"),
      nextLabel: pick(lang, "다음 평가", "Next: evaluation"),
      ready: phase === "done",
      readyHint: pick(lang, "학습을 마치면 다음으로 갈 수 있어요.", "Finish training to move on."),
      content: (
        <div className="transfer-training">
        <div className="transfer-training-setup">
          {/* F3 — epochs·learningRate를 코드 셀로 직접 써서 학습을 시작한다 */}
          <div className="lab-training-code">
            <CodeCell
              id="transfer-config-cell"
              filename="train_config.js"
              value={configCode}
              highlight={<ConfigSyntax text={configCode} />}
              onChange={setConfigCode}
              onRun={runConfigCell}
              inputDisabled={running}
              running={running}
              runProgress={curve.length / epochs}
              runDisabled={!canTrain}
              error={configError}
              notice={configNotice}
              runLabel={
                phase === "train"
                  ? pick(lang, `학습 중… epoch ${curve.length}/${epochs}`, `Training… epoch ${curve.length}/${epochs}`)
                  : phase === "done"
                  ? pick(lang, "다시 실행", "Run again")
                  : pick(lang, "실행", "Run")
              }
              prefixLines={[
                pick(lang, "// epochs: 전체 학습 데이터를 반복해서 학습하는 횟수 (5~30)", "// epochs: passes over the training data (5–30)"),
                pick(lang, "// learningRate: 학습 중 가중치를 조정하는 보폭 (0.0001~0.5)", "// learningRate: weight update step size (0.0001–0.5)"),
              ]}
              taRows={1}
            />
            <div className="lab-training-code-side">
              <p className="text-xs font-medium leading-[17px] text-label-subtitle">{pick(lang, "설정을 바꾼 뒤 다시 실행하면 실험 기록에 회차가 자동으로 추가돼요", "Change the settings and run again to add an attempt to the experiment log")}</p>
              {!sliderOpen && trainingBlockedReason}
              {/* 코드가 어려운 학생을 위한 접힘 폴백 — 슬라이더로도 같은 학습을 시작할 수 있다 */}
              <details className={`lab-accordion ${running ? "opacity-80" : ""}`} open={sliderOpen} onToggle={(e) => setSliderOpen(e.currentTarget.open)}>
                <summary><span><TuneIcon />{pick(lang, "슬라이더로 설정", "Configure with sliders")}</span><ChevronDownIcon /></summary>
                <div className="px-4 pb-4 pt-1">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm sm:text-base font-bold">{pick(lang, "반복 횟수 (epoch)", "Repetitions (epochs)")}</span>
                    <span className="text-xl font-bold text-label-normal">{epochs}</span>
                  </div>
                  <input
                    type="range" min={EPOCHS_MIN} max={EPOCHS_MAX} value={epochs}
                    disabled={running}
                    aria-label={pick(lang, `반복 횟수 epoch (${EPOCHS_MIN}~${EPOCHS_MAX}회)`, `Epochs (${EPOCHS_MIN}-${EPOCHS_MAX})`)}
                    onChange={(e) => setEpochs(+e.target.value)}
                    className="w-full accent-inverse-bg mb-4"
                  />
                  <button
                    onClick={() => train()}
                    disabled={!canTrain}
                    className="w-full inline-flex items-center justify-center gap-2 bg-primary-normal text-label-on-primary font-bold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:bg-brd disabled:text-label-neutral disabled:cursor-not-allowed"
                  >
                    {phase === "train" ? (
                      pick(lang, `학습 중… epoch ${curve.length}/${epochs}`, `Training… epoch ${curve.length}/${epochs}`)
                    ) : phase === "done" ? (
                      pick(lang, "다시 학습", "Train again")
                    ) : (
                      <>
                        <Rocket className="w-4 h-4 shrink-0" /> {pick(lang, "학습 시작", "Start training")}
                      </>
                    )}
                  </button>
                  {trainingBlockedReason}
                </div>
              </details>
              <details className="lab-accordion">
                <summary>{pick(lang, "학습 코드 보기 · train.js", "View training code · train.js")}<ChevronDownIcon /></summary>
                <div className="p-3 space-y-3">
          <p className="text-sm text-label-alternative mb-4">
            {pick(
              lang,
              <>
                검증 사진은 가중치 갱신에 쓰지 않고 epoch마다 <b>검증(val) 점수</b>만 매겨요.
                반복을 늘려도 점수가 계속 오르지는 않으며, 과적합으로 새 사진에서의 성능이 나빠질 수도 있어요.
              </>,
              <>
                Validation photos are scored each epoch but never used to update weights.
                More epochs need not improve the score; overfitting can hurt performance on new photos.
              </>
            )}
          </p>
              <p className="text-sm text-label-alternative">
                {pick(
                  lang,
                  "손실은 정답 클래스에 낮은 점수를 줄수록 커지는 교차엔트로피예요. 정확도는 가장 높은 점수의 클래스가 정답인 비율이에요. 손실이 줄어도 정확도가 매번 오르지는 않아요. 훈련은 가중치를 갱신하며 드롭아웃을 적용하고, 검증은 epoch가 끝난 모델로 드롭아웃 없이 계산하므로 두 곡선의 조건도 달라요.",
                  "Cross-entropy loss penalizes low scores for the true class; accuracy counts correct top-class predictions. Lower loss need not increase accuracy at every epoch. Training metrics use changing weights with dropout; validation uses the end-of-epoch model without dropout, so their conditions differ."
                )}
              </p>
                  <CodeView filename="train.js" parts={[
                    "// TensorFlow.js · lib/trainer.ts\n",
                    "const head = createHead(numClasses, learningRate);\n",
                    "await head.fit(xs, ys, {\n  epochs, batchSize: 16, shuffle: true,\n",
                    "  validationData: [valXs, valYs],\n  callbacks: { onEpochEnd }\n});",
                  ]} />
        {/* 실험 ④ 「loss를 더 낮춰 보기」 — 순수 추가. 실험①(⑥ 데이터 품질)·②(⑦ 판단보류)·
            ③(⑦의 히트맵 카드)과 같은 카드 문법. 슬라이더·프리셋 같은 새 입력 위젯은 만들지
            않는다 — 학생은 위 F3 코드 셀(또는 그 슬라이더 폴백)에 직접 값을 타이핑하고,
            그 결과를 train()이 자동으로 여기 한 행씩 쌓는다(학생이 따로 적지 않는다). */}
        {!isRipeness && !short && lossRuns.length > 0 && (
          <div className="space-y-4">
            <h3 className="font-bold">{pick(lang, "실험 ④ · loss를 더 낮춰 보기", "Experiment 4: Push the loss lower")}</h3>
            <p className="text-sm text-label-neutral mb-4 flex items-start gap-1.5">
              <Target className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {pick(
                  lang,
                  <>
                    위 코드 셀에서 <b>epochs</b>({EPOCHS_MIN}~{EPOCHS_MAX})나{" "}
                    <b>learningRate</b>({LR_MIN}~{LR_MAX})를 바꿔 <b>세 번 이상</b> 학습해 보세요.
                  </>,
                  <>
                    Change <b>epochs</b> ({EPOCHS_MIN}-{EPOCHS_MAX}) or{" "}
                    <b>learningRate</b> ({LR_MIN}-{LR_MAX}) in the code cell above and train at
                    least <b>three times</b>.
                  </>
                )}
              </span>
            </p>

            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full text-sm min-w-[560px]">
                <caption className="sr-only">
                  {pick(
                    lang,
                    "학습 시도 기록: 회차별 epochs, learningRate, 훈련 loss, 검증 정확도, 홀드아웃 정확도(⑤ 뒤 채움)",
                    "Training attempt log: epochs, learning rate, train loss, validation accuracy, and holdout accuracy per run"
                  )}
                </caption>
                <thead>
                  <tr className="text-label-alternative bg-fill-normal">
                    <th scope="col" className="text-left font-semibold px-3 py-2">
                      {pick(lang, "회차", "Run")}
                    </th>
                    <th scope="col" className="text-left font-semibold px-3 py-2">epochs</th>
                    <th scope="col" className="text-left font-semibold px-3 py-2">learningRate</th>
                    <th scope="col" className="text-left font-semibold px-3 py-2">
                      {pick(lang, "훈련 loss", "Train loss")}
                    </th>
                    <th scope="col" className="text-left font-semibold px-3 py-2">
                      {pick(lang, "검증 정확도", "Val accuracy")}
                    </th>
                    <th scope="col" className="text-left font-semibold px-3 py-2">
                      {pick(lang, "홀드아웃 정확도(⑤ 뒤 채움)", "Holdout accuracy (filled after step 5)")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lossRuns.map((r, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-3 py-2 font-mono text-label-alternative">{i + 1}</td>
                      <td className="px-3 py-2 font-mono font-bold text-label-neutral">{r.epochs}</td>
                      <td className="px-3 py-2 font-mono font-bold text-label-neutral">{r.learningRate}</td>
                      <td className="px-3 py-2 font-mono font-bold text-label-neutral whitespace-nowrap">
                        {r.trainLoss.toFixed(3)}
                        {i === minLossIdx && (
                          <span className="ml-1.5 inline-block text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-primary-readable text-white align-middle">
                            {pick(lang, "최저", "lowest")}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-label-neutral whitespace-nowrap">
                        {r.valAcc}%
                        {i === maxValAccIdx && (
                          <span className="ml-1.5 inline-block text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-dark-accent-light text-label-normal align-middle">
                            {pick(lang, "최고", "highest")}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-label-neutral">
                        {r.holdoutAcc != null ? `${r.holdoutAcc}%` : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 새 행이 쌓일 때마다 스크린리더에 알린다 — 표 자체는 시각적으로 갱신되지만
                포커스가 다른 곳(코드 셀)에 있을 수 있어 role="status" 로 별도 공지한다 */}
            <p role="status" className="sr-only">
              {lossRunAdded && (() => {
                const last = lossRuns[lossRuns.length - 1];
                return pick(
                  lang,
                  `${lossRuns.length}번째 시도가 기록에 추가됐어요. epochs ${last.epochs}, learningRate ${last.learningRate}, 훈련 loss ${last.trainLoss}, 검증 정확도 ${last.valAcc}%.`,
                  `Attempt ${lossRuns.length} added to the log: epochs ${last.epochs}, learning rate ${last.learningRate}, train loss ${last.trainLoss}, validation accuracy ${last.valAcc}%.`
                );
              })()}
            </p>

            {/* 반전 발견 문구는 조건부 — 두 배지가 서로 다른 행에 붙을 때만(사실일 때만) 띄운다 */}
            {lossReversalFound ? (
              <p className="text-sm font-bold text-label-normal mt-4 flex items-start gap-1.5">
                <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {pick(
                    lang,
                    "훈련 loss가 가장 낮은 판이 검증 정확도도 가장 높지는 않았어요. 훈련 loss만으로는 실력을 알 수 없어요. 차이가 한두 장이면 시험 사진이 적어 생긴 흔들림일 수 있어요.",
                    "The run with the lowest training loss didn't have the highest validation accuracy. Training loss alone can't tell you how good the model is. If the gap is only a photo or two, it may just be noise from having few test photos."
                  )}
                </span>
              </p>
            ) : (
              <p className="text-sm text-label-neutral mt-4 flex items-start gap-1.5">
                <Eye className="w-4 h-4 shrink-0 mt-0.5 text-label-alternative" />
                <span>
                  {lossRuns.length < 2
                    ? pick(
                        lang,
                        "값을 바꿔 한 번 더 학습해 보세요.",
                        "Train again with a different value."
                      )
                    : pick(
                        lang,
                        "지금까지는 훈련 loss가 가장 낮은 판이 검증 정확도도 가장 높아요.",
                        "So far, the lowest-loss run also has the best validation accuracy."
                      )}
                </span>
              </p>
            )}

            <button
              onClick={() => {
                if (confirm(pick(lang, "학습 시도 기록을 지울까요? 되돌릴 수 없어요.", "Clear the training attempt log? This can't be undone.")))
                  clearTransferLossRuns(room);
              }}
              className="mt-3 text-xs font-bold text-label-alternative border border-line rounded-xl px-4 py-2 hover:border-line"
            >
              {pick(lang, "기록 지우기", "Clear log")}
            </button>
          </div>
        )}
                </div>
              </details>
            </div>
          </div>

          {/* 심화 미션 — ⑤ 채점까지 마친 뒤에만 띄운다(대본 19장 순서). 그때 learningRate 를 올리면 임시 학습이라
              채점·저장한 내 모델이 그대로다. ⑤ 전에 띄우면 0.1 로 망가진 판이 진짜 모델이 되고, 비교할 정상 판도 없다. */}
          {evaluated && !isRipeness && (
          <p className="text-sm text-label-neutral mt-4 flex items-start gap-1.5">
            <Target className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {pick(
                lang,
                <>
                  미션: <b>learningRate</b>를 <b>0.1</b>로 올려 다시 학습해 보세요.
                  학습률이 너무 크면 손실이 줄지 않거나 학습이 불안정해질 수 있어요.
                  결과는 데이터와 무작위 초기값 등에 따라 달라져요. 두 클래스 수가 같은 검증셋에서
                  모두 한 클래스로 예측하면 정확도는 50%지만, 반드시 그렇게 되지는 않아요.
                  곡선만으로 기울기가 사라졌다고 단정할 수는 없어요.
                </>,
                <>
                  Mission: raise <b>learningRate</b> to <b>0.1</b> and train again.
                  An excessive learning rate can stall or destabilize training. Results depend on data
                  and random initialization. Predicting one class for every photo scores 50% on a balanced
                  two-class validation set, but this outcome is not guaranteed. A flat curve alone does
                  not establish that gradients vanished.
                </>
              )}
            </span>
          </p>
          )}
        </div>

          {/* Every metric, final value and log row comes from the same real fit() curve.
              다시 학습할 때 curve 가 비어도 칸을 그대로 둔다(첫 epoch 전 빈 축), 사라졌다 나타나며 스크롤이 튀지 않게 */}
          {(curve.length > 0 || phase === "train") && <>
            <div className="transfer-card">
              <div className="transfer-card-heading">
                <div className="transfer-result-status"><h3>{pick(lang, "학습 결과", "Training results")}</h3><span>{pick(lang, phase === "done" ? "학습 완료" : "학습 중", phase === "done" ? "Training complete" : "Training")} · {curve.length} / {curveTotal} epoch</span></div>
                <p className="transfer-result-note"><CircleInfoIcon />{pick(lang, "훈련 정확도가 높아도 새로운 사진에서의 성능은 다를 수 있어요. 검증 결과를 함께 확인하세요", "High training accuracy can differ on new photos. Check validation results too.")}</p>
              </div>
              {trialRun && phase === "done" && <p role="status" className="text-sm font-bold text-label-neutral bg-sub-normal rounded-xl px-4 py-3 mb-4">{pick(lang, "실험 학습이라 ⑤에서 채점한 내 모델은 그대로예요.", "This was a trial run: the model you graded in step 5 is unchanged.")}</p>}
              <div className="transfer-metrics">
                <div className="transfer-validation"><div><p>{pick(lang, "검증 정확도", "Validation accuracy")}</p><small>{pick(lang, "학습에 쓰지 않은 검증 사진 기준", "Based on held-out validation photos")}</small></div><strong>{lastValAcc != null ? `${lastValAcc}%` : "—"}</strong></div>
                <span className="transfer-metrics-divider" aria-hidden="true" />
                <div className="transfer-training-metrics">
                <div className="transfer-metric">{pick(lang, "훈련 정확도", "Train accuracy")}<strong>{curve.length ? `${lastAcc}%` : "—"}</strong></div>
                <div className="transfer-metric">{pick(lang, "훈련 손실 (loss)", "Train loss")}<strong>{curve.length ? lastLoss : "—"}</strong></div>
                </div>
              </div>
            </div>
            <div className="transfer-card">
              <div className="transfer-card-heading"><h3>{pick(lang, "학습 곡선", "Training curves")}</h3><div className="transfer-legend"><span><i />{pick(lang, "훈련 · 실선", "Train · solid")}</span><span><i />{pick(lang, "검증 · 점선", "Validation · dashed")}</span></div></div>
              <div className="transfer-charts">
                <div>
                  <div className="transfer-chart-heading"><span>{pick(lang, "손실 · Loss", "Loss")}</span><small>{pick(lang, "낮을수록 좋음", "Lower is better")}</small><span>{pick(lang, "최종", "Latest")} {pick(lang, "훈련", "Train")} {curve.length ? lastLoss : "—"} · {pick(lang, "검증", "Val")} {curve.at(-1)?.valLoss?.toFixed(3) ?? "—"}</span></div>
                  <LossChart curve={curve} lang={lang} />
                </div>
                <div>
                  <div className="transfer-chart-heading"><span>{pick(lang, "정확도 · Accuracy", "Accuracy")}</span><small>{pick(lang, "높을수록 좋음", "Higher is better")}</small><span>{pick(lang, "최종", "Latest")} {pick(lang, "훈련", "Train")} {curve.length ? `${lastAcc}%` : "—"} · {pick(lang, "검증", "Val")} {lastValAcc != null ? `${lastValAcc}%` : "—"}</span></div>
                  <AccChart curve={curve} lang={lang} />
                </div>
              </div>
            </div>
            <EpochLogPanel curve={curve} total={curveTotal} lang={lang} />
          </>}
        </div>
      ),
    },

    // ── ⑤ 홀드아웃 평가 ──
    {
      key: "eval",
      label: pick(lang, "시험 평가", "Test evaluation"),
      title: pick(lang, "시험 평가", "Test evaluation"),
      sub: pick(lang, "학습에서 뺀 사진으로 분류 성능을 확인해요", "Check classification performance on held-out photos"),
      ready: evaluated,
      // 새로고침 뒤 저장 모델 안내가 뜰 때는 누를 채점 버튼이 없다 — 할 일은 그 안내가 말한다
      readyHint:
        phase === "idle" && savedModelCard
          ? undefined
          : pick(lang, "홀드아웃 테스트를 마치면 다음으로 갈 수 있어요.", "Finish the holdout test to move on."),
      content:
        phase !== "done" ? (
          (phase === "idle" && savedModelCard) || <div className="bg-surface rounded-xl p-5 shadow-none">
            <p className="text-sm sm:text-base text-label-alternative">
              {pick(
                lang,
                "학습 단계를 마치면 시험을 볼 수 있어요.",
                "Finish the training step to start the test."
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <p className="text-sm sm:text-base text-label-neutral mb-3">
                {pick(
                  lang,
                  <>
                    숨겨둔 시험 문제 <b>{holdout.length}장</b>을 AI가 한 장씩 판정해요.
                    <br />이 점수를 보고 반복 횟수나 학습률을 바꾸면 이 사진들은 모델 선택을 위한 검증용이에요.
                    최종 실력은 학습과 설정 조정에 쓰지 않은 새 사진으로 확인해요.
                  </>,
                  <>
                    The AI judges the <b>{holdout.length}</b> hidden test questions one by one.
                    <br />If you tune epochs or learning rate using this score, these photos become validation data for model selection.
                    Evaluate final performance on new photos used neither for training nor tuning.
                  </>
                )}
              </p>
              {/* 미션(심화)의 learningRate=0.1 학습률 과대 실험을 겪은 채로 곧장 채점을 누르면 그 결과가
                  그대로 저장된다 — 막지는 않고(정말 어려운 데이터일 수도 있으므로) 되돌아가
                  다시 학습할 수 있다는 것만 알려준다. */}
              {!evaluating && !evaluated && (lastValAccNearChance || lastValAccUnstable) && (
                <div
                  role="status"
                  className="rounded-xl bg-[#fffbeb] border border-[#fde68a] px-4 py-3 mb-4 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
                  <p className="text-sm font-bold text-[#B45309]">
                    {lastValAccUnstable
                      ? pick(
                          lang,
                          <>
                            방금 학습의 검증 점수가 epoch마다 크게 오르내렸어요(최고 {valTop}%에서 {Math.round(valSwing * 10) / 10}%p까지 떨어짐).
                            큰 learningRate가 원인일 수 있지만 이 곡선만으로 확정할 수는 없어요. 지금 채점하면 이 모델이 그대로 저장돼요.{" "}
                            <b>학습</b> 단계에서 learningRate를 0.001로 바꿔 다시 학습해 보세요.
                          </>,
                          <>
                            This run&apos;s validation score swung up and down between epochs (it fell{" "}
                            {Math.round(valSwing * 10) / 10} points from a high of {valTop}%). A large learningRate may contribute, but the curve alone cannot establish the cause. Grading now saves this model as is. Go back to <b>Training</b> and retrain with
                            learningRate 0.001.
                          </>
                        )
                      : (
                        <>
                          {pick(lang,
                            `방금 학습의 검증 점수는 ${lastValAcc}%예요. 낮은 점수만으로 무작위로 답했다거나 한 클래스로만 답했다고 단정할 수는 없어요.`,
                            `This run's validation score is ${lastValAcc}%. A low score alone does not establish random guessing or single-class predictions.`)}{" "}
                          {lastValAccLrElevated
                            ? pick(
                                lang,
                                <>
                                  learningRate가 너무 컸을 수 있어요. 지금 채점하면 이 점수가 그대로 저장돼요.{" "}
                                  <b>학습</b> 단계에서 learningRate를 0.001로 바꿔 다시 학습해 보세요.
                                </>,
                                <>
                                  learningRate may be too high. Grading now saves this score as is. Go back to <b>Training</b>{" "}
                                  and retrain with learningRate 0.001.
                                </>
                              )
                            : setupDiffers
                            ? pick(
                                lang,
                                <>
                                  학습 설정이 기본값(epochs {ref.epochs}, learningRate {ref.learningRate})과 달라요. 지금 채점하면 이
                                  점수가 그대로 저장돼요. <b>학습</b> 단계에서 기본값으로 다시 학습해 보세요.
                                </>,
                                <>
                                  The training settings differ from the defaults (epochs {ref.epochs}, learningRate {ref.learningRate}).
                                  Grading now saves this score as is. Go back to <b>Training</b> and retrain with the defaults.
                                </>
                              )
                            : pick(
                                lang,
                                <>
                                  시험 문제가 적거나 유난히 어려우면 이렇게 나오기도 해요. 지금 채점하면 이 점수가 그대로 저장돼요.{" "}
                                  <b>시험 문제 고르기</b> 단계에서 사진을 바꾸거나 견본을 더 모아 다시 학습해 볼 수 있어요.
                                </>,
                                <>
                                  Few or unusually hard test questions can do this. Grading now saves this score as is. Try different
                                  photos in the <b>Pick test questions</b> step, or gather more samples and retrain.
                                </>
                              )}
                        </>
                      )}
                  </p>
                </div>
              )}
              <button
                onClick={() => evaluate()}
                disabled={evaluating || holdout.length === 0}
                className="w-full max-w-xl inline-flex items-center justify-center gap-2 bg-primary-normal text-label-on-primary font-bold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-not-allowed mb-4"
              >
                <FlaskConical className="w-4 h-4 shrink-0" />
                {evaluating
                  ? pick(lang, `채점 중… ${evalResults.length}/${holdout.length}`, `Grading… ${evalResults.length}/${holdout.length}`)
                  : evaluated
                  ? pick(lang, "다시 채점하기", "Grade again")
                  : pick(lang, "홀드아웃 테스트 시작", "Start holdout test")}
              </button>

              {/* 채점 중(또는 채점 뒤) 실시간 근거 — 큰 분수 + 누적 정확도 곡선.
                  finalAcc(최종 숫자)와 반드시 같은 계산에서 나오도록 evalResults만 쓴다. */}
              {evalResults.length > 0 && (
                <div className="mb-4">
                  <p className="text-2xl sm:text-3xl font-bold text-label-normal leading-none">
                    {pick(
                      lang,
                      `맞음 ${gradedCorrect}장 ÷ 시험 ${gradedCount}장 = ${gradedPct}%`,
                      `Correct ${gradedCorrect} ÷ Test ${gradedCount} = ${gradedPct}%`
                    )}
                  </p>
                  <p className="mt-2 text-sm font-bold text-label-neutral">{pick(lang,
                    `판단보류 ${holdCount}장 · 보류 없이 정답 ${gradedAutomaticCorrect}/${gradedCount}장`,
                    `On hold ${holdCount} · Correct without hold ${gradedAutomaticCorrect}/${gradedCount}`)}</p>
                  {holdCount > 0 && (
                    <p className="mt-2 text-sm text-label-neutral leading-[1.4]">
                      {pick(
                        lang,
                        `판단보류 사진도 정확도에서는 AI가 가장 높게 본 칸으로 맞음·틀림을 가려요(판단보류 ${holdCount}장).`,
                        `Hold photos are still counted right or wrong by the AI's top class (${holdCount} on hold).`
                      )}
                    </p>
                  )}
                  <div className="mt-2 max-w-md">
                    <EvalAccChart curve={cumAccCurve} lang={lang} />
                  </div>
                </div>
              )}

              {evalResults.length > 0 && <EvalResultsGrid classes={CLASS_DEFS} results={evalResults} lang={lang} />}

              {tests.length > 0 && (
                <>
                  {/* 대표 숫자 — 학습 곡선의 검증(val) 마지막 값과 같은 문제·같은 점수 */}
                  {finalAcc != null && (
                    <div className="mb-4">
                      {/* 큰 숫자는 위 분수 하나만: 여기는 요약 줄 크기 */}
                      <p className="text-base font-bold text-label-normal">
                        {pick(lang, `홀드아웃 정확도 ${finalAcc}%`, `Holdout accuracy ${finalAcc}%`)}
                      </p>
                      {holdout.length > 0 && (
                        <p className="text-xs text-label-alternative mt-1.5">
                          {pick(
                            lang,
                            `시험이 ${holdout.length}장뿐이라 한 장 차이가 ${(100 / holdout.length).toFixed(1)}%p예요.`,
                            `With only ${holdout.length} test questions, one photo is worth ${(100 / holdout.length).toFixed(1)} points.`
                          )}
                        </p>
                      )}
                      <p className="text-sm text-label-alternative mt-1">{pick(lang,
                        "이 점수는 학습 중 확인한 검증 사진의 결과예요. 마지막 카메라 단계의 별도 최종 시험(잎 100장·딸기 120장)으로 새 사진에서의 성능을 확인하세요.",
                        "This score uses the validation photos seen during training. Use the separate final exam in the camera step (100 leaf or 120 strawberry photos) to evaluate new photos.")}</p>
                      {modelSaved === false && (
                        <p role="alert" className="text-sm font-bold text-[#B45309] mt-2">
                          {pick(
                            lang,
                            "이 PC는 브라우저 저장이 막혀 모델이 이 창 안에만 있어요. 창을 닫지 말고 카메라 판정까지 마쳐요.",
                            "This PC blocks browser storage, so the model lives in this window only. Keep it open through the camera check."
                          )}
                        </p>
                      )}
                      {/* 리더보드 upsert 가 실제로 성공했을 때만 보여준다 (연출 없음) */}
                      {scorePosted && (
                        <p className="text-sm text-label-normal font-bold mt-2 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />{" "}
                          {pick(
                            lang,
                            "우리 방 기록이 리더보드에 올라갔어요.",
                            "Your room's record made the leaderboard."
                          )}
                        </p>
                      )}
                    </div>
                  )}

                  {/* 익음 모드는 3단계를 「다 익음 대 나머지」 두 칸으로 접어 센다. 덜↔반쯤 오답이
                      표에서는 맞음 칸에 들어가 위 정확도와 어긋나 보이므로 그 사실을 먼저 말한다 */}
                  {isRipeness && (
                    <p className="text-xs text-label-alternative mb-2 max-w-md">
                      {pick(
                        lang,
                        "이 표는 「다 익음」과 「아직」(덜 익음·반쯤 익음) 두 칸으로만 세요. 덜 익음과 반쯤 익음을 헷갈린 사진은 여기선 맞음, 위 정확도에선 틀림이에요.",
                        "This table counts only two groups: Ripe and Not yet (unripe or half-ripe). Mixing up unripe and half-ripe counts as correct here but wrong in the accuracy above."
                      )}
                    </p>
                  )}
                  {/* 혼동행렬 — 행=실제, 열=AI 판정 (교안 핵심 개념) */}
                  <div className="overflow-hidden rounded-xl border border-line max-w-md">
                    <table className="w-full text-sm text-center">
                      <thead>
                        <tr className="text-label-alternative bg-fill-normal">
                          <th className="px-3 py-2 font-semibold text-left">{pick(lang, "실제 \\ 판정", "Actual \\ Predicted")}</th>
                          <th className="px-3 py-2 font-semibold">{pick(lang, taskDef.negative, isRipeness ? "Not yet" : "Healthy")}</th>
                          <th className="px-3 py-2 font-semibold">{pick(lang, taskDef.positive, isRipeness ? "Ripe" : "Disease")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t border-line">
                          <td className="px-3 py-2 font-semibold text-label-neutral text-left bg-fill-normal">{pick(lang, taskDef.negative, isRipeness ? "Not yet" : "Healthy")}</td>
                          <td className="px-3 py-2 font-mono font-bold text-label-normal">{TN}</td>
                          <td className="px-3 py-2 font-mono font-bold text-red">{FP}</td>
                        </tr>
                        <tr className="border-t border-line">
                          <td className="px-3 py-2 font-semibold text-label-neutral text-left bg-fill-normal">{pick(lang, taskDef.positive, isRipeness ? "Ripe" : "Disease")}</td>
                          <td className="px-3 py-2 font-mono font-bold text-label-neutral">{FN}</td>
                          <td className="px-3 py-2 font-mono font-bold text-label-normal">{TP}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-3 text-sm">
                    <span>
                      {pick(lang, "정밀도", "Precision")} <b className="text-label-normal">{precision == null ? "-" : `${precision}%`}</b>
                    </span>
                    <span>
                      {pick(lang, "오탐(FP)", "False positives (FP)")} <b className="text-red">{FP}</b>
                    </span>
                    {holdCount > 0 && (
                      <span>
                        {holdLabelText(lang)}{" "}
                        <b className="text-[#B45309]">{pick(lang, `${holdCount}장`, String(holdCount))}</b>
                        {rangeCount > 0 && pick(lang, ` (구간 판정 ${rangeCount}장 포함)`, ` (incl. ${rangeCount} range)`)}
                      </span>
                    )}
                  </div>
                  {/* 해설은 이번 성적표에서 실제로 많이 난 실수를 짚는다 — 오탐이 0인데
                      오탐 이야기만 하면 학생이 자기 표와 글을 연결하지 못한다. */}
                  <p className="text-sm text-label-alternative mt-2.5 leading-[1.4]">
                    {isRipeness ? pick(lang, "오탐은 덜 익은 딸기를 따게 하고, 놓침은 수확 때를 놓치게 해요.", "False positives pick unripe strawberries; false negatives miss the harvest time.") : FN > FP ? (
                      pick(
                        lang,
                        <>
                          <b>놓침(병든 잎을 건강하다고 지나침)</b>이 많으면 병이 번진 뒤에야
                          발견하게 돼요.
                        </>,
                        <>
                          Lots of <b>misses (calling a diseased leaf healthy)</b> means disease
                          gets caught only after it has already spread.
                        </>
                      )
                    ) : FP > FN ? (
                      pick(
                        lang,
                        <>
                          <b>오탐(건강한 잎을 병이라고 오해)</b>이 많으면 농부가 멀쩡한 작물에
                          약을 치게 돼요.
                        </>,
                        <>
                          Lots of <b>false alarms (calling a healthy leaf diseased)</b> means the
                          farmer sprays perfectly fine crops.
                        </>
                      )
                    ) : (
                      pick(
                        lang,
                        <>
                          <b>오탐</b>은 멀쩡한 작물에 약을 치게 하고, <b>놓침</b>은 병을 늦게
                          발견하게 해요.
                        </>,
                        <>
                          A <b>false alarm</b> means spraying healthy crops, and a <b>miss</b>{" "}
                          means catching disease late.
                        </>
                      )
                    )}{" "}
                    {pick(
                      lang,
                      <>
                        신뢰도 <b>{HOLD_THRESHOLD}% 미만</b>이면 {holdLabelText(lang)}예요.
                      </>,
                      <>
                        Below <b>{HOLD_THRESHOLD}% confidence</b> the model says{" "}
                        {holdLabelText(lang)}.
                      </>
                    )}
                  </p>
                </>
              )}
            </div>

            {/* F4(심화 · 전원 공통) — 내 혼동행렬 실측값으로 정밀도·재현율·F1을 코드로 직접 계산.
                세 셀을 차례로 통과해야 "정밀도만으로는 놓친 병이 안 보인다"가 손에 잡힌다. */}
            {evaluated && !short && (
              <div className="rounded-xl bg-sub-normal p-5 sm:p-6">
                <h3 className="text-base font-bold mb-1 flex items-center gap-1.5">
                  <Lightbulb className="w-4 h-4 text-label-normal shrink-0" />
                  {pick(
                    lang,
                    "한 걸음 더: 성적 지표 코드 셀 3개",
                    "One step further: three score-metric code cells"
                  )}
                </h3>
                <p className="text-sm text-label-neutral mb-3">
                  {pick(
                    lang,
                    <>
                      위 혼동행렬의 tp·fp·fn으로 <b>정밀도 → 재현율 → F1</b>을 차례로 계산해요.{" "}
                      {isRipeness ? "정밀도는 ‘다 익었다고 한 것 중 맞은 비율’, 재현율은 ‘다 익은 딸기 중 찾아낸 비율’이에요." : <>정밀도는 &lsquo;병이라고 한 것 중 맞은 비율&rsquo;, 재현율은
                      &lsquo;진짜 병 중 찾아낸 비율&rsquo;이에요.</>}
                    </>,
                    <>
                      Use tp, fp, fn from the confusion matrix above to compute{" "}
                      <b>precision → recall → F1</b>{" "}in order. Precision is &lsquo;of what I called{" "}
                      {isRipeness ? "ripe fruit" : "disease"}, how much was right&rsquo;; recall is &lsquo;of the real {isRipeness ? "ripe fruit" : "disease"}, how
                      much I found&rsquo;.
                    </>
                  )}
                </p>
                <CodeCell
                  id="transfer-precision-cell"
                  filename="precision.js"
                  prefixLines={[
                    pick(lang, `// 내 결과: tp = ${TP}, fp = ${FP}`, `// my result: tp = ${TP}, fp = ${FP}`),
                    pick(
                      lang,
                      "// 목표 수식(수학): precision = tp / (tp + fp)",
                      "// target formula (math): precision = tp / (tp + fp)"
                    ),
                    METRIC_JS_HINT[lang],
                  ]}
                  value={precisionCode}
                  onChange={setPrecisionCode}
                  onRun={runPrecisionCell}
                  error={precisionError}
                  runLabel={pick(lang, "실행", "Run")}
                />
                {precisionChecked && !precisionError && (
                  <p className="text-sm font-bold text-label-normal mt-3 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {TP + FP > 0
                      ? pick(
                          lang,
                          `precision = ${Math.round((TP / (TP + FP)) * 100)}%: 위 화면의 정밀도와 일치해요.`,
                          `precision = ${Math.round((TP / (TP + FP)) * 100)}%. Matches the precision shown above.`
                        )
                      : pick(
                          lang,
                          (isRipeness ? "이번 시험에서는 '익음'이라고 판정한 사진이 없어서 0으로 나누게 돼요." : "이번 시험에서는 '병'이라고 판정한 사진이 없어서 0으로 나누게 돼요."),
                          (isRipeness ? "No photo was judged 'ripe' this time, so this divides by zero." : "No photo was judged 'disease' this time, so this divides by zero.")
                        )}
                  </p>
                )}

                {/* 재현율 — 정밀도를 통과해야 연다. 순서가 곧 설명 순서다. */}
                {precisionChecked && !precisionError && (
                  <div className="mt-5">
                    <CodeCell
                      id="transfer-recall-cell"
                      filename="recall.js"
                      prefixLines={[
                        pick(
                          lang,
                          (isRipeness ? `// 내 결과: tp = ${TP}, fn = ${FN}   (fn = 다 익은 딸기인데 아직이라고 놓친 장수)` : `// 내 결과: tp = ${TP}, fn = ${FN}   (fn = 진짜 병인데 건강하다고 놓친 장수)`),
                          (isRipeness ? `// my result: tp = ${TP}, fn = ${FN}   (fn = ripe but called not yet)` : `// my result: tp = ${TP}, fn = ${FN}   (fn = truly diseased but called healthy)`)
                        ),
                        pick(
                          lang,
                          "// 목표 수식(수학): recall = tp / (tp + fn)",
                          "// target formula (math): recall = tp / (tp + fn)"
                        ),
                        METRIC_JS_HINT[lang],
                      ]}
                      value={recallCode}
                      onChange={setRecallCode}
                      onRun={runRecallCell}
                      error={recallError}
                      runLabel={pick(lang, "실행", "Run")}
                    />
                    {recallChecked && !recallError && (
                      <p className="text-sm font-bold text-label-normal mt-3 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        {TP + FN > 0
                          ? pick(
                              lang,
                              (isRipeness ? `recall = ${Math.round((TP / (TP + FN)) * 100)}%: 다 익은 딸기 ${TP + FN}장 중 ${TP}장을 찾아냈어요.` : `recall = ${Math.round((TP / (TP + FN)) * 100)}%: 진짜 병 ${TP + FN}장 중 ${TP}장을 찾아냈어요.`),
                              (isRipeness ? `recall = ${Math.round((TP / (TP + FN)) * 100)}%. You found ${TP} of the ${TP + FN} ripe photos.` : `recall = ${Math.round((TP / (TP + FN)) * 100)}%. You found ${TP} of the ${TP + FN} truly diseased photos.`)
                            )
                          : pick(
                              lang,
                              (isRipeness ? "이번 시험에는 진짜 '익음' 사진이 없어서 0으로 나누게 돼요." : "이번 시험에는 진짜 '병' 사진이 없어서 0으로 나누게 돼요."),
                              (isRipeness ? "There were no ripe photos this time, so this divides by zero." : "There were no truly diseased photos this time, so this divides by zero.")
                            )}
                      </p>
                    )}
                  </div>
                )}

                {/* F1 — 두 지표를 다 구한 다음에야 뜻이 생긴다 */}
                {recallChecked && !recallError && (
                  <div className="mt-5">
                    <CodeCell
                      id="transfer-f1-cell"
                      filename="f1.js"
                      prefixLines={[
                        pick(
                          lang,
                          "// precision·recall 은 위에서 구한 값이에요",
                          "// precision and recall are the values you computed above"
                        ),
                        pick(
                          lang,
                          "// 목표 수식(수학): f1 = 2 * precision * recall / (precision + recall)",
                          "// target formula (math): f1 = 2 * precision * recall / (precision + recall)"
                        ),
                        pick(lang,
                          "// 0으로 나누는 경우는 장수식 2*tp / (2*tp+fp+fn)으로 확인해요. 분모가 양수이고 tp=0이면 F1=0, 분모도 0이면 정의되지 않아요.",
                          "// For zero divisions use counts: 2*tp / (2*tp+fp+fn). TP=0 with a positive denominator gives F1=0; a zero denominator is undefined."),
                        METRIC_JS_HINT[lang],
                      ]}
                      value={f1Code}
                      onChange={setF1Code}
                      onRun={runF1Cell}
                      error={f1Error}
                      runLabel={pick(lang, "실행", "Run")}
                    />
                    {f1Checked && !f1Error && (
                      <p className="text-sm font-bold text-label-normal mt-3 flex items-start gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          {f1 != null
                            ? pick(
                                lang,
                                `f1 = ${Math.round(f1 * 100)}%: F1은 정밀도와 재현율의 조화평균이에요. 한쪽이 낮으면 높은 F1을 얻기 어려워요. 0으로 나누는 경우는 장수식으로 계산해요.`,
                                `f1 = ${Math.round(f1 * 100)}%: F1 is the harmonic mean of precision and recall. A low value of either limits F1. Zero divisions are handled using the count formula.`
                              )
                            : pick(
                                lang,
                                "실제 양성과 예측 양성이 모두 없어 F1의 분모가 0이에요. 여기서는 정의되지 않음으로 표시해요.",
                                "There are no actual or predicted positives, so the F1 denominator is zero. We display it as undefined."
                              )}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 실험 기록 (전원 심화) — epoch를 바꿔 같은 문제로 정확도를 비교 */}
            {!isRipeness && state.transfer_runs.length > 0 && (
              <div className="bg-surface rounded-xl p-5 shadow-none">
                <h3 className="text-base font-bold mb-2">
                  {pick(lang, "실험 기록: epoch별 정확도 비교", "Experiment log: accuracy by epoch")}
                </h3>
                <div className="overflow-hidden rounded-xl border border-line max-w-md">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-label-alternative bg-fill-normal">
                        <th className="text-left font-semibold px-3 py-2">#</th>
                        <th className="text-left font-semibold px-3 py-2">{pick(lang, "epoch(반복)", "epoch (repeats)")}</th>
                        <th className="text-left font-semibold px-3 py-2">{pick(lang, "홀드아웃 정확도", "Holdout accuracy")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {state.transfer_runs.map((r, i) => {
                        const isLast = i === state.transfer_runs.length - 1;
                        return (
                          <tr
                            key={i}
                            className={`border-t border-line ${isLast ? "bg-sub-normal" : ""}`}
                          >
                            <td className="px-3 py-2 font-mono text-label-alternative">{i + 1}</td>
                            <td className="px-3 py-2 font-mono font-bold text-label-neutral">{r.epoch}</td>
                            <td
                              className={`px-3 py-2 font-mono font-bold ${
                                isLast ? "text-label-normal" : "text-label-neutral"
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
                <button
                  onClick={() => {
                    // 「선생님 확인」 화면의 「AI 실험 N회」가 이 기록에서 나온다 —
                    //   확인 없이 한 번에 지우면 그 근거가 사라진다(되돌릴 수 없다)
                    if (confirm(pick(lang, "학습 기록을 지울까요? 되돌릴 수 없어요.", "Clear the training log? This can't be undone.")))
                      clearTransferRuns(room);
                  }}
                  className="mt-3 text-xs font-bold text-label-alternative border border-line rounded-xl px-4 py-2 hover:border-line"
                >
                  {pick(lang, "기록 지우기", "Clear log")}
                </button>
              </div>
            )}
          </div>
        ),
    },

    // ── ⑥ 데이터 품질 실험 (양·라벨 오염 비교 — 임시 헤드로만 학습) ──
    {
      key: "quality",
      label: pick(lang, "데이터 실험", "Data experiments"),
      title: pick(lang, "실험 ① · 데이터 품질", "Experiment 1: Data quality"),
      sub: pick(lang, "데이터의 양과 라벨이 모델 실력을 어떻게 바꾸는지 직접 실험해요", "Experiment with how data volume and labels change the model's skill"),
      ready: qualityDone,
      readyHint: pick(lang, "실험 ①-A를 한 번 돌리면 다음으로 갈 수 있어요.", "Run experiment 1-A once to move on."),
      content: (
        <div className="space-y-5">
          <ConceptCard
            emoji={<FlaskConical className="w-5 h-5 text-label-normal" />}
            title={pick(lang, "모델 실력은 데이터가 정해요", "Data decides the model's skill")}
          >
            {pick(
              lang,
              <>
                같은 시험 문제(홀드아웃)를 두고 <b>학습 데이터만 바꿔</b> 다시 학습해 봐요.
              </>,
              <>
                Keeping the same test questions (holdout), let&apos;s retrain with{" "}
                <b>only the training data changed</b>.
              </>
            )}
          </ConceptCard>

          {!evaluated ? (
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <p className="text-sm sm:text-base text-label-alternative">
                {pick(
                  lang,
                  "학습과 홀드아웃 평가를 마치면 비교 실험을 할 수 있어요. 새로 고침을 했다면 ① 견본 데이터부터 다시 진행해요.",
                  "Finish training and holdout evaluation to run comparison experiments. If you refreshed, start again from step ① Sample data."
                )}
              </p>
            </div>
          ) : (
            // 넓은 화면에서는 ①-A·①-B 두 카드를 나란히 둔다(오른쪽이 비지 않게)
            <div className="grid gap-5 lg:grid-cols-2">
              {/* 실험 ①-A: 데이터 양 */}
              <div className="bg-surface rounded-xl p-5 shadow-none">
                <h3 className="text-base font-bold mb-1.5">
                  {pick(lang, "실험 ①-A · 데이터가 적으면 어떻게 될까?", "Experiment 1-A: what if there's less data?")}
                </h3>
                <p className="text-sm text-label-neutral mb-3">
                  {pick(
                    lang,
                    <>
                      지금 모델은 <b>{trainCount}장</b>으로 학습했어요. 클래스당{" "}
                      <b>{expAPlannedLabel}장</b>(총 {expAPlannedPerClass.reduce((a, b) => a + b, 0)}장)만
                      남기고 다시 학습하면 몇 점이 나올까요?
                    </>,
                    <>
                      The current model trained on <b>{trainCount}</b> photos. If we keep only{" "}
                      <b>{expAPlannedLabel}</b> per class (
                      {expAPlannedPerClass.reduce((a, b) => a + b, 0)} total) and retrain, what
                      score comes out?
                    </>
                  )}
                </p>
                <button
                  onClick={() => runQualityExp("A")}
                  disabled={running}
                  className="w-full max-w-xl inline-flex items-center justify-center gap-2 bg-primary-normal text-label-on-primary font-bold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <FlaskConical className="w-4 h-4 shrink-0" />
                  {expPhase === "A"
                    ? pick(lang, `비교 학습 중… epoch ${expProgress[0]}/${expProgress[1]}`, `Comparison training… epoch ${expProgress[0]}/${expProgress[1]}`)
                    : expA
                    ? pick(lang, "실험 ①-A 다시 돌리기", "Run experiment 1-A again")
                    : pick(lang, `실험 ①-A 시작: 클래스당 ${expAPlannedLabel}장으로 학습`, `Start experiment 1-A: train on ${expAPlannedLabel} per class`)}
                </button>
                {expPhase === "A" && <EpochBar done={expProgress[0]} total={expProgress[1]} lang={lang} />}
                {expPhase === "A" && finalAcc != null ? (
                  <CompareStat
                    baseLabel={pick(lang, `전체 데이터 ${trainCount}장`, `Full data (${trainCount})`)}
                    baseAcc={finalAcc}
                    baseCorrect={gradedCorrect}
                    expLabel={pick(lang, `클래스당 ${expAPlannedLabel}장`, `${expAPlannedLabel} per class`)}
                    lang={lang}
                  />
                ) : expA && finalAcc != null && (
                  <>
                    <CompareStat
                      baseLabel={pick(lang, `전체 데이터 ${trainCount}장`, `Full data (${trainCount})`)}
                      baseAcc={finalAcc}
                      baseCorrect={gradedCorrect}
                      expLabel={pick(lang, `클래스당 ${expAActualLabel}장`, `${expAActualLabel} per class`)}
                      expAcc={expA.acc}
                      expResults={expA.results}
                      lang={lang}
                    />
                    <div className="mt-4">
                      <p className="text-xs font-bold text-label-alternative mb-1.5">
                        {pick(lang, `이번 실험에서 학습에 쓴 사진 (${expA.trainThumbs.length}장)`, `Photos used to train in this experiment (${expA.trainThumbs.length})`)}
                      </p>
                      <div className="flex flex-wrap gap-1.5 mb-3">
                        {expA.trainThumbs.map((p, i) => (
                          <div
                            key={i}
                            className="w-12 h-12 rounded-md overflow-hidden border-2"
                            style={{ borderColor: CLASS_DEFS[p.classIdx]?.color ?? "#999" }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 썸네일 */}
                            <img src={p.thumb} alt="" className="w-full h-full object-cover" />
                          </div>
                        ))}
                      </div>
                      <p className="text-xs font-bold text-label-alternative mb-1.5">{pick(lang, "같은 시험 문제로 채점", "Graded on the same test questions")}</p>
                      <ExpResultsGrid results={expA.results} />
                      <p className="text-lg font-bold text-label-normal">
                        {expA.results.filter((r) => r.ok).length} ÷ {expA.results.length} ={" "}
                        {expA.acc}%
                      </p>
                    </div>
                    {/* 결론은 학생이 본 숫자에 맞춰 말한다 — 홀드아웃 장수는 학생이 직접 고르므로
                        눈금(한 장이 움직이는 %p)을 그 장수에서 계산해 쓴다. 실제로 절반 가까이는 오르거나 같게 나온다.
                        그때도 "데이터가 적으면 부족해요"만 띄우면 화면이 자기 결과와
                        모순되고, 학생은 실험을 믿지 않게 된다. */}
                    <p className="text-sm font-bold text-label-normal mt-3 flex items-start gap-1.5">
                      <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                      {expA.trainThumbs.length >= trainCount
                        ? // 학습 풀이 이미 목표 장수보다 적어 picked 가 pool 전체를 그대로 반환한 경우
                          // (slice(0, EXP_PER_CLASS)가 아무것도 못 줄임) — 두 모델이 사실상 같은
                          // 사진으로 학습됐으므로 "데이터 양" 인과를 주장하면 안 된다.
                          pick(
                            lang,
                            "학습 사진이 이미 목표 장수보다 적어 데이터가 줄지 않았어요. 점수 차이는 학습마다 생기는 우연이에요.",
                            "The training pool was already below the target, so the data didn't shrink. Any score gap is just run-to-run randomness."
                          )
                        : // 위 CompareStat 과 같은 반올림으로 갈라야 위아래 문구가 엇갈리지 않는다
                        Math.round((finalAcc - expA.acc) * 10) / 10 > 0
                        ? pick(lang, "데이터가 적으면 모델이 배울 재료가 부족해요.", "With less data, the model has less material to learn from.")
                        : Math.round((finalAcc - expA.acc) * 10) / 10 === 0
                        ? pick(
                            lang,
                            `이번 판은 두 모델의 점수가 같았어요. 시험이 ${holdout.length}장뿐이라 한 장에 ${Math.round((100 / Math.max(1, holdout.length)) * 10) / 10}%p씩 움직이고, 여러 번 돌리면 대체로 데이터가 많은 쪽이 유리해요.`,
                            `This time both models scored the same. With only ${holdout.length} test questions, each photo is ${Math.round((100 / Math.max(1, holdout.length)) * 10) / 10} points, and over several runs more data usually wins.`
                          )
                        : pick(
                            lang,
                            `이번 판은 적은 데이터가 더 나았네요. 시험이 ${holdout.length}장뿐이라 한 장에 ${Math.round((100 / Math.max(1, holdout.length)) * 10) / 10}%p씩 움직이고, 여러 번 돌리면 대체로 데이터가 많은 쪽이 유리해요.`,
                            `This time less data actually did better. With only ${holdout.length} test questions, each photo is ${Math.round((100 / Math.max(1, holdout.length)) * 10) / 10} points, and over several runs more data usually wins.`
                          )}
                    </p>
                    {finalAcc - expA.acc < 5 && expA.trainThumbs.length < trainCount && (
                      <p className="text-sm text-label-neutral mt-2 leading-[1.4]">
                        {pick(lang,
                          "특징 추출기(MobileNet)는 이미 많은 사진으로 배워 두어 적은 사진으로도 꽤 맞혀요. 이를 전이학습이라고 해요.",
                          "MobileNet has already learned from many photos, so it classifies fairly well with few new ones. This is transfer learning.")}
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* 실험 ①-B: 라벨 오염 */}
              <div className="bg-surface rounded-xl p-5 shadow-none">
                <h3 className="text-base font-bold mb-1.5">
                  {pick(lang, "실험 ①-B · 라벨이 틀리면 어떻게 될까?", "Experiment 1-B: what if labels are wrong?")}
                </h3>
                <p className="text-sm text-label-neutral mb-3">
                  {pick(
                    lang,
                    <>
                      학습 사진 몇 장의 라벨(정답표)을 <b>{isRipeness ? "일부러 다른 단계로" : "일부러 반대로"}</b> 붙이고 다시
                      학습해 봐요.
                    </>,
                    <>
                      Let&apos;s {isRipeness ? "switch" : "flip"} the label (answer) on a few training photos{" "}
                      <b>{isRipeness ? "to a different stage on purpose" : "on purpose"}</b>{" "}
                      and retrain.
                    </>
                  )}
                </p>
                <div className="flex flex-wrap gap-2 max-w-xl">
                  {/* 학습 사진 대비 비율을 맞춘다: 잎은 견본 50장씩이라 약 80장, 열매는 약 20장 */}
                  {(isRipeness ? [2, 4] : [5, 10]).map((n) => (
                    <button
                      key={n}
                      onClick={() => runQualityExp("B", n)}
                      disabled={running}
                      className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 bg-bg-alt border-2 border-line text-label-neutral font-bold text-sm px-4 py-3 rounded-xl hover:border-line disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {expPhase === "B" && expBN === n
                        ? pick(lang, `비교 학습 중… epoch ${expProgress[0]}/${expProgress[1]}`, `Comparison training… epoch ${expProgress[0]}/${expProgress[1]}`)
                        : pick(lang, `${n}장 오염해 학습`, `Train with ${n} flipped`)}
                    </button>
                  ))}
                </div>
                {expPhase === "A" && <p role="status" className="text-xs text-label-alternative mt-2">{pick(lang, "실험 ①-A가 끝나면 라벨 오염 실험을 시작할 수 있어요.", "Start the label experiment after Experiment 1-A finishes.")}</p>}
                {expPhase === "B" && <EpochBar done={expProgress[0]} total={expProgress[1]} lang={lang} />}
                {expPhase === "B" && finalAcc != null ? (
                  <CompareStat
                    baseLabel={pick(lang, "라벨이 전부 맞을 때", "All labels correct")}
                    baseAcc={finalAcc}
                    baseCorrect={gradedCorrect}
                    expLabel={pick(lang, `라벨 ${expBN}장 오염`, `${expBN} label(s) flipped`)}
                    lang={lang}
                  />
                ) : expB && finalAcc != null && (
                  <>
                    <TaggedThumbs
                      title={pick(lang, `라벨을 뒤집은 사진 ${expB.nBad}장`, `${expB.nBad} photo(s) with flipped labels`)}
                      thumbs={expB.thumbs}
                      tag={pick(lang, "라벨 뒤집음", "flipped")}
                      color="var(--color-red)"
                    />
                    <CompareStat
                      baseLabel={pick(lang, "라벨이 전부 맞을 때", "All labels correct")}
                      baseAcc={finalAcc}
                      baseCorrect={gradedCorrect}
                      expLabel={pick(lang, `라벨 ${expB.nBad}장 오염`, `${expB.nBad} label(s) flipped`)}
                      expAcc={expB.acc}
                      expResults={expB.results}
                      lang={lang}
                    />
                    <div className="mt-4">
                      <p className="text-xs font-bold text-label-alternative mb-1.5">{pick(lang, "같은 시험 문제로 채점", "Graded on the same test questions")}</p>
                      <ExpResultsGrid results={expB.results} />
                      <p className="text-lg font-bold text-label-normal">
                        {expB.results.filter((r) => r.ok).length} ÷ {expB.results.length} ={" "}
                        {expB.acc}%
                      </p>
                    </div>
                    {/* 결론은 실험 ①-A처럼 학생이 본 숫자 방향에 맞춘다 — 오른 판에 「헷갈리게 해요」만 붙이면 자기 결과와 모순된다 */}
                    <p className="text-sm font-bold text-label-normal mt-3 flex items-start gap-1.5">
                      <Eye className="w-4 h-4 shrink-0 mt-0.5" />{" "}
                      {Math.round((finalAcc - expB.acc) * 10) / 10 > 0
                        ? pick(lang, "잘못된 라벨은 모델을 헷갈리게 해요.", "Wrong labels confuse the model.")
                        : pick(
                            lang,
                            `이번 판은 ${Math.round((finalAcc - expB.acc) * 10) / 10 === 0 ? "두 모델의 점수가 같았어요" : "라벨을 오염한 쪽이 더 나았어요"}. 시험이 ${holdout.length}장뿐이라 한 장에 ${Math.round((100 / Math.max(1, holdout.length)) * 10) / 10}%p씩 움직이고, 여러 번 돌리면 대체로 라벨이 맞는 쪽이 유리해요.`,
                            `This time ${Math.round((finalAcc - expB.acc) * 10) / 10 === 0 ? "both models scored the same" : "the flipped labels actually did better"}. With only ${holdout.length} test questions, each photo is ${Math.round((100 / Math.max(1, holdout.length)) * 10) / 10} points, and over several runs correct labels usually win.`
                          )}
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 실험 기록 — 방별 스토어에 저장돼 새로고침에도 남는다 */}
          {qualityRuns.length > 0 && (
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <h3 className="text-base font-bold mb-2">{pick(lang, "실험 기록: 데이터 품질", "Experiment log: data quality")}</h3>
              <div className="overflow-hidden rounded-xl border border-line max-w-xl">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-label-alternative bg-fill-normal">
                      <th className="text-left font-semibold px-3 py-2">{pick(lang, "실험", "Experiment")}</th>
                      <th className="text-left font-semibold px-3 py-2">{pick(lang, "조건", "Condition")}</th>
                      <th className="text-left font-semibold px-3 py-2">{pick(lang, "기준 정확도", "Baseline accuracy")}</th>
                      <th className="text-left font-semibold px-3 py-2">{pick(lang, "실험 정확도", "Experiment accuracy")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {qualityRuns.map((q, i) => (
                      <tr key={i} className="border-t border-line">
                        <td className="px-3 py-2 font-bold text-label-neutral">
                          {qualityKindText(q.kind, lang)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-label-neutral">{qualityDetailText(q.detail, lang)}</td>
                        <td className="px-3 py-2 font-mono font-bold text-label-normal">
                          {q.baseAcc}%
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-label-neutral">
                          {q.expAcc}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                onClick={() => {
                  if (confirm(pick(lang, "실험 기록을 지울까요? 되돌릴 수 없어요.", "Clear the experiment log? This can't be undone.")))
                    clearTransferQuality(room);
                }}
                className="mt-3 text-xs font-bold text-label-alternative border border-line rounded-xl px-4 py-2 hover:border-line"
              >
                {pick(lang, "기록 지우기", "Clear log")}
              </button>
            </div>
          )}
        </div>
      ),
    },

    // ── ⑦ 판단보류 기준 실험 (⑤ 홀드아웃 결과를 기준만 바꿔 다시 채점) ──
    {
      key: "threshold",
      label: pick(lang, "판단보류 실험", "Hold judgment experiment"),
      title: pick(lang, "실험 ② · 판단보류 기준", "Experiment 2: Hold judgment threshold"),
      sub: pick(lang, "기준 신뢰도를 바꾸면 판정하는 장수와 정확도가 어떻게 달라지는지 봐요", "See how the judged count and accuracy change as you move the confidence threshold"),
      // 데이터가 있으면 슬라이더를 한 번 움직여야 다음으로 — 새로 고침 등으로 데이터가
      // 없으면 잠그지 않는다 (다시 하려면 어차피 학습부터 돌아가야 하므로)
      ready: thresholdStats === null ? true : thresholdMoved,
      readyHint: pick(lang, "슬라이더를 한 번 움직여 보면 다음으로 갈 수 있어요.", "Move the slider once to move on."),
      content: (
        <div className="space-y-5">
          <ConceptCard
            emoji={<AlertTriangle className="w-5 h-5 text-label-normal" />}
            title={pick(lang, "확신이 낮을 때 판정을 미루는 기준", "The line below which it holds back instead of answering")}
          >
            {pick(
              lang,
              <>
                신뢰도가 기준보다 낮으면 {holdLabelText(lang)}예요. ⑤ 홀드아웃 결과를 기준만
                바꿔 다시 채점해요. {MODEL_SCORE_NOTE.ko}
              </>,
              <>
                Below the threshold confidence, the model says {holdLabelText(lang)}. Step 5&apos;s
                holdout results are re-graded with only the threshold changed. {MODEL_SCORE_NOTE.en}
              </>
            )}
          </ConceptCard>

          {thresholdStats === null ? (
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <p className="text-sm sm:text-base text-label-alternative">
                {pick(
                  lang,
                  "홀드아웃 평가를 마치면 이 실험을 할 수 있어요. 새로 고침을 했다면 ① 견본 데이터부터 다시 진행해요.",
                  "Finish the holdout evaluation to run this experiment. If you refreshed, start again from step ① Sample data."
                )}
              </p>
            </div>
          ) : (
            // threshold 코드 셀이 든 카드만 형제 카드들과 달리 max-w-2xl(672px)로 좁았다 — 카드 폭을 그대로 쓴다.
            <div className="bg-surface rounded-xl p-5 shadow-none">
              <div className="grid sm:grid-cols-2 gap-5 items-start mb-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm sm:text-base font-bold">{pick(lang, "기준 신뢰도", "Threshold confidence")}</span>
                    <span className="text-xl font-bold text-label-normal tabular-nums">{threshold.toFixed(1)}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => moveThreshold(threshold - 0.1)}
                      disabled={threshold <= THRESH_MIN_PCT}
                      aria-label={pick(lang, "기준 0.1% 내리기", "Lower threshold by 0.1%")}
                      className="shrink-0 w-11 h-11 text-xl font-bold text-label-neutral border-2 border-line rounded-xl hover:border-line disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={THRESH_MIN_PCT}
                      max={THRESH_MAX_PCT}
                      step={0.1}
                      value={threshold}
                      aria-label={pick(
                        lang,
                        `판단보류 기준 신뢰도 (${THRESH_MIN_PCT}~${THRESH_MAX_PCT}%)`,
                        `Hold judgment threshold confidence (${THRESH_MIN_PCT}-${THRESH_MAX_PCT}%)`
                      )}
                      onChange={(e) => moveThreshold(+e.target.value)}
                      className="w-full min-w-0 accent-inverse-bg"
                    />
                    <button
                      type="button"
                      onClick={() => moveThreshold(threshold + 0.1)}
                      disabled={threshold >= THRESH_MAX_PCT}
                      aria-label={pick(lang, "기준 0.1% 올리기", "Raise threshold by 0.1%")}
                      className="shrink-0 w-11 h-11 text-xl font-bold text-label-neutral border-2 border-line rounded-xl hover:border-line disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div>
                  <p className="text-xs font-bold text-label-alternative mb-1.5">{pick(lang, "또는 코드로", "Or in code")}</p>
                  <CodeCell
                    id="transfer-threshold-cell"
                    filename="threshold.js"
                    prefixLines={[
                      pick(
                        lang,
                        `// 기준은 0~1 사이 비율로 써요 (0.75 = 75%) · 허용 범위 ${THRESH_MIN_PCT / 100} ~ ${THRESH_MAX_PCT / 100}`,
                        `// write the threshold as a 0-1 ratio (0.75 = 75%) · allowed ${THRESH_MIN_PCT / 100} - ${THRESH_MAX_PCT / 100}`
                      ),
                    ]}
                    value={thresholdCode}
                    onChange={setThresholdCode}
                    onRun={runThresholdCell}
                    error={thresholdCodeError}
                    notice={thresholdCodeNotice}
                    runLabel={pick(lang, "실행", "Run")}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-bg-alt p-4">
                  <p className="text-xs font-bold text-label-alternative">{pick(lang, "판정한 비율", "Share judged")}</p>
                  <p className="text-3xl font-bold text-label-normal leading-none mt-1.5">
                    {thresholdStats.coverage}%
                  </p>
                  <p className="text-xs text-label-alternative mt-1.5">
                    {pick(
                      lang,
                      <>
                        {thresholdStats.judged}/{thresholdStats.total}장 판정 ·{" "}
                        {thresholdStats.total - thresholdStats.judged}장 {holdLabelText(lang)}
                      </>,
                      <>
                        {thresholdStats.judged}/{thresholdStats.total} judged ·{" "}
                        {thresholdStats.total - thresholdStats.judged} {holdLabelText(lang)}
                      </>
                    )}
                  </p>
                </div>
                <div className="rounded-xl bg-bg-alt p-4">
                  <p className="text-xs font-bold text-label-alternative">{pick(lang, "판정한 것 중 정확도", "Accuracy among the judged")}</p>
                  <p className="text-3xl font-bold text-label-normal leading-none mt-1.5">
                    {thresholdStats.accJudged != null
                      ? `${thresholdStats.accJudged}%`
                      : "-"}
                  </p>
                  <p className="text-xs text-label-alternative mt-1.5">
                    {thresholdStats.judged > 0
                      ? pick(lang, "보류한 장은 빼고 매긴 점수예요", "Score excludes the ones held back")
                      : pick(lang, "전부 보류라 매길 점수가 없어요", "Everything was held back, so there's no score")}
                  </p>
                </div>
              </div>
              <p className="text-sm text-label-neutral mt-4 flex items-start gap-1.5">
                <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {pick(
                    lang,
                    "같은 사진·모델에서 기준을 높이면 판정 장수는 같거나 줄어요. 남은 사진의 정확도는 오르거나 내리거나 같을 수 있어요. 높은 분류 점수도 정답을 보장하지 않아요.",
                    "For the same photos and model, raising the threshold keeps or reduces the judged count. Accuracy among those photos may rise, fall, or stay unchanged. A high model score does not guarantee a correct answer."
                  )}
                </span>
              </p>
            </div>
          )}

          {/* 실험 ③ 「AI는 어디를 봤을까」 — 순수 추가. 실험①(⑥)·②(위)와 같은 카드 문법과
              같은 열림 조건(evaluated)을 쓴다 — 이 카드를 안 열어도 이 단계의 다음 버튼
              조건(thresholdMoved)에는 영향이 없다. */}
          <div className="bg-surface rounded-xl p-5 shadow-none">
            <h3 className="text-base font-bold mb-1.5">
              {pick(lang, "실험 ③ · AI는 어디를 봤을까", "Experiment 3: Where did the AI look?")}
            </h3>
            <p className="text-sm text-label-neutral mb-3">
              {pick(
                lang,
                <>
                  사진 한 장에서 <b>내 모델</b>의 특징 반응을 색으로 살펴봐요.
                  빨간 부분이 실제 판단 근거나 병든 위치임을 증명하는 그림은 아니에요.
                </>,
                <>
                  Explore <b>your model</b>&apos;s feature responses in color.
                  Red areas do not prove what caused the prediction or locate disease.
                </>
              )}
            </p>

            {!evaluated ? (
              <p className="text-sm sm:text-base text-label-alternative">
                {pick(
                  lang,
                  "학습·평가를 마치면 이 실험도 할 수 있어요. 새로 고침을 했다면 ① 견본 데이터부터 다시 진행해요.",
                  "Finish training and evaluation to run this experiment too. If you refreshed, start again from step ① Sample data."
                )}
              </p>
            ) : camPool.length === 0 ? (
              <p className="text-sm sm:text-base text-label-alternative">
                {pick(
                  lang,
                  "고를 사진이 없어요. ① 견본 데이터부터 다시 진행해요.",
                  "There are no photos to pick from. Start again from step ① Sample data."
                )}
              </p>
            ) : (
              <>
                <CamPickerGrid
                  classes={CLASS_DEFS}
                  list={camPool}
                  selectedId={camPickId}
                  onSelect={setCamPickId}
                  lang={lang}
                  disabled={camRunning}
                />
                <button
                  type="button"
                  onClick={runExplain}
                  disabled={camPickId == null || camRunning}
                  className="mt-3 w-full max-w-xl inline-flex items-center justify-center gap-2 bg-primary-normal text-label-on-primary font-bold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  {camRunning
                    ? camProgress[1] > 0
                      ? pick(
                          lang,
                          `히트맵 만드는 중… ${camProgress[0]}/${camProgress[1]}`,
                          `Building the heatmap… ${camProgress[0]}/${camProgress[1]}`
                        )
                      : pick(lang, "히트맵 만드는 중…", "Building the heatmap…")
                    : camResult
                    ? pick(lang, "실험 ③ 다시 실행", "Run experiment 3 again")
                    : pick(lang, "실험 ③ 실행 · 고른 사진으로 히트맵 만들기", "Run experiment 3: build a heatmap from the photo")}
                </button>

                {camResult && (
                  <div
                    className="mt-4 grid sm:grid-cols-[224px_1fr] gap-5 items-start max-w-2xl"
                    data-cam-method={camResult.method}
                  >
                    {/* 결과가 나타났을 때 스크린리더에 알린다 — 초점이 위 실행 버튼에 남아 있어
                        새로 들어온 캔버스·수치를 지나칠 수 있다(실험④ 기록표의 role="status"와 같은 이유). */}
                    <p role="status" className="sr-only">
                      {pick(
                        lang,
                        `실험 ③ 결과: ${camPredText}${camConf == null ? "" : `, 신뢰도 ${camConf}%`}. 히트맵이 그려졌어요. 상대 반응이 높은 영역: ${hottestRegionLabel(camResult.grid, lang)}.`,
                        `Experiment 3 result: ${camPredText}${camConf == null ? "" : `, confidence ${camConf}%`}. Heatmap generated. High relative response: ${hottestRegionLabel(camResult.grid, lang)}.`
                      )}
                    </p>
                    <HeatmapCanvas
                      thumb={camResult.thumb}
                      grid={camResult.grid}
                      opacity={camOpacity}
                      label={pick(
                        lang,
                        `히트맵이 그려진 사진 · ${camPredText}${camConf == null ? "" : `, 신뢰도 ${camConf}%`} · 상대 반응이 높은 영역: ${hottestRegionLabel(camResult.grid, lang)}`,
                        `Photo with heatmap overlay: ${camPredText}${camConf == null ? "" : `, confidence ${camConf}%`} · High relative response: ${hottestRegionLabel(camResult.grid, lang)}`
                      )}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold">
                        {camResult.pred.hold && !camResult.pred.range ? (
                          <span className="inline-flex items-center gap-1 text-label-neutral">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {holdLabelText(lang)}
                          </span>
                        ) : (
                          <span style={{ color: CLASS_DEFS[camResult.pred.range?.[0] ?? camResult.pred.classIdx].color }}>
                            {camPredText}
                          </span>
                        )}
                        {camConf != null && (
                          <span className="text-label-alternative font-bold">
                            {" "}
                            · {pick(lang, "신뢰도", "Confidence")} {camConf}%
                          </span>
                        )}
                      </p>

                      <label className="block mt-3">
                        <span className="text-xs font-bold text-label-alternative">
                          {pick(lang, "히트맵 진하기", "Heatmap strength")}
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={camOpacity}
                          onChange={(e) => setCamOpacity(+e.target.value)}
                          aria-label={pick(lang, "히트맵 오버레이 투명도 (0~100)", "Heatmap overlay opacity (0-100)")}
                          className="w-full accent-inverse-bg mt-1"
                        />
                      </label>

                      <p className="text-sm font-bold text-label-normal mt-3 flex items-start gap-1.5">
                        <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          {camResult.method === "occlusion"
                            ? pick(lang,
                                "가림 실험: 빨간 곳은 회색으로 가렸을 때 선택한 클래스 점수가 상대적으로 더 떨어진 영역이에요.",
                                "Occlusion: red areas show relatively larger drops in the selected class score when covered with gray.")
                            : pick(lang,
                                "특징 반응 지도: 위치별 특징을 분류기에 따로 넣었을 때 선택한 클래스 점수가 상대적으로 높은 곳을 빨갛게 표시해요. 표준 CAM·Grad-CAM은 아니에요.",
                                "Local feature-score map: red marks relatively higher class scores when each location's features are passed through the classifier separately. This is not standard CAM or Grad-CAM.")}

                        </span>
                      </p>
                      <p className="text-xs text-label-alternative mt-2">
                        {pick(
                          lang,
                          "색은 사진 안의 상대값이며 작은 차이도 강조될 수 있어요. 다른 사진의 색과 직접 비교하지 마세요. 배경 영향이 의심되면 배경을 바꾼 사진 등으로 추가 확인해요.",
                          "Colors are relative within each photo and can amplify small differences. Do not compare colors across photos. Check suspected background effects using changed-background photos or other controlled comparisons."
                        )}
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      ),
    },

    // ── ⑧ 진단해 보기 ──
    {
      key: "diagnose",
      label: pick(lang, "진단", "Diagnose"),
      title: pick(lang, "진단해 보기", "Try diagnosing"),
      sub: pick(lang, "내 모델로 새 사진을 판정하고, 결과를 데이터베이스에 쌓아요", "Judge new photos with your model and stack the results in the database"),
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {evaluated ? (
              <div className="bg-surface rounded-xl p-5 shadow-none">
                <p className="text-sm sm:text-base text-label-neutral mb-3">
                  {pick(
                    lang,
                    <>
                      시험 문제 한 장을 무작위로 넣거나 웹캠으로 한 장 찍어 <b>내 모델</b>로 진단해요. 신뢰도가{" "}
                      <b>{HOLD_THRESHOLD}% 미만</b>
                      {isRipeness ? <>이어도 이웃 두 단계로 좁혀지면 구간으로, 그것도 안 되면 {holdLabelText(lang)}로 남겨요.</> : <>이면 {holdLabelText(lang)}로 남겨요.</>}
                    </>,
                    <>
                      Diagnose a random test question or one webcam shot with <b>your model</b>. Below{" "}
                      <b>{HOLD_THRESHOLD}% confidence</b>{" "}
                      {isRipeness ? <>it still gives a range if two neighboring stages cover the answer, otherwise {holdLabelText(lang)}.</> : <>it says {holdLabelText(lang)}.</>}
                    </>
                  )}
                </p>
                <p className="text-xs leading-[1.4] text-label-alternative mb-3">{MODEL_SCORE_NOTE[lang]}</p>
                <StopWebcamOnLeave stop={stopWebcam} aliveRef={camAliveRef} />
                <div className="flex flex-wrap gap-3 items-center">
                  <button
                    onClick={() => diagnose(false)}
                    disabled={judging}
                    className="inline-flex items-center gap-2 bg-primary-normal text-label-on-primary font-bold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Leaf className="w-4 h-4 shrink-0" />
                    {judging ? pick(lang, "판정 중…", "Judging…") : pick(lang, (isRipeness ? "새 딸기 사진 진단하기" : "새 잎 사진 진단하기"), (isRipeness ? "Diagnose a new strawberry photo" : "Diagnose a new leaf photo"))}
                  </button>

                  {/* 카메라로 진단 — ② 촬영과 같은 웹캠(startWebcam·camBlocked). 켠 뒤 한 장씩 찍어 진단한다 */}
                  {webcam === "on" ? (
                    <>
                      <button
                        onClick={() => diagnose(true)}
                        disabled={judging || !camReady}
                        className="inline-flex items-center gap-2 border-2 border-inverse-bg bg-sub-normal text-label-normal font-bold text-base px-6 py-3 rounded-xl active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        {pick(lang, "카메라로 진단하기", "Diagnose with the camera")}
                      </button>
                      <button
                        onClick={stopWebcam}
                        aria-label={pick(lang, "웹캠 끄기", "Turn off webcam")}
                        className="text-label-alternative border border-line rounded-xl px-3 py-3 hover:border-line"
                      >
                        <VideoOff className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={startWebcam}
                      disabled={judging}
                      className="inline-flex items-center gap-2 border-2 border-line text-label-neutral font-bold text-sm px-4 py-3 rounded-xl transition hover:border-line hover:text-label-normal disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Video className="w-4 h-4 shrink-0" />
                      {camBlocked ? pick(lang, "웹캠 다시 켜기", "Try the webcam again") : pick(lang, "웹캠 켜기", "Turn on webcam")}
                    </button>
                  )}
                </div>
                {camBlocked && !camReady && (
                  <p role="status" className="text-sm text-label-neutral mt-2">
                    {webcam === "on"
                      ? pick(lang, "카메라가 켜졌는데 화면이 안 들어와요. 선생님께 알려 주세요.", "The camera turned on but no picture is coming through. Tell your teacher.")
                      : camDenied
                      ? pick(lang, "카메라 권한이 막혀 웹캠을 열 수 없어요. 선생님께 알려 주세요.", "Camera permission is blocked, so the webcam can't open. Tell your teacher.")
                      : pick(lang, "웹캠을 열 수 없어요. 선생님께 알려 주세요.", "Couldn't open the webcam. Tell your teacher.")}
                  </p>
                )}
                {webcam === "on" && (
                  <video
                    ref={attachVideo}
                    autoPlay
                    playsInline
                    muted
                    onLoadedData={() => setCamReady(true)}
                    aria-label={pick(lang, "웹캠 미리보기", "Webcam preview")}
                    className="mt-4 w-full max-w-md rounded-xl border border-line bg-txt aspect-video object-cover"
                  />
                )}

                {lastDiag && lastDiagThumb && (
                  <div
                    className="mt-4 rounded-xl bg-bg-alt p-4 flex items-center gap-4"
                    style={{ animation: "fadeIn 0.3s ease-out" }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 썸네일 */}
                    <img
                      src={lastDiagThumb}
                      alt={pick(lang, (isRipeness ? "방금 진단한 딸기 사진" : "방금 진단한 잎 사진"), (isRipeness ? "The strawberry photo just diagnosed" : "The leaf photo just diagnosed"))}
                      className="w-20 h-20 rounded-lg border border-line object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      {lastDiag.label.startsWith(HOLD_LABEL) ? (
                        <>
                          <span className="text-[12px] font-bold px-2.5 py-1 rounded-full bg-fill-normal text-label-neutral inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {holdLabelText(lang)}
                          </span>
                          <p className="text-sm text-label-neutral mt-1.5">
                            {/* 학습 범위 밖(학습한 사진들과 너무 다른 사진)이면 신뢰도와 상관없이 그 이유를 먼저 말한다 */}
                            {diagOutOfScope || lastDiag.label === OUT_OF_SCOPE_LABEL || (lastDiag.confidence ?? 0) >= HOLD_THRESHOLD
                              ? OUT_OF_SCOPE_NOTE[lang]
                              : pick(
                                  lang,
                                  `신뢰도 ${lastDiag.confidence}%: ${HOLD_THRESHOLD}% 미만${isRipeness ? "이고 이웃 두 단계로도 좁혀지지 않아" : "이라"} 판정을 보류했어요.`,
                                  `Confidence ${lastDiag.confidence}%: below ${HOLD_THRESHOLD}%${isRipeness ? " and not narrowed to two neighboring stages" : ""}, so the judgment was held.`
                                )}
                          </p>
                        </>
                      ) : (
                        <>
                          <span
                            className="text-[12px] font-bold px-2.5 py-1 rounded-full text-white"
                            style={{
                              background:
                                CLASS_DEFS.find((c) =>
                                  lastDiag.label.startsWith(c.name.slice(0, 2))
                                )?.color ?? "#999",
                            }}
                          >
                            {aiLabelText(lastDiag.label.split(" · 익음 정도 ")[0], lang)}
                          </span>
                          {!lastDiagRange && <p className="text-sm font-bold text-label-normal mt-1.5">
                            {pick(lang, `신뢰도 ${lastDiag.confidence}%`, `Confidence ${lastDiag.confidence}%`)}
                          </p>}
                        </>
                      )}
                      {isRipeness && diagPercent !== null && <div className="mt-2">
                        <p className="text-sm text-label-neutral">{pick(lang, `익음 분류 지수 ${diagPercent}/100`, `Ripeness index ${diagPercent}/100`)}</p>
                        <p className="text-xs text-label-alternative">{RIPENESS_INDEX_NOTE[lang]}</p>
                      </div>}
                    </div>
                  </div>
                )}
              </div>
            ) : savedModelCard ? (
              savedModelCard
            ) : (
              <div className="bg-surface rounded-xl p-5 shadow-none">
                <p className="text-sm sm:text-base text-label-alternative">
                  {pick(
                    lang,
                    <>
                      학습과 홀드아웃 평가를 마치면 내 모델로 진단할 수 있어요. 새로 고쳤다면{" "}
                      <b>① 견본 데이터</b>부터 다시 진행해요.
                    </>,
                    <>
                      Finish training and holdout evaluation to diagnose with your model. If you
                      refreshed, start again from <b>step 1 (Samples)</b>.
                    </>
                  )}
                </p>
              </div>
            )}
          </div>

          <aside className="space-y-4 min-w-0">
            <MemoSupabasePanel
              table="diagnoses"
              columns={DIAG_COLUMNS}
              rows={state.diagnoses}
              emptyHint={isRipeness ? pick(lang, "'새 딸기 사진 진단하기'를 누르면 결과가 쌓여요.", "Tap 'Diagnose a new strawberry photo' to start stacking results.") : pick(lang, "'새 잎 사진 진단하기'나 '카메라로 진단하기'를 누르면 결과가 쌓여요.", "Tap 'Diagnose a new leaf photo' or 'Diagnose with the camera' to start stacking results.")}
              format={diagFormat}
            />
          </aside>
        </div>
      ),
    },

    // ── ⑨ 데이터 편향 찾기 (잎 모드만) ──
    ...(isRipeness
      ? []
      : [
          {
            key: "bias",
            label: pick(lang, "편향 찾기", "Find the bias"),
            title: pick(lang, "데이터 편향 찾기", "Find the data bias"),
            sub: pick(
              lang,
              "새 사진으로 내 모델을 시험하고, 결과의 이유를 찾아 데이터를 고쳐 다시 학습해요",
              "Test your model on new photos, find the reason behind the result, fix the data, and train again"
            ),
            content: !evaluated && !biasBefore ? (
              (phase === "idle" && savedModelCard) || <div className="bg-surface rounded-xl p-5 shadow-none text-sm text-label-neutral">
                {pick(lang, "⑤ 홀드아웃 평가를 마치면 열려요.", "Opens once step 5 (Evaluation) is done.")}
              </div>
            ) : (
              <div className="space-y-5">
                {/* 1. 새 사진으로 판정: 시험 점수는 높은데 실제 건강한 잎을 병해라고 한다 */}
                <div className="bg-surface rounded-xl p-5 shadow-none">
                  <h3 className="text-base font-bold mb-1.5">
                    {pick(lang, "1. 농장 사진 가운데 견본과 구도가 다른(비스듬히·가까이 찍힌) 건강한 잎 10장", "1. 10 healthy leaves from farm photos, framed unlike the samples (tilted or close up)")}
                  </h3>
                  <p className="text-sm text-label-neutral mb-3">
                    {pick(
                      lang,
                      <>
                        시험 문제를 <b>{biasBefore?.acc ?? finalAcc}%</b> 맞힌 내 모델은 몇 장을 건강하다고 맞힐까요?
                      </>,
                      <>
                        {"Your model scored "}<b>{biasBefore?.acc ?? finalAcc}%</b>
                        {" on the test set. How many will it call healthy?"}
                      </>
                    )}
                  </p>
                  {!biasBefore ? (
                    <button
                      onClick={() => runBiasTest("before", finalAcc)}
                      disabled={running}
                      className="inline-flex items-center gap-2 bg-primary-normal text-label-on-primary font-bold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Leaf className="w-4 h-4 shrink-0" />
                      {biasBusy === "test" ? pick(lang, "판정 중…", "Judging…") : pick(lang, "내 모델로 판정하기", "Judge with my model")}
                    </button>
                  ) : (
                    <>
                      <ExpResultsGrid results={biasBefore.results} />
                      <p className="text-sm font-bold">
                        {biasBefore.correct === 0
                          ? pick(
                              lang,
                              `${biasBefore.results.length}장 모두 병해라고 했어요. 멀쩡한 잎에 약을 치게 되는 셈이에요.`,
                              `It called all ${biasBefore.results.length} diseased, so healthy leaves would get sprayed.`
                            )
                          : biasBefore.correct < biasBefore.results.length
                          ? pick(
                              lang,
                              `${biasBefore.results.length}장 중 ${biasBefore.correct}장만 건강한 잎으로 맞혔어요. 멀쩡한 잎에 약을 치게 되는 셈이에요.`,
                              `Only ${biasBefore.correct} of ${biasBefore.results.length} were called healthy, so healthy leaves would get sprayed.`
                            )
                          : pick(
                              lang,
                              `${biasBefore.results.length}장을 모두 건강한 잎으로 맞혔어요. 아래에서 견본 두 상자가 병 말고 무엇이 다른지 찾아봐요.`,
                              `All ${biasBefore.results.length} were called healthy. Below, look for what else differs between the two sample boxes.`
                            )}
                      </p>
                    </>
                  )}
                </div>

                {/* 2. 왜 그럴까? 정답 보기 전에 견본 두 상자를 비교하게 한다 */}
                {biasBefore && (
                  <div className="bg-surface rounded-xl p-5 shadow-none">
                    <h3 className="text-base font-bold mb-1.5">
                      {pick(lang, "2. 왜 그럴까요? 생각해 보기", "2. Why? Think it over")}
                    </h3>
                    <p className="text-sm text-label-neutral mb-3">
                      {pick(
                        lang,
                        <>
                          건강한 잎 견본과 병해 잎 견본은 <b>병 말고 또 무엇이</b> 다를까요? 사진을 찍은 방식도
                          살펴보세요.
                        </>,
                        <>
                          {"Apart from the disease, "}
                          <b>{"what else"}</b>
                          {" differs between the two sample boxes? Look at how the photos were taken, too."}
                        </>
                      )}
                    </p>
                    <div className="grid sm:grid-cols-2 gap-4 mb-4">
                      {CLASS_DEFS.map((cls) => (
                        <div key={cls.key}>
                          <p className="text-xs font-bold text-label-alternative mb-1.5">
                            {pick(lang, `${clsName(cls, lang)} 견본`, `${clsName(cls, lang)} samples`)}
                          </p>
                          <div className="grid grid-cols-6 gap-1.5">
                            {/* 고르게 12장. 50장 전부는 칸이 작아 앞·뒷면이 안 보인다 */}
                            {samples[cls.key]
                              .filter((s) => s.source === "견본")
                              .filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 12)) === 0)
                              .slice(0, 12)
                              .map((s) => (
                                <div key={s.id} className="rounded-sm overflow-hidden border border-line aspect-square">
                                  {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 견본 썸네일 */}
                                  <img src={s.thumb} alt="" className="w-full h-full object-cover" />
                                </div>
                              ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    {!biasReveal && (
                      <button
                        onClick={() => setBiasReveal(true)}
                        className="inline-flex items-center gap-2 bg-bg-alt border-2 border-line text-label-neutral font-bold text-sm px-4 py-3 rounded-xl hover:border-line"
                      >
                        <Lightbulb className="w-4 h-4 shrink-0" />
                        {pick(lang, "생각해 봤으면 정답 보기", "Thought about it? Show the answer")}
                      </button>
                    )}
                  </div>
                )}

                {/* 3. 데이터 편향 설명 + 4. 고쳐서 다시 학습 */}
                {biasReveal && (
                  <div className="bg-surface rounded-xl p-5 shadow-none">
                    <h3 className="text-base font-bold mb-1.5">{pick(lang, "3. 데이터 편향", "3. Data bias")}</h3>
                    <p className="text-sm text-label-neutral mb-2">
                      {pick(
                        lang,
                        <>
                          건강한 잎 견본은 거의 다 <b>잎 한 장을 가운데에 반듯하게</b> 찍은 사진이고, 병해 잎 견본은{" "}
                          <b>병든 부분을 가까이, 비스듬히</b> 찍은 사진이 많아요. 그래서 내 모델은 병의
                          흔적보다 <b>「반듯하게 찍힌 잎이면 건강」</b>이라는 지름길을 배웠어요. 이렇게 학습 데이터가 한쪽으로
                          치우쳐 AI가 엉뚱한 기준을 배우는 걸 <b>데이터 편향</b>이라고 해요.
                        </>,
                        <>
                          {"The healthy samples are almost all "}<b>{"one whole leaf, centered and straight"}</b>
                          {", while many diseased samples are "}<b>{"close-ups taken at an angle"}</b>
                          {". So your model leaned on the framing more than on signs of disease, and learned the shortcut "}<b>{"a neatly framed leaf means healthy"}</b>
                          {". When training data leans one way and the AI learns the wrong rule, that is "}
                          <b>{"data bias"}</b>{"."}
                        </>
                      )}
                    </p>
                    <p className="text-sm text-label-neutral mb-5">
                      {pick(
                        lang,
                        "시험 문제도 같은 견본에서 골라 같은 편향이 들어 있어서, 시험 점수로는 이 문제를 못 잡았어요.",
                        "The test questions came from the same samples and share the same bias, so the test score could not catch it."
                      )}
                    </p>

                    <h3 className="text-base font-bold mb-1.5">
                      {pick(lang, "4. 편향 줄이고 다시 학습하기", "4. Reduce the bias and train again")}
                    </h3>
                    <p className="text-sm text-label-neutral mb-3">
                      {pick(
                        lang,
                        <>
                          건강한 잎 상자에 <b>여러 각도로 찍은 건강한 잎</b> 사진을 더해요. 찍은 모양으로는 더 구분이 안 되니
                          AI가 병의 흔적을 보게 돼요.
                        </>,
                        <>
                          {"Add "}<b>{"healthy leaves shot from many angles"}</b>
                          {" to the healthy box. Framing no longer separates the classes, so the AI has to look at signs of disease."}
                        </>
                      )}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={addBiasFix}
                        disabled={running || biasFixCount > 0}
                        className="inline-flex items-center gap-2 bg-bg-alt border-2 border-line text-label-neutral font-bold text-sm px-4 py-3 rounded-xl hover:border-line disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Upload className="w-4 h-4 shrink-0" />
                        {biasBusy === "fix"
                          ? biasFixProgress[1] > 0
                            ? pick(lang, `사진 특징 뽑는 중… ${biasFixProgress[0]}/${biasFixProgress[1]}`, `Extracting embeddings… ${biasFixProgress[0]}/${biasFixProgress[1]}`)
                            : pick(lang, "사진 특징 뽑는 중…", "Extracting embeddings…")
                          : biasFixCount > 0
                          ? pick(lang, `여러 각도 건강한 잎 ${biasFixCount}장 더했어요`, `Added ${biasFixCount} healthy leaves from many angles`)
                          : pick(lang, "여러 각도로 찍은 건강한 잎 더하기", "Add healthy leaves from many angles")}
                      </button>
                      <button
                        onClick={retrainForBias}
                        disabled={running || biasFixCount === 0 || !canTrain}
                        className="inline-flex items-center gap-2 bg-primary-normal text-label-on-primary font-bold text-sm px-4 py-3 rounded-xl active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <RefreshCw className="w-4 h-4 shrink-0" />
                        {phase === "train"
                          ? pick(lang, `다시 학습 중… epoch ${curve.length}/${curveTotal}`, `Training again… epoch ${curve.length}/${curveTotal}`)
                          : evaluating
                          ? pick(lang, "시험 문제 채점 중…", "Grading the test set…")
                          : biasBusy === "test"
                          ? pick(lang, "새 사진 판정 중…", "Judging the new photos…")
                          : pick(lang, "다시 학습하고 채점하기", "Train again and grade")}
                      </button>
                    </div>
                    {biasFixCount > 0 && (
                      <TaggedThumbs
                        title={pick(lang, `건강한 잎 상자에 더한 사진 ${biasFixCount}장`, `${biasFixCount} photos added to Healthy leaf`)}
                        thumbs={(samples.healthy ?? []).filter((x) => x.source === "보충").map((x) => x.thumb)}
                        tag={clsName(CLASS_DEFS[0], lang)}
                        color={CLASS_DEFS[0].color}
                      />
                    )}

                    {biasBefore && biasAfter && (
                      <div className="mt-5">
                        <div className="grid grid-cols-2 gap-3 max-w-md mb-3">
                          <div className="rounded-xl bg-bg-alt p-4">
                            <p className="text-xs font-bold text-label-alternative">{pick(lang, "건강한 잎 새 사진", "New healthy leaves")}</p>
                            <p className="text-2xl font-bold text-label-normal leading-none mt-1.5 whitespace-nowrap">
                              {biasBefore.correct} → {biasAfter.correct}
                              <span className="text-base text-label-alternative"> /{biasAfter.results.length}</span>
                            </p>
                          </div>
                          <div className="rounded-xl bg-bg-alt p-4">
                            <p className="text-xs font-bold text-label-alternative">{pick(lang, "시험 문제 정확도", "Test set accuracy")}</p>
                            <p className="text-2xl font-bold text-label-neutral leading-none mt-1.5 whitespace-nowrap">
                              {biasBefore.acc ?? "?"}% → {biasAfter.acc ?? "?"}%
                            </p>
                          </div>
                        </div>
                        <ExpResultsGrid results={biasAfter.results} />
                        <p className="text-sm text-label-neutral">
                          {biasAfter.correct > biasBefore.correct
                            ? pick(
                                lang,
                                "이번 새 사진 묶음에서 정답 수가 늘었어요. 이 결과만으로 모델이 잎 자체를 보게 됐다고 단정할 수는 없어요. 학습의 무작위성도 있으므로 여러 번 비교해 보세요.",
                                "Correct predictions increased on this photo set. This alone does not prove the model now relies on the leaf itself. Training randomness also matters; compare repeated runs."
                              )
                            : pick(
                                lang,
                                "이번에는 크게 나아지지 않았어요. 한 번 더 다시 학습해 보세요.",
                                "It didn't improve much this time. Try training once more."
                              )}
                        </p>
                        {biasBefore.acc != null && biasAfter.acc != null && biasAfter.acc < biasBefore.acc && (
                          <p className="text-sm text-label-neutral mt-2">
                            {pick(
                              lang,
                              "검증 정확도는 내려갔어요. 표본 구성이나 학습의 무작위성 등 여러 원인이 있을 수 있어요. 이 변화만으로 검증 사진의 편향이나 모델의 지름길 학습을 입증할 수는 없어요.",
                              "Validation accuracy decreased. Sample composition and training randomness are among the possible causes. This change alone does not establish dataset bias or shortcut learning."
                            )}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ),
          },
        ]),

    // ── 4시간판: 파이썬으로 다시 학습 (잎 모드만, 「다음」 조건 없음) ──
    ...(hours === 4 && !isRipeness
      ? [
          {
            key: "python",
            label: pick(lang, "파이썬", "Python"),
            title: pick(lang, "파이썬으로 다시 학습하기", "Train again in Python"),
            sub: pick(
              lang,
              "같은 잎 분류를 파이썬 코드로 학습하고, 학습하지 않은 사진 100장으로 시험해요",
              "Train the same leaf classifier in Python, then test it on 100 photos it never saw"
            ),
            content: <PythonStep />,
          },
        ]
      : []),

    // ── 마지막: 카메라 판정 — 선택한 모델만 판정 (잎·딸기 독립) ──
    {
      key: "camera",
      label: pick(lang, "카메라 판정", "Camera check"),
      title: pick(lang, "카메라로 판정하기", "Judge with the camera"),
      sub: isRipeness
        ? pick(lang, "딸기 익음 모델로 열매 사진만 판정해요", "Judge fruit photos with the ripeness model")
        : pick(lang, "잎 질병 모델로 잎 사진만 판정해요", "Judge leaf photos with the leaf model"),
      content: (
        <div className="space-y-4">
          <FinalExam key={`exam:${room}:${task}`} room={room} task={task} lang={lang} onBusy={setFinalTesting} onResult={onFinalExam} />
          {!finalTesting && <CameraJudge
            key={`${room}:${task}`}
            room={room}
            task={task}
            onJudged={onCameraJudged}
          />}
          {taskComplete && <DoneNote>{pick(lang, "STEP 2를 마쳤어요.", "STEP 2 is done.")}</DoneNote>}
        </div>
      ),
    },
  ].filter((s) => !((isRipeness || short) && LEAF_ONLY_STEPS.has(s.key)));
  // 선택한 모델만 저장돼 있어도 새로고침 뒤 카메라 판정으로 이어 간다.
  if (modelAcc[task] != null)
    Object.assign(steps[steps.length - 2], { ready: true, nextLabel: pick(lang, "카메라 판정하기 ›", "Camera check ›") });

  // ━━━ 위저드 ✓·열림을 실제 데이터로 맞춘다 (준호 M3·태윤 L3) ━━━
  //   StepWizard(공용)는 ✓·위치를 저장분에서 그대로 복원한다. 사진·학습은 메모리라 새로고침하면 사라지는데 ✓와 칩이 남아
  //   「4단계 학습」 칩으로 건너뛰어 내 사진 0장으로 학습·저장할 수 있었다. 마운트할 때와 단계를 옮길 때마다 저장분을
  //   실제 데이터로 고쳐 쓰고, 바뀌었으면 위저드를 다시 마운트해 그 값을 읽게 한다.
  //   ▸ ✓: 그 단계를 마친 데이터가 지금 있다. ② 는 내가 찍은 사진 수로 센다(거르기·카메라 고장으로 넘어가면 열리기만 한다).
  //   ▸ 위치: 처음 막힌 단계까지. 이 모드의 모델이 저장돼 있으면 ⑤부터의 단계는 그대로 둔다(저장 모델 안내·카메라 판정이 할 일을 말한다).
  //   ▸ 테스트 모드는 잠금을 다 푸니 손대지 않는다.
  const [wizRev, setWizRev] = useState(0);
  const [navTick, setNavTick] = useState(0);
  const wizBox = useRef<HTMLDivElement>(null);
  const refocusWiz = useRef(false);
  useEffect(() => {
    const k = transferWizardKey(room, task);
    if (!k || testMode) return;
    let saved: { i?: unknown; done?: unknown } | null = null;
    try {
      saved = JSON.parse(safeGet(k) ?? "null");
    } catch {
      /* 손상된 저장분은 StepWizard 가 무시한다 */
    }
    if (!saved) return;
    const i0 = typeof saved.i === "number" ? saved.i : 0;
    const done0 = Array.isArray(saved.done) ? (saved.done as string[]) : [];
    const chain = samplesReady && webcamReady && holdoutReady;
    const evalLive = evaluated || evaluating || phase === "train"; // 다시 학습·채점하는 동안은 ⑤ 결과가 있는 것으로 본다
    const isDone = (key: string) =>
      key === "samples"
        ? samplesReady
        : key === "webcam"
        ? samplesReady && camShotsMet
        : key === "holdout"
        ? samplesReady && webcamReady && holdoutReady
        : key === "train"
        ? chain && phase !== "idle"
        : chain && evalLive;
    const blocked = steps.findIndex((s) =>
      s.key === "train" ? phase === "idle" : s.key === "eval" ? !evalLive : s.ready === false
    );
    const i = blocked < 0 || i0 <= blocked || (i0 >= steps.findIndex((s) => s.key === "eval") && safeGet(taskMetaKey(room, task))) ? i0 : blocked;
    const done = done0.filter(isDone);
    if (i === i0 && done.length === done0.length) return;
    safeSet(k, JSON.stringify({ i, done }));
    refocusWiz.current = navTick > 0; // 단계를 옮기다 다시 마운트했으면 새 단계 제목으로 포커스를 돌려준다
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 공용 위저드가 고친 저장분을 다시 읽게 하는 마운트·이동 뒤 동기화
    setWizRev((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 데이터가 바뀔 때마다가 아니라 마운트·단계 이동 때만 맞춘다(학습 도중 위저드를 다시 그리지 않게)
  }, [room, task, navTick, testMode]);
  useEffect(() => {
    if (!refocusWiz.current) return;
    refocusWiz.current = false;
    wizBox.current?.querySelector<HTMLElement>("h2[tabindex]")?.focus();
  }, [wizRev]);

  return (
    <StationShell room={room} state={state} pageHeader={
      <StationTitle
        step={2}
        emoji={<Search className="w-8 h-8 text-label-normal" />}
        title={pick(lang, "AI 전이학습", "AI transfer learning")}
        sub={pick(lang, "잎 또는 딸기 모델을 골라 학습하고, 그 모델로 카메라 판정을 해요", "Choose a leaf or strawberry model, train it, then judge with that model")}
        active={active}
      />
    }>

      <div className="transfer-page">
      <div className="transfer-mode-panel">
        <div className="transfer-mode-row">
        <ModelModes
          task={task}
          accuracy={modelAcc}
          exams={modelExams}
          lang={lang}
          onPick={pickTask}
          disabled={aiStatus !== "ready" || capturing || judging || running}
        />
        {aiStatus === "ready" && <span className="text-xs font-semibold text-primary-normal">{pick(lang, "준비 완료", "Ready")}</span>}
        </div>
        <p className="sr-only">
          {pick(lang, "잎 모델은 건강·병해를, 딸기 모델은 열매의 익음 3단계를 배워요. 한 모델만 학습해도 카메라 판정과 STEP 2 완료가 가능해요.", "The leaf model learns healthy vs. diseased leaves; the strawberry model learns three ripeness stages. One trained model is enough for the camera check and STEP 2 completion.")}
        </p>
        {modelAcc[task] != null && (
          <button type="button" disabled={aiStatus !== "ready" || capturing || judging || running}
            className="rounded-xl border border-inverse-bg bg-sub-normal px-4 py-2 text-sm font-bold text-label-normal disabled:opacity-50"
            onClick={() => {
              const k = transferWizardKey(room, task);
              let done: string[] = [];
              try { done = JSON.parse(safeGet(k) ?? "{}").done ?? []; } catch { /* 손상된 진행 기록은 비운다 */ }
              safeSet(k, JSON.stringify({ i: steps.length - 1, done }));
              refocusWiz.current = true;
              setWizRev((n) => n + 1);
            }}>
            {isRipeness ? pick(lang, "딸기 모델로 카메라 판정하기", "Camera check with strawberry model") : pick(lang, "잎 모델로 카메라 판정하기", "Camera check with leaf model")}
          </button>
        )}
        {/* AI 엔진 상태 배지 — 어느 단계에서든 보이게 위저드 밖에 둔다 */}
        {aiStatus === "loading" && !aiSlow && (
          <div className="rounded-xl bg-surface shadow-none px-4 py-3 text-sm font-bold text-label-alternative">
            {pick(lang, "AI 엔진 준비 중…", "Preparing the AI engine…")}
          </div>
        )}
        {/* 오래 걸리는 자리 — 이 배지가 없던 동안에는 「준비 중…」 한 줄만 남고 ① 이 영영 안 열렸다 */}
        {aiStatus === "loading" && aiSlow && (
          <div
            role="alert"
            className="rounded-xl bg-[#fffbeb] border border-[#fde68a] px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2"
          >
            <p className="text-sm font-bold text-[#B45309] flex items-center gap-2 flex-1 min-w-[240px]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {pick(
                lang,
                "AI 엔진 받아오기가 오래 걸리고 있어요. 너무 오래면 아래를 눌러 다시 받고, 계속 안 되면 선생님께 알려 주세요.",
                "The AI engine is taking a while. If it takes too long, press below to fetch it again, and tell your teacher if it keeps failing."
              )}
            </p>
            <button
              onClick={retryAi}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-label-neutral border border-line bg-surface rounded-lg px-3 py-1.5 hover:border-line"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              {pick(lang, "AI 엔진 다시 받기", "Fetch the AI engine again")}
            </button>
          </div>
        )}
        {/* 저장 모델이 있으면 ⑤·⑧·⑨의 저장 모델 안내가 할 일을 말한다 — 「다시 찍어요」와 「그대로 쓸 수 있어요」가 같이 뜨지 않게.
            savedMeta 는 AI 엔진을 받은 뒤에 채워지므로, 그 전에도 깜빡이지 않게 저장 메타를 바로 본다 */}
        {refreshLostSamples && !savedMeta && !safeGet(taskMetaKey(room, task)) && (
          <div className="rounded-xl bg-[#fffbeb] px-4 py-3 text-sm font-bold text-[#B45309] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {pick(
              lang,
              "불러온 사진이 없어요. ① 견본 데이터를 다시 불러오고, ② 내 사진도 다시 찍어요.",
              "No photos are loaded. Load step 1 (Samples) again and reshoot step 2 (My photos)."
            )}
          </div>
        )}
        {aiStatus === "error" && (
          <div className="rounded-xl bg-[#fef2f2] px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-sm font-bold text-red flex items-center gap-2 flex-1 min-w-[240px]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {pick(lang, "AI 엔진을 불러오지 못했어요. 아래를 눌러 다시 받아 보세요.", "Couldn't load the AI engine. Press below to fetch it again.")}
            </p>
            {/* retryAi 는 캐시된 로딩 프라미스를 버리고 즉시 재요청한다(위 aiSlow 배너와 같은
                버튼) — 완전 실패에서도 전체 새로고침 대신 이 자리에서 바로 재시도할 수 있다. */}
            <button
              onClick={retryAi}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-label-neutral border border-line bg-surface rounded-lg px-3 py-1.5 hover:border-line"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              {pick(lang, "AI 엔진 다시 받기", "Fetch the AI engine again")}
            </button>
          </div>
        )}

        {/* 학습·캡처·판정 실패를 침묵시키지 않는 한 줄 오류 배너 */}
        {opError && (
          <div className="rounded-xl bg-[#fef2f2] px-4 py-3 text-sm font-bold text-red flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {opError}
          </div>
        )}
      </div>

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩, 이전/다음으로 이동 (위치는 방별 저장) */}
      <div ref={wizBox}>
        <TransferWizard
          key={`${task}:${wizRev}`}
          storageKey={transferWizardKey(room, task)}
          onStepChange={() => {
            setOpError(null);
            setNavTick((n) => n + 1);
          }}
          steps={steps}
          finish={{
            href: "/control",
            label: pick(lang, "STEP 2 끝 · 실습실로 ›", "STEP 2 done · Back to the lab ›"),
            ready: taskComplete,
            hint: pick(lang, "선택한 모델의 평가와 카메라 판정을 마치면 열려요", "Opens after evaluating the selected model and its camera check"),
          }}
        />
      </div>
      </div>
    </StationShell>
  );
}
