"use client";

// ━━━ 내 AI 성능 검토하기 (/control/battle/tune) ━━━
//   AI 성능 대결 앞 단계. 잎 모델·딸기 모델마다 판단보류 기준·반복 횟수·학습률·학습 사진(카메라·예비 사진)을 바꿔
//   다시 학습하고, 대결과 같은 채점(맞힘 10 · 판단보류 7 · 틀림 0, 100점 환산)을 고정 평가 묶음(public/tune/eval,
//   대결 시험지·견본과 겹치지 않음)에 매긴다.
//   ▸ 들어오면 지금 저장된 모델(STEP 2 모델, 또는 전에 여기서 저장한 모델)부터 잰다. 그 점수가 처음 최고 점수다.
//   ▸ 새 모델·새 기준이 최고 점수보다 **높을 때만** STEP 2 가 저장하는 같은 자리(lib/trainer saveHead)에 덮어쓴다.
//     기준은 메타(holdThreshold)로 함께 저장돼 대결 화면(predictImage)이 그대로 쓴다. 그래서 대결 화면은 고치지 않았고,
//     원래 STEP 2 모델보다 평가 점수가 낮은 모델이 대결에 나가는 일은 없다.
//   ▸ 학습·판정은 STEP 2 와 같은 함수(lib/trainer)와 같은 범위(parseCells)를 쓴다. 학습 데이터는 견본 전체(잎은 ⑨ 보충
//     사진 포함, STEP 2 처럼 시험 문제를 떼지 않는다) + 예비 사진 앞에서부터 N장 + 여기서 찍은 사진.
//   ▸ 제한 시간(tuneLimit.ts): 선생님이 고른 3~15분, 이 PC 가 처음 들어온 때부터. 끝나면 학습·사진 더하기를 막고
//     「대결 시작하기」만 남긴다. 교사용 방(테스트 모드)은 다시 시작할 수 있다.
//   ▸ 검토 기록은 방마다 브라우저에 남긴다(dg_tune_log:<방>, 「이 방 초기화」가 함께 지운다). 찍은 사진은 이 화면 메모리에만.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRoom, useRoomState, completedCount, TEACHER_ROOM, safeGet, safeSet } from "@/lib/sim";
import { useRequireRoom } from "../../shared";
import { StationShell } from "../../stationShell";
import { useTestMode } from "@/lib/testMode";
import { useLang, type Lang } from "@/lib/lang";
import { HOLD_THRESHOLD, TASK_DEFS } from "@/lib/leafModelConstants";
import { EXAM_POINTS, score100, scoreExam, type ExamMark, type ExamMode } from "@/lib/examScore";
import { EPOCHS_MAX, EPOCHS_MIN, THRESH_MAX_PCT, THRESH_MIN_PCT } from "../../transfer/parseCells";
import { DEFAULT_TUNE_MINUTES, fetchTuneMinutes, fmtLeft, restartTune, tuneStart, useTuneLeft } from "../tuneLimit";
import { bundledEmbedding } from "@/lib/bundledEmbeddings";
import { Camera, Circle, FlaskConical, Play, RefreshCw, RotateCcw, Swords, Timer, Trash2, Triangle, Trophy, X } from "lucide-react";

type Trainer = typeof import("@/lib/trainer");
type Head = Awaited<ReturnType<Trainer["loadHead"]>> extends infer R ? (R extends { head: infer H } ? H : never) : never;
type Meta = import("@/lib/trainer").ModelMeta;

const MODES: ExamMode[] = ["leaf", "ripeness"];
const RESERVE_MAX = 150;
const LR_CHOICES = [0.0001, 0.0005, 0.001, 0.005, 0.01, 0.05, 0.1, 0.5]; // parseCells LR_MIN~LR_MAX 안
const EPOCH_MS = 60; // 제한 시간이 있어 STEP 2 본 학습(500ms)보다 빠르게 그린다. 값은 학습 실측 그대로
// 견본 폴더: 잎 「건강한 잎」 상자에는 STEP 2 ⑨ 에서 더한 보충 사진(bias_fix)도 들어 있다
const BASE_FOLDERS: Record<string, string[]> = { healthy: ["healthy", "bias_fix"], diseased: ["diseased"], unripe: ["unripe"], half: ["half"], ripe: ["ripe"] };
const logKey = (room: string) => `dg_tune_log:${room}`;

