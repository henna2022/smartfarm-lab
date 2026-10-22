"use client";

// ━━━ STEP 2 마지막 단계 — 카메라 판정 ━━━
//   ▸ 웹캠 한 장을 잎 질병 모델과 딸기 익음 모델이 함께 판정한다(같은 임베딩 하나를 두 헤드에 넣는다).
//   ▸ 판정은 camera_frames 에 모델마다 한 줄씩 남긴다. note 문법은 예전 STEP 4 카메라와 같다(허브 표가 그대로 읽는다).
//   ▸ 카메라를 열 수 없는 자리는 견본 사진 한 장으로 판정한다 — ② 처럼 기자재 사정으로 수업이 멈추지 않게.
//     그 견본이 나온 모드의 모델만 학습 범위 검사를 건너뛴다(학습 데이터와 같은 사진이라서).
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
  type TaskKey,
} from "@/lib/leafModelConstants";
import { useLang, pick } from "@/lib/lang";
import { aiLabelText, noteDisplay } from "../displayMaps";
import { CAM_FIRST_FRAME_MS, SupabasePanel } from "../shared";
import { Camera, Video, VideoOff } from "lucide-react";

type Trainer = typeof import("@/lib/trainer");
type Loaded = NonNullable<Awaited<ReturnType<Trainer["loadHead"]>>>;
type Prediction = import("@/lib/trainer").Prediction;

