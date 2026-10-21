"use client";

// ━━━ STEP 4 — 실물 카메라(NC-150 USB 웹캠) 연결 (PC 레이아웃) ━━━
//
//   ▸ 시뮬레이션이 아니라 "진짜" 카메라: getUserMedia 로 학생 PC의 NC-150
//     USB 웹캠을 열어 라이브 프리뷰 + 스냅샷 촬영.
//   ▸ 촬영한 스냅샷은 STEP 2에서 학습해 IndexedDB 에 저장한 "내 모델"로
//     즉시 판정 (건강한 잎 / 병해 잎 / 신뢰도 75% 미만은 판단보류).
//   ▸ 웹캠 권한 거부·카메라 없음 → 기존 시뮬레이션(체험 모드)으로 자동 폴백
//     (수업 안전망 — 폴백 중임을 배너로 명시).
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  useRoom,
  useRoomState,
  getLockedRoom,
  insertCameraFrame,
  activateStation,
  deactivateStation,
  wizardKey,
  safeGet,
  safeSet,
  safeRemove,
  completedCount,
  NO_ROOM,
  type CameraRow,
} from "@/lib/sim";
import { StationShell } from "../stationShell";
import { StepWizard, type WizardSubStep } from "../stepWizard";
import {
  StationTitle,
  ConceptCard,
  StepTitle,
  CodeView,
  CodeCell,
  SupabasePanel,
  DoneNote,
  TroubleFold,
  Term,
  useRequireRoom,
  CAM_FIRST_FRAME_MS,
} from "../shared";
import { aiLabelText, noteDisplay } from "../displayMaps";
import { useLang, pick, fmtTime } from "@/lib/lang";
import { HOLD_THRESHOLD, HOLD_LABEL, OUT_OF_SCOPE_LABEL, RANGE_LABEL_RE, TASK_DEFS, rangeLabel, ripenessPercent, savedModelTask, roomUsesRipeness, judgementName } from "@/lib/leafModelConstants";
import { useTestAnswers, useTestFill } from "@/lib/testMode";
import {
  checkCameraCode,
  CAMERA_CODE_ANSWER,
  checkHoldCell,
  HOLD_CELL_MIN,
  HOLD_CELL_MAX,
} from "./checkCameraCode";
import {
  Camera,
  CheckCircle2,
  Clock,
  Sprout,
  Calendar,
  Leaf,
  Flower2,
  type LucideIcon,
  RadioTower,
  Link2,
  AlertTriangle,
  Brain,
  RefreshCw,
  ClipboardPaste,
  Sparkles,
} from "lucide-react";

// 타입만 가져온다 — tfjs/trainer 코드는 dynamic import 로 이 페이지에서만 로드됨
type Trainer = typeof import("@/lib/trainer");
type LoadedModel = NonNullable<Awaited<ReturnType<Trainer["loadHead"]>>>;
type Prediction = import("@/lib/trainer").Prediction;

// 체험 모드 폴백에서 쓰는 장면 목록 (기존 시뮬레이션과 동일) — 저장 데이터라 번역하지 않는다.
const SCENES = ["딸기 잎 감지", "딸기 꽃 감지", "열매 감지", "포기 전체"];

// camera_frames 에 남기는 판정 note. 학습 범위 밖 보류는 신뢰도가 높아도 보류라, 숫자 대신 이유를 남긴다
//   (「판단보류 99.2%」는 「75% 미만이면 판단보류」 설명과 어긋나 보였다). 판단보류면 익음 정도도 없다.
//   구간 판정은 ⑧ 진단과 같은 이름(「반쯤 익음~다 익음 사이 · 익음 정도 72%」) — 「다 익음 」으로 시작하지 않아 캡스톤 ripe 는 거짓이다.
function frameNote(pred: Prediction, isRipe: boolean, classNames: readonly string[]): string {
  if (pred.outOfScope) return OUT_OF_SCOPE_LABEL;
  if (pred.range) return `${rangeLabel(classNames, pred.range)} · 익음 정도 ${ripenessPercent(pred.probs)}%`;
  if (pred.hold) return `${HOLD_LABEL} ${pred.confidence}%`;
  return `${judgementName(isRipe, pred.classIdx, pred.className)} ${pred.confidence}%` + (isRipe ? ` · 익음 정도 ${ripenessPercent(pred.probs)}%` : "");
}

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
  if (RANGE_LABEL_RE.test(note.split(" · ")[0])) return { Icon: Clock, badge: "bg-amber-50 border-amber-200 text-amber-700" };
  if (note.startsWith("덜 익음 ")) return { Icon: Sprout, badge: "bg-g5 border-g4 text-g2" };
  if (note.startsWith("반쯤 익음 ")) return { Icon: Clock, badge: "bg-amber-50 border-amber-200 text-amber-700" };
  if (note.startsWith("다 익음 ")) return { Icon: CheckCircle2, badge: "bg-red/10 border-red/30 text-red" };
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

