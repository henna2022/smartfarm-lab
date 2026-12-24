"use client";

// ━━━ STEP 2 마지막 단계 — 카메라 판정 ━━━
//   ▸ 선택한 모드의 모델만 불러와 사진 한 장을 판정한다. 다른 모델의 학습 여부와 무관하다.
//   ▸ 판정은 camera_frames 에 촬영마다 한 줄씩 남긴다. note 문법은 예전 STEP 4 카메라와 같다(허브 표가 그대로 읽는다).
//   ▸ 카메라를 열 수 없는 자리는 견본 사진 한 장으로 판정한다 — ② 처럼 기자재 사정으로 수업이 멈추지 않게.
//     선택한 모드의 견본만 쓰며, 학습 데이터와 같은 사진이라 범위 검사를 건너뛴다.
import { useCallback, useEffect, useRef, useState } from "react";
import { insertCameraFrame, getLockedRoom, useRoomState, type CameraRow } from "@/lib/sim";
import {
  HOLD_LABEL,
  OUT_OF_SCOPE_LABEL,
  OUT_OF_SCOPE_NOTE,
  TASK_DEFS,
  judgementLabel,
  judgementName,
  rangeLabel,
  ripenessPercent,
  MODEL_SCORE_NOTE,
  RIPENESS_INDEX_NOTE,
  type TaskKey,
} from "@/lib/leafModelConstants";
import { useLang, pick } from "@/lib/lang";
import { aiLabelText, noteDisplay } from "../displayMaps";
import { CAM_FIRST_FRAME_MS, SupabasePanel } from "../shared";
import { Camera, Video, VideoOff } from "lucide-react";

type Trainer = typeof import("@/lib/trainer");
type Loaded = NonNullable<Awaited<ReturnType<Trainer["loadHead"]>>>;
type Prediction = import("@/lib/trainer").Prediction;

const MODE_NAME: Record<TaskKey, [string, string]> = {
  leaf: ["잎 질병", "Leaf disease"],
  ripeness: ["딸기 익음", "Strawberry ripeness"],
};

// camera_frames note — 예전 STEP 4 카메라(2026-10-21 삭제)와 같은 규칙. 학습 범위 밖은 숫자 대신 이유, 구간 판정은 신뢰도 없이
function frameNote(pred: Prediction, isRipe: boolean, classNames: readonly string[]): string {
  if (pred.outOfScope) return OUT_OF_SCOPE_LABEL;
  if (pred.range) return `${rangeLabel(classNames, pred.range)} · 익음 정도 ${ripenessPercent(pred.probs)}%`;
  if (pred.hold) return `${HOLD_LABEL} ${pred.confidence}%`;
  return `${judgementName(isRipe, pred.classIdx, pred.className)} ${pred.confidence}%` + (isRipe ? ` · 익음 정도 ${ripenessPercent(pred.probs)}%` : "");
}

// 다음 파일명 — 마지막 행 번호에서 잇는다(표는 최근 80행만 보관해 길이로 세면 이름이 겹친다)
function nextFrameName(rows: readonly CameraRow[]): string {
  const prev = Number(/frame_(\d+)/.exec(rows[rows.length - 1]?.file ?? "")?.[1] ?? 0);
  return `frame_${String((Number.isFinite(prev) ? prev : 0) + 1).padStart(4, "0")}.jpg`;
}

const CAM_COLUMNS = [
  { key: "id", label: "id" },
  { key: "file", label: "file" },
  { key: "note", label: "note" },
];

