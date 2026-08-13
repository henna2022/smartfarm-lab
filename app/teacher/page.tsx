"use client";

// ━━━ 선생님 전용 화면 (학생 실습 흐름과 분리) ━━━
//   ▸ 방별 리더보드는 원래 학생 허브(/control) 하단에 접이식으로 붙어 있었다.
//     학생 화면에 교사용 정보가 섞여 있는 구조라 이 페이지로 떼어냈다.
//   ▸ 교사 노트북·교탁 PC에는 방 배정이 없다 → 방 잠금(useRequireRoom)을 걸지 않는다.
//   ▸ 학생 허브(/control) 하단에 **조용한 링크가 있다** — 표는 학생 화면에 안 그리지만
//     주소는 한 번 눌러 올 수 있다(app/control/page.tsx 의 leaderboardLink).
//     그러니 이 화면은 "학생이 볼 수 있다"를 전제로 만든다:
//       · 리더보드 표는 보여도 되는 정보다(방 번호와 점수뿐, 이름 없음).
//       · **초기화 패널의 유일한 방어는 PIN 하나다.** PIN 은 배포 환경변수(EDU_RESET_PIN)로
//         반드시 바꿔 두고, 교사용 문서(강사 가이드·1분 카드)에만 적는다 — 학생 배부물
//         (student-help·활동지)에는 적지 않는다.
//   ▸ "이 PC 정리" 구역(LocalCleanupSection)도 학생 허브에서 이리로 옮겨 왔다 — 지우는
//     대상이 이 PC 의 localStorage 뿐이라 서버 초기화(위 ResetPanel)와 완전히 다른데,
//     학생 허브에 나란히 있으면 그 차이가 안 보였다. PIN 도 안 걸려 있다(어차피 서버를
//     안 건드리는 조작이라 실수로 눌려도 이 PC 진행 상태만 사라진다 — 확인창 2회가 방어선).
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  eduConfigured,
  fetchRoomScores,
  roomScoresAvailable,
  type RoomScoreRow,
} from "@/lib/eduSupabase";
import { resetAllRoomsFully } from "@/lib/resetLocal";
import { ROOMS, clearRoom } from "@/lib/sim";
import { LangToggle, TestModeBanner } from "../control/shared";
import { fmtTime, getLang, useLang, type Lang } from "@/lib/lang";
import { Sprout, Trophy, RotateCcw, TriangleAlert, Eraser, Laptop } from "lucide-react";

const POLL_MS = 10_000;

import type { ResetTarget, ResetCode } from "@/app/api/reset/types";
type ResetResult = {
  target: ResetTarget;
  ok: boolean;
  code: ResetCode;
  status?: number;
  left?: number;
  needsServiceKey?: boolean;
};

/** 초기화 결과 — 서버는 코드만 주고 문구는 여기서 고른다(ko/en) */
function resetTargetLabel(t: ResetTarget, lang: Lang): string {
  const ko: Record<ResetTarget, string> = {
    leaderboard: "리더보드",
    readings: "측정값",
    devices: "보드 상태",
  };
  const en: Record<ResetTarget, string> = {
    leaderboard: "Leaderboard",
    readings: "Readings",
    devices: "Board state",
  };
  return lang === "en" ? en[t] : ko[t];
}