// ━━━ 화면 문구: ko/en (getCopy에서 학습 모드별 문구 선택) ━━━
//   저장 데이터(SCENES·HOLD_LABEL·판정 라벨 문자열)는 여기 포함하지 않는다 —
//   ../displayMaps 의 noteDisplay(장면·판정 note)·AI_LABEL_EN(판정 라벨)이 표시 전용 매핑을 담당한다.
const getCopy = (isRipeness: boolean | null = false) => ({
  ko: {
    station: {
      title: "실물 카메라 연결",
      sub: (isRipeness ? "USB 웹캠으로 진짜 딸기를 찍어 내 AI로 판정해요" : "USB 웹캠으로 진짜 잎을 찍어 내 AI로 판정해요"),
      // 웹캠이 없는 자리 — 「USB 웹캠」을 찾게 두지 않는다
      titleFallback: "카메라(영상) 연결",
      subFallback: (isRipeness ? "체험용 카메라로 내 AI가 견본 딸기를 판정하는 것을 봐요" : "체험용 카메라로 내 AI가 견본 잎을 판정하는 것을 봐요"),
    },
    banner: {
      text: (
        <>
          웹캠을 사용할 수 없어 <b>체험 모드</b>로 진행 중이에요.
        </>
      ),
      denied: "카메라 권한이 막혀 웹캠을 열 수 없어요. 선생님께 알려 주세요.",
      retry: "웹캠 다시 시도",
    },
    preview: {
      videoAria: "웹캠 라이브 프리뷰",
      notConnectedReal: "「웹캠 연결하기」를 눌러요",
      notConnectedFallback: "「카메라 연결하기」를 눌러요",
      connectedFallback: "카메라가 연결됐어요. 라이브는 아직 꺼져 있어요",
      practiceBadge: "체험 모드",
      framesBadge: (n: number) => `프레임 ${n}장`,
    },
    connect: {
      wizardLabel: "웹캠 연결",
      titleReal: "웹캠 연결하기",
      titleFallback: "카메라 연결하기 (체험 모드)",
      subReal: "책상 위 USB 웹캠을 브라우저에 연결해요",
      subFallback: "체험용 카메라로 같은 연결 흐름을 익혀요",
      readyHint: "카메라가 연결되면 다음으로 갈 수 있어요.",
      conceptTitle: "웹캠은 어떻게 AI의 눈이 될까요?",
      conceptBody: (
        <>
          브라우저가{" "}
          <code className="bg-bg-main px-1 rounded">
            <Term
              word="getUserMedia"
              desc="웹페이지가 카메라·마이크를 쓸 수 있게 허락을 받아 여는 브라우저 기능이에요."
            />
          </code>
          로 웹캠을 열고, 찍은{" "}
          <Term word="스냅샷" desc="카메라가 지금 이 순간을 찍은 사진 한 장이에요." />을{" "}
          <b>STEP 2에서 내가 학습시킨 모델</b>에 넣으면 카메라가 {isRipeness === null ? "작물을" : isRipeness ? "익음을" : "병해를"} 감시하는{" "}
          <b>AI의 눈</b>이 돼요.
        </>
      ),
      stepTitleReal: "USB 웹캠 열기",
      stepBodyReal: (
        <>
          책상 위 <b>NC-150 USB 웹캠</b>을 연결해요. 브라우저가 카메라 사용 허락을 물으면{" "}
          <b>허용</b>을 눌러주세요.
        </>
      ),
      connectBtn: "웹캠 연결하기",
      connectingReal: "카메라 허락 기다리는 중…",
      connectedLabel: "연결된 카메라",
      selectLabel: "카메라 선택 (여러 대일 때)",
      cameraOption: (i: number) => `카메라 ${i + 1}`,
      usbFallbackLabel: "USB 웹캠",
      switchFailed: "그 카메라로 바꾸지 못했어요. 다른 프로그램이 쓰고 있거나 케이블이 빠졌을 수 있어요.",
      stepTitleFallback: "체험용 카메라 열기",
      connectBtnFallback: "카메라 연결하기",
      connectingFallback: "카메라 찾는 중…",
      connectedAddrLabel: "연결된 카메라",
    },
    judge: {
      wizardLabel: "AI 판정",
      title: "내 모델로 판정하기",
      sub: "STEP 2에서 학습한 내 모델을 불러와, 촬영한 장면을 바로 판정해요",
      readyHint: "한 장 촬영하면 다음으로 갈 수 있어요.",
      stepTitleModel: "내 AI 모델 불러오기",
      loading: (room: string) => `이 방(${room}번)의 저장된 모델을 확인 중…`,
      readyFound: "STEP 2에서 학습한 내 모델을 찾았어요.",
      readyMeta: (meta: LoadedModel["meta"]) => (
        <>
          홀드아웃 정확도 <b>{meta.accuracy}%</b> · 학습 샘플 {meta.samples}장 · epoch{" "}
          {meta.epochs} · {fmtTime(meta.savedAt)} 저장
        </>
      ),
      blockedTitle: (
        <>
          <AlertTriangle className="w-4 h-4 shrink-0" /><span> 이 PC는 브라우저 저장이 제한돼 있어요.</span>
        </>
      ),
      blockedBody: "이 창 그대로 STEP 2에서 학습·평가를 마친 뒤 돌아오면 AI 판정을 쓸 수 있어요.",
      blockedCta: "STEP 2로 가서 평가까지 마치기",
      noneTitle: (
        <>
          <AlertTriangle className="w-4 h-4 shrink-0" /><span> 저장된 모델이 없어요. STEP 2의
          홀드아웃 평가까지 마쳐야 모델이 저장돼요.</span>
        </>
      ),
      noneBody: "모델 없이도 촬영은 할 수 있어요.",
      noneCta: "STEP 2로 가서 학습하기",
      stepTitleCapture: "촬영하고 AI 판정 받기",
      captureBody: `${isRipeness ? "딸기" : "내 딸기 모종"}(또는 견본 사진)을 웹캠 앞에 대고 촬영해요.`,
      btnNeedWebcam: "먼저 웹캠을 연결해 주세요",
      btnPreparing: "카메라 화면 준비 중…",
      btnJudging: "판정 중…",
      btnCaptureJudge: "촬영 · AI 판정",
      btnCaptureOnly: "촬영 (스냅샷 저장)",
      shotError: "촬영·판정에 실패했어요. 다시 눌러보세요.",
      shotAlt: "방금 촬영한 스냅샷",
      noPredBody: "스냅샷을 저장했어요.",
      stepTitleFallback: "라이브 켜기 · 스냅샷 찍기 (체험 모드)",
      btnNeedCamera: "먼저 카메라를 연결해 주세요",
      btnGoLive: "라이브 켜기",
      btnMoreShot: "스냅샷 한 장 더 찍기",
      stepTitleCode: "촬영 버튼이 실행하는 코드: 찍고(capture) → 내 모델로 판정(predict)",
      codeParts: [
        "// 촬영 → 내 모델로 판정\n",
        "const shot = webcam.capture();\n",
        "const result = model.predict(shot);\n",
        "// result = ",
      ],
      codeSlotLabel: "판정 결과",
      // F10 — 첫 판정 전 게이트: 학생이 이 두 줄을 직접 타이핑해야 촬영 버튼이 열린다
      codeGateBody: "촬영 버튼은 코드 두 줄을 입력하고 실행해야 켜져요.",
      codeGatePlaceholder: "코드 두 줄을 입력해요",
      codeRescueLabel: "붙여넣어 실행",
      codeGateDoneNote: "코드를 실행했어요.",
      captureGuidance: "한 장은 가까이·밝게, 한 장은 멀리·어둡게 찍어 신뢰도를 비교해 보세요.",
      btnNeedCode: "먼저 위 코드를 실행하세요",
      // 카메라가 켜졌는데 화면이 안 들어오는 자리 — 8초 뒤에 이 안내와 탈출로가 열린다
      noFrameTitle: "카메라가 켜졌는데 화면이 안 들어와요",
      // 「끊겼어요」 배너(unpluggedTitle)도 같은 본문을 쓴다
      noFrameBody: "USB를 다시 꽂거나 웹캠을 쓰는 다른 프로그램을 닫고 「웹캠 다시 연결」을 눌러요.",
      noFrameRetry: "웹캠 다시 연결",
      noFrameFallback: "체험 카메라로 이어서 하기",
      // 촬영 중이던 웹캠이 USB 뽑힘 등으로 갑자기 끊긴 자리 — "먼저 연결해 주세요"(한
      // 번도 연결한 적 없을 때와 같은 문구)를 쓰면 방금까지 되던 게 왜 막혔는지 설명이 안 된다.
      unpluggedTitle: "웹캠 연결이 끊겼어요",
    },
    deepDive: {
      // F11(심화) — HOLD 상수 셀: 이 화면 한정 판단보류 기준 실험 (저장 기준 75%는 불변)
      title: "한 걸음 더 (심화 · 전원)",
      body: "판단보류 기준 HOLD 값을 바꿔 실행하면 방금 찍은 사진이 그 기준으로 다시 판정돼요.",
      badge: (pct: number) => `이 화면에서만 적용 중: ${pct}%`,
    },
    record: {
      wizardLabel: "DB 기록",
      title: "DB에 저장된 판정 확인",
      sub: "찍은 판정이 camera_frames 테이블에 어떻게 저장됐는지 확인해요",
      dbHint: "한 번 찍을 때마다 한 줄씩 쌓여요. note 칸이 AI 판정, created_at 칸이 찍은 시각이에요.",
      timelineTitle: "판정 로그 타임라인",
      timelineHint: <b className="text-g1">몇 장 더 찍어 기록을 쌓아보세요.</b>,
      timelineEmpty: "아직 기록이 없어요. 이전 단계에서 촬영해 보세요.",
      justNow: "← 방금",
      supabaseEmptyHint: "아직 촬영이 없어요. 웹캠을 연결하고 '촬영'을 눌러보세요.",
      conceptTitle: "다음은 캡스톤",
      conceptBody: (
        <>
          카메라가 주기적으로 찍고 STEP 2에서 학습한 AI가 판정하면{" "}
          <b>{isRipeness ? "자동 익음 감시" : "자동 병해 감시"}</b>가 돼요. 캡스톤에서는 이 판정에
          날씨·센서 값을 묶어 농장이 스스로 움직이는 규칙을 만들어요.
        </>
      ),
      doneBanner: "카메라가 연결됐어요.",
      disconnect: "연결 해제",
    },
  },
  en: {
    station: {
      title: "Connect a real camera",
      sub: (isRipeness ? "Photograph a real strawberry with the USB webcam and judge it with your AI" : "Photograph a real leaf with the USB webcam and judge it with your AI"),
      titleFallback: "Connect a camera (video)",
      subFallback: (isRipeness ? "Watch your AI judge a sample strawberry with the practice camera" : "Watch your AI judge a sample leaf with the practice camera"),
    },
    banner: {
      text: (
        <>
          The webcam isn&apos;t available, so you&apos;re in <b>practice mode</b>.
        </>
      ),
      denied: "Camera permission is blocked, so the webcam can't open. Tell your teacher.",
      retry: "Retry webcam",
    },
    preview: {
      videoAria: "Webcam live preview",
      notConnectedReal: "Press Connect webcam",
      notConnectedFallback: "Press Connect the camera",
      connectedFallback: "Camera connected. Live view is still off",
      practiceBadge: "Practice mode",
      framesBadge: (n: number) => (n === 1 ? "1 frame" : `${n} frames`),
    },
    connect: {
      wizardLabel: "Connect webcam",
      titleReal: "Connect your webcam",
      titleFallback: "Connect the camera (practice mode)",
      subReal: "Connect the desk USB webcam to your browser",
      subFallback: "Use the practice camera to learn the same connection flow",
      readyHint: "You can move on once the camera is connected.",
      conceptTitle: "How does a webcam become an AI's eyes?",
      conceptBody: (
        <>
          The browser opens the webcam with{" "}
          <code className="bg-bg-main px-1 rounded">
            <Term
              word="getUserMedia"
              desc="A browser feature that asks permission to use a webpage's camera or microphone."
            />
          </code>
          , and feeding a {""}
          <Term word="snapshot" desc="A single photo the camera takes of this moment." /> into{" "}
          <b>the model you trained in STEP 2</b> turns the camera into an <b>AI eye</b> that
          watches {isRipeness === null ? "the crop" : isRipeness ? "for ripeness" : "for disease"}.
        </>
      ),
      stepTitleReal: "Open the USB webcam",
      stepBodyReal: (
        <>
          Connect the <b>NC-150 USB webcam</b> on the desk. If the browser asks for camera
          permission, click <b>allow</b>.
        </>
      ),
      connectBtn: "Connect webcam",
      connectingReal: "Waiting for camera permission…",
      connectedLabel: "Connected camera",
      selectLabel: "Choose a camera (if there are several)",
      cameraOption: (i: number) => `Camera ${i + 1}`,
      usbFallbackLabel: "USB webcam",
      switchFailed: "Couldn't switch to that camera. Another program may be using it, or the cable came out.",
      stepTitleFallback: "Open the practice camera",
      connectBtnFallback: "Connect the camera",
      connectingFallback: "Finding a camera…",
      connectedAddrLabel: "Connected camera",
    },
    judge: {
      wizardLabel: "AI judgment",
      title: "Judge with your model",
      sub: "Load the model you trained in STEP 2 and judge the scene you just shot",
      readyHint: "Take one shot to move on.",
      stepTitleModel: "Load your AI model",
      loading: (room: string) => `Checking for a saved model in this room (#${room})…`,
      readyFound: "Found the model you trained in STEP 2.",
      readyMeta: (meta: LoadedModel["meta"]) => (
        <>
          Holdout accuracy <b>{meta.accuracy}%</b> · {meta.samples} training samples ·{" "}
          epoch {meta.epochs} · saved {fmtTime(meta.savedAt, "en")}
        </>
      ),
      blockedTitle: (
        <>
          <AlertTriangle className="w-4 h-4 shrink-0" /><span> This PC restricts browser storage.</span>
        </>
      ),
      blockedBody: "Finish training and evaluation in STEP 2 in this same window, then come back to use AI judgment.",
      blockedCta: "Go finish evaluation in STEP 2",
      noneTitle: (
        <>
          <AlertTriangle className="w-4 h-4 shrink-0" /><span>{" "}No saved model yet. Finish STEP
          2&apos;s holdout evaluation to save one.</span>
        </>
      ),
      noneBody: "You can still shoot without a model.",
      noneCta: "Go train a model in STEP 2",
      stepTitleCapture: "Shoot and get an AI judgment",
      captureBody: `Hold ${isRipeness ? "a strawberry" : "your strawberry plant"} (or a sample photo) up to the webcam and shoot.`,
      btnNeedWebcam: "Connect the webcam first",
      btnPreparing: "Preparing the camera view…",
      btnJudging: "Judging…",
      btnCaptureJudge: "Shoot · AI judgment",
      btnCaptureOnly: "Shoot (save snapshot)",
      shotError: "Shooting or judging failed. Try again.",
      shotAlt: "The snapshot you just took",
      noPredBody: "Snapshot saved.",
      stepTitleFallback: "Go live · take a snapshot (practice mode)",
      btnNeedCamera: "Connect the camera first",
      btnGoLive: "Go live",
      btnMoreShot: "Take one more snapshot",
      stepTitleCode: "The code behind the shoot button: capture, then predict with your model",
      codeParts: [
        "// Shoot → judge with your model\n",
        "const shot = webcam.capture();\n",
        "const result = model.predict(shot);\n",
        "// result = ",
      ],
      codeSlotLabel: "judgment result",
      codeGateBody: "The shoot button turns on once you type and run the two lines of code.",
      codeGatePlaceholder: "Type the two lines of code",
      codeRescueLabel: "Paste & run",
      codeGateDoneNote: "You ran the code.",
      captureGuidance:
        "Take one shot close and bright, and another far and dim, to compare the confidence.",
      btnNeedCode: "Run the code above first",
      noFrameTitle: "The camera turned on, but no picture is coming through",
      noFrameBody: "Replug the USB or close any other program using the webcam, then press “Reconnect webcam”.",
      noFrameRetry: "Reconnect webcam",
      noFrameFallback: "Carry on with the practice camera",
      unpluggedTitle: "The webcam disconnected",
    },
    deepDive: {
      title: "One step further (advanced · everyone)",
      body: "Change the hold threshold HOLD and run it to re-judge the shot you just took with that threshold.",
      badge: (pct: number) => `Active on this screen only: ${pct}%`,
    },
    record: {
      wizardLabel: "DB log",
      title: "Check the judgments saved in the DB",
      sub: "See how your shots were saved in the camera_frames table",
      dbHint: "Each shot adds one row. The note column is the AI judgment and created_at is when you shot it.",
      timelineTitle: "Judgment log timeline",
      timelineHint: <b className="text-g1">Take a few more shots to build up the log.</b>,
      timelineEmpty: "No records yet. Go back and take a shot in an earlier step.",
      justNow: "← just now",
      supabaseEmptyHint: "No shots yet. Connect the webcam and click 'shoot'.",
      conceptTitle: "Next: the capstone",
      conceptBody: (
        <>
          When the camera shoots on a schedule and the AI you trained in STEP 2 judges each
          shot, you get <b>{isRipeness ? "automatic ripeness monitoring" : "automatic disease monitoring"}</b>. In
          the capstone you combine these judgments with weather and sensor values into rules that run the farm on
          their own.
        </>
      ),
      doneBanner: "The camera is connected.",
      disconnect: "Disconnect",
    },
  },
} as const);