const COPY = {
  ko: {
    title: "내 AI 성능 검토하기",
    desc: (leaf: number, fruit: number) =>
      `평가 사진(잎 ${leaf}장 · 딸기 ${fruit}장)을 대결과 같은 규칙으로 채점해요. 맞힘 ${EXAM_POINTS.ok}점 · 판단보류 ${EXAM_POINTS.hold}점 · 틀림 ${EXAM_POINTS.wrong}점, 100점 만점으로 환산해요. 점수가 가장 높은 모델과 기준이 대결에 쓰여요.`,
    left: (t: string) => `남은 시간 ${t}`,
    limit: (m: number) => `제한 시간 ${m}분`,
    timeUp: "제한 시간이 지났어요. 대결을 시작해요.",
    restart: "타이머 다시 시작",
    battle: "대결 시작하기",
    model: { leaf: "잎 모델", ripeness: "딸기 모델" } as Record<ExamMode, string>,
    settings: "설정",
    threshold: "판단보류 기준 신뢰도",
    thrDown: "기준 0.1% 내리기",
    thrUp: "기준 0.1% 올리기",
    epochs: "반복 횟수 (epoch)",
    lr: "학습률 (learning_rate)",
    reserve: "예비 사진 더하기",
    reserveValue: (n: number) => (n ? `클래스마다 ${n}장` : "더하지 않음"),
    trainCount: (n: number) => `학습 사진 모두 ${n}장`,
    camera: "카메라로 더 찍기",
    camOn: "카메라 켜기",
    camOff: "카메라 끄기",
    shoot: (name: string) => `${name}으로 찍기`,
    shot: (n: number) => `찍은 사진 ${n}장`,
    clearShots: "찍은 사진 지우기",
    camReject: "견본 사진과 너무 달라 넣지 않았어요. 잎이나 딸기를 화면 가운데에 크게 찍어요.",
    camFail: "카메라를 켜지 못했어요. 브라우저의 카메라 권한을 확인해요.",
    train: "다시 학습하고 평가하기",
    rejudge: "기준만 바꿔 다시 평가하기",
    prepEval: (i: number, n: number) => `평가 사진 준비 ${i} / ${n}`,
    prepTrain: (i: number, n: number) => `학습 사진 준비 ${i} / ${n}`,
    training: (i: number, n: number) => `학습 중 epoch ${i} / ${n}`,
    judging: "평가 중…",
    current: "대결에 쓰는 모델",
    noModel: "저장된 모델이 없어요. 다시 학습하면 대결에 쓸 모델이 생겨요.",
    score: (s: string) => `${s}점 / 100점`,
    counts: (a: number, b: number, c: number) => `맞힘 ${a} · 판단보류 ${b} · 틀림 ${c}`,
    last: "이번 평가",
    newBest: "최고 점수를 넘어 대결에 쓰는 모델로 저장했어요.",
    notBest: "최고 점수를 넘지 못해 대결에 쓰는 모델은 그대로예요.",
    saveFail: "이 PC에 모델을 저장하지 못했어요. 이 탭에서 바로 대결을 시작해요.",
    loadFail: "평가 사진을 불러오지 못했어요. 새로고침해요.",
    trainFail: "학습이 중단됐어요. 다시 눌러요.",
    evalPhotos: "평가 사진",
    photoAlt: (i: number) => `평가 사진 ${i}`,
    mark: { ok: "맞힘", hold: "판단보류", wrong: "틀림" } as Record<ExamMark, string>,
    log: "검토 기록",
    th: ["회차", "모델", "기준", "점수"],
    kind: {
      step2: "STEP 2 모델",
      saved: "저장된 모델",
      threshold: "기준만 바꿈",
    },
    setup: (e: number, lr: number, r: number, c: number) => `epoch ${e} · 학습률 ${lr} · 예비 +${r} · 카메라 +${c}`,
    bestTag: "대결 모델",
    lockedTitle: "내 AI 성능 검토하기는 아직 잠겨 있어요",
    lockedBody: (done: number) => `STEP 1~4를 모두 마치면 열려요. 지금 ${done}/4`,
    lockedLink: "허브로 돌아가기 →",
    teacherRoom: "교사용 방에서는 검토하지 않아요. 테스트 모드를 켜면 시연할 수 있어요.",
    loading: "불러오는 중…",
  },
  en: {
    title: "Review my AI",
    desc: (leaf: number, fruit: number) =>
      `Scores the evaluation photos (${leaf} leaf · ${fruit} strawberry) with the battle rules: correct ${EXAM_POINTS.ok} · not sure ${EXAM_POINTS.hold} · wrong ${EXAM_POINTS.wrong}, scaled to 100. The model and threshold with the highest score are used in the battle.`,
    left: (t: string) => `Time left ${t}`,
    limit: (m: number) => `Time limit ${m} min`,
    timeUp: "Time is up. Start the battle.",
    restart: "Restart timer",
    battle: "Start the battle",
    model: { leaf: "Leaf model", ripeness: "Ripeness model" } as Record<ExamMode, string>,
    settings: "Settings",
    threshold: "Not sure threshold confidence",
    thrDown: "Lower threshold by 0.1%",
    thrUp: "Raise threshold by 0.1%",
    epochs: "Repetitions (epochs)",
    lr: "Learning rate (learning_rate)",
    reserve: "Add reserve photos",
    reserveValue: (n: number) => (n ? `${n} per class` : "None"),
    trainCount: (n: number) => `${n} training photos in all`,
    camera: "Take more photos",
    camOn: "Turn camera on",
    camOff: "Turn camera off",
    shoot: (name: string) => `Add as ${name}`,
    shot: (n: number) => `${n} photos taken`,
    clearShots: "Clear photos",
    camReject: "Too different from the sample photos, so it wasn't added. Fill the middle of the frame with the leaf or strawberry.",
    camFail: "Couldn't turn the camera on. Check the browser's camera permission.",
    train: "Retrain and evaluate",
    rejudge: "Re-evaluate with this threshold",
    prepEval: (i: number, n: number) => `Preparing evaluation photos ${i} / ${n}`,
    prepTrain: (i: number, n: number) => `Preparing training photos ${i} / ${n}`,
    training: (i: number, n: number) => `Training epoch ${i} / ${n}`,
    judging: "Evaluating…",
    current: "Model used in the battle",
    noModel: "No saved model. Retrain to make one for the battle.",
    score: (s: string) => `${s} / 100 pts`,
    counts: (a: number, b: number, c: number) => `Correct ${a} · Not sure ${b} · Wrong ${c}`,
    last: "This evaluation",
    newBest: "Beat the best score, so it's now the battle model.",
    notBest: "Didn't beat the best score, so the battle model stays the same.",
    saveFail: "Couldn't save the model on this PC. Start the battle from this tab now.",
    loadFail: "Couldn't load the evaluation photos. Refresh the page.",
    trainFail: "Training was interrupted. Press it again.",
    evalPhotos: "Evaluation photos",
    photoAlt: (i: number) => `Evaluation photo ${i}`,
    mark: { ok: "Correct", hold: "Not sure", wrong: "Wrong" } as Record<ExamMark, string>,
    log: "Review log",
    th: ["#", "Model", "Threshold", "Score"],
    kind: {
      step2: "STEP 2 model",
      saved: "Saved model",
      threshold: "Threshold only",
    },
    setup: (e: number, lr: number, r: number, c: number) => `epochs ${e} · learning rate ${lr} · reserve +${r} · camera +${c}`,
    bestTag: "Battle model",
    lockedTitle: "Review my AI is still locked",
    lockedBody: (done: number) => `It opens after STEP 1-4. Now ${done}/4`,
    lockedLink: "Back to the hub →",
    teacherRoom: "The teacher room doesn't review. Turn test mode on to demo it.",
    loading: "Loading…",
  },
} as const;
type C = (typeof COPY)[Lang];