function resetDetail(r: ResetResult, lang: Lang): string {
  // 서비스 키를 넣는 것은 재배포가 필요해 **수업 중에는 할 수 없는 조치**다.
  //   그래서 그 자리에서 할 수 있는 길(Supabase SQL Editor)을 항상 함께 말한다.
  // 대상마다 그 자리에서 실행할 문장을 함께 준다 — 「서비스 키를 넣으세요」는 재배포가
  //   필요해 수업 중에는 따를 수 없는 조치다.
  const sqlFor: Record<ResetTarget, string> = {
    leaderboard: "truncate room_scores;",
    readings: "truncate sensor_readings;",
    devices:
      "update devices set led_on=false, fan_on=false, pump_on=false, lcd_name=null, probe_pin=null;",
  };
  const needs =
    lang === "en"
      ? `clearing this needs the service key (EDU_SUPABASE_SERVICE_KEY). During class, run "${sqlFor[r.target]}" in the Supabase SQL Editor instead`
      : `지우려면 서비스 키(EDU_SUPABASE_SERVICE_KEY)가 있어야 해요. 수업 중에는 Supabase SQL Editor 에서 ${sqlFor[r.target]} 를 실행하세요`;
  switch (r.code) {
    case "CLEARED":
      return lang === "en" ? "Cleared" : "지웠어요";
    case "SCORES_CLEARED":
      return lang === "en"
        ? "Scores cleared (rows remain but disappear from the table)"
        : "점수를 비웠어요 (행은 남지만 표에서 사라져요)";
    case "NOTHING_TO_CLEAR":
      return lang === "en" ? "Nothing to clear — it was already empty" : "지울 점수가 없었어요 — 이미 비어 있었어요";
    case "UNREACHABLE":
      return lang === "en" ? "Couldn't reach the server" : "서버에 닿지 못했어요";
    case "VERIFY_FAILED":
      return lang === "en"
        ? "Couldn't confirm after clearing — refresh and check for yourself"
        : "비운 뒤 확인에 실패했어요 — 화면을 새로 고쳐 직접 확인해 주세요";
    case "LEFT": {
      // 실행할 문장을 그대로 준다 — 「서비스 키를 넣으세요」는 재배포가 필요해
      //   수업 중에는 따를 수 없는 조치다. 키는 다음 수업 준비로 남긴다.
      const sql = sqlFor[r.target];
      const head =
        r.target === "devices"
          ? lang === "en"
            ? `${r.left} board(s) are not back to defaults`
            : `보드 ${r.left}대가 기본값으로 안 돌아갔어요`
          : lang === "en"
            ? `${r.left} room(s) still have scores`
            : `${r.left}개 방의 점수가 남아 있어요`;
      return lang === "en"
        ? `${head} — run "${sql}" in the Supabase SQL Editor now, and set EDU_SUPABASE_SERVICE_KEY before the next class`
        : `${head} — 지금은 Supabase SQL Editor 에서 ${sql} 를 실행하면 되고, 다음 수업 전에 서비스 키(EDU_SUPABASE_SERVICE_KEY)를 넣어 주세요`;
    }
    default:
      // 서비스 키 조언은 서버가 「권한 문제」라고 표시했을 때만 — 5xx 는 상류 장애라
      //   키를 넣어도 그대로다(교사를 헛돌게 한다).
      return r.needsServiceKey
        ? lang === "en"
          ? `Failed (HTTP ${r.status}) — ${needs}`
          : `실패 (HTTP ${r.status}) — ${needs}`
        : lang === "en"
          ? `Failed (HTTP ${r.status}) — the database didn't accept it. Try again in a moment.`
          : `실패 (HTTP ${r.status}) — 데이터베이스가 받아 주지 않았어요. 잠시 뒤 다시 해 보세요.`;
  }
}