export default function CameraStationPage() {
  const lang = useLang();

  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const active = state.stations.camera.active;
  const ta = useTestAnswers();

  // ── 실물 웹캠 ──
  const [mode, setMode] = useState<Mode>("real");
  // 체험 모드로 넘어간 사실을 방별로 남긴다 — 남기지 않으면 다른 STEP 에 다녀오거나
  //   새로고침 한 번에 다시 "real" 로 마운트되고, 위저드는 ② 로 복원돼 학생 앞에는
  //   「먼저 웹캠을 연결해 주세요」만 남는다(그 화면에는 체험 카메라 버튼이 없다).
  //   dg_*:room 규약이라 「이 방 초기화」 스윕이 함께 지운다.
  const camModeKey = `dg_cammode:${room}`;
  const [camPhase, setCamPhase] = useState<CamPhase>("idle");
  // 체험 모드로 넘어간 까닭이 카메라 권한 거부일 때만 배너에 권한 한 줄을 붙인다(웹캠 없는 자리는 아님)
  const [camDenied, setCamDenied] = useState(false);
  // 촬영 중이던 웹캠이 USB 뽑힘 등으로 갑자기 끊겼는가 — detachCamera() 에서만 세운다.
  // live 가 곧바로 false 로 떨어져 "한 번도 연결한 적 없음"과 화면이 똑같아지는데,
  // 이 플래그로 그 둘을 구분해 방금까지 되던 게 왜 막혔는지 설명하는 배너를 띄운다.
  const [camUnplugged, setCamUnplugged] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  // 첫 프레임이 실제로 도착했는지 — 도착 전에 촬영하면 빈 화면이 찍히므로 버튼을 잠근다
  const [videoReady, setVideoReady] = useState(false);
  // 켜졌는데 CAM_FIRST_FRAME_MS 안에 첫 프레임이 안 온 자리 — 안내와 탈출로를 연다
  const [camNoFrame, setCamNoFrame] = useState(false);
  // 카메라 전환 실패는 ① 연결 단계에서 난다 — 촬영 오류(shotError)와 섞으면
  //   실패한 화면에서는 아무 말이 없고, ② 로 간 뒤에야 촬영이 실패한 것처럼 보인다.
  const [switchErr, setSwitchErr] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // ── STEP 2 에서 학습한 내 모델 (IndexedDB) ──
  const trainerRef = useRef<Trainer | null>(null);
  const modelRef = useRef<LoadedModel | null>(null); // 판정용 head (렌더링에는 안 씀)
  const [modelMeta, setModelMeta] = useState<LoadedModel["meta"] | null>(null);
  const [blockedTask, setBlockedTask] = useState<LoadedModel["meta"]["task"]>();
  // 모델을 불러오는 동안(약 1초)에도 부제가 잎으로 보였다가 바뀌지 않게, 저장 메타의 모드를 먼저 동기로 읽는다.
  //   저장 모델이 아직 없으면 STEP 2 에서 고른 모드를 따른다(익음으로 고르고 학습 전이면 딸기 문구).
  //   방이 정해지기 전(서버 렌더·하이드레이션 첫 렌더)에는 모드를 모르므로 null — 모드 문구 자리는 비우거나 중립 낱말로 둔다.
  const savedTask = modelMeta?.task ?? blockedTask ?? savedModelTask(room);
  const isRipeness = room === NO_ROOM ? null : savedTask ? savedTask === "ripeness" : roomUsesRipeness(room);
  const c = getCopy(isRipeness)[lang];
  // "blocked": 학습 메타는 있는데 모델을 못 불러옴 — 브라우저 저장(IndexedDB)이 제한된 PC.
  //            (같은 탭에서 STEP 2를 마치고 오면 trainer의 메모리 폴백으로 "ready"가 된다)
  const [modelStatus, setModelStatus] = useState<
    "loading" | "ready" | "none" | "blocked"
  >("loading");

  // ── 촬영·판정 ──
  const [lastShot, setLastShot] = useState<Shot | null>(null);
  // 다른 탭에서 방이 바뀌면(lib/sim storage 이벤트) 옛 방의 썸네일·판정을 내린다 — 렌더 중에 이전 값과 비교해 맞춘다
  const [shotRoom, setShotRoom] = useState(room);
  if (shotRoom !== room) {
    setShotRoom(room);
    setLastShot(null);
  }
  const [judging, setJudging] = useState(false);
  const [shotError, setShotError] = useState<string | null>(null);

  // ── F10: 판정 코드 2줄 게이트 (실물 모드, 첫 판정 전에만) ──
  const [codeInput, setCodeInput] = useState("");
  useTestFill(codeInput, setCodeInput, ta?.["camera.judgeCode"]);
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [codeErrCount, setCodeErrCount] = useState(0); // 2회부터 "붙여넣어 실행" 구제 버튼 노출
  const [codeGatePassed, setCodeGatePassed] = useState(false);
  // 통과 여부는 방별로 남긴다 — 새로고침 한 번에 두 줄을 다시 치게 하지 않는다
  //   (STEP 1 URL 해부 dg_urlparts·캡스톤 dg_farmvars 와 같은 방식이고,
  //    「이 방 초기화」의 dg_*:room 스윕이 함께 지운다)
  const codeGateKey = `dg_camcode:${room}`;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setCodeGatePassed(safeGet(codeGateKey) === "1");
  }, [codeGateKey]);
  const passCodeGate = useCallback(() => {
    setCodeGatePassed(true);
    safeSet(codeGateKey, "1");
  }, [codeGateKey]);

  useEffect(() => {
    // 값 「denied」는 권한 거부로 넘어간 체험 모드. 새로고침 뒤에도 배너의 권한 줄을 남겨 USB 탓으로 읽히지 않게 한다
    const saved = safeGet(camModeKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- room 전환 시 그 방의 저장분을 다시 읽어 오는 의도된 1회 실행
    setMode(saved === "fallback" || saved === "denied" ? "fallback" : "real");
    setCamDenied(saved === "denied");
  }, [camModeKey]);

  // ── F11(심화): HOLD 상수 셀 — 이 화면 한정 판단보류 기준 (저장 기준 75%는 불변) ──
  const [holdInput, setHoldInput] = useState("const HOLD = 0.75;");
  useTestFill(holdInput, setHoldInput, ta?.["camera.holdCell"], "const HOLD = 0.75;");
  const [holdErr, setHoldErr] = useState<string | null>(null);
  const [holdNotice, setHoldNotice] = useState<string | null>(null);
  const [holdPct, setHoldPct] = useState<number>(HOLD_THRESHOLD);

  // ── 체험 모드 폴백 (기존 시뮬레이션) ──
  const [fbPhase, setFbPhase] = useState<FbPhase>(active && mode === "fallback" ? "ready" : "idle");
  const camUrl = "https://cam.smartfarm.app/live";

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
        setBlockedTask(undefined);
        const mode = roomUsesRipeness(room) ? "ripeness" : "leaf"; // 모드별 모델 중 이 방이 고른 모드
        const loaded = await t.loadHead(room, mode);
        if (!aliveFlag) return;
        if (loaded) {
          modelRef.current = loaded;
          setModelMeta(loaded.meta);
          setModelStatus("ready");
          // 첫 촬영이 빠르도록 특징 추출기 미리 로드 (셀프호스팅 /models/)
          t.loadExtractor().catch(() => undefined);
        } else {
          // 메타는 있는데 모델 로드 실패 → IndexedDB가 제한된 PC (새 탭/새로고침 상태)
          const meta = t.getMeta(room, mode);
          setBlockedTask(meta?.task);
          setModelStatus(meta ? "blocked" : "none");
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

  // 켜졌는데 첫 프레임이 안 오는 자리 — 스트림은 살려 둔 채(늦게 도착하면 onLoadedData 가
  // 그대로 풀어 준다) 안내와 탈출로만 연다. 잠금을 자동으로 풀지 않는 이유: 프레임이 없는
  // 상태로 찍으면 빈 화면이 저장돼 ② 게이트만 형식적으로 통과하고 판정은 무의미해진다.
  //   (해제는 프레임이 실제로 도착한 자리 onLoadedData 와 재연결·전환 핸들러가 맡는다 —
  //    STEP 2 의 camBlocked 와 같은 모양이라 효과 본문에서 setState 하지 않는다)
  useEffect(() => {
    if (camPhase !== "live" || videoReady) return;
    const t = setTimeout(() => setCamNoFrame(true), CAM_FIRST_FRAME_MS);
    return () => clearTimeout(t);
  }, [camPhase, videoReady, deviceId]);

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
    devices.find((d) => d.deviceId === deviceId)?.label || c.connect.usbFallbackLabel;

  const disconnect = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCamPhase("idle");
    setVideoReady(false);
    setCamNoFrame(false);
    setCamUnplugged(false);
    deactivateStation(room, "camera");
  };

  // USB 가 빠진 자리 — 프리뷰만 정리하고 **이미 찍은 결과(스테이션 완료)는 지우지 않는다.**
  //   학생이 한 일을 기자재 사정으로 되돌리지 않기 위해서다.
  const detachCamera = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCamPhase("idle");
    setVideoReady(false);
    setCamNoFrame(false);
    setCamUnplugged(true);
  };

  // 프레임이 안 오는 웹캠을 놓고 체험 카메라로 넘어간다 — getUserMedia 가 throw 했을 때
  // connect() 의 catch 가 가는 길과 같은 자리다(스테이션 연결은 유지: 학생이 ① 을 이미 통과했다).
  const giveUpRealCam = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCamPhase("idle");
    setVideoReady(false);
    setCamNoFrame(false);
    setCamUnplugged(false);
    setMode("fallback");
    safeSet(camModeKey, "fallback");
    // 「체험 카메라로 이어서 하기」는 곧 체험 카메라를 연결하겠다는 뜻이다 —
    //   ① 로 되돌아가 「카메라 연결하기」를 또 누르게 하지 않는다.
    setFbPhase("ready");
  };

  // 같은 웹캠을 처음부터 다시 연다 (USB 재연결·다른 프로그램 종료 뒤)
  const reconnectRealCam = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setVideoReady(false);
    setCamNoFrame(false);
    setCamPhase("idle");
    void connect();
  };

  // USB가 뽑히는 등 트랙이 끊기면 "연결된 척"으로 남지 않게 정리
  // (수동 stop()은 ended 이벤트를 발생시키지 않으므로 disconnect와 충돌하지 않는다)
  const watchTrackEnd = (stream: MediaStream) => {
    stream.getVideoTracks().forEach((tr) => {
      tr.onended = () => detachCamera();
    });
  };

  // ━━━ ① 웹캠 연결 (실패 시 체험 모드로 전환) ━━━
  const connect = async () => {
    setCamPhase("connecting");
    setCamUnplugged(false); // 새로 연결을 시도하는 순간부터는 "끊긴 채" 배너를 내린다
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
      setCamDenied(false);
    } catch (e) {
      // 권한 거부·카메라 없음 → 수업이 멈추지 않게 체험 모드 시뮬레이션으로
      const denied = e instanceof DOMException && e.name === "NotAllowedError";
      setCamDenied(denied);
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
      setCamPhase("idle");
      setMode("fallback");
      safeSet(camModeKey, denied ? "denied" : "fallback");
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
      setSwitchErr(null);
      setVideoReady(false); // 새 카메라 첫 프레임 도착까지 촬영 잠금
      setCamNoFrame(false); // 안내는 새 카메라 기준으로 다시 잰다
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => undefined);
      }
    } catch {
      // 전환 실패 — 기존 카메라는 그대로 두되, 조용히 되돌아가지 않게 이유를 말한다.
      //   (다른 앱이 그 웹캠을 잡고 있거나 케이블이 빠진 자리. 안 말하면 학생은
      //    "골랐는데 안 바뀌네" 하고 내장캠으로 계속 찍는다)
      setSwitchErr(c.connect.switchFailed);
    }
  };

  // ━━━ ③ 촬영 → 내 모델로 판정 → 실습용 DB 저장 ━━━
  const capture = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || judging) return;
    // 촬영을 시작한 방과 모델을 붙잡아 둔다 — 판정하는 사이 다른 탭에서 방이 바뀌면 옛 방 결과는 버린다
    const startRoom = room;
    const model = modelRef.current;
    setJudging(true);
    setShotError(null);
    try {
      const t = await ensureTrainer();
      const canvas = t.snapshotToCanvas(video, 320); // 중앙 정사각형 스냅샷
      const thumb = canvas.toDataURL("image/jpeg", 0.85);
      let pred: Prediction | null = null;
      let note = "스냅샷"; // 저장 데이터 — 언어와 무관하게 고정
      if (model) {
        pred = await t.predictImage(model.head, canvas, model.meta.classNames);
        note = frameNote(pred, model.meta.task === "ripeness", model.meta.classNames);
      }
      if (getLockedRoom() !== startRoom) return;
      insertCameraFrame(room, { file: nextFrameName(state.camera_frames), note });
      setLastShot({ thumb, pred });
      // 스테이션 완료는 "웹캠이 연결됐다"가 아니라 **학생이 한 장 찍었다**로 잡는다.
      //   연결만으로 켜면 사진 0장에 진행도가 오르고, USB 가 빠지면(트랙 ended → disconnect)
      //   이미 찍어 둔 결과가 있는데도 조용히 미완료로 되돌아간다. 체험 경로(fbGoLive)와도 규칙이 갈렸다.
      const camLabel =
        devices.find((d) => d.deviceId === deviceId)?.label || c.connect.usbFallbackLabel;
      activateStation(room, "camera", { url: `usb://${camLabel}` });
    } catch {
      setShotError(c.judge.shotError);
    } finally {
      setJudging(false);
    }
  };

  // ━━━ F10: 판정 코드 2줄 검사 → 통과해야 위 촬영·AI 판정 버튼이 열린다 ━━━
  const runCameraCode = () => {
    const res = checkCameraCode(codeInput, lang);
    if (!res.ok) {
      setCodeErr(res.error);
      setCodeErrCount((n) => n + 1);
      return;
    }
    setCodeErr(null);
    passCodeGate();
  };

  // 오류 2회부터 노출되는 구제 버튼 — 정답을 채워 넣고 곧바로 게이트를 통과시킨다
  const rescueCameraCode = () => {
    setCodeInput(CAMERA_CODE_ANSWER);
    setCodeErr(null);
    passCodeGate();
  };

  // ━━━ F11(심화): HOLD 상수 셀 — 이 화면 표시만 재계산, 저장·채점 기준(75%)은 불변 ━━━
  const runHoldCell = () => {
    const res = checkHoldCell(holdInput, lang);
    if (!res.ok) {
      setHoldErr(res.error);
      setHoldNotice(null);
      return;
    }
    setHoldErr(null);
    setHoldPct(res.pct);
    setHoldNotice(
      res.clamped
        ? pick(
            lang,
            `허용 범위(${HOLD_CELL_MIN}~${HOLD_CELL_MAX})를 벗어나 ${(res.pct / 100).toFixed(2)}로 조정했어요.`,
            `Outside the allowed range (${HOLD_CELL_MIN}–${HOLD_CELL_MAX}), so it was adjusted to ${(res.pct / 100).toFixed(2)}.`
          )
        : null
    );
  };

  // ━━━ 체험 모드 폴백 (기존 시뮬레이션 흐름 유지) ━━━
  const fbConnect = () => {
    setFbPhase("connecting");
    setTimeout(() => {
      setFbPhase("ready");
    }, 1000);
  };

  // 체험 카메라 촬영 — 웹캠이 없어도 **내 모델이 실제로 판정하게** 한다.
  //   예전에는 장면 이름 하나를 무작위로 골라 저장할 뿐이라, 화면은 "내 모델로 판정하기"라고
  //   하는데 모델이 한 번도 안 돌았다. 그러면 STEP 4 의 학습 목표(카메라 + 내 AI = 자동 감시)와
  //   활동지 활동 4 의 신뢰도 칸이 통째로 비는 자리가 된다.
  //   → 견본 잎 한 장을 무작위로 뽑아 STEP 2 에서 학습한 head 로 판정한다. 신뢰도·판단보류가
  //     실물 경로와 같은 규칙으로 나오고, HOLD 셀 실험도 그대로 할 수 있다.
  const fbCapture = async () => {
    if (judging) return;
    const startRoom = room; // capture() 와 같은 이유 — 판정 중 방이 바뀌면 옛 방 결과는 버린다
    const model = modelRef.current;
    setJudging(true);
    setShotError(null);
    try {
      let note = SCENES[Math.floor(Math.random() * SCENES.length)]; // 모델이 없을 때의 기존 동작
      let thumb: string | null = null;
      let pred: Prediction | null = null;
      if (model) {
        const t = await ensureTrainer();
        const res = await fetch("/train-samples/manifest.json");
        const manifest = (await res.json()) as Record<string, string[]>;
        const keys = TASK_DEFS[model.meta.task ?? "leaf"].classes.map((c) => c.sampleKey).filter((k) => manifest[k]?.length);
        const key = keys[Math.floor(Math.random() * keys.length)];
        const files = manifest[key];
        const url = `/train-samples/${key}/${files[Math.floor(Math.random() * files.length)]}`;
        const img = await t.loadImageEl(url);
        const canvas = t.snapshotToCanvas(img, 320);
        thumb = canvas.toDataURL("image/jpeg", 0.85);
        pred = await t.predictImage(model.head, canvas, model.meta.classNames, { skipScope: true }); // 견본 사진이라 범위 검사를 하지 않는다
        note = frameNote(pred, model.meta.task === "ripeness", model.meta.classNames);
      }
      if (getLockedRoom() !== startRoom) return;
      insertCameraFrame(room, { file: nextFrameName(state.camera_frames), note });
      if (thumb) setLastShot({ thumb, pred });
    } catch {
      // 견본을 못 불러온 자리는 기존 동작으로 되돌아간다 — 게이트가 막히지 않게
      if (getLockedRoom() !== startRoom) return;
      insertCameraFrame(room, {
        file: nextFrameName(state.camera_frames),
        note: SCENES[Math.floor(Math.random() * SCENES.length)],
      });
    } finally {
      setJudging(false);
    }
  };

  const fbGoLive = async () => {
    await fbCapture();
    if (getLockedRoom() === room) activateStation(room, "camera", { url: camUrl });
  };

  const retryReal = () => {
    setMode("real");
    setCamPhase("idle");
    setFbPhase("idle");
    safeRemove(camModeKey);
  };

  const live = mode === "real" && camPhase === "live";
  const fbLive = mode === "fallback" && active;
  // 체험 카메라 연결 여부 — ① 왼쪽(주소)과 미리보기가 같은 값을 본다. 다시 들어오면 fbPhase 는
  //   idle 로 마운트되지만(mode 가 effect 로 늦게 정해짐) 스테이션이 켜져 있으면 연결된 것이다.
  const fbConnected = fbPhase === "ready" || active;
  // F11(심화): 이 화면만의 표시용 판단보류 재계산 — camera_frames에 저장된 note는
  // capture()가 이미 진짜 기준(HOLD_THRESHOLD=75)으로 정해 놓았으니 그대로 둔다.
  // 학습 범위 밖(학습한 사진들과 너무 다른 장면)은 신뢰도와 상관없이 보류한다(lib/trainer.ts ModelScope)
  const dispHold = !!(lastShot?.pred && (lastShot.pred.outOfScope || lastShot.pred.confidence < holdPct));
  // 구간 판정(기준 미만이지만 이웃 두 단계에 몰림) — ⑧ 진단과 같은 「A~B 사이」 이름. 기록(frameNote)도 같은 이름이다
  const dispRange = dispHold && lastShot?.pred && !lastShot.pred.outOfScope ? lastShot.pred.range : undefined;
  const rangeText = dispRange && modelMeta ? aiLabelText(rangeLabel(modelMeta.classNames, dispRange), lang) : null;
  const lastPredText = lastShot
    ? lastShot.pred
      ? lastShot.pred.outOfScope
        ? `"${aiLabelText(HOLD_LABEL, lang)}" (${pick(lang, "학습 범위 밖", "outside what it learned")})`
        : rangeText
        ? `"${rangeText}"` // 구간 판정의 신뢰도는 한 단계 확률이라 숨긴다
        : dispHold
        ? `"${aiLabelText(HOLD_LABEL, lang)}" (${lastShot.pred.confidence}%)`
        : `"${aiLabelText(judgementName(modelMeta?.task === "ripeness", lastShot.pred.classIdx, lastShot.pred.className), lang)}" (${lastShot.pred.confidence}%)`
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
          onLoadedData={() => {
            // 첫 프레임 도착 → 촬영 버튼 활성화. 늦게라도 오면 "화면이 안 들어와요" 안내를 걷는다
            setVideoReady(true);
            setCamNoFrame(false);
          }}
          aria-label={c.preview.videoAria}
          className={`w-full h-full object-cover ${live ? "" : "hidden"}`}
        />
        {live ? (
          <>
            <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/60 text-white text-[11px] font-bold px-2 py-1 rounded-md">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" style={{ animation: "simPulse 1.2s infinite" }} />
              LIVE
            </div>
            <div className="absolute bottom-2 right-2 text-white/70 text-[10px] font-mono">
              {c.preview.framesBadge(state.camera_frames.length)}
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-center text-white/70">
              <Camera className="w-8 h-8 mb-1 mx-auto block" />
              <p className="text-sm font-bold">{c.preview.notConnectedReal}</p>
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
              {c.preview.practiceBadge}
            </div>
            <div className="absolute bottom-2 right-2 text-white/70 text-[10px] font-mono">
              {c.preview.framesBadge(state.camera_frames.length)}
            </div>
          </>
        ) : (
          <div className="text-center text-white/70">
            <Camera className="w-8 h-8 mb-1 mx-auto block" />
            <p className="text-sm font-bold">{fbConnected ? c.preview.connectedFallback : c.preview.notConnectedFallback}</p>
          </div>
        )}
      </div>
    );

  const ripenessInfo = (
    isRipeness && lastShot?.pred && (!dispHold || rangeText) && <div className="mt-2">
      <p className="text-sm text-txt2">{lang === "en" ? `About ${ripenessPercent(lastShot.pred.probs)}% ripe` : `익음 정도 약 ${ripenessPercent(lastShot.pred.probs)}%`}</p>
      {!rangeText && <p className="text-xs text-txt3">{lang === "en" ? "This adds stage probabilities weighted by 0, 50 and 100; it differs from confidence." : "단계별 확률에 0·50·100을 곱해 더한 값으로, 신뢰도와는 다른 숫자예요."}</p>}
    </div>
  );

  // 판정 결과 카드: 실물 웹캠·체험 견본 어느 쪽으로 찍었든 같은 썸네일·칩 문법으로 보여 준다
  const shotCard = lastShot && (
    <div
      className="mt-4 rounded-xl bg-bg-main p-4 flex items-center gap-4"
      style={{ animation: "fadeIn 0.3s ease-out" }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- 웹캠 스냅샷 dataURL */}
      <img
        src={lastShot.thumb}
        alt={c.judge.shotAlt}
        className="w-20 h-20 rounded-lg border border-brd object-cover shrink-0"
      />
      <div className="min-w-0">
        {lastShot.pred ? (
          rangeText && dispRange ? (
            <span
              className="text-[12px] font-extrabold px-2.5 py-1 rounded-full text-white"
              style={{ backgroundColor: TASK_DEFS[modelMeta?.task ?? "leaf"].classes[dispRange[0]]?.color ?? "#B45309" }}
            >
              {rangeText}
            </span>
          ) : dispHold ? (
            <>
              <span className="text-[12px] font-extrabold px-2.5 py-1 rounded-full bg-[#F2F2EE] text-txt2 inline-flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />{" "}
                {aiLabelText(HOLD_LABEL, lang)}
              </span>
              <p className="text-sm text-txt2 mt-1.5">
                {lastShot.pred.outOfScope ? (
                  lang === "en" ? (
                    mode === "fallback" ? (
                      <>This photo isn&apos;t similar enough to the training photos, so it did not judge it. Press &ldquo;{c.judge.btnMoreShot}&rdquo; to judge another sample.</>
                    ) : (
                      <>This photo isn&apos;t similar enough to the training photos, so it did not judge it. Fill the frame with the {isRipeness ? "strawberry" : "leaf"} and shoot again.</>
                    )
                  ) : mode === "fallback" ? (
                    <>학습 사진과 충분히 닮지 않아 판정하지 않았어요. 「{c.judge.btnMoreShot}」로 다른 견본을 판정해 보세요.</>
                  ) : (
                    <>학습 사진과 충분히 닮지 않아 판정하지 않았어요. {isRipeness ? "딸기가" : "잎이"} 화면을 가득 채우게 찍어 보세요.</>
                  )
                ) : lang === "en" ? (
                  <>
                    Confidence {lastShot.pred.confidence}%: below{" "}
                    <b>{holdPct}%</b>, so judgment was put on hold.{" "}
                    {mode === "fallback"
                      ? <>Press &ldquo;{c.judge.btnMoreShot}&rdquo; to judge another sample.</>
                      : <>Try shooting the {isRipeness ? "strawberry" : "leaf"} closer and brighter.</>}
                  </>
                ) : (
                  <>
                    신뢰도 {lastShot.pred.confidence}%: {" "}
                    <b>{holdPct}% 미만</b>이라 판정을 보류했어요.{" "}
                    {mode === "fallback"
                      ? <>「{c.judge.btnMoreShot}」로 다른 견본을 판정해 보세요.</>
                      : <>{isRipeness ? "딸기를" : "잎을"} 더 가까이, 밝게 찍어보세요.</>}
                  </>
                )}
              </p>
            </>
          ) : (
            <>
              <span
                className="text-[12px] font-extrabold px-2.5 py-1 rounded-full text-white"
                // 클래스 색은 모드 정의를 따른다(잎: 0번 초록·1번 빨강 그대로, 익음: 반쯤은 주황)
                style={{
                  backgroundColor:
                    TASK_DEFS[modelMeta?.task ?? "leaf"].classes[lastShot.pred.classIdx]?.color ?? "#C0392B",
                }}
              >
                {aiLabelText(judgementName(modelMeta?.task === "ripeness", lastShot.pred.classIdx, lastShot.pred.className), lang)}
              </span>
              <p className="text-sm font-extrabold text-g1 mt-1.5">
                {lang === "en" ? "Confidence" : "신뢰도"} {lastShot.pred.confidence}%
              </p>
            </>
          )
        ) : (
          <p className="text-sm text-txt2">{c.judge.noPredBody}</p>
        )}
        {ripenessInfo}

      </div>
    </div>
  );

  // 연결 완료 판정: 실물 라이브·체험 연결·이미 연결된 스테이션(새로고침 뒤) 모두 통과
  const connectReady = live || (mode === "fallback" && fbPhase === "ready") || active;

  // ━━━ 세부 단계 구성 — 한 화면에 하나씩 (StepWizard) ━━━
  const steps: WizardSubStep[] = [
    // ── ① 웹캠 연결 ──
    {
      key: "connect",
      label: c.connect.wizardLabel,
      title: mode === "real" ? c.connect.titleReal : c.connect.titleFallback,
      sub: mode === "real" ? c.connect.subReal : c.connect.subFallback,
      ready: connectReady,
      readyHint: c.connect.readyHint,
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            <ConceptCard emoji={<RadioTower className="w-5 h-5 text-g1" />} title={c.connect.conceptTitle}>
              {c.connect.conceptBody}
            </ConceptCard>

            {/* 카메라 연결 */}
            {mode === "real" ? (
              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={1}>{c.connect.stepTitleReal}</StepTitle>
                <p className="text-sm text-txt2 mb-3">{c.connect.stepBodyReal}</p>
                {camPhase === "idle" ? (
                  <button
                    onClick={connect}
                    className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    {c.connect.connectBtn}
                  </button>
                ) : camPhase === "connecting" ? (
                  <div className="inline-block bg-bg-main border border-brd text-txt3 font-bold text-sm px-5 py-2.5 rounded-xl">
                    {c.connect.connectingReal}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="bg-g5 rounded-xl p-3.5 flex items-center gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-g1 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-txt3">{c.connect.connectedLabel}</p>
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
                          {c.connect.selectLabel}
                        </label>
                        <select
                          id="cam-select"
                          value={deviceId ?? ""}
                          onChange={(e) => switchDevice(e.target.value)}
                          className="w-full rounded-xl border border-brd bg-bg-main px-3 py-2 text-sm font-bold text-txt2 focus:border-g1 focus:outline-none"
                        >
                          {devices.map((d, i) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label || c.connect.cameraOption(i)}
                            </option>
                          ))}
                        </select>
                        {switchErr && (
                          <p
                            role="alert"
                            className="mt-2 text-xs font-bold text-red flex items-center gap-1.5"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {switchErr}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* 폴백: 기존 체험 모드 연결 흐름 */
              <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                <StepTitle n={1}>{c.connect.stepTitleFallback}</StepTitle>
                {fbConnected ? (
                  <div className="bg-g5 rounded-xl p-3.5 flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-g1 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] text-txt3">{c.connect.connectedAddrLabel}</p>
                      <p className="text-[13px] font-bold text-g1 truncate">
                        {lang === "en" ? "Practice camera" : "체험 카메라"}
                      </p>
                    </div>
                  </div>
                ) : fbPhase === "idle" ? (
                  <button
                    onClick={fbConnect}
                    className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    {c.connect.connectBtnFallback}
                  </button>
                ) : (
                  <div className="inline-block bg-bg-main border border-brd text-txt3 font-bold text-sm px-5 py-2.5 rounded-xl">
                    {c.connect.connectingFallback}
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
      label: c.judge.wizardLabel,
      title: c.judge.title,
      sub: c.judge.sub,
      ready: state.camera_frames.length > 0,
      readyHint: c.judge.readyHint,
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 내 AI 모델 (STEP 2 에서 저장한 것) */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <StepTitle n={1}>{c.judge.stepTitleModel}</StepTitle>
              {modelStatus === "loading" && (
                <p className="text-sm font-bold text-txt3">{c.judge.loading(room)}</p>
              )}
              {modelStatus === "ready" && modelMeta && (
                <div className="bg-g5 rounded-xl p-3.5 flex items-start gap-2.5">
                  <Brain className="w-5 h-5 text-g1 shrink-0 mt-0.5" />
                  <div className="min-w-0 text-sm">
                    <p className="font-extrabold text-g1">{c.judge.readyFound}</p>
                    {isRipeness && <p className="font-bold text-g1 mt-0.5">{pick(lang, "딸기 익음 3단계 모델", "Strawberry ripeness (3 stages) model")}</p>}
                    <p className="text-txt2 mt-0.5">{c.judge.readyMeta(modelMeta)}</p>
                  </div>
                </div>
              )}
              {modelStatus === "blocked" && (
                <div className="bg-[#fffbeb] rounded-xl p-3.5">
                  <p className="text-sm font-bold text-[#B45309] flex items-center gap-1.5 mb-1.5">
                    {c.judge.blockedTitle}
                  </p>
                  <p className="text-xs text-txt2 mb-2.5">{c.judge.blockedBody}</p>
                  <Link
                    href="/control/yolo"
                    className="inline-block bg-g1 text-white font-extrabold text-xs px-4 py-2 rounded-xl active:scale-[0.98] transition"
                  >
                    {c.judge.blockedCta}
                  </Link>
                </div>
              )}
              {modelStatus === "none" && (
                <div className="bg-[#fffbeb] rounded-xl p-3.5">
                  <p className="text-sm font-bold text-[#B45309] flex items-center gap-1.5 mb-1.5">
                    {c.judge.noneTitle}
                  </p>
                  <p className="text-xs text-txt2 mb-2.5">{c.judge.noneBody}</p>
                  <Link
                    href="/control/yolo"
                    className="inline-block bg-g1 text-white font-extrabold text-xs px-4 py-2 rounded-xl active:scale-[0.98] transition"
                  >
                    {c.judge.noneCta}
                  </Link>
                </div>
              )}
            </div>

            {/* 촬영 → 판정 (F10: 실물 모드는 코드 게이트를 먼저 통과해야 버튼이 열린다) */}
            {mode === "real" ? (
              <>
                {/* ② 판정 코드 2줄 — 첫 판정 전엔 입력 셀(게이트), 통과 후엔 결과가 채워지는 읽기용 코드 */}
                <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                  <StepTitle n={2}>{c.judge.stepTitleCode}</StepTitle>
                  {!codeGatePassed ? (
                    <>
                      <p className="text-sm text-txt2 mb-3">{c.judge.codeGateBody}</p>
                      <CodeCell
                        id="camera-judge-code-cell"
                        label={pick(lang, "촬영·판정 코드 2줄 입력", "Capture/judge code (2 lines) input")}
                        filename="camera.js"
                        value={codeInput}
                        onChange={setCodeInput}
                        onRun={runCameraCode}
                        gutterRows={2}
                        error={codeErr}
                        runLabel={pick(lang, "실행", "Run")}
                        placeholder={c.judge.codeGatePlaceholder}
                        extraButtons={
                          codeErrCount >= 2 ? (
                            <button
                              onClick={rescueCameraCode}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-txt2 border border-brd bg-bg-card rounded-lg px-3 py-1.5 hover:border-g3"
                            >
                              <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                              {c.judge.codeRescueLabel}
                            </button>
                          ) : undefined
                        }
                      />
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-txt2 mb-3 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-g1 shrink-0" />
                        {c.judge.codeGateDoneNote}
                      </p>
                      <CodeView
                        parts={[
                          ...c.judge.codeParts,
                          { slot: c.judge.codeSlotLabel, value: lastPredText },
                        ]}
                      />
                    </>
                  )}
                </div>

                {/* ③ 촬영 버튼 — 코드 게이트를 통과해야 눌려요 */}
                <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                  <StepTitle n={3}>{c.judge.stepTitleCapture}</StepTitle>
                  {/* 켜졌는데 화면이 안 들어오는 자리 — 여기서 막히면 ② 게이트를 못 넘는다 */}
                  {live && !videoReady && camNoFrame && (
                    <div
                      role="alert"
                      className="mb-3 rounded-xl bg-[#fffbeb] border border-[#fde68a] p-3.5"
                    >
                      <p className="text-sm font-extrabold text-[#B45309] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {c.judge.noFrameTitle}
                      </p>
                      <p className="mt-1 text-[13px] text-[#92400e] leading-relaxed">
                        {c.judge.noFrameBody}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          onClick={reconnectRealCam}
                          className="bg-g1 text-white font-extrabold text-[13px] px-4 py-2 rounded-lg active:scale-[0.98] transition"
                        >
                          {c.judge.noFrameRetry}
                        </button>
                        <button
                          onClick={giveUpRealCam}
                          className="bg-bg-main border border-brd text-txt2 font-extrabold text-[13px] px-4 py-2 rounded-lg active:scale-[0.98] transition"
                        >
                          {c.judge.noFrameFallback}
                        </button>
                      </div>
                    </div>
                  )}
                  {/* 촬영 중이던 웹캠이 USB 뽑힘 등으로 갑자기 끊긴 자리 — live 가 이미 false 라
                      위 「노프레임」 배너(live 전제)는 뜨지 않는다. 최초 미연결과 같은
                      "먼저 연결해 주세요"만 남지 않도록 여기서 원인·복구 버튼을 따로 보여준다. */}
                  {!live && mode === "real" && camUnplugged && (
                    <div
                      role="alert"
                      className="mb-3 rounded-xl bg-[#fffbeb] border border-[#fde68a] p-3.5"
                    >
                      <p className="text-sm font-extrabold text-[#B45309] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {c.judge.unpluggedTitle}
                      </p>
                      <p className="mt-1 text-[13px] text-[#92400e] leading-relaxed">
                        {c.judge.noFrameBody}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          onClick={reconnectRealCam}
                          className="bg-g1 text-white font-extrabold text-[13px] px-4 py-2 rounded-lg active:scale-[0.98] transition"
                        >
                          {c.judge.noFrameRetry}
                        </button>
                        <button
                          onClick={giveUpRealCam}
                          className="bg-bg-main border border-brd text-txt2 font-extrabold text-[13px] px-4 py-2 rounded-lg active:scale-[0.98] transition"
                        >
                          {c.judge.noFrameFallback}
                        </button>
                      </div>
                    </div>
                  )}
                  <p className="text-sm text-txt2 mb-3">
                    {codeGatePassed ? c.judge.captureGuidance : c.judge.captureBody}
                  </p>
                  <button
                    onClick={capture}
                    disabled={!live || !videoReady || judging || !codeGatePassed}
                    className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:bg-brd disabled:text-txt2 disabled:cursor-not-allowed disabled:active:scale-100 inline-flex items-center gap-1.5 max-w-full break-keep"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    {!live
                      ? c.judge.btnNeedWebcam
                      : !videoReady
                      ? c.judge.btnPreparing
                      : !codeGatePassed
                      ? c.judge.btnNeedCode
                      : judging
                      ? c.judge.btnJudging
                      : modelStatus === "ready"
                      ? c.judge.btnCaptureJudge
                      : c.judge.btnCaptureOnly}
                  </button>
                  {shotError && (
                    <p className="mt-2 text-xs font-bold text-red flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {shotError}
                    </p>
                  )}

                  {shotCard}
                </div>

              </>
            ) : (
              /* 폴백: 기존 라이브/스냅샷 흐름 — 코드 게이트 없이 정보용 코드 뷰만 보여준다 */
              <>
                <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                  <StepTitle n={2}>{c.judge.stepTitleFallback}</StepTitle>
                  {!active ? (
                    <button
                      onClick={fbGoLive}
                      disabled={fbPhase !== "ready" || judging}
                      className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:bg-brd disabled:text-txt2 disabled:cursor-not-allowed disabled:active:scale-100 inline-flex items-center gap-1.5 max-w-full break-keep"
                    >
                      {fbPhase !== "ready" ? (
                        c.judge.btnNeedCamera
                      ) : (
                        <>
                          <span className="w-2 h-2 rounded-full bg-red-500 inline-block shrink-0" />
                          {c.judge.btnGoLive}
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      onClick={fbCapture}
                      disabled={judging}
                      className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:bg-brd disabled:text-txt2 disabled:cursor-not-allowed disabled:active:scale-100 inline-flex items-center gap-1.5 max-w-full break-keep"
                    >
                      <Camera className="w-4 h-4 shrink-0" />
                      {judging ? c.judge.btnJudging : c.judge.btnMoreShot}
                    </button>
                  )}
                  {shotCard}
                </div>

                <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
                  <StepTitle n={3}>{c.judge.stepTitleCode}</StepTitle>
                  <CodeView
                    parts={[
                      ...c.judge.codeParts,
                      { slot: c.judge.codeSlotLabel, value: lastPredText },
                    ]}
                  />
                </div>
              </>
            )}

            {/* F11(심화 · 전원) — 실물·체험 어느 쪽으로 왔든 이 칸은 전원이 한다.
                예전에는 실물 분기 안에만 있어, 웹캠이 없는 자리의 학생은 교안 부록 E-4 의
                ★ 항목(HOLD 기준 바꿔 재판정)을 만날 수조차 없었다. */}
                {state.camera_frames.length > 0 && (
                  <div className="bg-g5 rounded-2xl p-5">
                    <div className="flex items-center gap-2 mb-1.5">
                      <Sparkles className="w-5 h-5 text-g1 shrink-0" />
                      <h3 className="text-sm font-extrabold text-g1">{c.deepDive.title}</h3>
                    </div>
                    <p className="text-sm text-txt2 leading-relaxed mb-3">{c.deepDive.body}</p>
                    <CodeCell
                      id="camera-hold-code-cell"
                      label={pick(lang, "HOLD 상수 코드 입력", "HOLD constant code input")}
                      filename="camera.js"
                      value={holdInput}
                      onChange={setHoldInput}
                      onRun={runHoldCell}
                      gutterRows={1}
                      error={holdErr}
                      notice={holdNotice}
                      runLabel={pick(lang, "실행", "Run")}
                      enterRuns
                    />
                    <p className="mt-3 text-xs font-bold text-g1 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      {c.deepDive.badge(holdPct)}
                    </p>
                  </div>
                )}
          </div>
          <aside className="space-y-4 min-w-0">{preview}</aside>
        </div>
      ),
    },

    // ── ③ DB 기록 확인 (요약 쓰기는 2026-10-17 본인 요청으로 뺌, 끝 버튼이 캡스톤으로 잇는다) ──
    {
      key: "record",
      label: c.record.wizardLabel,
      title: c.record.title,
      sub: c.record.sub,
      content: (
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-7 items-start">
          <div className="space-y-5 min-w-0">
            {/* 이 단계의 주인공은 DB 표 — 찍은 판정이 camera_frames 에 어떻게 쌓였는지 본다 */}
            <div className="space-y-2">
              <p className="text-sm text-txt2 leading-relaxed">{c.record.dbHint}</p>
              <SupabasePanel
                table="camera_frames"
                columns={[
                  { key: "id", label: "id" },
                  { key: "file", label: "file" },
                  { key: "note", label: "note" },
                  { key: "created_at", label: "created_at" },
                ]}
                rows={state.camera_frames}
                emptyHint={c.record.supabaseEmptyHint}
                format={(k, v) =>
                  k === "created_at"
                    ? fmtTime(String(v), lang) // diagnoses 등 다른 표와 같은 꼴(ko 「15시 47분 27초」)
                    : k === "note"
                    ? noteDisplay(lang, String(v ?? "…"))
                    : String(v ?? "…")
                }
              />
            </div>
          </div>
          <aside className="space-y-4 min-w-0">
            {/* 🗓 판정 로그 타임라인 */}
            <div className="bg-bg-card rounded-2xl p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-1">
                <Calendar className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-extrabold">{c.record.timelineTitle}</h3>
              </div>
              <p className="text-xs text-txt3 mb-4">{c.record.timelineHint}</p>

              {state.camera_frames.length === 0 ? (
                <p className="text-sm text-txt3 text-center py-6">{c.record.timelineEmpty}</p>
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
                              {fmtTime(f.created_at, lang)}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${meta.badge}`}
                            >
                              <Icon className="w-3 h-3 shrink-0" />
                              {noteDisplay(lang, f.note)}
                            </span>
                            {latest && (
                              <span className="text-[10px] font-bold text-g1">{c.record.justNow}</span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                </ol>
              )}
            </div>
            {/* 🔗 캡스톤으로 잇기 — 마지막 버튼(4/4면 「캡스톤으로」) 앞에서 다음 할 일을 알린다 */}
            <ConceptCard emoji={<Link2 className="w-5 h-5 text-g1" />} title={c.record.conceptTitle}>
              {c.record.conceptBody}
            </ConceptCard>

            {active && (
              <>
                <DoneNote>{c.record.doneBanner}</DoneNote>
                <TroubleFold>
                  <button
                    onClick={mode === "real" ? disconnect : () => deactivateStation(room, "camera")}
                    className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2"
                  >
                    {c.record.disconnect}
                  </button>
                </TroubleFold>
              </>
            )}
          </aside>
        </div>
      ),
    },
  ];

  return (
    <StationShell room={room} state={state}>
      <StationTitle
        step={4}
        emoji={<Camera className="w-8 h-8 text-g1" />}
        title={mode === "real" ? c.station.title : c.station.titleFallback}
        sub={isRipeness === null ? "\u00a0" : mode === "real" ? c.station.sub : c.station.subFallback}
        active={active}
      />

      {/* 폴백 배너 — 어느 세부 단계에서든 보이게 위저드 밖에 둔다 */}
      {mode === "fallback" && (
        <div className="mt-4 rounded-xl bg-[#fffbeb] px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-sm font-bold text-[#B45309] flex items-center gap-2 flex-1 min-w-[220px]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {c.banner.text}
              {camDenied && <span className="block">{c.banner.denied}</span>}
            </span>
          </p>
          <button
            onClick={retryReal}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-txt2 border border-brd bg-bg-card rounded-lg px-3 py-1.5 hover:border-g3"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" /> {c.banner.retry}
          </button>
        </div>
      )}

      {/* 세부 단계 위저드 — 한 화면에 한 단계씩, 이전/다음으로 이동 (위치는 방별 저장) */}
      <div className="mt-5">
        {/* 네 STEP 이 다 연결됐으면 끝 버튼이 바로 캡스톤으로 간다 (캡스톤 문과 같은 4/4 기준) */}
        <StepWizard
          storageKey={wizardKey("camera", room)}
          steps={steps}
          finish={
            completedCount(state) === 4
              ? { href: "/control/app", label: pick(lang, "STEP 4 끝 · 캡스톤으로 ›", "STEP 4 done · To the capstone ›"), ready: active }
              : {
                  href: "/control",
                  label: pick(lang, "STEP 4 끝 · 실습실로 ›", "STEP 4 done · Back to the lab ›"),
                  ready: active,
                  hint: pick(lang, "카메라 판정을 한 번 기록하면 열려요", "Opens once you record a camera judgment"),
                }
          }
        />
      </div>
    </StationShell>
  );
}
