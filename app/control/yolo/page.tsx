"use client";

// ━━━ STEP 2 — AI 비전 학습 (PC 레이아웃) ━━━
//
//   ▸ 시뮬레이션이 아니라 "진짜" 학습: 브라우저 안 TensorFlow.js 전이학습.
//     (Teachable Machine 과 같은 원리 — 파이프라인은 lib/trainer.ts)
//   ▸ 특징 추출기(MobileNet v2)는 public/models/ 셀프호스팅 — 외부 네트워크 없음.
//   ▸ 견본 이미지 출처: AI Hub 71451 「시설작물 질병 진단 이미지」 딸기(설향) 샘플의
//     YOLO 라벨 박스를 잘라낸 것 (scripts/make_train_samples.py 로 생성,
//     public/train-samples/ 에 커밋). 건강한 잎=정상(0) 박스, 병해 잎=역병·시들음병·
//     잎끝마름·황화 박스 중 증상이 또렷한 것.
//   ▸ 학습된 모델은 방 번호별 IndexedDB 저장 → STEP 4 웹캠 판정에서 재사용.
//   ▸ 화면 구성: StepWizard(공용) — 세부 단계를 한 화면에 하나씩 크게 보여준다.
//     ① 견본 데이터 → ② 웹캠 추가(선택) → ③ 학습 → ④ 홀드아웃 평가
//     → ⑤ 데이터 품질 실험(양·라벨 오염 비교) → ⑥ 판단보류 기준 실험 → ⑦ 진단
//   ▸ ⑤⑥의 비교 학습은 전부 임시 헤드로만 돈다 — ④에서 저장한 내 모델(IndexedDB)은
//     절대 덮어쓰지 않고, 숫자만 읽은 뒤 즉시 dispose 한다.
//   ▸ ④ 평가 후 방의 최고 검증 정확도를 room_scores 에 upsert — 테이블이 없는 DB는
//     조용히 건너뛴다 (lib/eduSupabase.ts 의 기능 감지 패턴).
import { memo, useCallback, useEffect, useRef, useState } from "react";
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
  addYoloQuality,
  clearYoloQuality,
  wizardKey,
} from "@/lib/sim";
import { upsertRoomScoreIfBetter } from "@/lib/eduSupabase";
import {
  LabShell,
  RoomBadge,
  ProgressBadge,
  TeacherCheckButton,
  StationTitle,
  ConceptCard,
  StepWizard,
  SupabasePanel,
  DoneBanner,
  fmtTime,
  Term,
  useRequireRoom,
  type WizardSubStep,
} from "../shared";
import {
  Camera,
  Leaf,
  CheckCircle2,
  AlertTriangle,
  Rocket,
  Target,
  Eye,
  Check,
  X,
  FlaskConical,
  Search,
  Brain,
  Smartphone,
  Video,
  VideoOff,
  Trash2,
  Database,
} from "lucide-react";

// 타입만 가져온다 — tfjs/trainer 코드는 dynamic import 로 이 페이지에서만 로드됨
type Trainer = typeof import("@/lib/trainer");
type Head = ReturnType<Trainer["createHead"]>;
type Prediction = import("@/lib/trainer").Prediction;

// glyph: 색약 학생도 구분할 수 있도록 색에 병기하는 모양 기호 (● / ▲)
const CLASS_DEFS = [
  { key: "healthy", name: "건강한 잎", color: "#2D7A5F", glyph: "●" },
  { key: "diseased", name: "병해 잎", color: "#C0392B", glyph: "▲" },
] as const;
type ClassKey = (typeof CLASS_DEFS)[number]["key"];

// 판단보류 기준 — lib/trainer.ts 의 HOLD_THRESHOLD 와 같은 값 (마무리 골든벨 8번 문항)
const HOLD_THRESHOLD = 75;
const HOLD_LABEL = "판단보류";
const MIN_PER_CLASS = 4; // 클래스당 최소 샘플 수 (이보다 적으면 학습 버튼 잠금)
const EXP_PER_CLASS = 4; // 실험 A(데이터 양) — 클래스당 이만큼만 남기고 학습
const EXP_EPOCH_MS = 150; // 비교 실험 페이싱 — 본 학습(500ms)보다 빠르게, 값은 실측치 그대로