const COPY = {
  ko: {
    wrongPin: "비밀번호가 맞지 않아요.",
    tooManyTries: "시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.",
    resetFailed: (status: number) => `초기화 요청이 실패했어요. (HTTP ${status})`,
    confirmReset: "리더보드·측정값·보드 상태를 모두 지웁니다. 되돌릴 수 없어요. 진행할까요?",
    // 체크박스가 켜져 있으면 확인창도 그 사실을 말해야 한다 — 확인창이 서버 세 가지만
    //   열거하는 동안 네 번째(이 PC 의 학습 모델)가 조용히 함께 지워지고 있었다.
    confirmResetWithLocal:
      "리더보드·측정값·보드 상태를 모두 지웁니다. 여기에 더해 이 PC 에 저장된 15개 방의 진행 상태와 학습한 AI 모델을 지우고 테스트 모드도 끕니다. 되돌릴 수 없어요. 진행할까요?",
    localTarget: "이 PC 진행 상태·학습 모델·테스트 모드",
    localCleared: "지웠어요",
    noServiceKey:
      "서비스 키가 설정돼 있지 않아 일부 항목은 지우지 못했을 수 있어요. 아래 결과를 확인하세요.",
    resetError: "초기화 중 문제가 생겼어요. 인터넷을 확인하고 다시 시도해 주세요.",
    panelTitle: "실습 데이터 초기화",
    panelDesc: (
      <>리더보드·측정값·보드 제어 상태를 지웁니다. 되돌릴 수 없어요. 비밀번호를 넣어야
      실행됩니다.</>
    ),
    pinLabel: "비밀번호",
    running: "지우는 중…",
    runBtn: "초기화 실행",
    alsoLocal: "이 PC 의 진행 상태와 학습 모델도 함께 지우기",
    perPcNote: (
      <>학생 PC 각각에 쌓인 진행 상태는 서버가 지울 수 없어요. 그건 각 PC 에서 이 화면(/teacher)
      아래 &lsquo;이 PC 정리 (선생님용)&rsquo;의 &lsquo;모든 방 초기화 (선생님용)&rsquo;를 눌러 주세요.</>
    ),
    localTitle: "이 PC 정리 (선생님용)",
    localDesc: (
      <>여기 두 버튼은 지금 이 화면을 보고 있는 PC 의 저장 공간만 지웁니다. 위 리더보드·초기화
      패널은 서버 기록이고, 이 구역은 이 PC 안에만 남은 기록이에요. 학생 PC 를 정리하려면
      그 PC 에서 이 화면을 열어 눌러 주세요.</>
    ),
    resetAllBtn: "모든 방 초기화 (선생님용)",
    resetAllDone: "이 PC 의 15개 방 기록과 학습 모델, 테스트 모드를 지웠어요.",
    resetAllConfirm1: "모든 방(1~15번)의 데이터를 초기화할까요?",
    resetAllConfirm2:
      "이 PC에 저장된 15개 방의 기록이 전부 지워집니다 (다른 PC와 서버 기록은 그대로예요). 되돌릴 수 없어요. 정말 진행할까요?",
    reassignBtn: "방 배정 다시 하기 (선생님용)",
    reassignConfirm1: "이 PC의 방 배정을 다시 할까요? 방 선택 화면으로 돌아갑니다.",
    reassignConfirm2: "방 잠금만 풀립니다. 방 데이터는 남아 있어요. 정말 진행할까요?",
    reassignDone: "이 PC의 방 배정을 풀었어요. ‘실습실로’를 누르면 방 선택 화면이 보여요.",
    labName: "스마트팜 실습실",
    teacherBadge: "선생님 화면",
    backToLab: "실습실로 ›",
    heading: "방별 리더보드",
    heroDesc: (pollSec: number) => (
      <>각 방이 STEP 2 홀드아웃 평가에서 낸 최고 검증 정확도예요. {pollSec}초마다
      새로 고쳐요. 이 화면은 학생 실습실과 분리돼 있어서 그대로 띄워 두셔도 됩니다.</>
    ),
    notConfigured: "교육용 데이터베이스가 설정되지 않은 빌드예요. 리더보드는 실물 모드에서만 동작합니다.",
    noScores: "아직 올라온 기록이 없어요. 방에서 홀드아웃 평가를 마치면 최고 기록이 여기에 올라와요.",
    cancelled: "취소했어요 — 아무것도 지우지 않았습니다.",
    readFailed:
      "리더보드를 읽지 못하고 있어요 — 인터넷이나 교육용 데이터베이스 상태를 확인해 주세요. 방들이 이미 기록을 올렸어도 여기에는 안 보입니다(학생 실습은 그대로 진행돼요).",
    tableMissing:
      "리더보드 표(room_scores)가 데이터베이스에 아직 없어요 — migration-003-explore.sql 을 실행하면 그때부터 기록이 올라옵니다. 학생 실습은 그대로 진행돼요(리더보드만 비어 있습니다).",
    // 표가 이미 떠 있는 채로 갱신만 멈춘 자리 — 예전에는 아무 말도 없어서, 교사에게
    //   남는 단서가 「마지막 갱신」이 안 움직인다는 것뿐이었다.
    staleTable:
      "리더보드 갱신이 멈췄어요 — 아래 표는 마지막으로 받아 둔 값이라 지금 상태와 다를 수 있어요. 인터넷과 교육용 데이터베이스를 확인해 주세요. 학생 실습은 그대로 진행돼요.",
    roomsPosted: (n: number, total: number) => `${total}개 방 중 ${n}개 방이 기록을 올렸어요`,
    roomsMissing: (rooms: string) => ` · 아직 없는 방 ${rooms}번`,
    notConfiguredReset:
      "교육용 데이터베이스가 없는 빌드라 서버 초기화는 할 수 없어요. 이 PC 에 쌓인 진행 상태는 아래 ‘이 PC 정리 (선생님용)’의 ‘모든 방 초기화 (선생님용)’로 지웁니다.",
    thRank: "순위",
    thRoom: "방",
    thAcc: "검증 정확도",
    thSamples: "표본 수",
    thUpdated: "갱신 시각",
    roomLabel: (room: number) => `${room}번 방`,
    samplesLabel: (n: number) => `${n}장`,
    lastUpdated: (t: string) => `마지막 갱신 ${t}`,
    heatWarning:
      "경쟁이 과열되면 이렇게 안내해 주세요 — 리더보드 숫자는 등수가 아니라 실험 기록이에요. 홀드아웃 문제가 방마다 달라서 점수만으로 비교할 수 없어요.",
  },
  en: {
    wrongPin: "That password isn't right.",
    tooManyTries: "Too many attempts. Please try again in a minute.",
    resetFailed: (status: number) => `The reset request failed. (HTTP ${status})`,
    confirmReset: "This clears the leaderboard, readings, and board state. It can't be undone. Continue?",
    confirmResetWithLocal:
      "This clears the leaderboard, readings, and board state. It also clears the progress of all 15 rooms and the trained AI model stored on this PC, and turns test mode off. It can't be undone. Continue?",
    localTarget: "This PC's progress, model, and test mode",
    localCleared: "Cleared",
    noServiceKey:
      "No service key is set, so some items may not have been cleared. Check the results below.",
    resetError: "Something went wrong during reset. Check your connection and try again.",
    panelTitle: "Reset practice data",
    panelDesc: (
      <>This clears the leaderboard, readings, and board control state. It can&apos;t be undone.
      A password is required to run it.</>
    ),
    pinLabel: "Password",
    running: "Clearing…",
    runBtn: "Run reset",
    alsoLocal: "Also clear this PC's progress and trained model",
    perPcNote: (
      <>The server can&apos;t clear progress stored on each student PC. For that, open this
      screen (/teacher) on that PC and use &lsquo;Reset all rooms (for teachers)&rsquo; under
      &lsquo;Clean up this PC (for teachers)&rsquo;.</>
    ),
    localTitle: "Clean up this PC (for teachers)",
    localDesc: (
      <>These two buttons only clear storage on the PC you&apos;re looking at right now. The
      leaderboard and reset panel above are server records; this section is what&apos;s left
      on this PC. To clean up a student PC, open this screen on that PC and press these.</>
    ),
    resetAllBtn: "Reset all rooms (for teachers)",
    resetAllDone: "Cleared this PC's 15 rooms, the trained model, and test mode.",
    resetAllConfirm1: "Reset data for all rooms (1–15)?",
    resetAllConfirm2:
      "This wipes the records of all 15 rooms stored on this PC (other PCs and the server are untouched). It can't be undone. Continue?",
    reassignBtn: "Reassign room (for teachers)",
    reassignConfirm1: "Reassign this PC's room? You'll return to the room selection screen.",
    reassignConfirm2: "Only the room lock is released — room data stays. Continue?",
    reassignDone: "This PC's room assignment is unlocked. Press ‘To the lab’ to see the room selection screen.",
    labName: "Smart Farm Lab",
    teacherBadge: "Teacher view",
    backToLab: "To the lab ›",
    heading: "Room leaderboard",
    heroDesc: (pollSec: number) => (
      <>The best validation accuracy each room reached in the STEP 2 holdout evaluation.
      Refreshes every {pollSec} seconds. This screen is separate from the student lab, so
      feel free to leave it up.</>
    ),
    notConfigured: "This build has no education database configured. The leaderboard only works in live mode.",
    noScores: "No results yet. Once a room finishes its holdout evaluation, its best score will show up here.",
    cancelled: "Cancelled — nothing was cleared.",
    readFailed:
      "Can't read the leaderboard right now — check your internet or the practice database. Rooms may already have posted scores that just aren't showing here (student activities are unaffected).",
    tableMissing:
      "The leaderboard table (room_scores) isn't in the database yet — run migration-003-explore.sql and scores will start appearing. Student activities are unaffected; only the leaderboard stays empty.",
    staleTable:
      "The leaderboard stopped refreshing — the table below is the last snapshot we received, so it may be out of date. Check your connection and the practice database. Student activities are unaffected.",
    roomsPosted: (n: number, total: number) => `${n} of ${total} rooms have posted a score`,
    roomsMissing: (rooms: string) => ` · still missing: ${rooms}`,
    notConfiguredReset:
      "This build has no education database, so there is nothing to reset on the server. To clear this PC, use ‘Reset all rooms (for teachers)’ under ‘Clean up this PC (for teachers)’ below.",
    thRank: "Rank",
    thRoom: "Room",
    thAcc: "Validation accuracy",
    thSamples: "Samples",
    thUpdated: "Updated",
    roomLabel: (room: number) => `Room ${room}`,
    samplesLabel: (n: number) => `${n}`,
    lastUpdated: (t: string) => `Last updated ${t}`,
    heatWarning:
      "If competition heats up, remind students — leaderboard numbers are experiment records, not rankings. Each room's holdout set is different, so scores alone aren't a fair comparison.",
  },
} as const;

