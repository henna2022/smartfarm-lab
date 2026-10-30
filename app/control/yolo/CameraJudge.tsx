"use client";

// ━━━ STEP 2 마지막 단계 — 카메라 판정 ━━━
//   ▸ 웹캠 한 장을 지금 모드(잎 질병 · 딸기 익음)의 모델만 판정한다. 지금 모드 모델만 저장돼 있으면 찍을 수 있다.
//     STEP 2 완료는 page.tsx(onCameraJudged → recordCameraJudge): 어느 모드든 카메라 판정 한 번(모드마다 따로).
//   ▸ 판정은 camera_frames 에 한 줄 남긴다. note 문법은 예전 STEP 4 카메라와 같다(허브 표가 그대로 읽는다).
//     파일 이름 끝에 모드를 붙여(frame_0003_leaf.jpg) 이 화면의 표는 지금 모드 줄만 보인다. 허브 표는 전부.
//   ▸ 카메라를 열 수 없는 자리는 지금 모드의 견본 사진 한 장으로 판정한다 — ② 처럼 기자재 사정으로 수업이 멈추지 않게.
//     ③에서 뗀 시험 사진(testThumbs)에서 고른다. 학습 사진을 고르면 외운 답이 실력처럼 보인다. 시험 묶음이 없으면
//     (새로고침 뒤 등) 견본 전체에서. 견본은 학습 데이터와 같은 묶음의 사진이라 학습 범위 검사를 건너뛴다.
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
  ripenessSuffix,
  RIPENESS_SCORE_NOTE,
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
  if (pred.range) return `${rangeLabel(classNames, pred.range)}${ripenessSuffix(ripenessPercent(pred.probs))}`;
  if (pred.hold) return `${HOLD_LABEL} ${pred.confidence}%`;
  return `${judgementName(isRipe, pred.classIdx, pred.className)} ${pred.confidence}%` + (isRipe ? ripenessSuffix(ripenessPercent(pred.probs)) : "");
}

