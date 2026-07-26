"use client";

// ━━━ STEP 4 — 실물 카메라(NC-150 USB 웹캠) 연결 (PC 레이아웃) ━━━
//
//   ▸ 시뮬레이션이 아니라 "진짜" 카메라: getUserMedia 로 학생 PC의 NC-150
//     USB 웹캠을 열어 라이브 프리뷰 + 스냅샷 촬영.
//   ▸ 촬영한 스냅샷은 STEP 2에서 학습해 IndexedDB 에 저장한 "내 모델"로
//     즉시 판정 (건강한 잎 / 병해 잎 / 신뢰도 75% 미만은 판단보류).
//   ▸ 웹캠 권한 거부·카메라 없음 → 기존 시뮬레이션(체험 모드)으로 자동 폴백
//     (수업 안전망 — 폴백 중임을 배너로 명시).
import { memo, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  useRoom,
  useRoomState,
  insertCameraFrame,
  setCameraSummary,
  activateStation,
  deactivateStation,
  wizardKey,
  type CameraRow,
} from "@/lib/sim";
import {
  LabShell,
  RoomBadge,
  ProgressBadge,
  TeacherCheckButton,
  StationTitle,
  ConceptCard,
  StepTitle,
  CodeView,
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
  CheckCircle2,
  Sprout,
  Calendar,
  MessageSquareText,
  Leaf,
  Flower2,
  type LucideIcon,
  RadioTower,
  Link2,
  Smartphone,
  AlertTriangle,
  Brain,
  RefreshCw,
} from "lucide-react";

// 타입만 가져온다 — tfjs/trainer 코드는 dynamic import 로 이 페이지에서만 로드됨
type Trainer = typeof import("@/lib/trainer");
type LoadedModel = NonNullable<Awaited<ReturnType<Trainer["loadHead"]>>>;
type Prediction = import("@/lib/trainer").Prediction;

// 판단보류 기준 — lib/trainer.ts 의 HOLD_THRESHOLD 와 같은 값
const HOLD_THRESHOLD = 75;
const HOLD_LABEL = "판단보류";

// 체험 모드 폴백에서 쓰는 장면 목록 (기존 시뮬레이션과 동일)
const SCENES = ["딸기 잎 감지", "딸기 꽃 감지", "열매 감지", "포기 전체"];

// 다음 스냅샷 파일명 — 마지막 행의 번호에서 이어 붙인다.
//   실습용 테이블은 최근 80행만 보관하므로, 배열 길이로 번호를 매기면 오래된 행이
//   밀려난 뒤 같은 파일명이 다시 만들어진다.
function nextFrameName(rows: readonly CameraRow[]): string {
  const last = rows[rows.length - 1];
  const prev = last ? Number(/frame_(\d+)/.exec(last.file)?.[1] ?? 0) : 0;
  const n = (Number.isFinite(prev) ? prev : 0) + 1;
  return `frame_${String(n).padStart(4, "0")}.jpg`;
}

// note 종류별 아이콘/색 — 타임라인 배지 구분용 (AI 판정 결과 + 체험 모드 장면 모두 지원)
type NoteMeta = { Icon: LucideIcon; badge: string };
function noteMeta(note: string): NoteMeta {
  if (note.includes("건강")) return { Icon: Leaf, badge: "bg-g5 border-g4 text-g1" };
  if (note.includes("병해")) return { Icon: AlertTriangle, badge: "bg-[#fef2f2] border-[#f7c9c9] text-[#c23a3a]" };
  if (note.includes(HOLD_LABEL)) return { Icon: AlertTriangle, badge: "bg-[#fffbeb] border-[#fde68a] text-[#B45309]" };
  if (note.includes("스냅샷")) return { Icon: Camera, badge: "bg-[#f6f5ef] border-brd text-txt2" };
  if (note.includes("잎")) return { Icon: Leaf, badge: "bg-g5 border-g4 text-g1" };
  if (note.includes("꽃")) return { Icon: Flower2, badge: "bg-[#fdf2f8] border-[#f9c9dd] text-[#be1a5f]" };
  if (note.includes("열매")) return { Icon: Sprout, badge: "bg-[#fef2f2] border-[#f7c9c9] text-[#c23a3a]" };
  return { Icon: Sprout, badge: "bg-[#f6f5ef] border-brd text-txt2" }; // 포기 전체 등
}