const MARK_TONE: Record<ExamMark, string> = { ok: "text-g1", hold: "text-orange", wrong: "text-red" };
const MARK_ICON = { ok: Circle, hold: Triangle, wrong: X };

// ━━━ 사진 → 임베딩 (탭을 옮겨도 다시 뽑지 않게 모듈에 둔다) ━━━
const embCache = new Map<string, Float32Array>();
async function embedUrls(t: Trainer, urls: string[], onProgress: (done: number, total: number) => void) {
  const out: Float32Array[] = [];
  for (const url of urls) {
    let e = embCache.get(url) ?? (await bundledEmbedding(url)) ?? undefined; // 딸기 익음 견본은 미리 뽑아 둔 특징
    if (!e) {
      e = await t.embedImage(await t.loadImageEl(url));
      await t.nextFrame(); // 진행 표시가 그려지게(CPU 백엔드 PC)
    }
    embCache.set(url, e);
    out.push(e);
    onProgress(out.length, urls.length);
  }
  return out;
}

type TuneManifest = { reserve: Record<string, string[]>; eval: Record<ExamMode, { file: string; cls: string }[]> };
let manifests: Promise<{ tune: TuneManifest; samples: Record<string, string[]> }> | null = null;
const loadManifests = () =>
  (manifests ??= Promise.all([
    fetch("/tune/manifest.json").then((r) => (r.ok ? (r.json() as Promise<TuneManifest>) : Promise.reject(new Error("tune manifest")))),
    fetch("/train-samples/manifest.json").then((r) => (r.ok ? (r.json() as Promise<Record<string, string[]>>) : Promise.reject(new Error("samples manifest")))),
  ])
    .then(([tune, samples]) => ({ tune, samples }))
    .catch((e) => {
      manifests = null;
      throw e;
    }));

// ━━━ 검토 기록 ━━━
type Kind = "step2" | "saved" | "train" | "threshold";
type Row = { n: number; kind: Kind; threshold: number; epochs?: number; lr?: number; reserve?: number; cam?: number; score: number; max: number; best: boolean };
function readLog(room: string): Record<ExamMode, Row[]> {
  try {
    const v = JSON.parse(safeGet(logKey(room)) ?? "{}") as Partial<Record<ExamMode, Row[]>>;
    return { leaf: Array.isArray(v.leaf) ? v.leaf : [], ripeness: Array.isArray(v.ripeness) ? v.ripeness : [] };
  } catch {
    return { leaf: [], ripeness: [] };
  }
}
function appendLog(room: string, mode: ExamMode, row: Omit<Row, "n">): Row[] {
  const log = readLog(room);
  const list = [...log[mode], { ...row, n: log[mode].length + 1 }];
  safeSet(logKey(room), JSON.stringify({ ...log, [mode]: list }));
  return list;
}

type Graded = { marks: ExamMark[]; correct: number; held: number; wrong: number; score: number; max: number };
type Model = { head: Head; kind: Kind; threshold: number; epochs: number; lr?: number; reserve?: number; cam?: number; samples: number; scope?: Meta["scope"] };
type Shot = { thumb: string; emb: Float32Array; label: number };

const thrText = (v: number) => `${v.toFixed(1)}%`;