// ━━━ 실습 데이터 초기화 (PIN 잠금) ━━━
//   ▸ PIN 은 서버(/api/reset)에서 검사한다 — 여기에 숫자를 두면 학생이 번들에서 읽는다.
//   ▸ 실수로 누르는 것을 막는 잠금장치이지 보안 장치가 아니다. 주소를 아는 사람은
//     PIN 을 추측해 볼 수 있으므로, 수업 뒤에는 프로젝트를 폐기하는 원칙 그대로 간다.
function ResetPanel() {
  const lang = useLang();
  const c = COPY[lang];
  const [pin, setPin] = useState("");
  // 기본은 꺼짐. 켜져 있으면 이 PC 의 학습 모델(IndexedDB)까지 지우는데, /teacher 는 인증이
  //   없고 학생 허브 하단 링크로 한 번에 열린다 — 학생 PC 에서 눌리면 그 학생의 STEP 2
  //   모델이 사라진다. 교사 PC 정리는 수업 뒤 한 번뿐이라 그때 체크하면 된다.
  const [alsoLocal, setAlsoLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ResetResult[] | null>(null);
  const [localDone, setLocalDone] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const run = async () => {
    if (busy || pin.length === 0) return;
    const cc = COPY[getLang()];
    setBusy(true);
    setResults(null);
    setLocalDone(false);
    setMessage(null);
    try {
      // 앞뒤 공백은 다듬고 보낸다 — 문서에서 PIN을 복사-붙여넣기 하면 줄바꿈·공백이
      // 섞이기 쉽다. app/control/shared.tsx의 테스트 모드 잠금 해제(pin.trim())와
      // 같은 처리를 여기(초기화 패널)에도 맞춘다 — 서버는 trim 없이 그대로 비교한다.
      const trimmedPin = pin.trim();
      const post = (verify?: boolean) =>
        fetch("/api/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(verify ? { pin: trimmedPin, verify: true } : { pin: trimmedPin }),
        });

      // ① 비밀번호부터 확인한다 — 틀린 비밀번호로도 "되돌릴 수 없어요" 경고를 먼저
      //    보게 되면 그 경고가 무뎌진다. 이 호출은 아무것도 지우지 않는다.
      const check = await post(true);
      if (check.status === 403) {
        setMessage(cc.wrongPin);
        setPin("");
        return;
      }
      if (check.status === 429) {
        setMessage(cc.tooManyTries);
        return;
      }
      if (!check.ok) {
        setMessage(cc.resetFailed(check.status));
        return;
      }

      // ② 비밀번호가 맞을 때만 되돌릴 수 없다는 경고를 띄운다.
      //    지울 대상을 열거하는 자리이므로, 이 PC 분까지 지우는 경우에는 그것도 말한다.
      if (!confirm(alsoLocal ? cc.confirmResetWithLocal : cc.confirmReset)) {
        // run() 첫머리에서 직전 결과를 이미 지웠다 — 아무 말 없이 돌아가면
        //   교사는 빈 화면만 보고 「실행된 건가?」를 알 수 없다.
        setMessage(cc.cancelled);
        return;
      }

      const res = await post();
      if (res.status === 429) {
        setMessage(cc.tooManyTries);
        return;
      }
      if (!res.ok) {
        setMessage(cc.resetFailed(res.status));
        return;
      }
      const data = (await res.json()) as {
        results: ResetResult[];
        usingServiceKey: boolean;
      };
      setResults(data.results);
      if (!data.usingServiceKey) {
        setMessage(cc.noServiceKey);
      }
      if (alsoLocal) {
        await resetAllRoomsFully(); // 이 PC 의 진행 상태 + 학습 모델
        setLocalDone(true); // 결과 목록에 흔적을 남긴다 — 지운 것을 사후에 확인할 수 있게
      }
      setPin("");
    } catch {
      setMessage(cc.resetError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-10 rounded-2xl bg-bg-card p-5 sm:p-6 shadow-sm max-w-2xl">
      <h2 className="text-lg font-extrabold mb-1.5 flex items-center gap-2">
        <Eraser className="w-5 h-5 text-g1 shrink-0" />
        {c.panelTitle}
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-4">{c.panelDesc}</p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-bold text-txt2 mb-1.5 block">{c.pinLabel}</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setMessage(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) void run();
            }}
            placeholder={lang === "en" ? "password" : "비밀번호"}
            aria-invalid={message === c.wrongPin || undefined}
            aria-describedby={message ? "reset-pin-message" : undefined}
            className="w-44 rounded-xl border border-brd bg-bg-main px-3 py-2.5 text-sm font-mono font-bold tracking-widest text-txt2 focus:border-g1 focus:outline-none"
          />
        </label>
        <button
          onClick={run}
          disabled={busy || pin.length === 0}
          className="text-sm font-extrabold rounded-xl px-5 py-2.5 bg-red text-white transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {busy ? c.running : c.runBtn}
        </button>
      </div>

      <label className="mt-3.5 flex items-center gap-2 text-sm text-txt2">
        <input
          type="checkbox"
          checked={alsoLocal}
          onChange={(e) => setAlsoLocal(e.target.checked)}
          className="accent-g1"
        />
        {c.alsoLocal}
      </label>

      {message && (
        <p
          id="reset-pin-message"
          role="alert"
          className="mt-3 text-sm font-bold text-[#B45309] flex items-start gap-1.5"
        >
          <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{message}</span>
        </p>
      )}

      {results && (
        <ul role="status" className="mt-3 space-y-1.5" style={{ animation: "fadeIn 0.3s ease-out" }}>
          {results.map((r) => (
            <li
              key={r.target}
              className={`text-sm font-bold ${r.ok ? "text-g1" : "text-red"}`}
            >
              {r.ok ? "✓" : "✕"} {resetTargetLabel(r.target, lang)} — {resetDetail(r, lang)}
            </li>
          ))}
          {localDone && (
            <li className="text-sm font-bold text-g1">
              ✓ {c.localTarget} — {c.localCleared}
            </li>
          )}
        </ul>
      )}

      <p className="mt-4 text-xs text-txt3 leading-relaxed">{c.perPcNote}</p>
    </section>
  );
}