type Mode = "real" | "fallback";
type CamPhase = "idle" | "connecting" | "live";
type FbPhase = "idle" | "connecting" | "ready";
type Shot = { thumb: string; pred: Prediction | null };

/** ✍️ 오늘 농장 요약 — 키 입력마다 스토어(localStorage 직렬화)+페이지 전체 리렌더가 돌지
 *  않도록, 입력은 이 작은 컴포넌트의 로컬 상태로 받고 저장은 잠깐 멈췄을 때(0.5초)
 *  한 번만 한다. (blur·언마운트 시에도 마지막 내용을 저장해 글자가 유실되지 않는다) */
const SummaryCard = memo(function SummaryCard({
  room,
  saved,
}: {
  room: string;
  saved: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<{ room: string; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current) {
      setCameraSummary(pending.current.room, pending.current.text);
      pending.current = null;
    }
    setDraft(null); // 이후 표시는 스토어 값으로
  }, []);

  // 언마운트(페이지 이동) 시 저장 안 된 마지막 내용을 반드시 커밋
  useEffect(() => flush, [flush]);

  const onChange = (text: string) => {
    setDraft(text);
    pending.current = { room, text };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  };

  const shown = draft ?? saved;
  return (
    <div className="bg-g5 rounded-2xl p-5">
      <div className="flex items-center gap-2 mb-1.5">
        <MessageSquareText className="w-5 h-5 text-g1 shrink-0" />
        <h3 className="text-sm font-extrabold text-g1">오늘 농장 요약</h3>
      </div>
      <p className="text-sm text-txt2 leading-relaxed mb-3">
        이 판정 기록을 보고, <b>오늘 딸기 농장에 무슨 일이 있었는지 한 문장으로</b>{" "}
        정리해보세요.
      </p>
      <textarea
        value={shown}
        onChange={(e) => onChange(e.target.value)}
        onBlur={flush}
        rows={3}
        placeholder="오늘 우리 농장은 ______ 했다."
        className="w-full resize-none rounded-xl border border-brd bg-bg-card px-3.5 py-2.5 text-sm text-txt placeholder:text-txt3 focus:outline-none focus:border-g3"
      />
      {shown.trim().length > 0 && (
        <p className="mt-2 text-xs font-bold text-g1 inline-flex items-center gap-1" style={{ animation: "fadeIn 0.3s" }}>
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          요약 저장됨
        </p>
      )}
    </div>
  );
});