function ModelLab({ room, mode, c, lang, active, locked }: { room: string; mode: ExamMode; c: C; lang: Lang; active: boolean; locked: boolean }) {
  const classes = TASK_DEFS[mode].classes;
  const [status, setStatus] = useState<"loading" | "ready" | "busy" | "failed">("loading");
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<"loadFail" | "trainFail" | null>(null);
  const [threshold, setThreshold] = useState(HOLD_THRESHOLD);
  const [epochs, setEpochs] = useState(TASK_DEFS[mode].reference.epochs);
  const [lr, setLr] = useState(TASK_DEFS[mode].reference.learningRate);
  const [reserve, setReserve] = useState(0);
  const [shots, setShots] = useState<Shot[]>([]);
  const [baseCount, setBaseCount] = useState<number | null>(null);
  const [best, setBest] = useState<{ graded: Graded; model: Omit<Model, "head"> } | null>(null);
  const [last, setLast] = useState<{ graded: Graded; saved: boolean | "fail" } | null>(null);
  const [lastThreshold, setLastThreshold] = useState<number | null>(null); // 지금 모델을 마지막으로 잰 기준
  const [log, setLog] = useState<Row[]>([]);
  const [evalPhotos, setEvalPhotos] = useState<{ url: string; cls: string }[]>([]);

  const trainerRef = useRef<Trainer | null>(null);
  const evalEmbs = useRef<Float32Array[]>([]);
  const currentRef = useRef<Model | null>(null); // 「기준만 바꿔」가 다시 재는 모델(마지막으로 학습했거나 처음 불러온 모델)
  const bestScoreRef = useRef<number | null>(null);
  const savedHeads = useRef(new Set<Head>()); // 저장 자리(메모리 폴백)가 붙잡은 head 는 해제하지 않는다
  const gateRef = useRef<((e: Float32Array) => boolean) | null>(null);

  const grade = useCallback(
    async (head: Head, thr: number): Promise<Graded> => {
      const t = trainerRef.current!;
      const names = classes.map((x) => x.name);
      const preds = [];
      for (const e of evalEmbs.current) {
        const p = await t.predictEmbedding(head, e, names, { threshold: thr });
        preds.push({ cls: classes[p.classIdx].key, hold: p.hold });
      }
      const g = scoreExam(evalPhotos.map((x) => x.cls), preds);
      return { ...g, max: preds.length * EXAM_POINTS.ok };
    },
    [classes, evalPhotos]
  );

  // ━━━ 들어오면: 평가 사진 임베딩 → 지금 저장된 모델 채점(처음 최고 점수) ━━━
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const t = await import("@/lib/trainer");
        t.warmTrainer(); // 다시 학습할 때 쓸 Python 을 미리 준비한다
        trainerRef.current = t;
        const { tune } = await loadManifests();
        const photos = tune.eval[mode].map((x) => ({ url: `/tune/eval/${x.file}`, cls: x.cls }));
        evalEmbs.current = await embedUrls(t, photos.map((p) => p.url), (i, n) => alive && setProgress(c.prepEval(i, n)));
        if (!alive) return;
        setEvalPhotos(photos);
      } catch {
        if (alive) setStatus("failed");
        if (alive) setError("loadFail");
      }
    })();
    return () => {
      alive = false;
    };
    // c 는 언어만 바뀌어도 새 객체라 넣지 않는다(진행 문구 하나만 그 순간 언어로 남는다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (!evalPhotos.length || status !== "loading") return;
    let alive = true;
    (async () => {
      const t = trainerRef.current!;
      const loaded = await t.loadHead(room, mode);
      const history = readLog(room)[mode];
      if (loaded) {
        const kind: Kind = loaded.meta.holdThreshold != null ? "saved" : "step2";
        const thr = loaded.meta.holdThreshold ?? HOLD_THRESHOLD;
        const model: Model = { head: loaded.head, kind, threshold: thr, epochs: loaded.meta.epochs, samples: loaded.meta.samples, scope: loaded.meta.scope };
        const graded = await grade(loaded.head, thr);
        if (!alive) return;
        currentRef.current = model;
        bestScoreRef.current = graded.score;
        savedHeads.current.add(loaded.head);
        const { head: _h, ...rest } = model;
        void _h;
        setBest({ graded, model: rest });
        setLast({ graded, saved: false });
        setThreshold(thr);
        setLastThreshold(thr);
        setLog(history.length ? history : appendLog(room, mode, { kind, threshold: thr, epochs: loaded.meta.epochs, score: graded.score, max: graded.max, best: true }));
      } else if (alive) setLog(history);
      if (alive) {
        setProgress(null);
        setStatus("ready");
      }
    })().catch(() => {
      if (alive) {
        setStatus("failed");
        setError("loadFail");
      }
    });
    return () => {
      alive = false;
    };
  }, [evalPhotos, status, room, mode, grade]);

  // 새 결과를 기록하고, 최고 점수보다 높으면 STEP 2 와 같은 자리에 저장한다
  const record = async (model: Model, thr: number, graded: Graded) => {
    const t = trainerRef.current!;
    const better = bestScoreRef.current == null || graded.score > bestScoreRef.current;
    let saved: boolean | "fail" = false;
    if (better) {
      bestScoreRef.current = graded.score;
      const meta: Meta = {
        classNames: classes.map((x) => x.name),
        accuracy: Math.round((graded.correct / evalPhotos.length) * 1000) / 10,
        samples: model.samples,
        epochs: model.epochs,
        savedAt: new Date().toISOString(),
        holdThreshold: thr,
        ...(model.scope ? { scope: model.scope } : {}),
      };
      savedHeads.current.add(model.head);
      saved = await t.saveHead(room, model.head, meta, mode).then(
        () => true as const,
        () => "fail" as const // 메모리·메타는 이미 남았다: 이 탭에서는 대결이 그 모델을 쓴다
      );
      const { head: _h, ...rest } = model;
      void _h;
      setBest({ graded, model: { ...rest, threshold: thr } });
    }
    setLast({ graded, saved });
    setLastThreshold(thr);
    setLog(
      appendLog(room, mode, {
        kind: model.kind,
        threshold: thr,
        epochs: model.epochs,
        lr: model.lr,
        reserve: model.reserve,
        cam: model.cam,
        score: graded.score,
        max: graded.max,
        best: better,
      })
    );
  };

  const rejudge = async () => {
    const model = currentRef.current;
    if (!model || status !== "ready" || locked) return;
    setStatus("busy");
    setError(null);
    setProgress(c.judging);
    try {
      const graded = await grade(model.head, threshold);
      await record({ ...model, kind: "threshold" }, threshold, graded);
    } catch {
      setError("trainFail");
    }
    setProgress(null);
    setStatus("ready");
  };

  const train = async () => {
    if (status !== "ready" || locked) return;
    const t = trainerRef.current!;
    setStatus("busy");
    setError(null);
    try {
      const { tune, samples } = await loadManifests();
      const items: { url: string; label: number }[] = [];
      classes.forEach((cls, label) => {
        for (const folder of BASE_FOLDERS[cls.sampleKey]) for (const f of samples[folder] ?? []) items.push({ url: `/train-samples/${folder}/${f}`, label });
        for (const f of (tune.reserve[cls.key] ?? []).slice(0, reserve)) items.push({ url: `/tune/${cls.key}/${f}`, label });
      });
      const embs = await embedUrls(t, items.map((x) => x.url), (i, n) => setProgress(c.prepTrain(i, n)));
      const allEmbs = [...embs, ...shots.map((s) => s.emb)];
      const labels = [...items.map((x) => x.label), ...shots.map((s) => s.label)];
      const head = t.createHead(classes.length, lr);
      try {
        await t.trainHead(head, allEmbs, labels, epochs, (ep) => setProgress(c.training(ep, epochs)), undefined, EPOCH_MS);
      } catch (e) {
        t.disposeHead(head);
        throw e;
      }
      setProgress(c.judging);
      const graded = await grade(head, threshold);
      // 앞서 학습만 하고 저장하지 않은 모델은 해제한다(옵티마이저 변수까지)
      const prev = currentRef.current;
      if (prev && prev.kind === "train" && !savedHeads.current.has(prev.head)) t.disposeHead(prev.head);
      const model: Model = { head, kind: "train", threshold, epochs, lr, reserve, cam: shots.length, samples: allEmbs.length };
      currentRef.current = model;
      await record(model, threshold, graded);
    } catch {
      setError("trainFail");
    }
    setProgress(null);
    setStatus("ready");
  };

  // ━━━ 카메라 ━━━
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<"off" | "on" | "error">("off");
  const [camNote, setCamNote] = useState<"camReject" | null>(null);
  const [capturing, setCapturing] = useState(false);
  const stopCam = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCam("off");
  }, []);
  const camOkRef = useRef(true); // 화면에 있고 활성·잠금 아님
  const startingRef = useRef(false);
  const startCam = async () => {
    if (streamRef.current || startingRef.current) return;
    startingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      if (!camOkRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      streamRef.current = stream;
      setCam("on");
    } catch {
      setCam("error");
    } finally {
      startingRef.current = false;
    }
  };
  useEffect(() => {
    if (cam === "on" && videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current;
  }, [cam]);
  // 탭을 옮기거나 시간이 끝나거나 화면을 떠나면 카메라를 끈다
  useEffect(() => {
    camOkRef.current = active && !locked;
    if ((!active || locked) && streamRef.current) stopCam();
  }, [active, locked, stopCam]);
  useEffect(() => {
    return () => {
      camOkRef.current = false;
      stopCam();
    };
  }, [stopCam]);

  const capture = async (label: number) => {
    const video = videoRef.current;
    const t = trainerRef.current;
    if (!video || !t || video.videoWidth === 0 || capturing || locked) return;
    setCapturing(true);
    setCamNote(null);
    try {
      const canvas = t.snapshotToCanvas(video);
      const emb = await t.embedImage(canvas);
      if (!gateRef.current) {
        // ② 촬영 거르기와 같은 기준: 견본만으로 만든 학습 범위에서 조금 아래까지만 받는다
        const { samples } = await loadManifests();
        const items = classes.flatMap((cls, i) => (samples[cls.sampleKey] ?? []).map((f) => ({ url: `/train-samples/${cls.sampleKey}/${f}`, label: i })));
        const embs = await embedUrls(t, items.map((x) => x.url), () => undefined);
        gateRef.current = t.captureGate(embs, items.map((x) => x.label), classes.length);
      }
      if (!gateRef.current(emb)) return setCamNote("camReject");
      setShots((s) => [...s, { thumb: canvas.toDataURL("image/jpeg", 0.8), emb, label }]);
    } finally {
      setCapturing(false);
    }
  };

  // 학습 사진 수 표시 — 견본 수는 매니페스트에서 한 번 센다
  useEffect(() => {
    loadManifests()
      .then(({ samples }) => setBaseCount(classes.reduce((s, cls) => s + BASE_FOLDERS[cls.sampleKey].reduce((a, f) => a + (samples[f]?.length ?? 0), 0), 0)))
      .catch(() => undefined);
  }, [classes]);

  const busy = status !== "ready";
  const off = busy || locked;
  const moveThr = (v: number) => setThreshold(Math.min(THRESH_MAX_PCT, Math.max(THRESH_MIN_PCT, Math.round(v * 10) / 10)));
  const kindText = (r: Row) =>
    r.kind === "train" ? c.setup(r.epochs ?? 0, r.lr ?? 0, r.reserve ?? 0, r.cam ?? 0) : c.kind[r.kind];
  const shotCount = (i: number) => shots.filter((s) => s.label === i).length;

  return (
    <div hidden={!active} className="mt-5 grid min-w-0 gap-5 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
      <section className="min-w-0 break-keep rounded-xl bg-surface p-5 sm:p-5">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <FlaskConical className="h-5 w-5 shrink-0 text-g1" /> {c.settings}
        </h2>

        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold sm:text-base">{c.threshold}</span>
            <span className="text-xl font-bold tabular-nums text-g1">{thrText(threshold)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => moveThr(threshold - 0.1)} disabled={off || threshold <= THRESH_MIN_PCT} aria-label={c.thrDown} className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 h-10 w-11 shrink-0 rounded-lg border border-line bg-surface text-sm font-semibold text-g1 hover:bg-g4 disabled:cursor-not-allowed disabled:opacity-50">
              −
            </button>
            <input
              type="range"
              min={THRESH_MIN_PCT}
              max={THRESH_MAX_PCT}
              step={0.1}
              value={threshold}
              disabled={off}
              aria-label={`${c.threshold} (${THRESH_MIN_PCT}~${THRESH_MAX_PCT}%)`}
              onChange={(e) => moveThr(+e.target.value)}
              className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 h-11 w-full min-w-0 cursor-pointer accent-g1 disabled:cursor-not-allowed disabled:opacity-40"
            />
            <button type="button" onClick={() => moveThr(threshold + 0.1)} disabled={off || threshold >= THRESH_MAX_PCT} aria-label={c.thrUp} className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 h-10 w-11 shrink-0 rounded-lg border border-line bg-surface text-sm font-semibold text-g1 hover:bg-g4 disabled:cursor-not-allowed disabled:opacity-50">
              +
            </button>
          </div>
        </div>

        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold sm:text-base">{c.epochs}</span>
            <span className="text-xl font-bold tabular-nums text-g1">{epochs}</span>
          </div>
          <input type="range" min={EPOCHS_MIN} max={EPOCHS_MAX} value={epochs} disabled={off} aria-label={`${c.epochs} (${EPOCHS_MIN}~${EPOCHS_MAX})`} onChange={(e) => setEpochs(+e.target.value)} className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 h-11 w-full min-w-0 cursor-pointer accent-g1 disabled:cursor-not-allowed disabled:opacity-40" />
        </div>

        <label className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-bold sm:text-base">{c.lr}</span>
          <select value={lr} disabled={off} onChange={(e) => setLr(+e.target.value)} className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 rounded-xl border border-brd bg-bg-main px-3 py-2 font-mono text-base font-bold tabular-nums disabled:opacity-50">
            {LR_CHOICES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>

        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 gap-3">
            <span className="text-sm font-bold sm:text-base">{c.reserve}</span>
            <span className="text-base font-bold tabular-nums text-g1">{c.reserveValue(reserve)}</span>
          </div>
          <input type="range" min={0} max={RESERVE_MAX} value={reserve} disabled={off} aria-label={`${c.reserve} (0~${RESERVE_MAX})`} onChange={(e) => setReserve(+e.target.value)} className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 h-11 w-full min-w-0 cursor-pointer accent-g1 disabled:cursor-not-allowed disabled:opacity-40" />
          {baseCount != null && <p className="font-medium mt-1 text-xs text-txt2 tabular-nums">{c.trainCount(baseCount + reserve * classes.length + shots.length)}</p>}
        </div>

        <div className="mt-6 rounded-xl bg-bg-main p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-bold sm:text-base">
              <Camera className="h-4 w-4 shrink-0 text-g1" /> {c.camera}
            </span>
            <button type="button" onClick={cam === "on" ? stopCam : startCam} disabled={off} className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 rounded-lg bg-surface border border-line px-3 py-2 text-sm font-semibold text-g1 hover:bg-g5 disabled:cursor-not-allowed disabled:opacity-50">
              {cam === "on" ? c.camOff : c.camOn}
            </button>
          </div>
          {cam === "error" && <p role="alert" className="mt-2 text-sm font-bold text-red">{c.camFail}</p>}
          {cam === "on" && (
            <>
              <video ref={videoRef} autoPlay playsInline muted className="mt-3 aspect-[4/3] w-full rounded-xl bg-black object-cover" />
              <div className="mt-3 flex flex-wrap gap-2">
                {classes.map((cls, i) => (
                  <button key={cls.key} type="button" onClick={() => capture(i)} disabled={off || capturing} className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 rounded-lg bg-primary-normal px-3 py-2 text-sm font-semibold text-label-on-primary hover:bg-g2 disabled:cursor-not-allowed disabled:opacity-50">
                    {c.shoot(lang === "en" ? cls.nameEn : cls.name)} · {shotCount(i)}
                  </button>
                ))}
              </div>
            </>
          )}
          {camNote && <p role="status" className="mt-2 text-sm font-bold text-orange">{c[camNote]}</p>}
          {shots.length > 0 && (
            <div className="mt-3">
              <ul className="flex flex-wrap gap-1.5">
                {shots.map((s, i) => (
                  <li key={i}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- 이 PC 메모리의 data URL 이라 최적화할 것이 없다 */}
                    <img src={s.thumb} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" style={{ outline: `2px solid ${classes[s.label].color}` }} />
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-sm text-txt2">{c.shot(shots.length)}</span>
                <button type="button" onClick={() => setShots([])} disabled={off} className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 inline-flex items-center gap-1 text-sm font-semibold text-txt2 hover:text-red disabled:opacity-50">
                  <Trash2 className="h-4 w-4 shrink-0" /> {c.clearShots}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <button type="button" onClick={train} disabled={off} className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 inline-flex items-center justify-center gap-2 rounded-lg bg-primary-normal px-4 py-2 text-sm font-semibold text-label-on-primary hover:bg-g2 disabled:cursor-not-allowed disabled:opacity-40">
            <Play className="h-4 w-4 shrink-0" /> {c.train}
          </button>
          <button type="button" onClick={rejudge} disabled={off || lastThreshold == null || threshold === lastThreshold} className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 inline-flex items-center justify-center gap-2 rounded-lg bg-surface border border-line px-4 py-2 text-sm font-semibold text-g1 hover:bg-g5 disabled:cursor-not-allowed disabled:opacity-40">
            <RefreshCw className="h-4 w-4 shrink-0" /> {c.rejudge}
          </button>
        </div>
        {progress && <p role="status" className="mt-4 rounded-xl bg-g5 px-4 py-3 text-sm font-bold tabular-nums text-g1">{progress}</p>}
        {error && <p role="alert" className="mt-3 text-sm font-bold text-red">{c[error]}</p>}
      </section>

      <div className="grid min-w-0 gap-6">
        <section className="min-w-0 break-keep rounded-xl bg-g5 p-5 sm:p-5">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Trophy className="h-5 w-5 shrink-0 text-g1" /> {c.current}
          </h2>
          {best ? (
            <>
              <p className="mt-5 break-keep font-mono text-[clamp(1.5rem,7.5vw,2.25rem)] font-bold tabular-nums leading-tight tracking-tight text-g1 xl:text-[2.5rem]">{c.score(score100(best.graded.score, best.graded.max))}</p>
              <p className="font-medium mt-2 text-xs text-txt2">
                {thrText(best.model.threshold)} · {best.model.kind === "train" ? c.setup(best.model.epochs, best.model.lr ?? 0, best.model.reserve ?? 0, best.model.cam ?? 0) : c.kind[best.model.kind]}
              </p>
            </>
          ) : (
            <p className="font-medium mt-3 text-xs text-txt2">{status === "loading" ? c.loading : c.noModel}</p>
          )}
          {last && log.length > 1 && (
            <div className="mt-5 rounded-xl bg-surface p-5">
              <p className="text-xs font-bold text-txt2">{c.last}</p>
              <p className="mt-2 font-mono text-xl font-bold tabular-nums">{c.score(score100(last.graded.score, last.graded.max))}</p>
              <p className="font-medium mt-1 text-xs text-txt2">{c.counts(last.graded.correct, last.graded.held, last.graded.wrong)}</p>
              <p role="status" className={`mt-2 text-xs font-bold ${last.saved === "fail" ? "text-red" : last.saved ? "text-g1" : "text-txt2"}`}>
                {last.saved === "fail" ? c.saveFail : last.saved ? c.newBest : c.notBest}
              </p>
            </div>
          )}
        </section>

        {last && (
          <section className="min-w-0 rounded-xl bg-surface p-5 sm:p-5">
            <h2 className="text-base font-bold">{c.evalPhotos}</h2>
            <ul className="mt-4 grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-5">
              {evalPhotos.map((p, i) => {
                const mark = last.graded.marks[i];
                const Icon = MARK_ICON[mark];
                return (
                  <li key={p.url} className="min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element -- 224px 정적 사진 */}
                    <img src={p.url} alt={c.photoAlt(i + 1)} className="aspect-square w-full rounded-lg object-cover" />
                    <p className={`mt-1.5 flex flex-wrap items-center gap-1 break-keep text-xs font-bold ${MARK_TONE[mark]}`}>
                      <Icon className="h-3.5 w-3.5 shrink-0" /> {c.mark[mark]}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {log.length > 0 && (
          <section className="min-w-0 rounded-xl bg-surface p-5 sm:p-5">
            <h2 className="text-base font-bold">{c.log}</h2>
            {/* 영어 화면에서 표가 넓어 가로로 밀린다: 키보드로도 닿게(axe scrollable-region-focusable) */}
            <div tabIndex={0} role="region" aria-label={c.log} className="mt-3 overflow-x-auto thin-scroll focus-visible:outline-2 focus-visible:outline-g1">
              <table className="w-full break-keep text-sm">
                <thead>
                  <tr className="bg-bg-main text-left text-txt2">
                    {c.th.map((h) => (
                      <th key={h} className="whitespace-nowrap px-2 py-3 font-bold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...log].reverse().map((r) => (
                    <tr key={r.n} className="border-t border-brd">
                      <td className="px-2 py-3 tabular-nums text-txt2">{r.n}</td>
                      <td className="px-2 py-3">
                        {kindText(r)}
                        {r.best && <span className="ml-1.5 whitespace-nowrap rounded-full bg-g5 px-2 py-0.5 text-xs font-bold text-g1">{c.bestTag}</span>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 tabular-nums">{thrText(r.threshold)}</td>
                      <td className="whitespace-nowrap px-2 py-3 font-mono font-bold tabular-nums">{score100(r.score, r.max)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function Tune({ room, c, lang, testMode }: { room: string; c: C; lang: Lang; testMode: boolean }) {
  const [mode, setMode] = useState<ExamMode>("leaf");
  const [minutes, setMinutes] = useState<number>(DEFAULT_TUNE_MINUTES);
  const [start, setStart] = useState<number | null>(null);
  const [counts, setCounts] = useState<Record<ExamMode, number> | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 처음 들어온 시각은 브라우저 저장소에서만 읽을 수 있다
    setStart(tuneStart(room));
    // 선생님이 시간을 바꾸면 이미 시작한 PC도 30초 안에 새 시간으로 다시 잰다
    const read = () => fetchTuneMinutes().then((r) => r && setMinutes(r.minutes));
    read();
    const id = setInterval(read, 30_000);
    loadManifests()
      .then(({ tune }) => setCounts({ leaf: tune.eval.leaf.length, ripeness: tune.eval.ripeness.length }))
      .catch(() => undefined);
    return () => clearInterval(id);
  }, [room]);
  const left = useTuneLeft(start, minutes);
  const locked = left === 0;
  const teacher = room === TEACHER_ROOM;

  return (
    <>
      <div className="min-w-0 break-keep rounded-xl bg-surface p-5 sm:p-5">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 break-keep">
            <h2 className="mb-3 flex items-center gap-2 text-balance text-2xl font-bold">
              <FlaskConical className="h-6 w-6 shrink-0 text-g1" /> {c.title}
            </h2>
            {counts && <p className="font-medium break-keep text-pretty text-xs leading-[1.4] text-txt2">{c.desc(counts.leaf, counts.ripeness)}</p>}
          </div>
          <div className="order-first flex shrink-0 flex-wrap items-center gap-2 sm:order-none sm:flex-col sm:items-end">
            <p role="timer" aria-live="off" className={`inline-flex items-center gap-1.5 self-start rounded-full px-3.5 py-1.5 text-base font-bold tabular-nums sm:self-end ${locked ? "bg-red/10 text-red" : "bg-g5 text-g1"}`}>
              <Timer className="h-4 w-4 shrink-0" /> {left == null ? c.limit(minutes) : c.left(fmtLeft(left))}
            </p>
            <p className="font-medium text-xs text-txt2">{c.limit(minutes)}</p>
            {teacher && testMode && (
              <button type="button" onClick={() => setStart(restartTune(room))} className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-txt2 hover:text-g1 sm:self-end">
                <RotateCcw className="h-4 w-4 shrink-0" /> {c.restart}
              </button>
            )}
          </div>
        </div>
        {locked && (
          <p role="status" className="mt-4 rounded-xl bg-red/5 px-4 py-3 text-sm font-bold text-red">
            {c.timeUp}
          </p>
        )}
        <Link href="/control/battle" className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 mt-5 inline-flex w-full items-center justify-center gap-2 sm:w-auto rounded-lg bg-primary-normal px-6 py-2 text-sm font-semibold text-label-on-primary hover:bg-g2">
          <Swords className="h-4 w-4 shrink-0" /> {c.battle}
        </Link>
      </div>

      <div role="tablist" aria-label={c.title} className="mt-6 inline-flex max-w-full rounded-xl bg-surface p-1.5">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 rounded-lg px-5 py-2 text-sm font-semibold ${mode === m ? "bg-primary-normal text-label-on-primary" : "text-txt2 hover:text-g1"}`}
          >
            {c.model[m]}
          </button>
        ))}
      </div>
      {MODES.map((m) => (
        <ModelLab key={m} room={room} mode={m} c={c} lang={lang} active={mode === m} locked={locked} />
      ))}
    </>
  );
}

export default function BattleTunePage() {
  const lang = useLang();
  const c = COPY[lang];
  const [room] = useRoom();
  useRequireRoom();
  const state = useRoomState(room);
  const done = completedCount(state);
  const testMode = useTestMode();
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 하이드레이션 완료 후에만 저장된 진행 상태를 믿을 수 있다
  useEffect(() => setMounted(true), []);
  const locked = mounted && !testMode && done < 4;
  const teacherClosed = room === TEACHER_ROOM && !testMode;

  return (
    <StationShell room={room} state={state}>
      {!mounted || !room ? (
        <p role="status" className="font-medium py-10 text-center text-txt3">{c.loading}</p>
      ) : locked ? (
        <div className="rounded-xl bg-surface p-5">
          <h2 className="mb-1.5 text-2xl font-bold">{c.lockedTitle}</h2>
          <p className="font-medium mb-4 break-keep text-pretty text-xs leading-[1.4] text-txt2">{c.lockedBody(done)}</p>
          <Link href="/control" className="min-h-10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 inline-flex items-center rounded-lg bg-primary-normal px-4 py-2 text-sm font-semibold text-label-on-primary">
            {c.lockedLink}
          </Link>
        </div>
      ) : teacherClosed ? (
        <div className="rounded-xl bg-surface p-5">
          <h2 className="mb-1.5 text-2xl font-bold">{c.title}</h2>
          <p className="font-medium break-keep text-pretty text-xs leading-[1.4] text-txt2">{c.teacherRoom}</p>
        </div>
      ) : (
        <Tune room={room} c={c} lang={lang} testMode={testMode} />
      )}
    </StationShell>
  );
}