type Phase = "idle" | "train" | "done";
// 한 epoch 의 실제 학습 기록 — 값 전부 model.fit() 콜백에서 온 실측치 (연출 없음)
// loss/valLoss 는 소수 3자리, acc/valAcc 는 % 소수 1자리로 반올림해 저장
type Curve = { epoch: number; loss: number; acc: number; valLoss?: number; valAcc?: number };
type Sample = { id: number; thumb: string; emb: Float32Array; source: "견본" | "웹캠" };
type Held = { key: ClassKey; sample: Sample };
type EvalResult = { sample: Sample; truthKey: ClassKey; pred: Prediction };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function shuffle<T>(arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ━━━ 렌더 비용이 큰 서브트리는 memo 로 분리 ━━━
//   학습 epoch·채점·타이핑 등으로 페이지가 리렌더될 때마다 썸네일 32장·recharts·
//   테이블까지 전부 다시 그리면 저사양 PC에서 눈에 띄게 버벅인다. props(배열 참조)가
//   바뀔 때만 다시 그리도록 잘라낸다.

/** 클래스별 샘플 썸네일 그리드 — samples[key] 배열이 바뀔 때만 리렌더 */
const SampleThumbGrid = memo(function SampleThumbGrid({
  list,
  name,
}: {
  list: Sample[];
  name: string;
}) {
  return (
    <div
      className="grid grid-cols-6 sm:grid-cols-8 gap-1.5 max-h-[168px] overflow-y-auto thin-scroll"
      role="region"
      aria-label={`${name} 샘플 목록`}
      tabIndex={0}
    >
      {list.map((s) => (
        <div
          key={s.id}
          className="relative rounded-sm overflow-hidden border border-brd aspect-square"
        >
          {/* 임베딩까지 끝난 실제 학습 샘플 썸네일 */}
          {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 견본/웹캠 dataURL 썸네일 */}
          <img src={s.thumb} alt="" className="w-full h-full object-cover" />
          {s.source === "웹캠" && (
            <span className="absolute bottom-0 right-0 bg-black/60 text-white text-[7px] font-bold px-0.5 rounded-tl">
              캠
            </span>
          )}
        </div>
      ))}
    </div>
  );
});

// Colab 풍 학습 곡선 2종(손실·정확도) — props(curve 참조)가 바뀔 때(=epoch 진행)만 리렌더.
// tick/margin 은 매 렌더 새 객체가 되지 않도록 모듈 상수로 둔다 (memo 무력화 방지).
const CHART_TICK = { fontSize: 10 } as const;
const CHART_MARGIN = { top: 4, right: 4, bottom: 0, left: 0 } as const;
const ACC_DOMAIN: [number, number] = [0, 100];

/** 손실 곡선 — 학습(실선)·검증(점선). 색약 대응: 색이 없어도 선 모양으로 구분된다 */
const LossChart = memo(function LossChart({ curve }: { curve: Curve[] }) {
  return (
    <ResponsiveContainer width="100%" height={168}>
      <LineChart data={curve} margin={CHART_MARGIN}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="epoch" tick={CHART_TICK} />
        <YAxis tick={CHART_TICK} width={32} />
        <Tooltip />
        <Line type="monotone" dataKey="loss" name="학습 loss" stroke="#C0392B" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="valLoss" name="검증 loss" stroke="#E08E79" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
});

/** 정확도 곡선 — 학습(실선)·검증(점선), 0~100% 고정 축 */
const AccChart = memo(function AccChart({ curve }: { curve: Curve[] }) {
  return (
    <ResponsiveContainer width="100%" height={168}>
      <LineChart data={curve} margin={CHART_MARGIN}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="epoch" tick={CHART_TICK} />
        <YAxis tick={CHART_TICK} width={32} domain={ACC_DOMAIN} />
        <Tooltip />
        <Line type="monotone" dataKey="acc" name="학습 acc" stroke="#2D7A5F" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="valAcc" name="검증 acc" stroke="#4ECAA0" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
});

/** Colab 풍 epoch 로그 — curve 에서 그대로 유도해 그린다 (별도 상태 없음, 실측값 그대로) */
const EpochLogPanel = memo(function EpochLogPanel({
  curve,
  total,
}: {
  curve: Curve[];
  total: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  // 새 epoch 줄이 붙을 때마다 맨 아래로 자동 스크롤
  useEffect(() => {
    const el = boxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [curve]);
  return (
    <div
      ref={boxRef}
      role="log"
      aria-label="epoch별 학습 로그"
      tabIndex={0}
      className="mt-3 rounded-lg bg-[#20272A] text-[#D8E2DB] font-mono text-[11px] leading-[18px] px-3 py-2.5 max-h-[132px] overflow-auto thin-scroll whitespace-pre"
    >
      {curve.map((p) => (
        <div key={p.epoch}>
          {`Epoch ${p.epoch}/${total} — loss ${p.loss.toFixed(3)} — acc ${p.acc.toFixed(1)}%` +
            (p.valLoss != null && p.valAcc != null
              ? ` — val_loss ${p.valLoss.toFixed(3)} — val_acc ${p.valAcc.toFixed(1)}%`
              : "")}
        </div>
      ))}
    </div>
  );
});

/** 채점 결과 썸네일 그리드 — evalResults 배열이 바뀔 때만 리렌더 */
const EvalResultsGrid = memo(function EvalResultsGrid({
  results,
}: {
  results: EvalResult[];
}) {
  return (
    <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 mb-4">
      {results.map((r, i) => {
        const ok = (r.truthKey === "healthy") === (r.pred.classIdx === 0);
        return (
          <div key={i} className="relative rounded-md overflow-hidden border border-brd aspect-square">
            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 썸네일 */}
            <img src={r.sample.thumb} alt="" className="w-full h-full object-cover" />
            <span
              className={`absolute top-0.5 left-0.5 rounded-full bg-white/90 p-0.5 ${
                ok ? "text-g1" : "text-red"
              }`}
            >
              {ok ? (
                <Check className="w-3.5 h-3.5" strokeWidth={3} />
              ) : (
                <X className="w-3.5 h-3.5" strokeWidth={3} />
              )}
            </span>
            {r.pred.hold && (
              <span className="absolute bottom-0 inset-x-0 bg-[#B45309]/90 text-white text-[7px] font-bold text-center leading-3">
                {HOLD_LABEL}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
});


/** 비교 실험 결과 — 기준(전체 데이터)과 실험 조건의 검증 정확도를 나란히 (전부 실측치) */
function CompareStat({
  baseLabel,
  baseAcc,
  expLabel,
  expAcc,
}: {
  baseLabel: string;
  baseAcc: number;
  expLabel: string;
  expAcc: number;
}) {
  const delta = Math.round((baseAcc - expAcc) * 10) / 10;
  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-3 max-w-md">
        <div className="rounded-xl bg-bg-main p-4">
          <p className="text-xs font-bold text-txt3">{baseLabel}</p>
          <p className="text-3xl font-extrabold text-g1 leading-none mt-1.5">{baseAcc}%</p>
        </div>
        <div className="rounded-xl bg-bg-main p-4">
          <p className="text-xs font-bold text-txt3">{expLabel}</p>
          <p className="text-3xl font-extrabold text-txt2 leading-none mt-1.5">{expAcc}%</p>
        </div>
      </div>
      <p className="text-xs text-txt3 mt-2">
        {delta > 0
          ? `이번 실험에서는 검증 정확도가 ${delta}%p 떨어졌어요.`
          : delta < 0
          ? `이번 실험에서는 오히려 ${Math.abs(delta)}%p 올랐어요 — 무작위로 뽑다 보면 이런 판도 나와요. 다시 돌려 보세요.`
          : "이번 실험에서는 점수가 같았어요 — 다시 돌리면 달라질 수 있어요."}
      </p>
    </div>
  );
}

// ━━━ 단계를 떠나면 웹캠을 끈다 ━━━
//   위저드는 단계 내용만 갈아끼우고 페이지는 그대로 마운트돼 있다. 그래서 웹캠 단계를
//   벗어나도 <video> 만 사라지고 MediaStream 은 살아 있어, 카메라 표시등이 계속 켜진 채
//   남는다(학생은 껐다고 생각한다). 이 컴포넌트가 단계 언마운트에 맞춰 스트림을 끊는다.
function StopWebcamOnLeave({ stop }: { stop: () => void }) {
  const ref = useRef(stop);
  useEffect(() => {
    ref.current = stop;
  }, [stop]);
  // 언마운트(= 단계 이탈·페이지 이동) 시점에만 끈다
  useEffect(() => () => ref.current(), []);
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
const diagFormat = (k: string, v: unknown) =>
  k === "created_at" ? fmtTime(v) : k === "confidence" ? `${v}%` : String(v ?? "—");

export default function YoloStationPage() {
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const active = state.stations.yolo.active;

  // ── AI 엔진(특징 추출기) ──
  const trainerRef = useRef<Trainer | null>(null);
  const [aiStatus, setAiStatus] = useState<"loading" | "ready" | "error">("loading");

  // ── ① 샘플 수집 ──
  const [samples, setSamples] = useState<Record<ClassKey, Sample[]>>({
    healthy: [],
    diseased: [],
  });
  const [loadingCls, setLoadingCls] = useState<ClassKey | null>(null);
  const [loadProgress, setLoadProgress] = useState<[number, number]>([0, 0]);
  // 견본 로드 상태 — 네트워크 순단으로 일부만 로드되면 "partial"로 두고 이어받기 허용.
  // manifest 장수를 전부 채웠을 때만 "done"(버튼 잠금) 판정한다.
  const [bundled, setBundled] = useState<Record<ClassKey, "none" | "partial" | "done">>({
    healthy: "none",
    diseased: "none",
  });
  // 학습·캡처·판정 실패를 침묵시키지 않기 위한 한 줄 오류 배너
  const [opError, setOpError] = useState<string | null>(null);
  const idSeq = useRef(0);

  // ── 웹캠 캡처 ──
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [webcam, setWebcam] = useState<"off" | "on" | "error">("off");
  // 첫 프레임이 실제로 도착했는지 — 도착 전에 캡처하면 빈 화면이 찍히므로 버튼을 잠근다
  const [camReady, setCamReady] = useState(false);
  const [capturing, setCapturing] = useState(false);

  // ── ② 학습 ──
  const [epochs, setEpochs] = useState(15);
  // 이번 모델이 실제로 학습한 epoch — 학습 완료 후 슬라이더를 미리 움직여도(다음 실험
  // 준비) 실험 기록·저장 메타는 이 스냅샷 값으로 남는다
  const trainedEpochs = useRef(epochs);
  const [phase, setPhase] = useState<Phase>("idle");
  const [curve, setCurve] = useState<Curve[]>([]);
  // 로그의 "Epoch n/총횟수" 표기용 — 학습 시작 시점의 epoch 스냅샷 (렌더에서 ref를 읽지 않기 위한 상태)
  const [curveTotal, setCurveTotal] = useState(epochs);
  const headRef = useRef<Head | null>(null);
  // 홀드아웃 분할 고정 — 같은 샘플 구성(sig)이면 같은 시험 문제(heldIds)를 재사용한다.
  // epoch 5/15/30 비교 미션이 같은 문제로 채점되고, 학습 중 val 곡선과 ④ 홀드아웃
  // 평가가 정확히 같은 문제를 쓰게 된다. 샘플이 바뀌면(추가·비우기) 새로 뽑는다.
  const splitRef = useRef<{ sig: string; heldIds: Set<number> } | null>(null);
  const [holdout, setHoldout] = useState<Held[]>([]);
  const [trainCount, setTrainCount] = useState(0);
  const runId = useRef(0);

  // ── ③ 평가 ──
  const [evaluating, setEvaluating] = useState(false);
  const [evaluated, setEvaluated] = useState(false);
  const [evalResults, setEvalResults] = useState<EvalResult[]>([]);
  const [finalAcc, setFinalAcc] = useState<number | null>(null);

  // ── ⑤ 데이터 품질 실험 (임시 헤드로만 학습 — 저장 모델은 안 건드림) ──
  const [expPhase, setExpPhase] = useState<null | "A" | "B">(null);
  const [expProgress, setExpProgress] = useState<[number, number]>([0, 0]);
  const [expA, setExpA] = useState<{ acc: number } | null>(null);
  const [expB, setExpB] = useState<{ acc: number; nBad: number; thumbs: string[] } | null>(
    null
  );

  // ── ⑥ 판단보류 기준 실험 (④ 홀드아웃 결과를 기준만 바꿔 다시 채점) ──
  const [threshold, setThreshold] = useState(HOLD_THRESHOLD);
  const [thresholdMoved, setThresholdMoved] = useState(false);

  // ── 리더보드 — 이번 평가로 방 최고 기록이 실제로 올라갔을 때만 true ──
  const [scorePosted, setScorePosted] = useState(false);

  // ── ⑦ 진단 체험 ──
  const [judging, setJudging] = useState(false);
  const [lastDiagThumb, setLastDiagThumb] = useState<string | null>(null);
  // 이 PC 에 저장된 모델 정보 (새로 고침 뒤 화면 상태와 실제를 구분하기 위해)
  const [savedMeta, setSavedMeta] = useState<{ accuracy: number } | null>(null);

  const ensureTrainer = useCallback(async (): Promise<Trainer> => {
    if (!trainerRef.current) {
      // tfjs(약 1MB gzip)는 이 페이지에 처음 들어왔을 때만 별도 청크로 로드
      trainerRef.current = await import("@/lib/trainer");
    }
    return trainerRef.current;
  }, []);

  // 마운트 시 특징 추출기 준비 (셀프호스팅 /models/ 에서 로드 — 외부 요청 없음)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const t = await ensureTrainer();
        // 이전에 학습해 저장해 둔 모델이 있는지 먼저 확인한다 (새로 고침 복귀용)
        if (alive) setSavedMeta(t.getMeta(room));
        await t.loadExtractor();
        if (alive) setAiStatus("ready");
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
  }, [ensureTrainer, room]);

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

  const running =
    phase === "train" || evaluating || loadingCls !== null || expPhase !== null;
  const totalSamples = samples.healthy.length + samples.diseased.length;
  const canTrain =
    aiStatus === "ready" &&
    !running &&
    CLASS_DEFS.every((c) => samples[c.key].length >= MIN_PER_CLASS);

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
      const files = manifest[key] ?? [];
      total = files.length;
      setLoadProgress([loaded, total]);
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
      setOpError("견본을 불러오지 못했어요 — 네트워크를 확인하고 다시 눌러보세요.");
    }
    setLoadingCls(null);
  };

  const clearClass = (key: ClassKey) => {
    if (running) return;
    setSamples((s) => ({ ...s, [key]: [] }));
    setBundled((b) => ({ ...b, [key]: "none" }));
    setPhase("idle");
    // 지워진 샘플 기준의 옛 시험 문제·성적이 남지 않도록 평가 상태도 초기화
    setHoldout([]);
    setEvalResults([]);
    setEvaluated(false);
    setFinalAcc(null);
    setExpA(null);
    setExpB(null);
    setScorePosted(false);
  };

  // ━━━ 웹캠 켜기/끄기/캡처 ━━━
  const stopWebcam = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setWebcam("off");
    setCamReady(false);
  };

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
      });
      // USB가 뽑히는 등 트랙이 끊기면(수동 stop()은 ended를 발생시키지 않음) 웹캠을 정리
      stream.getVideoTracks().forEach((tr) => {
        tr.onended = () => stopWebcam();
      });
      streamRef.current = stream;
      setWebcam("on");
    } catch {
      setWebcam("error");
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
      const thumb = canvas.toDataURL("image/jpeg", 0.85);
      setSamples((s) => ({
        ...s,
        [key]: [...s[key], { id: ++idSeq.current, thumb, emb, source: "웹캠" }],
      }));
    } catch {
      setOpError("웹캠 캡처에 실패했어요 — 다시 눌러보세요.");
    }
    setCapturing(false);
  };

  // ━━━ ② 학습 — 임베딩 위 dense 헤드를 model.fit() 으로 진짜 학습 ━━━
  const train = async () => {
    if (!canTrain) return;
    const my = ++runId.current;
    const alive = () => my === runId.current;
    const t = await ensureTrainer();

    setPhase("train");
    setOpError(null);
    setCurve([]);
    setEvalResults([]);
    setEvaluated(false);
    setFinalAcc(null);
    setExpA(null); // 비교 실험 결과는 기준(이번 모델)이 바뀌면 무효
    setExpB(null);
    setScorePosted(false);
    clearYoloTests(room); // 혼동행렬은 "이번 모델"의 성적표만 담는다

    // 홀드아웃 분리 — 클래스별 25%(최소 2장)는 학습에 안 쓰고 시험용으로 숨겨둔다.
    // 샘플 구성이 그대로면 지난 학습과 같은 분할을 재사용한다 (고정 홀드아웃).
    const sig = CLASS_DEFS.map((c) => samples[c.key].map((s) => s.id).join(".")).join("|");
    let heldIds = splitRef.current?.sig === sig ? splitRef.current.heldIds : null;
    if (!heldIds) {
      const ids = new Set<number>();
      CLASS_DEFS.forEach((cls) => {
        const pool = shuffle(samples[cls.key]);
        const nHold = Math.min(
          Math.max(2, Math.floor(pool.length * 0.25)),
          pool.length - MIN_PER_CLASS + 1
        );
        pool.slice(0, nHold).forEach((s) => ids.add(s.id));
      });
      heldIds = ids;
      splitRef.current = { sig, heldIds: ids };
    }
    // 분할 적용 — 홀드아웃 샘플은 학습 데이터에 절대 넣지 않고, fit 의 검증
    // 데이터(val 곡선)와 ④ 홀드아웃 평가에만 쓴다
    const held: Held[] = [];
    const trainEmb: Float32Array[] = [];
    const trainLabels: number[] = [];
    const valEmb: Float32Array[] = [];
    const valLabels: number[] = [];
    CLASS_DEFS.forEach((cls, idx) => {
      samples[cls.key].forEach((s) => {
        if (heldIds!.has(s.id)) {
          held.push({ key: cls.key, sample: s });
          valEmb.push(s.emb);
          valLabels.push(idx);
        } else {
          trainEmb.push(s.emb);
          trainLabels.push(idx);
        }
      });
    });

    trainedEpochs.current = epochs; // 지금 슬라이더 값으로 학습 — 기록·저장 메타도 이 값
    setCurveTotal(epochs);

    try {
      const head = t.createHead();
      try {
        await t.trainHead(
          head,
          trainEmb,
          trainLabels,
          epochs,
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
        return;
      }
      // dispose()만으로는 옵티마이저 변수(adam 모멘트)가 안 지워져 재학습마다 텐서가 샌다
      if (headRef.current) t.disposeHead(headRef.current);
      headRef.current = head;
      setHoldout(shuffle(held));
      setTrainCount(trainEmb.length);
      setPhase("done");
    } catch {
      if (alive()) {
        setPhase("idle");
        setOpError("학습이 중단됐어요 — 다시 시도해 보세요.");
      }
    }
  };

  // ━━━ ③ 홀드아웃 평가 — 혼동행렬 + 정확도, 모델 저장, 스테이션 연결 ━━━
  const evaluate = async () => {
    const head = headRef.current;
    if (!head || evaluating || holdout.length === 0) return;
    const my = ++runId.current;
    const alive = () => my === runId.current;
    const t = await ensureTrainer();

    setEvaluating(true);
    setOpError(null);
    setEvalResults([]);
    setScorePosted(false);
    clearYoloTests(room);
    try {
      let correct = 0;
      const results: EvalResult[] = [];
      for (const { key, sample } of holdout) {
        const pred = await t.predictEmbedding(head, sample.emb);
        if (!alive()) return;
        const truth = key === "healthy" ? ("건강" as const) : ("병" as const);
        const predLabel = pred.classIdx === 0 ? ("건강" as const) : ("병" as const);
        addYoloTest(room, { truth, pred: predLabel });
        if (truth === predLabel) correct++;
        results.push({ sample, truthKey: key, pred });
        setEvalResults([...results]);
        await sleep(180); // 한 장씩 채점되는 게 보이도록
      }
      // 소수 1자리 — 학습 곡선의 검증(val_acc) 마지막 값과 같은 문제·같은 정밀도로
      // 표기해, 두 화면의 숫자가 눈으로도 일치하게 한다 (예: 87.5%)
      const accuracy = Math.round((correct / holdout.length) * 1000) / 10;
      setFinalAcc(accuracy);
      addYoloRun(room, { epoch: trainedEpochs.current, accuracy }); // 실험 로그 (epoch별 비교)
      try {
        // 방 번호별 IndexedDB 저장 — STEP 4(웹캠)에서 이 모델을 다시 불러 쓴다
        // (IndexedDB 가 막힌 PC 도 같은 탭이면 trainer 의 메모리 폴백으로 이어진다)
        await t.saveHead(room, head, {
          classNames: CLASS_DEFS.map((c) => c.name),
          accuracy,
          samples: trainCount,
          epochs: trainedEpochs.current,
          savedAt: new Date().toISOString(),
        });
      } catch {
        /* IndexedDB 저장 실패 — STEP 4 는 메모리 폴백/안내 문구로 이어진다 */
      }
      activateStation(room, "yolo", { accuracy, images: totalSamples });
      setEvaluated(true);
      // 방의 최고 기록일 때만 리더보드(room_scores)에 upsert — 테이블이 없는 DB나
      // 네트워크 실패는 helper 가 조용히 false 를 돌려준다 (오류 UI 없음, 수업 흐름 우선)
      const posted = await upsertRoomScoreIfBetter(
        parseInt(room, 10),
        accuracy,
        trainCount
      );
      if (posted && alive()) setScorePosted(true);
    } catch {
      if (alive()) setOpError("채점 중 문제가 생겼어요 — 다시 시도해 보세요.");
    } finally {
      setEvaluating(false);
    }
  };

  // ━━━ ⑤ 데이터 품질 실험 — 같은 홀드아웃(시험 문제)으로 조건만 바꿔 다시 학습 ━━━
  //   ▸ mode "A": 학습 데이터를 클래스당 EXP_PER_CLASS 장만 남긴다 (데이터 양)
  //   ▸ mode "B": 무작위 nBad 장의 라벨을 반대로 뒤집는다 (라벨 오염) — 이 실험
  //     안에서만 뒤집을 뿐, 진짜 샘플·저장 모델(IndexedDB)은 절대 바꾸지 않는다
  //   ▸ 임시 헤드로만 학습하고 숫자만 읽은 뒤 즉시 dispose — ④의 내 모델은 그대로
  const runQualityExp = async (mode: "A" | "B", nBad = 0) => {
    const heldIds = splitRef.current?.heldIds;
    if (!evaluated || running || !heldIds || finalAcc == null) return;
    const my = ++runId.current;
    const alive = () => my === runId.current;
    const t = await ensureTrainer();

    setExpPhase(mode);
    setOpError(null);
    const epochsUsed = trainedEpochs.current; // 본 학습과 같은 반복 횟수로 공정 비교
    setExpProgress([0, epochsUsed]);

    // ④와 정확히 같은 분할 — 홀드아웃은 그대로 시험 문제로만 쓴다
    const valEmb: Float32Array[] = [];
    const valLabels: number[] = [];
    const pool: { emb: Float32Array; label: number; thumb: string }[] = [];
    CLASS_DEFS.forEach((cls, idx) => {
      samples[cls.key].forEach((s) => {
        if (heldIds.has(s.id)) {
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
      // 실험 A — 클래스당 EXP_PER_CLASS 장만 무작위로 남긴다 (홀드아웃은 이미 제외됨)
      picked = CLASS_DEFS.flatMap((_, idx) =>
        shuffle(pool.filter((p) => p.label === idx)).slice(0, EXP_PER_CLASS)
      );
    } else {
      // 실험 B — 무작위 nBad 장의 라벨을 반대로 (0↔1)
      const bad = new Set(shuffle(pool).slice(0, nBad));
      badThumbs = [...bad].map((p) => p.thumb);
      picked = pool.map((p) => (bad.has(p) ? { ...p, label: 1 - p.label } : p));
    }

    const head = t.createHead();
    try {
      const last = await t.trainHead(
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
      const acc = last.valAcc != null ? +(last.valAcc * 100).toFixed(1) : null;
      if (alive() && acc != null) {
        if (mode === "A") {
          setExpA({ acc });
          addYoloQuality(room, {
            kind: "양",
            detail: `클래스당 ${EXP_PER_CLASS}장`,
            baseAcc: finalAcc,
            expAcc: acc,
            at: new Date().toISOString(),
          });
        } else {
          setExpB({ acc, nBad, thumbs: badThumbs });
          addYoloQuality(room, {
            kind: "라벨",
            detail: `라벨 ${nBad}장 오염`,
            baseAcc: finalAcc,
            expAcc: acc,
            at: new Date().toISOString(),
          });
        }
      }
    } catch {
      if (alive()) setOpError("비교 학습이 중단됐어요 — 다시 시도해 보세요.");
    } finally {
      // 임시 헤드는 옵티마이저 변수까지 즉시 해제 — ④에서 저장한 headRef 는 그대로
      t.disposeHead(head);
      if (alive()) setExpPhase(null);
    }
  };

  // ━━━ ⑦ 진단 체험 — 시험 문제 중 한 장을 무작위로 진단해 DB 에 기록 ━━━
  const diagnose = async () => {
    const head = headRef.current;
    if (!head || judging || holdout.length === 0) return;
    setJudging(true);
    setOpError(null);
    try {
      const t = await ensureTrainer();
      const { sample } = holdout[Math.floor(Math.random() * holdout.length)];
      const pred = await t.predictEmbedding(head, sample.emb);
      const label = pred.hold
        ? HOLD_LABEL
        : pred.classIdx === 0
        ? "건강한 잎"
        : "병해 의심";
      insertDiagnosis(room, { crop: "딸기", label, confidence: pred.confidence });
      setLastDiagThumb(sample.thumb);
    } catch {
      setOpError("판정에 실패했어요 — 다시 눌러보세요.");
    }
    setJudging(false);
  };

  const lastDiag = state.diagnoses[state.diagnoses.length - 1];
  const lastLoss = curve.length ? curve[curve.length - 1].loss : 0;
  const lastAcc = curve.length ? curve[curve.length - 1].acc : 0;
  // 대표 숫자는 검증(홀드아웃) 정확도 — 훈련 정확도는 외운 문제 점수라 부풀 수 있다
  const lastValAcc = curve.length ? curve[curve.length - 1].valAcc ?? null : null;

  // 혼동행렬 집계 (병=양성) — 행=실제, 열=AI 판정
  const tests = state.yolo_tests;
  const TP = tests.filter((t) => t.truth === "병" && t.pred === "병").length;
  const FP = tests.filter((t) => t.truth === "건강" && t.pred === "병").length; // 오탐
  const FN = tests.filter((t) => t.truth === "병" && t.pred === "건강").length; // 놓침
  const TN = tests.filter((t) => t.truth === "건강" && t.pred === "건강").length;
  const precision = TP + FP > 0 ? Math.round((TP / (TP + FP)) * 100) : null;
  const holdCount = evalResults.filter((r) => r.pred.hold).length;

  const samplesReady = CLASS_DEFS.every((c) => samples[c.key].length >= MIN_PER_CLASS);

  // ⑤ 게이트 — 실험 A 를 한 번이라도 돌렸는가 (기록은 방별 스토어에 저장 → 새로고침에도 유지)
  const qualityRuns = state.yolo_quality ?? [];
  const qualityDone = qualityRuns.some((q) => q.kind === "양");

  // ⑥ 판단보류 기준 실험 — ④ 홀드아웃 평가에서 내 모델이 실제로 낸 장별 신뢰도
  // (evalResults의 pred.confidence)를 기준(threshold)만 바꿔 다시 채점한다
  const thresholdStats = (() => {
    if (evalResults.length === 0) return null;
    const total = evalResults.length;
    const judged = evalResults.filter((r) => r.pred.confidence >= threshold);
    const correct = judged.filter(
      (r) => (r.truthKey === "healthy") === (r.pred.classIdx === 0)
    ).length;
    return {
      total,
      judged: judged.length,
      coverage: Math.round((judged.length / total) * 100),
      accJudged:
        judged.length > 0 ? Math.round((correct / judged.length) * 1000) / 10 : null,
    };
  })();

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 견본 데이터 불러오기 ──
    {
      key: "samples",
      label: "견본 데이터",
      title: "견본 데이터 불러오기",
      sub: "사진을 클래스 상자에 넣어 정답을 붙여요 — 이게 라벨링이에요",
      ready: samplesReady,
      readyHint: `클래스마다 샘플을 ${MIN_PER_CLASS}장 이상 모으면 다음으로 갈 수 있어요.`,
      content: (
        <div className="space-y-5">
          <ConceptCard emoji={<Brain className="w-5 h-5 text-g1" />} title="이번엔 진짜 학습이에요 — 전이학습">
            이미 수백만 장으로 공부한 <b>MobileNet</b>이 사진의 특징을{" "}
            <Term
              word="임베딩"
              desc="사진을 AI가 이해할 수 있는 숫자 목록(여기선 1,280개)으로 바꾼 거예요. 비슷한 사진은 비슷한 숫자가 나와요."
            />
            (숫자 1,280개)으로 바꿔주면, 그 위에 우리만의 작은 판별기를{" "}
            <Term
              word="epoch"
              desc="AI에게 정답 사진을 여러 번 반복해서 보여주는 그 반복 횟수예요."
            />
             만큼 반복 학습시켜요. 그래서 견본 30여 장으로도 학습이 돼요 —{" "}
            <b>전이학습(transfer learning)</b>, Teachable Machine 과 같은 원리예요. 학습은
            전부 <b>이 컴퓨터 안</b>에서 돌고, 사진은 어디로도 전송되지 않아요.
          </ConceptCard>

          <p className="text-sm sm:text-base text-txt2">
            사진을 클래스 상자에 넣는 일이 곧{" "}
            <Term
              word="라벨링"
              desc="이 사진의 정답(클래스)이 무엇인지 AI에게 알려주는 작업이에요."
            />
            이에요. 클래스마다 <b>{MIN_PER_CLASS}장 이상</b> 모아주세요.
          </p>

          <div className="grid sm:grid-cols-2 gap-5 items-start">
            {CLASS_DEFS.map((cls) => {
              const list = samples[cls.key];
              const loading = loadingCls === cls.key;
              const bundledState = bundled[cls.key];
              return (
                <div
                  key={cls.key}
                  className="bg-bg-card rounded-2xl border-2 p-5 shadow-sm"
                  style={{ borderColor: cls.color }}
                >
                  <div className="flex items-center gap-2.5 mb-3">
                    <span
                      className="w-7 h-7 rounded-lg shrink-0 flex items-center justify-center text-xs leading-none text-white"
                      style={{ background: cls.color }}
                    >
                      {cls.glyph}
                    </span>
                    <span className="text-base sm:text-lg font-extrabold">{cls.name}</span>
                    <span className="text-sm font-bold text-txt3 ml-auto">{list.length}장</span>
                    {list.length > 0 && (
                      <button
                        onClick={() => clearClass(cls.key)}
                        disabled={running}
                        aria-label={`${cls.name} 샘플 비우기`}
                        className="text-txt3 hover:text-red disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <button
                    onClick={() => loadBundled(cls.key)}
                    disabled={aiStatus !== "ready" || running || bundledState === "done"}
                    aria-label={`${cls.name} 견본 불러오기`}
                    className="w-full inline-flex items-center justify-center gap-2 bg-bg-main border-2 border-brd text-txt2 font-extrabold text-sm px-4 py-3 rounded-xl disabled:opacity-50 hover:border-g3 mb-3"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    {loading
                      ? `임베딩 추출 중… ${loadProgress[0]}/${loadProgress[1]}`
                      : bundledState === "done"
                      ? "견본 불러오기 완료"
                      : bundledState === "partial"
                      ? "일부만 불러왔어요 — 다시 눌러 이어받기"
                      : "견본 불러오기 (딸기 잎 16장)"}
                  </button>

                  {list.length > 0 && <SampleThumbGrid list={list} name={cls.name} />}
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
      label: "웹캠 추가",
      optional: true,
      title: "웹캠으로 내 데이터 추가",
      sub: "내가 직접 찍은 사진을 학습 데이터에 더해요. 이 단계는 건너뛰어도 돼요.",
      content: (
        <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm max-w-2xl">
          <StopWebcamOnLeave stop={stopWebcam} />
          <p className="text-sm text-txt2 mb-3 flex items-center gap-1.5">
            <Video className="w-4 h-4 shrink-0" /> 지금까지 모은 샘플:{" "}
            {CLASS_DEFS.map((cls, i) => (
              <span key={cls.key} className="font-bold">
                {i > 0 && " · "}
                {cls.name} {samples[cls.key].length}장
              </span>
            ))}
          </p>
          {webcam === "off" && (
            <button
              onClick={startWebcam}
              disabled={running}
              className="text-sm font-extrabold text-txt2 border-2 border-brd rounded-xl px-5 py-3 hover:border-g3 disabled:opacity-50"
            >
              웹캠 켜기
            </button>
          )}
          {webcam === "error" && (
            <p className="text-sm text-red font-bold">
              웹캠을 열 수 없어요 — 권한을 확인하거나 견본만으로 진행해요.
            </p>
          )}
          {webcam === "on" && (
            <>
              <video
                ref={attachVideo}
                autoPlay
                playsInline
                muted
                onLoadedData={() => setCamReady(true)} // 첫 프레임 도착 → 캡처 버튼 활성화
                aria-label="웹캠 미리보기"
                className="w-full rounded-xl border border-brd bg-black aspect-video object-cover mb-3"
              />
              <p className="text-xs text-txt3 mb-3">
                같은 잎을 같은 각도로 여러 장 찍으면 정확도가 부풀어요. 잎과 각도를
                바꿔 가며 찍어요.
              </p>
              <div className="flex flex-wrap gap-2">
                {CLASS_DEFS.map((cls) => (
                  <button
                    key={cls.key}
                    onClick={() => captureTo(cls.key)}
                    disabled={running || capturing || !camReady}
                    className="flex-1 text-sm font-extrabold text-white rounded-xl px-3 py-3 disabled:opacity-50"
                    style={{ background: cls.color }}
                  >
                    {cls.glyph} {cls.name}으로 캡처
                  </button>
                ))}
                <button
                  onClick={stopWebcam}
                  aria-label="웹캠 끄기"
                  className="text-txt3 border border-brd rounded-xl px-3 py-3 hover:border-g3"
                >
                  <VideoOff className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      ),
    },

    // ── ③ 학습 ──
    {
      key: "train",
      label: "학습",
      title: "학습",
      sub: "검증용으로 숨겨둔 사진은 빼고, 나머지 사진으로만 모델을 학습시켜요",
      ready: phase === "done",
      readyHint: "학습을 마치면 다음으로 갈 수 있어요.",
      content: (
        <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
          <div className="max-w-xl">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-sm sm:text-base font-bold">반복 횟수 (epoch)</span>
              <span className="text-xl font-extrabold text-g1">{epochs}</span>
            </div>
            <input
              type="range" min={5} max={30} value={epochs}
              disabled={running}
              aria-label="반복 횟수 epoch (5~30회)"
              onChange={(e) => setEpochs(+e.target.value)}
              className="w-full accent-g1 mb-2"
            />
            <p className="text-sm text-txt3 mb-4">
              샘플의 25%는 시험용으로 <b>숨겨두고(홀드아웃)</b> 나머지로만 학습해요. 숨긴
              문제로는 epoch마다 <b>검증(val) 점수</b>만 매겨요. 많이 반복할수록 좋아지지만{" "}
              <b>어느 순간부터 거의 안 올라요(수확체감)</b>.
            </p>

            <button
              onClick={train}
              disabled={!canTrain}
              className="w-full inline-flex items-center justify-center gap-2 bg-g1 text-white font-extrabold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50"
            >
              {phase === "train" ? (
                `학습 중… epoch ${curve.length}/${epochs}`
              ) : phase === "done" ? (
                "다시 학습"
              ) : (
                <>
                  <Rocket className="w-4 h-4 shrink-0" /> 학습 시작
                </>
              )}
            </button>
            {!canTrain && phase === "idle" && aiStatus === "ready" && !running && (
              <p className="text-xs text-txt3 mt-2">
                클래스마다 샘플을 {MIN_PER_CLASS}장 이상 모으면 시작할 수 있어요. (견본
                데이터 단계에서 불러올 수 있어요)
              </p>
            )}
          </div>

          {/* 진행 그래프·로그 — 전부 model.fit() 콜백의 진짜 loss/accuracy */}
          {curve.length > 0 && (
            <div className="mt-6">
              {/* 대표 숫자는 검증(홀드아웃) 정확도 — 훈련 정확도는 참고용으로 작게 */}
              <div className="flex flex-wrap items-end gap-x-8 gap-y-2 mb-2">
                <div>
                  <p className="text-xs font-bold text-txt3">검증(홀드아웃) 정확도</p>
                  <p className="text-4xl sm:text-5xl font-extrabold text-g1 leading-none mt-1">
                    {lastValAcc != null ? `${lastValAcc}%` : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-txt3">훈련 정확도</p>
                  <p className="text-xl font-extrabold text-txt2 leading-none mt-1">{lastAcc}%</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-txt3">손실(loss)</p>
                  <p className="text-xl font-extrabold text-red leading-none mt-1">{lastLoss}</p>
                </div>
              </div>
              <p className="text-xs text-txt3 leading-relaxed mb-4">
                연습에 쓴 사진은 모델이 외울 수 있어서 훈련 정확도는 100%까지 오르기도
                해요. 진짜 실력은 학습에 쓰지 않은 검증 사진 점수로 봐요.
              </p>

              <div className="flex items-center justify-between text-[11px] mb-1 px-0.5">
                <span className="font-bold text-txt2">학습 곡선</span>
                <span className="text-txt3">실선 학습 · 점선 검증(홀드아웃)</span>
              </div>
              {/* < sm: 두 차트를 세로로 쌓아 각 곡선이 온전한 폭으로 읽히게 한다 */}
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
                <div>
                  <p className="text-xs font-bold text-txt3 px-0.5">손실(loss) 곡선</p>
                  <LossChart curve={curve} />
                </div>
                <div>
                  <p className="text-xs font-bold text-txt3 px-0.5">정확도(acc) 곡선</p>
                  <AccChart curve={curve} />
                </div>
              </div>
              <EpochLogPanel curve={curve} total={curveTotal} />
              <p className="text-xs text-txt3 mt-1.5">
                학습이 잘 되면 손실은 줄고 정확도는 올라요. 모든 값은{" "}
                <b>model.fit()이 방금 계산한 실제 숫자</b>예요.
              </p>
            </div>
          )}
          {phase === "done" && (
            <p className="text-sm text-g1 font-bold mt-4 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> 학습 완료! 다음 단계에서
              숨겨둔 시험 문제로 실력을 확인해요.
            </p>
          )}
        </div>
      ),
    },

    // ── ④ 홀드아웃 평가 ──
    {
      key: "eval",
      label: "홀드아웃 평가",
      title: "홀드아웃 평가",
      sub: "학습에 쓰지 않은 시험 문제로 모델의 진짜 실력을 확인해요",
      ready: evaluated,
      readyHint: "홀드아웃 테스트를 마치면 다음으로 갈 수 있어요.",
      content:
        phase !== "done" ? (
          <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
            <p className="text-sm sm:text-base text-txt3">
              먼저 학습 단계를 마치면, 학습에 <b>안 쓴</b> 문제로 시험을 볼 수 있어요.
              공부한 문제로 시험 보면 반칙이니까요.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
              <p className="text-sm sm:text-base text-txt2 mb-3">
                숨겨둔 시험 문제 <b>{holdout.length}장</b>을 AI가 한 장씩 판정해요. 정답은
                우리만 알아요.
              </p>
              <button
                onClick={evaluate}
                disabled={evaluating}
                className="w-full max-w-xl inline-flex items-center justify-center gap-2 bg-g3 text-g1 font-extrabold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50 mb-4"
              >
                <FlaskConical className="w-4 h-4 shrink-0" />
                {evaluating
                  ? `채점 중… ${evalResults.length}/${holdout.length}`
                  : evaluated
                  ? "다시 채점하기"
                  : "홀드아웃 테스트 시작"}
              </button>

              {evalResults.length > 0 && <EvalResultsGrid results={evalResults} />}

              {tests.length > 0 && (
                <>
                  {/* 대표 숫자 — 학습 곡선의 검증(val) 마지막 값과 같은 문제·같은 점수 */}
                  {finalAcc != null && (
                    <div className="mb-4">
                      <p className="text-xs font-bold text-txt3">검증(홀드아웃) 정확도</p>
                      <p className="text-5xl font-extrabold text-g1 leading-none mt-1">
                        {finalAcc}%
                      </p>
                      <p className="text-xs text-txt3 mt-1.5">
                        학습 화면의 검증 곡선 마지막 값과 같은 문제로 매긴 점수예요.
                      </p>
                      {/* 리더보드 upsert 가 실제로 성공했을 때만 보여준다 (연출 없음) */}
                      {scorePosted && (
                        <p className="text-sm text-g1 font-bold mt-2 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" /> 우리 방 기록이
                          리더보드에 올라갔어요. (선생님 화면에서 방별 기록을 볼 수 있어요)
                        </p>
                      )}
                    </div>
                  )}

                  {/* 혼동행렬 — 행=실제, 열=AI 판정 (교안 핵심 개념) */}
                  <div className="overflow-hidden rounded-xl border border-brd max-w-md">
                    <table className="w-full text-sm text-center">
                      <thead>
                        <tr className="text-txt3 bg-[#F7F7F4]">
                          <th className="px-3 py-2 font-semibold text-left">실제 \ 판정</th>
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
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-3 text-sm">
                    <span>
                      정밀도 <b className="text-g1">{precision == null ? "—" : `${precision}%`}</b>
                    </span>
                    <span>
                      오탐(FP) <b className="text-red">{FP}</b>
                    </span>
                    {holdCount > 0 && (
                      <span>
                        {HOLD_LABEL} <b className="text-[#B45309]">{holdCount}장</b>
                      </span>
                    )}
                  </div>
                  {/* 해설은 이번 성적표에서 실제로 많이 난 실수를 짚는다 — 오탐이 0인데
                      오탐 이야기만 하면 학생이 자기 표와 글을 연결하지 못한다. */}
                  <p className="text-xs text-txt3 mt-2.5 leading-relaxed">
                    {FN > FP ? (
                      <>
                        <b>놓침(병든 잎을 건강하다고 지나침)</b>이 많으면 병이 번진 뒤에야
                        발견하게 돼요.
                      </>
                    ) : FP > FN ? (
                      <>
                        <b>오탐(건강한 잎을 병이라고 오해)</b>이 많으면 농부가 멀쩡한 작물에
                        약을 치게 돼요.
                      </>
                    ) : (
                      <>
                        <b>오탐</b>은 멀쩡한 작물에 약을 치게 하고, <b>놓침</b>은 병을 늦게
                        발견하게 해요. 같은 정확도라도 어느 쪽 실수인지가 중요해요.
                      </>
                    )}{" "}
                    그래서 신뢰도 <b>{HOLD_THRESHOLD}% 미만</b>이면 {HOLD_LABEL} — 좋은 AI는
                    모를 때 &lsquo;모른다&rsquo;고 말해요.
                  </p>
                </>
              )}
            </div>

            {/* 실험 기록 (전원 심화) — epoch를 바꿔 같은 문제로 정확도를 비교 */}
            {state.yolo_runs.length > 0 && (
              <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
                <h3 className="text-base font-extrabold mb-2">
                  실험 기록 — epoch별 정확도 비교
                </h3>
                <p className="text-sm text-txt2 mb-3 flex items-start gap-1.5">
                  <Target className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    미션: epoch를 <b>5, 15, 30</b>으로 각각 학습→평가해 정확도를
                    비교해보세요. (이전 버튼으로 학습 단계에 돌아가 epoch만 바꾸면 돼요)
                  </span>
                </p>
                <div className="overflow-hidden rounded-xl border border-brd max-w-md">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-txt3 bg-[#F7F7F4]">
                        <th className="text-left font-semibold px-3 py-2">#</th>
                        <th className="text-left font-semibold px-3 py-2">epoch(반복)</th>
                        <th className="text-left font-semibold px-3 py-2">홀드아웃 정확도</th>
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
                      샘플 구성이 그대로면 시험 문제(홀드아웃)도 그대로 유지돼요 —
                      epoch만 바꿔 다시 학습하면 같은 문제로 공정하게 비교할 수 있어요.
                      (샘플을 추가하거나 비우면 문제를 새로 뽑아요)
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
          </div>
        ),
    },

    // ── ⑤ 데이터 품질 실험 (양·라벨 오염 비교 — 임시 헤드로만 학습) ──
    {
      key: "quality",
      label: "데이터 실험",
      title: "데이터 품질 실험",
      sub: "데이터의 양과 라벨이 모델 실력을 어떻게 바꾸는지 직접 실험해요",
      ready: qualityDone,
      readyHint: "실험 A를 한 번 돌리면 다음으로 갈 수 있어요.",
      content: (
        <div className="space-y-5">
          <ConceptCard
            emoji={<FlaskConical className="w-5 h-5 text-g1" />}
            title="모델 실력은 데이터가 정해요"
          >
            같은 시험 문제(홀드아웃)를 두고 <b>학습 데이터만 조건을 바꿔</b> 다시
            학습해 봐요. 아래 숫자는 전부 방금 돌린 model.fit()의 실제 결과예요. 비교
            실험은 빠른 속도로 돌고, ④에서 저장한 <b>내 모델은 그대로 남아요</b>.
          </ConceptCard>

          {!evaluated ? (
            <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
              <p className="text-sm sm:text-base text-txt3">
                학습과 홀드아웃 평가를 마치면 비교 실험을 할 수 있어요. (새로 고침을
                했다면 학습 단계부터 다시 진행해요)
              </p>
            </div>
          ) : (
            <>
              {/* 실험 A — 데이터 양 */}
              <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
                <h3 className="text-base font-extrabold mb-1.5">
                  실험 A — 데이터가 적으면 어떻게 될까?
                </h3>
                <p className="text-sm text-txt2 mb-3">
                  지금 모델은 <b>{trainCount}장</b>으로 학습했어요. 클래스당{" "}
                  <b>{EXP_PER_CLASS}장</b>(총 {EXP_PER_CLASS * 2}장)만 무작위로 남기고
                  같은 반복 횟수로 다시 학습하면, 같은 시험 문제에서 몇 점이 나올까요?
                </p>
                <button
                  onClick={() => runQualityExp("A")}
                  disabled={running}
                  className="w-full max-w-xl inline-flex items-center justify-center gap-2 bg-g1 text-white font-extrabold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50"
                >
                  <FlaskConical className="w-4 h-4 shrink-0" />
                  {expPhase === "A"
                    ? `비교 학습 중… epoch ${expProgress[0]}/${expProgress[1]}`
                    : expA
                    ? "실험 A 다시 돌리기"
                    : `실험 A 시작 — 클래스당 ${EXP_PER_CLASS}장으로 학습`}
                </button>
                {expA && finalAcc != null && (
                  <>
                    <CompareStat
                      baseLabel={`전체 데이터 ${trainCount}장`}
                      baseAcc={finalAcc}
                      expLabel={`클래스당 ${EXP_PER_CLASS}장`}
                      expAcc={expA.acc}
                    />
                    {/* 결론은 학생이 본 숫자에 맞춰 말한다 — 홀드아웃이 8장뿐이라
                        눈금이 12.5%p 단위이고, 실제로 절반 가까이는 오르거나 같게 나온다.
                        그때도 "데이터가 적으면 부족해요"만 띄우면 화면이 자기 결과와
                        모순되고, 학생은 실험을 믿지 않게 된다. */}
                    <p className="text-sm font-bold text-g1 mt-3 flex items-start gap-1.5">
                      <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                      {finalAcc - expA.acc > 0
                        ? "데이터가 적으면 모델이 배울 재료가 부족해요."
                        : "이번 판은 적은 데이터가 더 나았네요 — 시험 문제가 8장뿐이라 한 장만 달라져도 12.5%p가 움직여요. 여러 번 돌려 보면 대체로 데이터가 많은 쪽이 유리해요."}
                    </p>
                  </>
                )}
              </div>

              {/* 실험 B — 라벨 오염 */}
              <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
                <h3 className="text-base font-extrabold mb-1.5">
                  실험 B — 라벨이 틀리면 어떻게 될까?
                </h3>
                <p className="text-sm text-txt2 mb-3">
                  학습 사진 몇 장의 라벨(정답표)을 <b>일부러 반대로</b> 붙이고 다시
                  학습해 봐요. 라벨은 이 실험 안에서만 뒤집어요 — 진짜 데이터와 저장된
                  모델은 그대로예요.
                </p>
                <div className="flex flex-wrap gap-2 max-w-xl">
                  {[2, 4].map((n) => (
                    <button
                      key={n}
                      onClick={() => runQualityExp("B", n)}
                      disabled={running}
                      className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 bg-bg-main border-2 border-brd text-txt2 font-extrabold text-sm px-4 py-3 rounded-xl hover:border-g3 disabled:opacity-50"
                    >
                      {expPhase === "B"
                        ? `비교 학습 중… epoch ${expProgress[0]}/${expProgress[1]}`
                        : `${n}장 오염해 학습`}
                    </button>
                  ))}
                </div>
                {expB && finalAcc != null && (
                  <>
                    <div className="mt-4">
                      <p className="text-xs font-bold text-txt3 mb-1.5">
                        라벨을 뒤집은 사진 {expB.nBad}장 (이 실험에서만)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {expB.thumbs.map((thumb, i) => (
                          <div
                            key={i}
                            className="relative w-14 h-14 rounded-md overflow-hidden border-2 border-red"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 썸네일 */}
                            <img src={thumb} alt="" className="w-full h-full object-cover" />
                            <span className="absolute bottom-0 inset-x-0 bg-red/90 text-white text-[7px] font-bold text-center leading-3">
                              라벨 뒤집음
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <CompareStat
                      baseLabel="라벨이 전부 맞을 때"
                      baseAcc={finalAcc}
                      expLabel={`라벨 ${expB.nBad}장 오염`}
                      expAcc={expB.acc}
                    />
                    <p className="text-sm font-bold text-g1 mt-3 flex items-start gap-1.5">
                      <Eye className="w-4 h-4 shrink-0 mt-0.5" /> 잘못된 라벨은 모델을
                      헷갈리게 해요.
                    </p>
                  </>
                )}
              </div>
            </>
          )}

          {/* 실험 기록 — 방별 스토어에 저장돼 새로고침에도 남는다 */}
          {qualityRuns.length > 0 && (
            <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
              <h3 className="text-base font-extrabold mb-2">실험 기록 — 데이터 품질</h3>
              <div className="overflow-hidden rounded-xl border border-brd max-w-xl">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-txt3 bg-[#F7F7F4]">
                      <th className="text-left font-semibold px-3 py-2">실험</th>
                      <th className="text-left font-semibold px-3 py-2">조건</th>
                      <th className="text-left font-semibold px-3 py-2">기준 정확도</th>
                      <th className="text-left font-semibold px-3 py-2">실험 정확도</th>
                    </tr>
                  </thead>
                  <tbody>
                    {qualityRuns.map((q, i) => (
                      <tr key={i} className="border-t border-brd">
                        <td className="px-3 py-2 font-bold text-txt2">
                          {q.kind === "양" ? "A 데이터 양" : "B 라벨 오염"}
                        </td>
                        <td className="px-3 py-2 text-txt2">{q.detail}</td>
                        <td className="px-3 py-2 font-mono font-bold text-g1">
                          {q.baseAcc}%
                        </td>
                        <td className="px-3 py-2 font-mono font-extrabold text-txt2">
                          {q.expAcc}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                onClick={() => clearYoloQuality(room)}
                className="mt-3 text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2 hover:border-g3"
              >
                기록 지우기
              </button>
            </div>
          )}
        </div>
      ),
    },

    // ── ⑥ 판단보류 기준 실험 (④ 홀드아웃 결과를 기준만 바꿔 다시 채점) ──
    {
      key: "threshold",
      label: "판단보류 실험",
      title: "판단보류 기준 실험",
      sub: "기준 신뢰도를 바꾸면 판정하는 장수와 정확도가 어떻게 달라지는지 봐요",
      // 데이터가 있으면 슬라이더를 한 번 움직여야 다음으로 — 새로 고침 등으로 데이터가
      // 없으면 잠그지 않는다 (다시 하려면 어차피 학습부터 돌아가야 하므로)
      ready: thresholdStats === null ? true : thresholdMoved,
      readyHint: "슬라이더를 한 번 움직여 보면 다음으로 갈 수 있어요.",
      content: (
        <div className="space-y-5">
          <ConceptCard
            emoji={<AlertTriangle className="w-5 h-5 text-g1" />}
            title="모를 때 모른다고 말하는 기준"
          >
            신뢰도가 기준보다 낮으면 {HOLD_LABEL} — 판정 자체를 안 해요. 아래 숫자는
            ④ 홀드아웃 평가에서 내 모델이 장마다 실제로 낸 신뢰도를, 기준만 바꿔
            다시 채점한 값이에요.
          </ConceptCard>

          {thresholdStats === null ? (
            <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
              <p className="text-sm sm:text-base text-txt3">
                홀드아웃 평가를 마치면 이 실험을 할 수 있어요. (새로 고침을 했다면
                학습 단계부터 다시 진행해요)
              </p>
            </div>
          ) : (
            <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm max-w-2xl">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-sm sm:text-base font-bold">기준 신뢰도</span>
                <span className="text-xl font-extrabold text-g1">{threshold}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={95}
                value={threshold}
                aria-label="판단보류 기준 신뢰도 (50~95%)"
                onChange={(e) => {
                  setThreshold(+e.target.value);
                  setThresholdMoved(true);
                }}
                className="w-full accent-g1 mb-4"
              />
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-bg-main p-4">
                  <p className="text-xs font-bold text-txt3">판정한 비율</p>
                  <p className="text-3xl font-extrabold text-g1 leading-none mt-1.5">
                    {thresholdStats.coverage}%
                  </p>
                  <p className="text-xs text-txt3 mt-1.5">
                    {thresholdStats.judged}/{thresholdStats.total}장 판정 ·{" "}
                    {thresholdStats.total - thresholdStats.judged}장 {HOLD_LABEL}
                  </p>
                </div>
                <div className="rounded-xl bg-bg-main p-4">
                  <p className="text-xs font-bold text-txt3">판정한 것 중 정확도</p>
                  <p className="text-3xl font-extrabold text-g1 leading-none mt-1.5">
                    {thresholdStats.accJudged != null
                      ? `${thresholdStats.accJudged}%`
                      : "—"}
                  </p>
                  <p className="text-xs text-txt3 mt-1.5">
                    {thresholdStats.judged > 0
                      ? "보류한 장은 빼고 매긴 점수예요"
                      : "전부 보류라 매길 점수가 없어요"}
                  </p>
                </div>
              </div>
              <p className="text-sm text-txt2 mt-4 flex items-start gap-1.5">
                <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  기준을 높일수록(깐깐할수록) 판정하는 장수는 줄고, 판정한 것의
                  정확도는 대체로 올라요. 확실할 때만 말하게 되는 거예요.
                </span>
              </p>
              <p className="text-xs text-txt3 mt-2.5">
                이 슬라이더는 이 실험 화면에만 적용돼요. ⑦ 진단과 STEP 4의 실제{" "}
                {HOLD_LABEL} 기준은 {HOLD_THRESHOLD}%로 그대로예요.
              </p>
            </div>
          )}
        </div>
      ),
    },

    // ── ⑦ 진단해 보기 ──
    {
      key: "diagnose",
      label: "진단",
      title: "진단해 보기",
      sub: "내 모델로 새 사진을 판정하고, 결과를 데이터베이스에 쌓아요",
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {evaluated ? (
              <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
                <p className="text-sm sm:text-base text-txt2 mb-3">
                  방금 학습한 <b>내 모델</b>에 시험 문제 한 장을 무작위로 넣어봐요. 신뢰도가{" "}
                  <b>{HOLD_THRESHOLD}% 미만</b>이면 {HOLD_LABEL} — 결과는 DB에 저장돼요.
                </p>
                <button
                  onClick={diagnose}
                  disabled={judging}
                  className="inline-flex items-center gap-2 bg-g3 text-g1 font-extrabold text-base px-6 py-3.5 rounded-xl active:scale-[0.98] transition disabled:opacity-50"
                >
                  <Leaf className="w-4 h-4 shrink-0" />
                  {judging ? "판정 중…" : "새 잎 사진 진단하기"}
                </button>

                {lastDiag && lastDiagThumb && (
                  <div
                    className="mt-4 rounded-xl bg-bg-main p-4 flex items-center gap-4"
                    style={{ animation: "fadeIn 0.3s ease-out" }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 썸네일 */}
                    <img
                      src={lastDiagThumb}
                      alt="방금 진단한 잎 사진"
                      className="w-20 h-20 rounded-lg border border-brd object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      {lastDiag.label === HOLD_LABEL ? (
                        <>
                          <span className="text-[12px] font-extrabold px-2.5 py-1 rounded-full bg-[#F2F2EE] text-txt2 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {HOLD_LABEL}
                          </span>
                          <p className="text-sm text-txt2 mt-1.5">
                            신뢰도 {lastDiag.confidence}% — {HOLD_THRESHOLD}% 미만이라
                            판정을 보류했어요.
                          </p>
                        </>
                      ) : (
                        <>
                          <span
                            className="text-[12px] font-extrabold px-2.5 py-1 rounded-full text-white"
                            style={{
                              background:
                                CLASS_DEFS.find((c) =>
                                  lastDiag.label.startsWith(c.name.slice(0, 2))
                                )?.color ?? "#999",
                            }}
                          >
                            {lastDiag.label}
                          </span>
                          <p className="text-sm font-extrabold text-g1 mt-1.5">
                            신뢰도 {lastDiag.confidence}%
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : savedMeta ? (
              // 새로 고침 뒤 — 화면의 학습 상태(견본·모델)는 메모리라 사라졌지만
              // 저장된 모델은 남아 있다. 같은 화면에 "아직 못 해요"와 "다 됐어요"가
              // 같이 뜨던 모순을 없애고, 지금 실제로 할 수 있는 일을 말한다.
              <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
                <p className="text-sm sm:text-base text-txt2 leading-relaxed">
                  새로 고쳐서 이 화면의 견본과 학습 상태는 사라졌어요. 하지만{" "}
                  <b>학습해 둔 모델은 이 PC에 저장돼 있어요</b> (홀드아웃 정확도{" "}
                  {savedMeta.accuracy}%) — <b>STEP 4</b>에서 웹캠으로 찍은
                  잎을 판정하는 데 그대로 쓸 수 있어요.
                </p>
                <p className="text-sm text-txt3 leading-relaxed mt-2.5">
                  여기서 다시 진단해 보려면 위의 <b>① 견본 데이터</b> 단계로 돌아가 견본을
                  다시 불러오고 학습·평가를 한 번 더 하면 돼요.
                </p>
              </div>
            ) : (
              <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
                <p className="text-sm sm:text-base text-txt3">
                  학습과 홀드아웃 평가를 마치면 내 모델로 진단할 수 있어요. 새로 고쳤다면
                  위의 <b>① 견본 데이터</b> 단계부터 다시 진행해요.
                </p>
              </div>
            )}
          </div>

          <aside className="space-y-4 min-w-0">
            <MemoSupabasePanel
              table="diagnoses"
              columns={DIAG_COLUMNS}
              rows={state.diagnoses}
              emptyHint="'새 잎 사진 진단하기'를 누르면 결과가 쌓여요."
              format={diagFormat}
            />
            {active && (
              <>
                <div className="bg-g5 rounded-2xl p-4 flex items-start gap-2.5">
                  <Database className="w-4 h-4 text-g1 shrink-0 mt-0.5" />
                  <p className="text-xs text-txt2 leading-relaxed">
                    학습된 모델은 <b>이 PC 브라우저(IndexedDB)</b>에 방 번호별로
                    저장됐어요. <b>STEP 4</b>에서 웹캠으로 찍은 실물 잎을 이 모델로
                    판정해요.
                  </p>
                </div>
                <DoneBanner href="/control/camera" cta={<span className="inline-flex items-center gap-1.5"><Camera className="w-4 h-4" />STEP 4로</span>}>
                  AI 진단 기능이 켜졌어요! (홀드아웃 정확도{" "}
                  {String(state.stations.yolo.payload.accuracy ?? "")}%)
                </DoneBanner>
                <DoneBanner href="/control/app" cta={<span className="inline-flex items-center gap-1.5"><Smartphone className="w-4 h-4" />내 앱에서 확인</span>}>
                  내 스마트팜 앱에도 진단 결과가 연결돼요.
                </DoneBanner>
                <button
                  onClick={() => deactivateStation(room, "yolo")}
                  className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2"
                >
                  연결 해제
                </button>
              </>
            )}
          </aside>
        </div>
      ),
    },
  ];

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
      <StationTitle
        step={2}
        emoji={<Search className="w-8 h-8 text-g1" />}
        title="AI 비전 학습"
        sub="병해 잎을 찾는 진짜 AI를 이 컴퓨터에서 직접 학습시켜요"
        active={active}
      />

      <div className="space-y-3 mt-4 mb-6">
        {/* AI 엔진 상태 배지 — 어느 단계에서든 보이게 위저드 밖에 둔다 */}
        {aiStatus === "loading" && (
          <div className="rounded-xl bg-bg-card shadow-sm px-4 py-3 text-sm font-bold text-txt3">
            AI 엔진 준비 중… (MobileNet 특징 추출기 로딩)
          </div>
        )}
        {aiStatus === "ready" && (
          <div className="rounded-xl bg-g5 px-4 py-3 text-sm font-bold text-g1 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> AI 준비 완료 — 특징 추출기가 이
            컴퓨터에 로드됐어요
          </div>
        )}
        {aiStatus === "error" && (
          <div className="rounded-xl bg-[#fef2f2] px-4 py-3 text-sm font-bold text-red flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> AI 엔진을 불러오지 못했어요.
            페이지를 새로고침 해보세요.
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
      <StepWizard storageKey={wizardKey("yolo", room)} steps={steps} />
    </LabShell>
  );
}