// 다음 파일명 — 마지막 행 번호에서 잇고 모드를 붙인다(표는 최근 80행만 보관해 길이로 세면 이름이 겹친다)
function nextFrameName(rows: readonly CameraRow[], task: TaskKey): string {
  const prev = Number(/frame_(\d+)/.exec(rows[rows.length - 1]?.file ?? "")?.[1] ?? 0);
  return `frame_${String((Number.isFinite(prev) ? prev : 0) + 1).padStart(4, "0")}_${task}.jpg`;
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
  testThumbs,
}: {
  room: string;
  /** 지금 위저드의 모드 — 이 모드의 모델만 판정한다 */
  task: TaskKey;
  /** 판정했을 때 — 이 모드 모델의 홀드아웃 정확도를 넘긴다 */
  onJudged: (accuracy: number) => void;
  /** 저장된 모델을 채점한 ⑤ 시험 사진 주소 — 카메라가 막힌 자리의 견본 판정은 여기서 고른다(없으면 견본 전체) */
  testThumbs?: readonly string[];
}) {
  const lang = useLang();
  const state = useRoomState(room);
  const trainerRef = useRef<Trainer | null>(null);
  // null = 불러오는 중. 지금 모드의 모델 · "none"(학습 전) · "blocked"(메타는 있는데 불러오지 못함: 저장이 막힌 PC)
  const [model, setModel] = useState<Loaded | "none" | "blocked" | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<"off" | "on" | "error">("off");
  const [camReady, setCamReady] = useState(false);
  const [noFrame, setNoFrame] = useState(false);
  const [judging, setJudging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<{ thumb: string; pred: Prediction } | null>(null);

  const ensureTrainer = useCallback(async () => (trainerRef.current ??= await import("@/lib/trainer")), []);

  // ponytail: IndexedDB 에서 불러온 헤드는 단계를 떠나도 해제하지 않는다(예전 STEP 4 와 같음, 작은 dense).
  //   같은 탭 메모리 폴백 헤드와 구분할 길이 생기면 언마운트 때 해제할 것.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const t = await ensureTrainer();
        const loaded = await t.loadHead(room, task);
        if (!alive) return;
        setModel(loaded ?? (t.getMeta(room, task) ? "blocked" : "none"));
        t.loadExtractor().catch(() => undefined); // 첫 촬영이 빠르도록
      } catch {
        if (alive) setModel("none");
      }
    })();
    return () => {
      alive = false;
    };
  }, [room, task, ensureTrainer]);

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

  const ready = !!model && typeof model === "object";
  const isRipe = task === "ripeness";
  const classNames = TASK_DEFS[task].classes.map((c) => c.name);

  const judge = async (fromSample: boolean) => {
    if (!model || typeof model !== "object" || judging) return;
    const startRoom = room; // 판정 중 다른 탭에서 방이 바뀌면 옛 방 결과는 버린다
    setJudging(true);
    setError(null);
    try {
      const t = await ensureTrainer();
      let canvas: HTMLCanvasElement;
      if (fromSample && testThumbs?.length) {
        canvas = t.snapshotToCanvas(await t.loadImageEl(testThumbs[Math.floor(Math.random() * testThumbs.length)]));
      } else if (fromSample) {
        const res = await fetch("/train-samples/manifest.json");
        if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
        const manifest = (await res.json()) as Record<string, string[]>;
        const keys = TASK_DEFS[task].classes.map((c) => c.sampleKey).filter((k) => manifest[k]?.length);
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
      if (getLockedRoom() !== startRoom) return;
      insertCameraFrame(room, { file: nextFrameName(state.camera_frames, task), note: frameNote(pred, isRipe, model.meta.classNames) });
      setShot({ thumb: canvas.toDataURL("image/jpeg", 0.85), pred });
      onJudged(model.meta.accuracy);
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
        {/* 정확도는 위 모드 버튼에 보인다 — 여기서는 지금 모드 모델이 없을 때만 말한다(없으면 촬영 잠금) */}
        {model && !ready && (
          <p className="text-sm font-bold text-[#B45309]">
            {pick(
              lang,
              `${MODE_NAME[task][0]} 모델을 ⑤ 평가까지 마치면 판정할 수 있어요.`,
              `Finish step 5 for the ${MODE_NAME[task][1].toLowerCase()} model to judge.`
            )}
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
            <dl className="w-full min-w-0 flex-1 space-y-1" aria-live="polite">
              <dt className="text-xs font-medium leading-relaxed text-txt3">{pick(lang, `${MODE_NAME[task][0]} 모델`, `${MODE_NAME[task][1]} model`)}</dt>
              {shot ? (
                <>
                  <dd className={`text-lg font-extrabold leading-snug text-pretty ${shot.pred.hold && !shot.pred.range ? "text-[#B45309]" : "text-g1"}`}>
                    {aiLabelText(judgementLabel(shot.pred, isRipe, classNames), lang)}
                  </dd>
                  <dd className="min-h-5 text-sm leading-relaxed text-pretty text-txt2">
                    {shot.pred.outOfScope
                      ? OUT_OF_SCOPE_NOTE[lang]
                      : [
                          !shot.pred.range && pick(lang, `신뢰도 ${shot.pred.confidence}%`, `Confidence ${shot.pred.confidence}%`),
                          isRipe && (!shot.pred.hold || shot.pred.range) && pick(lang, `익음 점수 ${ripenessPercent(shot.pred.probs)}점`, `Ripeness score ${ripenessPercent(shot.pred.probs)}`),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                  </dd>
                  {isRipe && !shot.pred.outOfScope && (!shot.pred.hold || shot.pred.range) && (
                    <dd className="text-xs leading-relaxed text-pretty text-txt3">{RIPENESS_SCORE_NOTE[lang]}</dd>
                  )}
                </>
              ) : (
                <>
                  <dd className="text-lg font-extrabold leading-snug text-g1">-</dd>
                  <dd aria-hidden="true" className="min-h-5" />
                </>
              )}
            </dl>
          </div>
        <SupabasePanel
          table="camera_frames"
          columns={CAM_COLUMNS}
          rows={state.camera_frames.filter((r) => r.file?.endsWith(`_${task}.jpg`))}
          maxRows={4}
          format={(k, v) => (k === "note" ? noteDisplay(lang, String(v ?? "-")) : String(v ?? "-"))}
        />
      </div>
    </div>
  );
}