const MODES: readonly TaskKey[] = ["leaf", "ripeness"];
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
  onGoTrain,
}: {
  room: string;
  /** 지금 위저드의 모드 — 없는 모델 중 다른 모드 것만 「학습하러 가기」를 보인다 */
  task: TaskKey;
  /** 두 모델이 모두 판정했을 때 — 두 모델의 홀드아웃 정확도를 넘긴다 */
  onJudged: (accuracy: Record<TaskKey, number>) => void;
  /** 「학습하러 가기」 — 그 모드로 바꾼다 */
  onGoTrain: (mode: TaskKey) => void;
}) {
  const lang = useLang();
  const state = useRoomState(room);
  const trainerRef = useRef<Trainer | null>(null);
  // null = 불러오는 중. 모드마다 모델 · "none"(학습 전) · "blocked"(메타는 있는데 불러오지 못함: 저장이 막힌 PC)
  const [models, setModels] = useState<Record<TaskKey, Loaded | "none" | "blocked"> | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<"off" | "on" | "error">("off");
  const [camReady, setCamReady] = useState(false);
  const [noFrame, setNoFrame] = useState(false);
  const [judging, setJudging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<{ thumb: string; preds: Record<TaskKey, Prediction> } | null>(null);

  const ensureTrainer = useCallback(async () => (trainerRef.current ??= await import("@/lib/trainer")), []);

  // ponytail: IndexedDB 에서 불러온 헤드는 단계를 떠나도 해제하지 않는다(예전 STEP 4 와 같음, 작은 dense 2개).
  //   같은 탭 메모리 폴백 헤드와 구분할 길이 생기면 언마운트 때 해제할 것.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const t = await ensureTrainer();
        const loaded = await Promise.all(MODES.map((m) => t.loadHead(room, m)));
        if (!alive) return;
        setModels({
          leaf: loaded[0] ?? (t.getMeta(room, "leaf") ? "blocked" : "none"),
          ripeness: loaded[1] ?? (t.getMeta(room, "ripeness") ? "blocked" : "none"),
        });
        t.loadExtractor().catch(() => undefined); // 첫 촬영이 빠르도록
      } catch {
        if (alive) setModels({ leaf: "none", ripeness: "none" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [room, ensureTrainer]);

  const stopCam = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCam("off");
    setCamReady(false);
  }, []);
  // 단계를 떠나면(언마운트) 카메라를 끈다
  useEffect(() => () => streamRef.current?.getTracks().forEach((tr) => tr.stop()), []);
  // 켜졌는데 첫 프레임이 안 오는 자리 — 견본 사진 판정을 연다
  useEffect(() => {
    if (cam !== "on" || camReady) return;
    const t = setTimeout(() => setNoFrame(true), CAM_FIRST_FRAME_MS);
    return () => clearTimeout(t);
  }, [cam, camReady]);

  const startCam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      stream.getVideoTracks().forEach((tr) => (tr.onended = stopCam)); // USB 가 빠지면 정리
      streamRef.current = stream;
      setCam("on");
    } catch {
      setCam("error");
    }
  };
  const attachVideo = (el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      el.play().catch(() => undefined);
    }
  };

  const ready = !!models && MODES.every((m) => typeof models[m] === "object");

  const judge = async (fromSample: boolean) => {
    if (!models || !ready || judging) return;
    const startRoom = room; // 판정 중 다른 탭에서 방이 바뀌면 옛 방 결과는 버린다
    setJudging(true);
    setError(null);
    try {
      const t = await ensureTrainer();
      let canvas: HTMLCanvasElement;
      let sampleMode: TaskKey | null = null;
      if (fromSample) {
        const res = await fetch("/train-samples/manifest.json");
        if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
        const manifest = (await res.json()) as Record<string, string[]>;
        sampleMode = MODES[Math.floor(Math.random() * MODES.length)];
        const keys = TASK_DEFS[sampleMode].classes.map((c) => c.sampleKey).filter((k) => manifest[k]?.length);
        const key = keys[Math.floor(Math.random() * keys.length)];
        const files = manifest[key];
        canvas = t.snapshotToCanvas(await t.loadImageEl(`/train-samples/${key}/${files[Math.floor(Math.random() * files.length)]}`));
      } else {
        const video = videoRef.current;
        if (!video || video.videoWidth === 0) return;
        canvas = t.snapshotToCanvas(video); // 중앙 정사각형 224×224 — 학습과 같은 전처리
      }
      const emb = await t.embedImage(canvas);
      const preds = {} as Record<TaskKey, Prediction>;
      for (const m of MODES) {
        const { head, meta } = models[m] as Loaded;
        preds[m] = await t.predictEmbedding(head, emb, meta.classNames, { skipScope: m === sampleMode });
      }
      if (getLockedRoom() !== startRoom) return;
      const file = nextFrameName(state.camera_frames);
      for (const m of MODES) {
        insertCameraFrame(room, { file, note: frameNote(preds[m], m === "ripeness", (models[m] as Loaded).meta.classNames) });
      }
      setShot({ thumb: canvas.toDataURL("image/jpeg", 0.85), preds });
      onJudged({ leaf: (models.leaf as Loaded).meta.accuracy, ripeness: (models.ripeness as Loaded).meta.accuracy });
    } catch {
      setError(pick(lang, "판정에 실패했어요. 다시 눌러 주세요.", "Judging failed. Press again."));
    } finally {
      setJudging(false);
    }
  };

  const camBlocked = cam === "error" || noFrame;

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-2 lg:items-start">
      <div className="bg-bg-card rounded-2xl border border-brd p-5 sm:p-6 shadow-sm min-w-0 space-y-4">
        {/* 두 모델의 정확도는 위 모드 버튼에 보인다 — 여기서는 없는 모델만 말한다(하나라도 없으면 촬영 잠금) */}
        {models && !ready && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-sm font-bold text-[#B45309]">
              {pick(
                lang,
                `${MODES.filter((m) => typeof models[m] !== "object").map((m) => MODE_NAME[m][0]).join("·")} 모델을 ⑤ 평가까지 마치면 판정할 수 있어요.`,
                `Finish step 5 for the ${MODES.filter((m) => typeof models[m] !== "object").map((m) => MODE_NAME[m][1].toLowerCase()).join(" and ")} model to judge.`
              )}
            </p>
            {MODES.filter((m) => m !== task && typeof models[m] !== "object").map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onGoTrain(m)}
                className="text-sm font-extrabold text-g1 border-2 border-g1 rounded-xl px-4 py-2 hover:bg-g5"
              >
                {m === "ripeness"
                  ? pick(lang, "딸기 익음 모델 학습하러 가기", "Go train the strawberry ripeness model")
                  : pick(lang, "잎 모델 학습하러 가기", "Go train the leaf model")}
              </button>
            ))}
          </div>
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
            className="w-full rounded-xl border border-brd bg-bg-main aspect-video object-cover"
          />
        ) : (
          <div className="w-full aspect-video rounded-xl border border-brd bg-g5 flex flex-col items-center justify-center gap-2 text-txt3">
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
                className="min-w-0 flex-1 inline-flex items-center justify-center gap-2 border border-g1 bg-g5 text-g1 text-base font-extrabold rounded-xl px-6 py-3.5 disabled:bg-bg-main disabled:text-txt2 disabled:cursor-not-allowed"
              >
                <Camera className="w-4 h-4 shrink-0" />
                {judging ? pick(lang, "판정 중…", "Judging…") : pick(lang, "촬영 · 판정", "Shoot · judge")}
              </button>
              <button
                onClick={stopCam}
                aria-label={pick(lang, "웹캠 끄기", "Turn off webcam")}
                className="text-txt3 border border-brd rounded-xl px-3 py-3 hover:border-g3"
              >
                <VideoOff className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              onClick={startCam}
              className="w-full inline-flex items-center justify-center border border-g1 bg-g5 text-g1 text-base font-extrabold rounded-xl px-6 py-3.5"
            >
              {cam === "error" ? pick(lang, "웹캠 다시 켜기", "Try the webcam again") : pick(lang, "웹캠 켜기", "Turn on webcam")}
            </button>
          )}
          {camBlocked && (
            <button
              onClick={() => judge(true)}
              disabled={!ready || judging}
              className="text-sm font-extrabold text-txt2 border-2 border-brd rounded-xl px-5 py-3 hover:border-g3 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {pick(lang, "견본 사진으로 판정", "Judge a sample photo")}
            </button>
          )}
        </div>
        {camBlocked && (
          <p role="status" className="text-sm text-txt2">
            {pick(lang, "웹캠을 쓸 수 없어요. 견본 사진으로 판정하고 선생님께 알려 주세요.", "The webcam isn't available. Judge a sample photo and tell your teacher.")}
          </p>
        )}
        {error && <p role="alert" className="text-sm font-bold text-red">{error}</p>}
      </div>

      <div className="min-w-0 space-y-4">
          <div className="bg-bg-card rounded-2xl border border-brd p-5 sm:p-6 shadow-sm flex flex-col gap-5 sm:flex-row sm:items-start">
            {shot ? (
            // eslint-disable-next-line @next/next/no-img-element -- 방금 찍은 dataURL 썸네일
            <img src={shot.thumb} alt={pick(lang, "방금 판정한 사진", "The photo just judged")} className="w-24 h-24 rounded-xl border border-brd object-cover shrink-0" />
            ) : (
              <div aria-hidden="true" className="w-24 h-24 rounded-xl border border-brd bg-bg-main shrink-0" />
            )}
            <dl className="grid w-full min-w-0 flex-1 divide-y divide-brd" aria-live="polite">
              {shot ? MODES.map((m) => {
                const pred = shot.preds[m];
                const isRipe = m === "ripeness";
                const classNames = TASK_DEFS[m].classes.map((c) => c.name);
                return (
                  <div key={m} className="min-w-0 space-y-1 py-4 first:pt-0 last:pb-0">
                    <dt className="text-xs font-medium leading-relaxed text-txt3">{pick(lang, `${MODE_NAME[m][0]} 모델`, `${MODE_NAME[m][1]} model`)}</dt>
                    <dd className={`text-lg font-extrabold leading-snug text-pretty ${pred.hold && !pred.range ? "text-[#B45309]" : "text-g1"}`}>
                      {aiLabelText(judgementLabel(pred, isRipe, classNames), lang)}
                    </dd>
                    <dd className="min-h-5 text-sm leading-relaxed text-pretty text-txt2">
                      {pred.outOfScope
                        ? OUT_OF_SCOPE_NOTE[lang]
                        : [
                            !pred.range && pick(lang, `신뢰도 ${pred.confidence}%`, `Confidence ${pred.confidence}%`),
                            isRipe && (!pred.hold || pred.range) && pick(lang, `익음 정도 약 ${ripenessPercent(pred.probs)}%`, `About ${ripenessPercent(pred.probs)}% ripe`),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                    </dd>
                  </div>
                );
              }) : MODES.map((m) => (
                <div key={m} className="min-w-0 space-y-1 py-4 first:pt-0 last:pb-0">
                  <dt className="text-xs font-medium leading-relaxed text-txt3">{pick(lang, `${MODE_NAME[m][0]} 모델`, `${MODE_NAME[m][1]} model`)}</dt>
                  <dd className="text-lg font-extrabold leading-snug text-g1">-</dd>
                  <dd aria-hidden="true" className="min-h-5" />
                </div>
              ))}
            </dl>
          </div>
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