// ━━━ "이 PC 정리" — 학생 허브에 있던 두 버튼(선생님용)을 그대로 이식 ━━━
//   ▸ 위 ResetPanel과 지우는 대상이 전혀 다르다 — 저건 서버(리더보드·측정값·보드 상태),
//     이건 **지금 이 화면을 보고 있는 PC 의 localStorage** 뿐이다. 그래서 일부러 다르게
//     그린다 — 점선 테두리·중립색 텍스트 버튼(ResetPanel의 채운 빨간 버튼과 대비), PIN 없음.
//   ▸ 확인 흐름·완료 메시지는 학생 허브(app/control/page.tsx)에 있던 것을 그대로 가져왔다.
function LocalCleanupSection() {
  const lang = useLang();
  const c = COPY[lang];
  // 「모든 방 초기화」는 지운 뒤 화면이 조용해서 눌렸는지 알 수 없었다 — 결과를 한 줄로 남긴다
  const [resetAllDone, setResetAllDone] = useState(false);
  // 15개 방 순회(로컬스토리지 스윕 + tfjs 동적 import + IndexedDB 모델 삭제)가 도는 동안
  // 버튼에 아무 표시가 없어 완료 전에 다시 눌러도 막을 장치가 없었다 — 위 ResetPanel의
  // disabled={busy}·"지우는 중…" 표시와 같은 수준으로 맞춘다.
  const [resetAllBusy, setResetAllBusy] = useState(false);
  // 「방 배정 다시 하기」도 같은 문제였다 — 이 화면은 방 상태를 구독하지 않아서(학생 허브와
  //   달리) clearRoom() 직후 화면이 그대로였다. 위 resetAllDone과 같은 방식으로 알린다.
  const [reassignDone, setReassignDone] = useState(false);

  return (
    <section className="mt-10 rounded-2xl border border-dashed border-brd p-5 sm:p-6 max-w-2xl">
      <h2 className="text-lg font-extrabold mb-1.5 flex items-center gap-2 text-txt2">
        <Laptop className="w-5 h-5 text-txt3 shrink-0" />
        {c.localTitle}
      </h2>
      <p className="text-sm text-txt3 leading-relaxed mb-4">{c.localDesc}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => {
            if (resetAllBusy) return;
            const cc = COPY[getLang()];
            if (confirm(cc.resetAllConfirm1) && confirm(cc.resetAllConfirm2)) {
              setResetAllDone(false);
              setResetAllBusy(true);
              // 실패해도 busy 를 반드시 풀어 준다 — 안 그러면 버튼이 "지우는 중…"
              //   상태로 굳어 새로고침 전까지 다시 누를 수 없다.
              void resetAllRoomsFully()
                .then(() => setResetAllDone(true))
                .finally(() => setResetAllBusy(false));
            }
          }}
          disabled={resetAllBusy}
          className="text-xs font-bold text-txt3 px-3 py-2 hover:text-red disabled:opacity-50 disabled:hover:text-txt3"
        >
          {resetAllBusy ? c.running : c.resetAllBtn}
        </button>
        <button
          onClick={() => {
            const cc = COPY[getLang()];
            if (confirm(cc.reassignConfirm1) && confirm(cc.reassignConfirm2)) {
              clearRoom();
              setReassignDone(true);
            }
          }}
          className="text-xs font-bold text-txt3 px-3 py-2 hover:text-red"
        >
          {c.reassignBtn}
        </button>
      </div>
      {resetAllDone && (
        <p role="status" className="mt-3 text-xs font-bold text-g1">
          ✓ {c.resetAllDone}
        </p>
      )}
      {reassignDone && (
        <p role="status" className="mt-3 text-xs font-bold text-g1">
          ✓ {c.reassignDone}
        </p>
      )}
    </section>
  );
}