export default function CameraStationPage() {
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const active = state.stations.camera.active;

  // ── 실물 웹캠 ──
  const [mode, setMode] = useState<Mode>("real");
  const [camPhase, setCamPhase] = useState<CamPhase>("idle");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  // 첫 프레임이 실제로 도착했는지 — 도착 전에 촬영하면 빈 화면이 찍히므로 버튼을 잠근다
  const [videoReady, setVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // ── STEP 2 에서 학습한 내 모델 (IndexedDB) ──
  const trainerRef = useRef<Trainer | null>(null);
  const modelRef = useRef<LoadedModel | null>(null); // 판정용 head (렌더링에는 안 씀)
  const [modelMeta, setModelMeta] = useState<LoadedModel["meta"] | null>(null);
  // "blocked": 학습 메타는 있는데 모델을 못 불러옴 — 브라우저 저장(IndexedDB)이 제한된 PC.
  //            (같은 탭에서 STEP 2를 마치고 오면 trainer의 메모리 폴백으로 "ready"가 된다)
  const [modelStatus, setModelStatus] = useState<
    "loading" | "ready" | "none" | "blocked"
  >("loading");

  // ── 촬영·판정 ──
  const [lastShot, setLastShot] = useState<Shot | null>(null);
  const [judging, setJudging] = useState(false);
  const [shotError, setShotError] = useState<string | null>(null);

  // ── 체험 모드 폴백 (기존 시뮬레이션) ──
  const [fbPhase, setFbPhase] = useState<FbPhase>(active && mode === "fallback" ? "ready" : "idle");
  const [camUrl, setCamUrl] = useState<string | null>(null);

  const ensureTrainer = useCallback(async (): Promise<Trainer> => {
    if (!trainerRef.current) {
      trainerRef.current = await import("@/lib/trainer");
    }
    return trainerRef.current;
  }, []);

  // 방 번호별 저장된 모델을 IndexedDB 에서 불러온다
  useEffect(() => {
    let aliveFlag = true;
    modelRef.current = null;
    (async () => {
      try {
        const t = await ensureTrainer();
        if (!aliveFlag) return;
        setModelStatus("loading");
        setModelMeta(null);
        const loaded = await t.loadHead(room);
        if (!aliveFlag) return;
        if (loaded) {
          modelRef.current = loaded;
          setModelMeta(loaded.meta);
          setModelStatus("ready");
          // 첫 촬영이 빠르도록 특징 추출기 미리 로드 (셀프호스팅 /models/)
          t.loadExtractor().catch(() => undefined);
        } else {
          // 메타는 있는데 모델 로드 실패 → IndexedDB가 제한된 PC (새 탭/새로고침 상태)
          setModelStatus(t.getMeta(room) ? "blocked" : "none");
        }
      } catch {
        if (aliveFlag) setModelStatus("none");
      }
    })();
    return () => {
      aliveFlag = false;
    };
  }, [room, ensureTrainer]);

  // 언마운트 시 웹캠 정리
  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    },
    []
  );

  // 라이브 상태 → <video> 에 스트림 연결
  useEffect(() => {
    if (camPhase === "live" && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => undefined);
    }
  }, [camPhase, deviceId]);

  // 위저드에서 다른 세부 단계로 갔다 돌아오면 <video> 가 새로 마운트되므로,
  // ref 콜백에서도 같은 스트림 연결을 수행한다 (STEP 2 의 attachVideo 패턴)
  const attachVideo = (el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      // 새로 마운트된 video 는 첫 프레임이 다시 도착할 때까지 촬영을 잠근다
      // (도착 전에 찍으면 빈 화면이 찍힌다 — onLoadedData 가 다시 풀어준다)
      if (el.readyState < 2) setVideoReady(false);
      el.play().catch(() => undefined);
    }
  };

  const currentLabel =
    devices.find((d) => d.deviceId === deviceId)?.label || "USB 웹캠";

  const disconnect = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCamPhase("idle");
    setVideoReady(false);
    deactivateStation(room, "camera");
  };

  // USB가 뽑히는 등 트랙이 끊기면 "연결된 척"으로 남지 않게 정리
  // (수동 stop()은 ended 이벤트를 발생시키지 않으므로 disconnect와 충돌하지 않는다)
  const watchTrackEnd = (stream: MediaStream) => {
    stream.getVideoTracks().forEach((tr) => {
      tr.onended = () => disconnect();
    });
  };

  // ━━━ ① 웹캠 연결 (실패 시 체험 모드로 전환) ━━━
  const connect = async () => {
    setCamPhase("connecting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 1280, height: 720 },
      });
      watchTrackEnd(stream);
      streamRef.current = stream;
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(
        (d) => d.kind === "videoinput"
      );
      const settings = stream.getVideoTracks()[0]?.getSettings();
      setDevices(devs);
      setDeviceId(settings?.deviceId ?? devs[0]?.deviceId ?? null);
      setCamPhase("live");
      const label =
        devs.find((d) => d.deviceId === settings?.deviceId)?.label || "USB 웹캠";
      activateStation(room, "camera", { url: `usb://${label}` });
    } catch {
      // 권한 거부·카메라 없음 → 수업이 멈추지 않게 체험 모드 시뮬레이션으로
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
      setCamPhase("idle");
      setMode("fallback");
    }
  };

  const switchDevice = async (id: string) => {
    if (id === deviceId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: id }, width: 1280, height: 720 },
      });
      watchTrackEnd(stream);
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = stream;
      setDeviceId(id);
      setVideoReady(false); // 새 카메라 첫 프레임 도착까지 촬영 잠금
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => undefined);
      }
    } catch {
      /* 전환 실패 — 기존 카메라 유지 */
    }
  };

  // ━━━ ③ 촬영 → 내 모델로 판정 → 실습용 DB 저장 ━━━
  const capture = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || judging) return;
    setJudging(true);
    setShotError(null);
    try {
      const t = await ensureTrainer();
      const canvas = t.snapshotToCanvas(video, 320); // 중앙 정사각형 스냅샷
      const thumb = canvas.toDataURL("image/jpeg", 0.85);
      let pred: Prediction | null = null;
      let note = "스냅샷";
      if (modelRef.current) {
        pred = await t.predictImage(modelRef.current.head, canvas);
        note = pred.hold
          ? `${HOLD_LABEL} ${pred.confidence}%`
          : `${pred.className} ${pred.confidence}%`;
      }
      insertCameraFrame(room, { file: nextFrameName(state.camera_frames), note });
      setLastShot({ thumb, pred });
    } catch {
      setShotError("촬영·판정에 실패했어요 — 다시 눌러보세요.");
    }
    setJudging(false);
  };

  // ━━━ 체험 모드 폴백 (기존 시뮬레이션 흐름 유지) ━━━
  const fbConnect = () => {
    setFbPhase("connecting");
    setTimeout(() => {
      setCamUrl("https://cam.smartfarm.app/live");
      setFbPhase("ready");
    }, 1000);
  };

  const fbCapture = () => {
    const scene = SCENES[Math.floor(Math.random() * SCENES.length)];
    insertCameraFrame(room, { file: nextFrameName(state.camera_frames), note: scene });
  };

  const fbGoLive = () => {
    fbCapture();
    activateStation(room, "camera", { url: camUrl });
  };

  const retryReal = () => {
    setMode("real");
    setCamPhase("idle");
    setFbPhase("idle");
  };

  const live = mode === "real" && camPhase === "live";
  const fbLive = mode === "fallback" && active;
  const lastPredText = lastShot
    ? lastShot.pred
      ? lastShot.pred.hold
        ? `"${HOLD_LABEL}" (${lastShot.pred.confidence}%)`
        : `"${lastShot.pred.className}" (${lastShot.pred.confidence}%)`
      : null
    : null;

  // ── 미리보기 (실물 웹캠 or 체험 모드) — 여러 세부 단계에서 재사용 (한 번에 하나만 마운트) ──
  const preview =
    mode === "real" ? (
      <div className="rounded-2xl overflow-hidden bg-[#10241c] aspect-video relative">
        <video
          ref={attachVideo}
          autoPlay
          playsInline
          muted
          onLoadedData={() => setVideoReady(true)} // 첫 프레임 도착 → 촬영 버튼 활성화
          aria-label="웹캠 라이브 프리뷰"
          className={`w-full h-full object-cover ${live ? "" : "hidden"}`}
        />
        {live ? (
          <>
            <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/60 text-white text-[11px] font-bold px-2 py-1 rounded-md">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" style={{ animation: "simPulse 1.2s infinite" }} />
              LIVE
            </div>
            <div className="absolute bottom-2 right-2 text-white/70 text-[10px] font-mono">
              {state.camera_frames.length} frames
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-center text-white/40">
              <Camera className="w-8 h-8 mb-1 mx-auto block" />
              <p className="text-xs">아직 웹캠이 연결되지 않았어요</p>
            </div>
          </div>
        )}
      </div>
    ) : (
      <div className="rounded-2xl overflow-hidden bg-[#10241c] aspect-video relative flex items-center justify-center">
        {fbLive ? (
          <>
            <Sprout className="w-12 h-12 text-g3" style={{ animation: "simPulse 2s infinite" }} />
            <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/60 text-white text-[11px] font-bold px-2 py-1 rounded-md">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" style={{ animation: "simPulse 1.2s infinite" }} />
              LIVE
            </div>
            <div className="absolute top-2 right-2 bg-[#B45309]/85 text-white text-[10px] font-bold px-2 py-1 rounded-md">
              체험 모드
            </div>
            <div className="absolute bottom-2 right-2 text-white/70 text-[10px] font-mono">
              {state.camera_frames.length} frames
            </div>
          </>
        ) : (
          <div className="text-center text-white/40">
            <Camera className="w-8 h-8 mb-1 mx-auto block" />
            <p className="text-xs">아직 카메라가 연결되지 않았어요</p>
          </div>
        )}
      </div>
    );

  // 연결 완료 판정 — 실물 라이브·체험 연결·이미 연결된 스테이션(새로고침 뒤) 모두 통과
  const connectReady = live || (mode === "fallback" && fbPhase === "ready") || active;

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 웹캠 연결 ──
    {
      key: "connect",
      label: "웹캠 연결",
      title: mode === "real" ? "웹캠 연결하기" : "카메라 연결하기 (체험 모드)",
      sub:
        mode === "real"
          ? "책상 위 USB 웹캠을 브라우저에 연결해요"
          : "체험용 카메라로 같은 연결 흐름을 익혀요",
      ready: connectReady,
      readyHint: "카메라가 연결되면 다음으로 갈 수 있어요.",
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <ConceptCard emoji={<RadioTower className="w-5 h-5 text-g1" />} title="웹캠은 어떻게 AI의 눈이 될까요?">
              USB 웹캠은 <b>혼자선 아무것도 몰라요</b> — 그냥 영상만 보내죠. 브라우저가{" "}
              <code className="bg-bg-main px-1 rounded">
                <Term
                  word="getUserMedia"
                  desc="웹페이지가 카메라·마이크를 쓸 수 있게 허락을 받아 여는 브라우저 기능이에요."
                />
              </code>
              로 웹캠을 열고, 찍은{" "}
              <Term
                word="스냅샷"
                desc="카메라가 지금 이 순간을 찍은 사진 한 장이에요."
              />
              을 <b>STEP 2에서 내가 학습시킨 모델</b>에 넣으면 — 카메라가 병해를 감시하는{" "}
              <b>AI의 눈</b>이 돼요.
            </ConceptCard>

            {/* 카메라 연결 */}
            {mode === "real" ? (
              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={1}>USB 웹캠 열기</StepTitle>
                <p className="text-sm text-txt2 mb-3">
                  책상 위 <b>NC-150 USB 웹캠</b>을 연결해요. 브라우저가 카메라 사용 허락을
                  물으면 <b>허용</b>을 눌러주세요.
                </p>
                {camPhase === "idle" ? (
                  <button
                    onClick={connect}
                    className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    웹캠 연결하기
                  </button>
                ) : camPhase === "connecting" ? (
                  <div className="inline-block bg-bg-main border border-brd text-txt3 font-bold text-sm px-5 py-2.5 rounded-xl">
                    카메라 허락 기다리는 중…
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="bg-g5 rounded-xl p-3.5 flex items-center gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-g1 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-txt3">연결된 카메라</p>
                        <p className="text-[13px] font-mono font-bold text-g1 truncate">
                          {currentLabel}
                        </p>
                      </div>
                    </div>
                    {devices.length > 1 && (
                      <div>
                        <label
                          htmlFor="cam-select"
                          className="block text-xs font-bold text-txt2 mb-1"
                        >
                          카메라 선택 (여러 대일 때)
                        </label>
                        <select
                          id="cam-select"
                          value={deviceId ?? ""}
                          onChange={(e) => switchDevice(e.target.value)}
                          className="w-full rounded-xl border border-brd bg-bg-main px-3 py-2 text-sm font-bold text-txt2 focus:border-g1 focus:outline-none"
                        >
                          {devices.map((d, i) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label || `카메라 ${i + 1}`}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* 폴백: 기존 체험 모드 연결 흐름 */
              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={1}>체험용 카메라 열기</StepTitle>
                <p className="text-sm text-txt2 mb-3">
                  실제 웹캠 대신, 버튼 한 번으로 연결되는 체험용 카메라로 같은 흐름을 익혀요.
                </p>
                {fbPhase === "idle" ? (
                  <button
                    onClick={fbConnect}
                    className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    카메라 연결하기
                  </button>
                ) : fbPhase === "connecting" ? (
                  <div className="inline-block bg-bg-main border border-brd text-txt3 font-bold text-sm px-5 py-2.5 rounded-xl">
                    카메라 찾는 중…
                  </div>
                ) : (
                  <div className="bg-g5 rounded-xl p-3.5 flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-g1 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] text-txt3">연결된 카메라 주소</p>
                      <p className="text-[13px] font-mono font-bold text-g1 truncate">
                        {camUrl?.replace("https://", "")}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
          <aside className="space-y-4 min-w-0">{preview}</aside>
        </div>
      ),
    },

    // ── ② 내 모델 불러와 실시간 판정 ──
    {
      key: "judge",
      label: "AI 판정",
      title: "내 모델로 판정하기",
      sub: "STEP 2에서 학습한 내 모델을 불러와, 촬영한 장면을 바로 판정해요",
      ready: state.camera_frames.length > 0,
      readyHint: "한 장 촬영하면 다음으로 갈 수 있어요.",
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 내 AI 모델 (STEP 2 에서 저장한 것) */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>내 AI 모델 불러오기</StepTitle>
              {modelStatus === "loading" && (
                <p className="text-sm font-bold text-txt3">
                  이 방({room}번)의 저장된 모델을 확인 중…
                </p>
              )}
              {modelStatus === "ready" && modelMeta && (
                <div className="bg-g5 rounded-xl p-3.5 flex items-start gap-2.5">
                  <Brain className="w-5 h-5 text-g1 shrink-0 mt-0.5" />
                  <div className="min-w-0 text-sm">
                    <p className="font-extrabold text-g1">
                      STEP 2에서 학습한 내 모델을 찾았어요!
                    </p>
                    <p className="text-txt2 mt-0.5">
                      홀드아웃 정확도 <b>{modelMeta.accuracy}%</b> · 학습 샘플{" "}
                      {modelMeta.samples}장 · epoch {modelMeta.epochs} ·{" "}
                      {fmtTime(modelMeta.savedAt)} 저장
                    </p>
                  </div>
                </div>
              )}
              {modelStatus === "blocked" && (
                <div className="bg-[#fffbeb] rounded-xl p-3.5">
                  <p className="text-sm font-bold text-[#B45309] flex items-center gap-1.5 mb-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> 이 PC는 브라우저
                    저장(IndexedDB)이 제한돼 있어요 — 같은 탭에서 STEP 2를 마치고 오면
                    돼요.
                  </p>
                  <p className="text-xs text-txt2 mb-2.5">
                    STEP 2 학습 기록은 있지만 모델을 다시 불러올 수 없었어요. 이 탭 그대로
                    STEP 2에서 학습·평가를 마친 뒤 돌아오면 AI 판정을 쓸 수 있어요.
                  </p>
                  <Link
                    href="/control/yolo"
                    className="inline-block bg-g1 text-white font-extrabold text-xs px-4 py-2 rounded-xl active:scale-[0.98] transition"
                  >
                    STEP 2로 가서 평가까지 마치기
                  </Link>
                </div>
              )}
              {modelStatus === "none" && (
                <div className="bg-[#fffbeb] rounded-xl p-3.5">
                  <p className="text-sm font-bold text-[#B45309] flex items-center gap-1.5 mb-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> 저장된 모델이 없어요 —
                    STEP 2의 홀드아웃 평가까지 마쳐야 모델이 저장돼요.
                  </p>
                  <p className="text-xs text-txt2 mb-2.5">
                    모델 없이도 <b>촬영(스냅샷 저장)</b>은 할 수 있어요. AI 판정만 빠져요.
                  </p>
                  <Link
                    href="/control/yolo"
                    className="inline-block bg-g1 text-white font-extrabold text-xs px-4 py-2 rounded-xl active:scale-[0.98] transition"
                  >
                    STEP 2로 가서 학습하기
                  </Link>
                </div>
              )}
            </div>

            {/* 촬영 → 판정 */}
            {mode === "real" ? (
              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={2}>촬영하고 AI 판정 받기</StepTitle>
                <p className="text-sm text-txt2 mb-3">
                  잎(또는 견본 사진)을 웹캠 앞에 대고 촬영해요. 스냅샷이{" "}
                  {modelStatus === "ready" ? (
                    <>
                      <b>내 모델</b>을 통과하며 판정되고,
                    </>
                  ) : (
                    <>저장되고,</>
                  )}{" "}
                  결과는 실습용 DB에 쌓여요.
                </p>
                <button
                  onClick={capture}
                  disabled={!live || !videoReady || judging}
                  className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 inline-flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  {!live
                    ? "먼저 웹캠을 연결해 주세요"
                    : !videoReady
                    ? "카메라 화면 준비 중…"
                    : judging
                    ? "판정 중…"
                    : modelStatus === "ready"
                    ? "촬영 · AI 판정"
                    : "촬영 (스냅샷 저장)"}
                </button>
                {shotError && (
                  <p className="mt-2 text-xs font-bold text-red flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {shotError}
                  </p>
                )}

                {lastShot && (
                  <div
                    className="mt-4 rounded-xl bg-bg-main p-4 flex items-center gap-4"
                    style={{ animation: "fadeIn 0.3s ease-out" }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- 웹캠 스냅샷 dataURL */}
                    <img
                      src={lastShot.thumb}
                      alt="방금 촬영한 스냅샷"
                      className="w-20 h-20 rounded-lg border border-brd object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      {lastShot.pred ? (
                        lastShot.pred.hold ? (
                          <>
                            <span className="text-[12px] font-extrabold px-2.5 py-1 rounded-full bg-[#F2F2EE] text-txt2 inline-flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {HOLD_LABEL}
                            </span>
                            <p className="text-sm text-txt2 mt-1.5">
                              신뢰도 {lastShot.pred.confidence}% —{" "}
                              <b>{HOLD_THRESHOLD}% 미만</b>이라 판정을 보류했어요. 잎을 더
                              가까이, 밝게 찍어보세요.
                            </p>
                          </>
                        ) : (
                          <>
                            <span
                              className={`text-[12px] font-extrabold px-2.5 py-1 rounded-full text-white ${
                                lastShot.pred.classIdx === 0
                                  ? "bg-[#2D7A5F]"
                                  : "bg-[#C0392B]"
                              }`}
                            >
                              {lastShot.pred.className}
                            </span>
                            <p className="text-sm font-extrabold text-g1 mt-1.5">
                              신뢰도 {lastShot.pred.confidence}%
                            </p>
                          </>
                        )
                      ) : (
                        <p className="text-sm text-txt2">
                          스냅샷 저장 완료 — STEP 2에서 모델을 학습하면 AI 판정도 볼 수
                          있어요.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* 폴백: 기존 라이브/스냅샷 흐름 */
              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={2}>라이브 켜기 · 스냅샷 찍기 (체험 모드)</StepTitle>
                <p className="text-sm text-txt2 mb-3">
                  라이브를 켜면 체험용 카메라가 스냅샷(프레임)을 보내요. 보낼 때마다 실습용
                  DB에 쌓여요.
                </p>
                {!active ? (
                  <button
                    onClick={fbGoLive}
                    disabled={fbPhase !== "ready"}
                    className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 inline-flex items-center gap-1.5"
                  >
                    {fbPhase !== "ready" ? (
                      "먼저 카메라를 연결해 주세요"
                    ) : (
                      <>
                        <span className="w-2 h-2 rounded-full bg-red-500 inline-block shrink-0" />
                        라이브 켜기
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    onClick={fbCapture}
                    className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    스냅샷 한 장 더 찍기
                  </button>
                )}
              </div>
            )}

            {/* 실제 코드 연결 — 촬영 → 판정이 코드로는 이렇게 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={3}>이게 실제 코드예요</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                방금 누른 버튼이 실행한 코드예요. <b>결과 자리</b>는 판정할 때마다 자동으로
                채워져요.
              </p>
              <CodeView
                parts={[
                  "// 촬영 → 내 모델로 판정 (실제 앱 코드)\n",
                  "const shot = webcam.capture()\n",
                  "const result = model.predict(shot)\n",
                  "// result = ",
                  { slot: "판정 결과", value: lastPredText },
                ]}
              />
            </div>
          </div>
          <aside className="space-y-4 min-w-0">{preview}</aside>
        </div>
      ),
    },

    // ── ③ 장면 저장·요약 ──
    {
      key: "record",
      label: "기록·요약",
      title: "장면 저장과 요약",
      sub: "판정 기록이 쌓이는 걸 보고, 오늘 농장을 한 문장으로 정리해요",
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 🗓 판정 로그 타임라인 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-1">
                <Calendar className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-extrabold">판정 로그 타임라인</h3>
              </div>
              <p className="text-xs text-txt3 mb-4">
                카메라가 시간마다 무엇을 봤는지 위에서 아래로 쌓여요.{" "}
                <b className="text-g1">몇 장 더 찍어 기록을 쌓아보세요.</b>
              </p>

              {state.camera_frames.length === 0 ? (
                <p className="text-sm text-txt3 text-center py-6">
                  아직 기록이 없어요. 이전 단계에서 촬영해 보세요.
                </p>
              ) : (
                <ol className="relative ml-2 border-l-2 border-g4 space-y-4">
                  {[...state.camera_frames]
                    .slice()
                    .reverse()
                    .map((f, idx) => {
                      const meta = noteMeta(f.note);
                      const Icon = meta.Icon;
                      const latest = idx === 0; // 가장 최근 항목 강조
                      return (
                        <li key={f.id} className="relative pl-5">
                          <span
                            className={`absolute -left-[9px] top-1.5 w-4 h-4 rounded-full ${
                              latest ? "bg-g1 ring-2 ring-g4" : "bg-g4"
                            }`}
                          />
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`font-mono ${
                                latest ? "text-g1 font-bold text-[13px]" : "text-txt3 text-[12px]"
                              }`}
                            >
                              {fmtTime(f.created_at)}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${meta.badge}`}
                            >
                              <Icon className="w-3 h-3 shrink-0" />
                              {f.note}
                            </span>
                            {latest && (
                              <span className="text-[10px] font-bold text-g1">← 방금</span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                </ol>
              )}
            </div>

            {/* ✍️ 오늘 농장 요약 (전원 심화) — 로컬 드래프트 + 0.5초 디바운스 저장 (타이핑 렉 방지) */}
            <SummaryCard room={room} saved={state.camera_summary} />
          </div>
          <aside className="space-y-4 min-w-0">
            <SupabasePanel
              table="camera_frames"
              columns={[
                { key: "id", label: "id" },
                { key: "file", label: "file" },
                { key: "note", label: "note" },
                { key: "created_at", label: "created_at" },
              ]}
              rows={state.camera_frames}
              emptyHint="아직 촬영이 없어요. 웹캠을 연결하고 '촬영'을 눌러보세요."
              format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
            />

            {/* 🔗 개념 연결 — STEP2 AI + 실물 카메라 = 자동 병해 감시 (캡스톤 예습) */}
            <ConceptCard emoji={<Link2 className="w-5 h-5 text-g1" />} title="카메라 + 내 AI = 자동 감시">
              방금 한 일이 바로 <b>자동 병해 감시</b>의 원리예요. 카메라가 주기적으로 찍고,
              STEP 2에서 학습한 AI가 판정하면 — 사람이 계속 안 봐도 돼요. 다음 캡스톤에서
              이 판정으로 <b>자동화 규칙</b>을 만들 거예요.
            </ConceptCard>

            {active && (
              <>
                <DoneBanner href="/control/app" cta={<span className="inline-flex items-center gap-1.5"><Smartphone className="w-4 h-4" />내 앱에서 확인</span>}>
                  실시간 화면의 카메라가 켜졌어요!
                </DoneBanner>
                <button
                  onClick={mode === "real" ? disconnect : () => deactivateStation(room, "camera")}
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
        step={4}
        emoji={<Camera className="w-8 h-8 text-g1" />}
        title="실물 카메라 연결"
        sub="책상 위 USB 웹캠(NC-150)으로 진짜 잎을 찍어 내 AI로 판정해요"
        active={active}
      />

      {/* 폴백 배너 — 어느 세부 단계에서든 보이게 위저드 밖에 둔다 */}
      {mode === "fallback" && (
        <div className="mt-4 rounded-xl bg-[#fffbeb] px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-sm font-bold text-[#B45309] flex items-center gap-2 flex-1 min-w-[220px]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            웹캠을 사용할 수 없어 <b>체험 모드</b>로 진행 중이에요.
          </p>
          <button
            onClick={retryReal}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-txt2 border border-brd bg-bg-card rounded-lg px-3 py-1.5 hover:border-g3"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" /> 웹캠 다시 시도
          </button>
        </div>
      )}

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩, 이전/다음으로 이동 (위치는 방별 저장) */}
      <div className="mt-5">
        <StepWizard storageKey={wizardKey("camera", room)} steps={steps} />
      </div>
    </LabShell>
  );
}