export function CameraJudge({
  room,
  task,
  onJudged,
}: {
  room: string;
  /** 이 모드의 모델만 불러와 판정한다. */
  task: TaskKey;
  /** 선택한 모델의 판정 완료와 홀드아웃 정확도를 넘긴다. */
  onJudged: (task: TaskKey, accuracy: number) => void;
}) {
  const lang = useLang();
  const state = useRoomState(room);
  const trainerRef = useRef<Trainer | null>(null);
  // null = 불러오는 중. 선택한 모델 · "none"(학습 전) · "blocked"(메타는 있는데 불러오지 못함: 저장이 막힌 PC)
  const [model, setModel] = useState<Loaded | "none" | "blocked" | null>(null);
  const aliveRef = useRef(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<"off" | "on" | "error">("off");
  const [camReady, setCamReady] = useState(false);
  const [noFrame, setNoFrame] = useState(false);
  const [judging, setJudging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<{ thumb: string; pred: Prediction; fromSample: boolean } | null>(null);

  const ensureTrainer = useCallback(async () => (trainerRef.current ??= await import("@/lib/trainer")), []);

  // Release owned IndexedDB loads; shared memory fallback stays available.
  useEffect(() => {
    let alive = true;
    let release: (() => void) | undefined;
    (async () => {
      try {
        const t = await ensureTrainer();
        const loaded = await t.loadHead(room, task);
        if (loaded) release = () => t.releaseLoadedHead(loaded.head);
        if (!alive) { release?.(); return; }
        setModel(loaded ?? (t.getMeta(room, task) ? "blocked" : "none"));
        t.loadExtractor().catch(() => undefined); // 첫 촬영이 빠르도록
      } catch {
        if (alive) setModel("blocked");
      }
    })();
    return () => {
      alive = false;
      release?.();
    };
  }, [room, task, ensureTrainer]);

  const stopCam = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCam("off");
    setCamReady(false);
  }, []);
  // 단계를 떠나면(언마운트) 카메라를 끈다
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);
  // 켜졌는데 첫 프레임이 안 오는 자리 — 견본 사진 판정을 연다
  useEffect(() => {
    if (cam !== "on" || camReady) return;
    const t = setTimeout(() => setNoFrame(true), CAM_FIRST_FRAME_MS);
    return () => clearTimeout(t);
  }, [cam, camReady]);

  const startingRef = useRef(false);
  const startCam = async () => {
    if (streamRef.current || startingRef.current) return;
    startingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      if (!aliveRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      setNoFrame(false);
      stream.getVideoTracks().forEach((tr) => (tr.onended = stopCam)); // USB 가 빠지면 정리
      streamRef.current = stream;
      setCam("on");
    } catch {
      setCam("error");
    } finally {
      startingRef.current = false;
    }
  };
  const attachVideo = (el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      el.play().catch(() => undefined);
    }
  };

  const ready = model !== null && typeof model === "object";

  const judge = async (fromSample: boolean) => {
    if (!model || typeof model !== "object" || judging) return;
    const startRoom = room; // 판정 중 다른 탭에서 방이 바뀌면 옛 방 결과는 버린다
    setJudging(true);
    setError(null);
    try {
      const t = await ensureTrainer();
      let canvas: HTMLCanvasElement;
      if (fromSample) {
        const res = await fetch("/train-samples/manifest.json");
        if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
        const manifest = (await res.json()) as Record<string, string[]>;
        const keys = TASK_DEFS[task].classes.map((c) => c.sampleKey).filter((k) => manifest[k]?.length);
        if (!keys.length) throw new Error("No sample photos for this model");
        const key = keys[Math.floor(Math.random() * keys.length)];
        const files = manifest[key];
        canvas = t.snapshotToCanvas(await t.loadImageEl(`/train-samples/${key}/${files[Math.floor(Math.random() * files.length)]}`));
      } else {
        const video = videoRef.current;
        if (!video || video.videoWidth === 0) return;
        canvas = t.snapshotToCanvas(video); // 중앙 정사각형 224×224 — 학습과 같은 전처리
      }
      const emb = await t.embedImage(canvas);
      const pred = await t.predictEmbedding(model.head, emb, model.meta.classNames, { skipScope: fromSample });
      if (!aliveRef.current || getLockedRoom() !== startRoom) return;
      const file = nextFrameName(state.camera_frames);
      insertCameraFrame(room, { file, note: frameNote(pred, task === "ripeness", model.meta.classNames) });
      setShot({ thumb: canvas.toDataURL("image/jpeg", 0.85), pred, fromSample });
      onJudged(task, model.meta.accuracy);
    } catch {
      setError(pick(lang, "판정에 실패했어요. 다시 눌러 주세요.", "The check failed. Press again."));
    } finally {
      setJudging(false);
    }
  };

  const camBlocked = cam === "error" || noFrame;

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-2 lg:items-start">
      <div className="bg-surface rounded-xl border border-line p-5 sm:p-6 shadow-none min-w-0 space-y-4">
        <p className="text-sm font-bold text-label-normal">
          {pick(lang, `${MODE_NAME[task][0]} 모델로만 판정해요.`, `Only the ${MODE_NAME[task][1].toLowerCase()} model checks this photo.`)}
        </p>
        <p className="text-sm text-label-neutral leading-[1.4]">
          {pick(lang, task === "leaf" ? "잎 한 장이 화면 가운데를 크게 채우게 찍어요. 다른 대상은 이 모델의 판정 대상이 아니에요." : "딸기 열매 하나가 화면 가운데를 크게 채우게 찍어요. 잎은 이 모델의 판정 대상이 아니에요.", task === "leaf" ? "Fill the center with one leaf. Other subjects are outside this model's task." : "Fill the center with one strawberry. Leaves are outside this model's task.")}
        </p>
        {model === null && <p role="status" className="text-sm text-label-alternative">{pick(lang, "선택한 모델을 불러오는 중…", "Loading the selected model…")}</p>}
        {model && !ready && (
          <p role="status" className="text-sm font-bold text-[#B45309]">
            {model === "blocked"
              ? pick(lang, "저장된 모델을 불러오지 못했어요. 이 모드의 ①부터 다시 학습하고 ⑤ 평가를 마쳐 주세요.", "Couldn't load the saved model. Retrain this mode from step 1 and finish step 5.")
              : pick(lang, `${MODE_NAME[task][0]} 모델을 ⑤ 평가까지 마치면 판정할 수 있어요.`, `Finish step 5 for the ${MODE_NAME[task][1].toLowerCase()} model to check photos.`)}
          </p>
        )}

        {cam === "on" ? (
          <video
            ref={attachVideo}
            autoPlay
            playsInline
            muted
            onLoadedData={() => {
              setCamReady(true);
              setNoFrame(false);
            }}
            aria-label={pick(lang, "웹캠 미리보기", "Webcam preview")}
            className="w-full rounded-xl border border-line bg-bg-alt aspect-video object-cover"
          />
        ) : (
          <div className="w-full aspect-video rounded-xl border border-line bg-sub-normal flex flex-col items-center justify-center gap-2 text-label-alternative">
            <Video className="w-8 h-8 mb-1" />
            <p className="text-xs">{pick(lang, "웹캠이 꺼져 있어요", "The webcam is off")}</p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {cam === "on" ? (
            <>
              <button
                onClick={() => judge(false)}
                disabled={!ready || judging || !camReady}
                className="min-w-0 flex-1 inline-flex items-center justify-center gap-2 border border-inverse-bg bg-sub-normal text-label-normal text-base font-bold rounded-xl px-6 py-3.5 disabled:bg-bg-alt disabled:text-label-neutral disabled:cursor-not-allowed"
              >
                <Camera className="w-4 h-4 shrink-0" />
                {judging ? pick(lang, "판정 중…", "Checking…") : pick(lang, "촬영 · 판정", "Take photo and check")}
              </button>
              <button
                onClick={stopCam}
                aria-label={pick(lang, "웹캠 끄기", "Turn off webcam")}
                className="text-label-alternative border border-line rounded-xl px-3 py-3 hover:border-line"
              >
                <VideoOff className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              onClick={startCam}
              disabled={!ready}
              className="w-full inline-flex items-center justify-center border border-inverse-bg bg-sub-normal text-label-normal text-base font-bold rounded-xl px-6 py-3.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {cam === "error" ? pick(lang, "웹캠 다시 켜기", "Try the webcam again") : pick(lang, "웹캠 켜기", "Turn on webcam")}
            </button>
          )}
          {camBlocked && (
            <button
              onClick={() => judge(true)}
              disabled={!ready || judging}
              className="text-sm font-bold text-label-neutral border-2 border-line rounded-xl px-5 py-3 hover:border-line disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {pick(lang, "견본 사진으로 판정", "Check a sample photo")}
            </button>
          )}
        </div>
        {camBlocked && (
          <p role="status" className="text-sm text-label-neutral">
            {pick(lang, "웹캠을 쓸 수 없어요. 견본 사진으로 판정하고 선생님께 알려 주세요.", "The webcam isn't available. Check a sample photo and tell your teacher.")}
          </p>
        )}
        {error && <p role="alert" className="text-sm font-bold text-red">{error}</p>}
      </div>

      <div className="min-w-0 space-y-4">
          <div className="bg-surface rounded-xl border border-line p-5 sm:p-6 shadow-none flex flex-col gap-5 sm:flex-row sm:items-start">
            {shot ? (
            // eslint-disable-next-line @next/next/no-img-element -- 방금 찍은 dataURL 썸네일
            <img src={shot.thumb} alt={pick(lang, "방금 판정한 사진", "The photo just checked")} className="w-24 h-24 rounded-xl border border-line object-cover shrink-0" />
            ) : (
              <div aria-hidden="true" className="w-24 h-24 rounded-xl border border-line bg-bg-alt shrink-0" />
            )}
            <dl className="grid w-full min-w-0 flex-1 divide-y divide-brd" aria-live="polite">
              {shot ? [task].map((m) => {
                const pred = shot.pred;
                const isRipe = m === "ripeness";
                const classNames = TASK_DEFS[m].classes.map((c) => c.name);
                return (
                  <div key={m} className="min-w-0 space-y-1 py-4 first:pt-0 last:pb-0">
                    <dt className="text-xs font-medium leading-[1.4] text-label-alternative">{pick(lang, `${MODE_NAME[m][0]} 모델`, `${MODE_NAME[m][1]} model`)}</dt>
                    <dd className={`text-lg font-bold leading-[1.4] text-pretty ${pred.hold && !pred.range ? "text-[#B45309]" : "text-label-normal"}`}>
                      {aiLabelText(judgementLabel(pred, isRipe, classNames), lang)}
                    </dd>
                    <dd className="min-h-5 text-sm leading-[1.4] text-pretty text-label-neutral">
                      {pred.outOfScope
                        ? OUT_OF_SCOPE_NOTE[lang]
                        : [
                            !pred.range && pick(lang, `신뢰도 ${pred.confidence}%`, `Confidence ${pred.confidence}%`),
                            isRipe && (!pred.hold || pred.range) && pick(lang, `익음 분류 지수 ${ripenessPercent(pred.probs)}/100`, `Ripeness index ${ripenessPercent(pred.probs)}/100`),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                    </dd>
                  </div>
                );
              }) : [task].map((m) => (
                <div key={m} className="min-w-0 space-y-1 py-4 first:pt-0 last:pb-0">
                  <dt className="text-xs font-medium leading-[1.4] text-label-alternative">{pick(lang, `${MODE_NAME[m][0]} 모델`, `${MODE_NAME[m][1]} model`)}</dt>
                  <dd className="text-lg font-bold leading-[1.4] text-label-normal">-</dd>
                  <dd aria-hidden="true" className="min-h-5" />
                </div>
              ))}
            </dl>
          </div>
        <p className="text-xs leading-[1.4] text-label-alternative">{MODEL_SCORE_NOTE[lang]}</p>
        {task === "ripeness" && <p className="text-xs leading-[1.4] text-label-alternative">{RIPENESS_INDEX_NOTE[lang]}</p>}
        {shot?.fromSample && <p role="status" className="text-xs leading-[1.4] text-label-alternative">{pick(lang, "견본 사진으로 동작을 확인했어요. 학습에 사용한 사진일 수 있으므로 새 사진에 대한 성능 평가로 보지는 않아요.", "This checks operation with a sample photo. It may be training data, so it does not measure performance on new photos.")}</p>}
        <SupabasePanel
          table="camera_frames"
          columns={CAM_COLUMNS}
          rows={state.camera_frames}
          maxRows={4}
          format={(k, v) => (k === "note" ? noteDisplay(lang, String(v ?? "-")) : String(v ?? "-"))}
        />
      </div>
    </div>
  );
}