export default function TeacherPage() {
  const lang = useLang();
  const c = COPY[lang];
  const [rows, setRows] = useState<RoomScoreRow[] | null>(null);
  const [lastAt, setLastAt] = useState<string | null>(null);
  // room_scores 테이블이 없는 DB(migration-003 미적용)인가 —
  //   구분하지 않으면 방들이 이미 평가를 마쳤는데도 화면이 계속 "마치면 올라와요"라고 한다.
  const [tableMissing, setTableMissing] = useState(false);
  // 읽기가 계속 실패하는가(401·403·503·네트워크) — 테이블이 없는 것과는 할 일이 다르고,
  //   무엇보다 「아직 올라온 기록이 없어요」라고 하면 **이미 올린 방들이 있는데도**
  //   교사가 학생들을 다시 평가시키러 돌아다니게 된다.
  const [readFailed, setReadFailed] = useState(false);
  const configured = eduConfigured();

  useEffect(() => {
    if (!configured) return;
    let alive = true;
    const tick = async () => {
      const r = await fetchRoomScores();
      // null(미설치·순단)은 표를 지우지 않는다 — 마지막으로 받은 표를 그대로 둔다.
      //   다만 "테이블이 없다"로 확정된 상태는 교사에게 알린다(할 일이 다르다).
      if (!alive) return;
      if (r) {
        setRows(r);
        setLastAt(new Date().toISOString());
        setTableMissing(false);
        setReadFailed(false);
      } else if (!roomScoresAvailable()) {
        setTableMissing(true);
        setReadFailed(false);
      } else {
        setTableMissing(false);
        setReadFailed(true);
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [configured]);

  const scored = (rows ?? []).filter((r) => r.val_acc != null);
  // 동점은 같은 등수로 — 홀드아웃이 8장이라 점수가 12.5%p 단위로만 움직여, 방 15개에서
  //   동점은 예외가 아니라 기본값이다. 인덱스를 등수로 쓰면 100.0% 가 셋이어도 한 방만
  //   1등이 되고 나머지는 2·3등이 된다(강조도 그 한 방에만 붙는다).
  const ranks: number[] = [];
  scored.forEach((r, i) => {
    ranks[i] = i > 0 && scored[i - 1].val_acc === r.val_acc ? ranks[i - 1] : i + 1;
  });
  const topAcc = scored[0]?.val_acc ?? null;
  // 교사가 수업 중 이 화면을 보는 진짜 이유는 등수가 아니라 「아직 못 올린 방이 어디인가」다.
  //   점수 없는 방은 표에서 걸러지므로, 분모와 빠진 방 번호를 표 아래 한 줄로 남긴다.
  const posted = new Set(scored.map((r) => r.room));
  const missingRooms = ROOMS.filter((n) => !posted.has(Number(n)));
  // 표가 이미 떠 있는데 갱신만 멈춘 자리 — 이 경우 아래 빈 상태 문구는 그려지지 않는다.
  const staleWhileShowing = scored.length > 0 && (tableMissing || readFailed);

  return (
    <div className="lab-page min-h-screen">
      <header className="border-b border-brd bg-white/85 backdrop-blur-md sticky top-0 z-20">
        {/* < sm: 이름·배지·토글이 375px 한 줄에 안 들어간다 → LabShell 과 같은 접힘 규칙 */}
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 h-16 max-sm:h-auto max-sm:py-2 flex flex-wrap sm:flex-nowrap items-center gap-4 max-sm:gap-x-2.5 max-sm:gap-y-1.5">
          <span className="flex items-center gap-2 font-extrabold text-g1">
            <Sprout className="w-5 h-5 shrink-0" />
            <span className="text-[15px] hidden sm:inline">{c.labName}</span>
          </span>
          <span className="text-sm font-bold text-white bg-g1 px-3.5 py-1.5 rounded-full whitespace-nowrap">
            {c.teacherBadge}
          </span>
          <div className="ml-auto flex items-center gap-3">
            <LangToggle />
            <Link
              href="/control"
              className="text-sm font-bold text-txt3 hover:text-g1 whitespace-nowrap"
            >
              {c.backToLab}
            </Link>
          </div>
        </div>
      </header>

      {/* 켜진 PC 는 어느 화면에서든 보여야 한다 — 교사가 /teacher 만 띄워 둔 교탁 PC 도 마찬가지다 */}
      <TestModeBanner />

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-2xl font-extrabold mb-1.5 flex items-center gap-2">
          <Trophy className="w-6 h-6 text-g1 shrink-0" />{c.heading}
        </h1>
        <p className="text-sm text-txt2 leading-relaxed mb-6">{c.heroDesc(POLL_MS / 1000)}</p>

        {!configured ? (
          <div className="bg-bg-card rounded-2xl p-6 shadow-sm">
            <p className="text-sm text-txt2 leading-relaxed">{c.notConfigured}</p>
          </div>
        ) : (
          <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
            {staleWhileShowing && (
              <p
                role="status"
                className="mb-4 text-sm font-bold text-[#B45309] bg-[#FFF8E7] rounded-xl px-4 py-3 leading-relaxed flex items-start gap-1.5"
              >
                <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{c.staleTable}</span>
              </p>
            )}
            {scored.length === 0 ? (
              <p className="text-sm text-txt3 py-6 text-center">
                {tableMissing ? c.tableMissing : readFailed ? c.readFailed : c.noScores}
              </p>
            ) : (
              <div className="overflow-x-auto thin-scroll">
                <table className="w-full text-sm max-w-2xl">
                  <thead>
                    <tr className="text-txt3 bg-[#F7F7F4]">
                      <th className="text-left font-semibold px-3 py-2.5">{c.thRank}</th>
                      <th className="text-left font-semibold px-3 py-2.5">{c.thRoom}</th>
                      <th className="text-left font-semibold px-3 py-2.5">{c.thAcc}</th>
                      <th className="text-left font-semibold px-3 py-2.5">{c.thSamples}</th>
                      <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">
                        {c.thUpdated}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {scored.map((r, i) => (
                      <tr
                        key={r.room}
                        className={`border-t border-brd ${r.val_acc === topAcc ? "bg-g5" : ""}`}
                      >
                        <td className="px-3 py-2.5 font-mono font-bold text-txt3">{ranks[i]}</td>
                        <td className="px-3 py-2.5 font-extrabold text-txt2 whitespace-nowrap">
                          {c.roomLabel(r.room)}
                        </td>
                        <td
                          className={`px-3 py-2.5 font-mono font-extrabold ${
                            r.val_acc === topAcc ? "text-g1" : "text-txt2"
                          }`}
                        >
                          {(r.val_acc! * 100).toFixed(1)}%
                        </td>
                        <td className="px-3 py-2.5 font-mono text-txt2">
                          {r.samples != null ? c.samplesLabel(r.samples) : "—"}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-txt3 whitespace-nowrap">
                          {fmtTime(r.updated_at, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {scored.length > 0 && (
              <p className="mt-4 text-xs text-txt3 leading-relaxed">
                {c.roomsPosted(scored.length, ROOMS.length)}
                {missingRooms.length > 0 && c.roomsMissing(missingRooms.join("·"))}
              </p>
            )}
            {lastAt && (
              <p className="mt-2 text-xs text-txt3 inline-flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                {c.lastUpdated(fmtTime(lastAt, lang))}
              </p>
            )}
          </div>
        )}

        <p className="mt-6 text-xs text-txt3 leading-relaxed max-w-2xl">
          {c.heatWarning}
        </p>

        {/* 미설정 빌드에는 지울 서버 데이터가 없다 — 패널을 띄우면 눌러 봐야 HTTP 503 만 남는다 */}
        {configured ? (
          <ResetPanel />
        ) : (
          <p className="mt-10 text-sm text-txt3 leading-relaxed max-w-2xl">
            {c.notConfiguredReset}
          </p>
        )}

        {/* 서버 설정과 무관하게 항상 뜬다 — 이 구역은 서버가 아니라 이 PC 만 지운다 */}
        <LocalCleanupSection />
      </main>
    </div>
  );
}
