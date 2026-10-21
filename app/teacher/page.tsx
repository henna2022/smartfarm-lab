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
//     대상이 이 PC의 localStorage 뿐이라 서버 초기화(위 ResetPanel)와 완전히 다른데,
//     학생 허브에 나란히 있으면 그 차이가 안 보였다. PIN 도 안 걸려 있다(어차피 서버를
//     안 건드리는 조작이라 실수로 눌려도 이 PC 진행 상태만 사라진다 — 확인창 2회가 방어선).
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import {
  eduConfigured,
  fetchAllDevices,
  fetchRecentReadingsAll,
  fetchRoomScores,
  fetchFarmScores,
  farmScoresAvailable,
  roomScoresAvailable,
  secondsSince,
  serverNow,
  type EduDevice,
  type EduReading,
  type RoomScoreRow,
  type FarmScoreRow,
} from "@/lib/eduSupabase";
import { resetAllRoomsFully } from "@/lib/resetLocal";
import { ROOMS, TEACHER_ROOM, clearRoom } from "@/lib/sim";
import { ChallengePanel, NewTab } from "./ChallengePanel";
import { mixedModes, modeOf, sortFarm } from "./farmRanking";
import { unlockTestMode, useTestMode, type UnlockFail } from "@/lib/testMode";
import { LangToggle, TestModeBanner } from "../control/shared";
import { fmtTime, getLang, useLang, type Lang } from "@/lib/lang";
import { Sprout, Trophy, RotateCcw, TriangleAlert, Eraser, Laptop, FlaskConical, Cpu } from "lucide-react";

const POLL_MS = 10_000;
function updatedTime(value: string, lang: Lang): string {
  const date = new Date(value);
  const today = new Date();
  const prefix = date.toDateString() === today.toDateString()
    ? "" : `${date.getMonth() + 1}/${date.getDate()} `;
  return prefix + fmtTime(value, lang);
}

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
    farm: "대결 순위",
    challenge: "공통 시험",
    readings: "측정값",
    devices: "보드 상태",
  };
  const en: Record<ResetTarget, string> = {
    leaderboard: "Leaderboard",
    farm: "Farm battle scores",
    challenge: "Common AI test",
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
    farm: "truncate room_farm_scores;",
    challenge: "truncate class_challenge cascade;",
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
      return lang === "en" ? "Nothing to clear. It was already empty" : "지울 점수가 없었어요. 이미 비어 있었어요";
    case "UNREACHABLE":
      return lang === "en" ? "Couldn't reach the server" : "서버에 닿지 못했어요";
    case "VERIFY_FAILED":
      return lang === "en"
        ? "Couldn't confirm after clearing. Refresh and check for yourself"
        : "비운 뒤 확인에 실패했어요. 화면을 새로 고쳐 직접 확인해 주세요";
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
        ? `${head}: run "${sql}" in the Supabase SQL Editor now, and set EDU_SUPABASE_SERVICE_KEY before the next class`
        : `${head}: 지금은 Supabase SQL Editor 에서 ${sql} 를 실행하면 되고, 다음 수업 전에 서비스 키(EDU_SUPABASE_SERVICE_KEY)를 넣어 주세요`;
    }
    default:
      // 서비스 키 조언은 서버가 「권한 문제」라고 표시했을 때만 — 5xx 는 상류 장애라
      //   키를 넣어도 그대로다(교사를 헛돌게 한다).
      return r.needsServiceKey
        ? lang === "en"
          ? `Failed (HTTP ${r.status}): ${needs}`
          : `실패 (HTTP ${r.status}): ${needs}`
        : lang === "en"
          ? `Failed (HTTP ${r.status}). The database didn't accept it. Try again in a moment.`
          : `실패 (HTTP ${r.status}): 데이터베이스가 받아 주지 않았어요. 잠시 뒤 다시 해 보세요.`;
  }
}

const COPY = {
  ko: {
    wrongPin: "비밀번호가 맞지 않아요.",
    tooManyTries: "시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.",
    testLockedHour: "이 네트워크는 틀린 시도가 많아 최대 한 시간 막혔습니다. 휴대폰 데이터 등 다른 망으로 켜 주세요.",
    resetFailed: (status: number) => `초기화 요청이 실패했어요. (HTTP ${status})`,
    confirmReset: "리더보드·대결 순위·공통 시험·측정값·보드 상태를 모두 지웁니다. 되돌릴 수 없어요. 진행할까요?",
    // 체크박스가 켜져 있으면 확인창도 그 사실을 말해야 한다 — 확인창이 서버 세 가지만
    //   열거하는 동안 네 번째(이 PC의 학습 모델)가 조용히 함께 지워지고 있었다.
    confirmResetWithLocal:
      "리더보드·대결 순위·공통 시험·측정값·보드 상태를 모두 지웁니다. 여기에 더해 이 PC에 저장된 15개 방과 교사용 방의 진행 상태와 학습한 AI 모델을 지우고 테스트 모드도 끕니다. 되돌릴 수 없어요. 진행할까요?",
    localTarget: "이 PC 진행 상태·학습 모델·테스트 모드",
    localCleared: "지웠어요",
    noServiceKey:
      "서비스 키가 설정돼 있지 않아 일부 항목은 지우지 못했을 수 있어요. 아래 결과를 확인하세요.",
    resetError: "초기화 중 문제가 생겼어요. 인터넷을 확인하고 다시 시도해 주세요.",
    panelTitle: "실습 데이터 초기화",
    panelDesc: (
      <>리더보드·대결 순위·공통 시험·측정값·보드 제어 상태를 지웁니다. 되돌릴 수 없어요. 비밀번호를 넣어야
      실행됩니다.</>
    ),
    pinLabel: "비밀번호",
    running: "지우는 중…",
    runBtn: "초기화 실행",
    alsoLocal: "이 PC의 진행 상태와 학습 모델도 함께 지우기",
    perPcNote: (
      <>학생 PC 각각에 쌓인 진행 상태는 서버가 지울 수 없어요. 그건 각 PC에서 이 화면(/teacher)
      아래 &lsquo;이 PC 정리 (선생님용)&rsquo;의 &lsquo;모든 방 초기화 (선생님용)&rsquo;를 눌러 주세요.</>
    ),
    localTitle: "이 PC 정리 (선생님용)",
    localDesc: (
      <>여기 두 버튼은 지금 이 화면을 보고 있는 PC의 저장 공간만 지웁니다. 리더보드와 실습
      데이터 초기화 패널은 서버 기록이고, 이 구역은 이 PC 안에만 남은 기록이에요. 학생 PC를 정리하려면
      그 PC에서 이 화면을 열어 눌러 주세요.</>
    ),
    resetAllBtn: "모든 방 초기화 (선생님용)",
    resetAllDone: "이 PC의 15개 방 기록과 학습 모델, 테스트 모드를 지웠어요.",
    resetAllConfirm1: "모든 방(1~15번과 교사용 방)의 데이터를 초기화할까요?",
    resetAllConfirm2:
      "이 PC에 저장된 15개 방과 교사용 방의 진행 기록, STEP 2 학습 모델이 지워지고 테스트 모드도 꺼집니다 (다른 PC와 서버 기록은 그대로예요). 되돌릴 수 없어요. 정말 진행할까요?",
    reassignBtn: "방 배정 다시 하기 (선생님용)",
    reassignConfirm1: "이 PC의 방 배정을 다시 할까요? 방 선택 화면으로 돌아갑니다.",
    reassignConfirm2: "방 잠금만 풀립니다. 방 데이터는 남아 있어요. 정말 진행할까요?",
    reassignDone: "이 PC의 방 배정을 풀었어요. ‘실습실로’를 누르면 방 선택 화면이 보여요.",
    labName: "스마트팜 실습실",
    teacherBadge: "선생님 화면",
    backToLab: "실습실로 ›",
    heading: "방별 리더보드",
    heroDesc: (pollSec: number) => (
      <>각 방이 STEP 2 ⑤ 홀드아웃 평가에서 낸 최고 홀드아웃 정확도예요. {pollSec}초마다
      새로 고쳐요. 이 화면은 학생 실습실과 분리돼 있어서 그대로 띄워 두셔도 됩니다.</>
    ),
    notConfigured: "교육용 데이터베이스가 설정되지 않은 빌드예요. 리더보드는 실물 모드에서만 동작합니다.",
    noScores: "아직 올라온 기록이 없어요. 방에서 홀드아웃 평가를 마치면 최고 기록이 여기에 올라와요.",
    cancelled: "취소했어요. 아무것도 지우지 않았습니다.",
    readFailed:
      "리더보드를 읽지 못하고 있어요. 인터넷이나 교육용 데이터베이스 상태를 확인해 주세요. 방들이 이미 기록을 올렸어도 여기에는 안 보입니다(학생 실습은 그대로 진행돼요).",
    tableMissing:
      "리더보드 표(room_scores)가 데이터베이스에 아직 없어요. migration-003-explore.sql 을 실행하면 그때부터 기록이 올라옵니다. 학생 실습은 그대로 진행돼요(리더보드만 비어 있습니다).",
    // 표가 이미 떠 있는 채로 갱신만 멈춘 자리 — 예전에는 아무 말도 없어서, 교사에게
    //   남는 단서가 「마지막 갱신」이 안 움직인다는 것뿐이었다.
    staleTable:
      "리더보드 갱신이 멈췄어요. 아래 표는 마지막으로 받아 둔 값이라 지금 상태와 다를 수 있어요. 인터넷과 교육용 데이터베이스를 확인해 주세요. 학생 실습은 그대로 진행돼요.",
    roomsPosted: (n: number, total: number) => `${total}개 방 중 ${n}개 방이 기록을 올렸어요`,
    roomsMissing: (rooms: string) => ` · 아직 없는 방 ${rooms}번`,
    notConfiguredReset:
      "교육용 데이터베이스가 없는 빌드라 서버 초기화는 할 수 없어요. 이 PC에 쌓인 진행 상태는 아래 ‘이 PC 정리 (선생님용)’의 ‘모든 방 초기화 (선생님용)’로 지웁니다.",
    thRoom: "방",
    thAcc: "홀드아웃 정확도", // ⑤ 값이다. 「홀드아웃」은 ⑤의 이름(학생 화면 ④는 「검증 정확도」)
    thSamples: "표본 수",
    thUpdated: "갱신 시각",
    roomLabel: (room: number) => `${room}번 방`,
    samplesLabel: (n: number) => `${n}장`,
    lastUpdated: (t: string) => `마지막 갱신 ${t}`,
    heatWarning:
      "경쟁이 과열되면 이렇게 안내해 주세요. 리더보드 숫자는 등수가 아니라 실험 기록이에요. 홀드아웃 문제가 방마다 달라서 점수만으로 비교할 수 없어요.",
    pageTitle: "수업 현황",
    pageDesc: "보드 상태와 STEP 2 기록을 10초마다 새로 고칩니다. 학생 실습실과 분리된 화면이라 그대로 띄워 두셔도 됩니다.",
    boardTitle: "보드 현황",
    boardDesc: "각 방 보드가 클라우드 데이터베이스에 측정값을 마지막으로 보낸 시각입니다. 칸을 누르면 최근 값과 장치 상태가 보입니다.",
    teacherRoom: "교사용 방 열기",
    teacherRoomNote: "보드 없이 STEP 2 같은 화면 시연에 씁니다. 리더보드 · 자리 코드 · 공통 시험 · 대결 순위에 오르지 않습니다.",
    // 방 번호는 PC(크롬 프로필)에 하나만 저장되고 열린 창이 모두 함께 쓴다(lib/sim.ts storage 동기화)
    teacherRoomSwitch: "방은 PC 하나에 하나입니다. 이 버튼이나 다른 방을 열면 이 PC에 열린 창이 모두 그 방으로 바뀝니다. 다른 방에서 익음 학습을 준비했다면 이 버튼으로 0번에 돌아온 뒤 수업을 시작합니다.",
    boardOk: (s: number) => `응답 ${s}초 전`,
    boardQuiet: (s: number) => `조용함 ${s}초`,
    boardNone: "응답 없음",
    // 방 번호 목록은 「·」 뒤(\u200b)에서만 줄이 바뀐다 — 통째로 한 낱말이면 375px에서 「1」/「5번)」처럼 숫자 중간에서 끊겼다
    boardSummary: (ok: number, quiet: string[], none: string[]) =>
      `보드 응답 ${ok}대 · 조용함 ${quiet.length}대${quiet.length ? `(${quiet.join("·\u200b")}번)` : ""} · 응답 없음 ${none.length}대${none.length ? `(${none.join("·\u200b")}번)` : ""}`,
    boardReadFailed: "보드 현황을 읽지 못하고 있습니다. 인터넷과 교육용 데이터베이스 상태를 확인해 주세요. 아래 칸은 마지막으로 받은 값입니다.",
    roomShort: (room: string) => `${room}번`,
    scoreShort: (pct: string) => `AI ${pct}`,
    noScore: "AI -",
    lastValues: (t: string, h: string, soil: string) => `${t}° · ${h}% · 흙 ${soil}%`,
    soilZero: "흙 0%: 센서가 흙에 꽂혀 있는지 확인",
    deviceLine: (led: boolean, fan: boolean, pump: boolean) => [
      `LED ${led ? "켜짐" : "꺼짐"}`,
      `팬 ${fan ? "켜짐" : "꺼짐"}`,
      `펌프 ${pump ? "급수 중" : "꺼짐"}`,
    ],
    lcdLine: (name: string) => `LCD 이름 ${name}`,
    noReading: "최근 3분 안에 받은 측정값이 없습니다. 보드 전원과 WiFi를 확인해 주세요.",
    testTitle: "테스트 모드 (단계 잠금 풀기)",
    testDesc: "이 PC의 세부 단계 잠금과 캡스톤 4/4 잠금을 풉니다. 리허설·화면 점검용이며 12시간 뒤 자동으로 꺼집니다. 끄기는 화면 위 노란 띠에서 합니다.",
    testPinLabel: "테스트 모드 비밀번호",
    testOnBtn: "테스트 모드 켜기",
    testOnNow: "이 PC는 테스트 모드가 켜져 있습니다.",
    testPage: "테스트 모드 페이지 따로 열기",
    testHttpFail: (status: number) => `확인에 실패했습니다. (HTTP ${status})`,
    testNoSecret: "서버에 EDU_TEST_SECRET(테스트 모드 서명 비밀)이 등록되지 않아 켤 수 없습니다.",
    testNetFail: "확인 중 문제가 생겼습니다. 인터넷을 확인해 주세요.",
  },
  en: {
    wrongPin: "That password isn't right.",
    tooManyTries: "Too many attempts. Please try again in a minute.",
    testLockedHour: "This network is blocked for up to an hour after too many wrong attempts. Turn it on from another network, such as mobile data.",
    resetFailed: (status: number) => `The reset request failed. (HTTP ${status})`,
    confirmReset: "This clears the leaderboard, farm battle scores, the common AI test, readings, and board state. It can't be undone. Continue?",
    confirmResetWithLocal:
      "This clears the leaderboard, farm battle scores, the common AI test, readings, and board state. It also clears the progress and trained AI models of all 15 rooms and the teacher room stored on this PC, and turns test mode off. It can't be undone. Continue?",
    localTarget: "This PC's progress, model, and test mode",
    localCleared: "Cleared",
    noServiceKey:
      "No service key is set, so some items may not have been cleared. Check the results below.",
    resetError: "Something went wrong during reset. Check your connection and try again.",
    panelTitle: "Reset practice data",
    panelDesc: (
      <>This clears the leaderboard, farm battle scores, the common AI test, readings, and board control state. It can&apos;t be undone.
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
      leaderboard and the reset panel are server records; this section is what&apos;s left
      on this PC. To clean up a student PC, open this screen on that PC and press these.</>
    ),
    resetAllBtn: "Reset all rooms (for teachers)",
    resetAllDone: "Cleared this PC's 15 rooms, the trained model, and test mode.",
    resetAllConfirm1: "Reset data for all rooms (1-15 and the teacher room)?",
    resetAllConfirm2:
      "This wipes the progress and STEP 2 trained models of all 15 rooms and the teacher room stored on this PC, and turns test mode off (other PCs and the server are untouched). It can't be undone. Continue?",
    reassignBtn: "Reassign room (for teachers)",
    reassignConfirm1: "Reassign this PC's room? You'll return to the room selection screen.",
    reassignConfirm2: "Only the room lock is released. Room data stays. Continue?",
    reassignDone: "This PC's room assignment is unlocked. Press ‘To the lab’ to see the room selection screen.",
    labName: "Smart Farm Lab",
    teacherBadge: "Teacher view",
    backToLab: "To the lab ›",
    heading: "Room leaderboard",
    heroDesc: (pollSec: number) => (
      <>The best holdout accuracy each room reached in the STEP 2 holdout evaluation (step 5).
      Refreshes every {pollSec} seconds. This screen is separate from the student lab, so
      feel free to leave it up.</>
    ),
    notConfigured: "This build has no education database configured. The leaderboard only works in live mode.",
    noScores: "No results yet. Once a room finishes its holdout evaluation, its best score will show up here.",
    cancelled: "Cancelled: nothing was cleared.",
    readFailed:
      "Can't read the leaderboard right now. Check your internet or the practice database. Rooms may already have posted scores that just aren't showing here (student activities are unaffected).",
    tableMissing:
      "The leaderboard table (room_scores) isn't in the database yet. Run migration-003-explore.sql and scores will start appearing. Student activities are unaffected; only the leaderboard stays empty.",
    staleTable:
      "The leaderboard stopped refreshing. The table below is the last snapshot we received, so it may be out of date. Check your connection and the practice database. Student activities are unaffected.",
    roomsPosted: (n: number, total: number) => `${n} of ${total} rooms have posted a score`,
    roomsMissing: (rooms: string) => ` · still missing: ${rooms}`,
    notConfiguredReset:
      "This build has no education database, so there is nothing to reset on the server. To clear this PC, use ‘Reset all rooms (for teachers)’ under ‘Clean up this PC (for teachers)’ below.",
    thRoom: "Room",
    thAcc: "Holdout accuracy",
    thSamples: "Samples",
    thUpdated: "Updated",
    roomLabel: (room: number) => `Room ${room}`,
    samplesLabel: (n: number) => `${n}`,
    lastUpdated: (t: string) => `Last updated ${t}`,
    heatWarning:
      "If competition heats up, remind students: leaderboard numbers are experiment records, not rankings. Each room's holdout set is different, so scores alone aren't a fair comparison.",
    pageTitle: "Class status",
    pageDesc: "Board status and STEP 2 records refresh every 10 seconds. This screen is separate from the student lab, so you can leave it on display.",
    boardTitle: "Boards",
    boardDesc: "When each room's board last sent a reading to the cloud database. Press a cell to see the latest values and device state.",
    teacherRoom: "Open the teacher room",
    teacherRoomNote: "For on-screen demos such as STEP 2, with no board attached. Not counted on the leaderboard, seat codes, common exam or battle rankings.",
    teacherRoomSwitch: "A PC has one room at a time. Opening this button or another room switches every open window on this PC to that room. If you prepared the ripeness demo in another room, come back to room 0 with this button before class starts.",
    boardOk: (s: number) => `Seen ${s}s ago`,
    boardQuiet: (s: number) => `Quiet ${s}s`,
    boardNone: "No response",
    boardSummary: (ok: number, quiet: string[], none: string[]) =>
      `Responding ${ok} · Quiet ${quiet.length}${quiet.length ? ` (rooms ${quiet.join(", ")})` : ""} · No response ${none.length}${none.length ? ` (rooms ${none.join(", ")})` : ""}`,
    boardReadFailed: "Can't read board status. Check the internet and the class database. The cells below show the last values received.",
    roomShort: (room: string) => `Room ${room}`,
    scoreShort: (pct: string) => `AI ${pct}`,
    noScore: "AI -",
    lastValues: (t: string, h: string, soil: string) => `${t}° · ${h}% · soil ${soil}%`,
    soilZero: "Soil 0%: check that the sensor is in the soil",
    deviceLine: (led: boolean, fan: boolean, pump: boolean) => [
      `LED ${led ? "on" : "off"}`,
      `fan ${fan ? "on" : "off"}`,
      `pump ${pump ? "watering" : "off"}`,
    ],
    lcdLine: (name: string) => `LCD name ${name}`,
    noReading: "No readings in the last 3 minutes. Check the board's power and WiFi.",
    testTitle: "Test mode (unlock steps)",
    testDesc: "Unlocks sub-step locks and the capstone 4/4 lock on this PC. For rehearsals and screen checks; it turns off by itself after 12 hours. Turn it off from the yellow bar at the top.",
    testPinLabel: "Test mode password",
    testOnBtn: "Turn test mode on",
    testOnNow: "Test mode is on for this PC.",
    testPage: "Open the test mode page",
    testHttpFail: (status: number) => `Verification failed. (HTTP ${status})`,
    testNoSecret: "The server has no EDU_TEST_SECRET (test-mode signing secret), so test mode can't be turned on.",
    testNetFail: "Something went wrong while verifying. Please check your internet.",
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
  // 기본은 꺼짐. 켜져 있으면 이 PC의 학습 모델(IndexedDB)까지 지우는데, /teacher 는 인증이
  //   없고 학생 허브 하단 링크로 한 번에 열린다: 학생 PC에서 눌리면 그 학생의 STEP 2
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
        await resetAllRoomsFully(); // 이 PC의 진행 상태 + 학습 모델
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
    <section className="rounded-2xl bg-bg-card p-5 sm:p-6 shadow-sm">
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
              {r.ok ? "✓" : "✕"} {resetTargetLabel(r.target, lang)}. {resetDetail(r, lang)}
            </li>
          ))}
          {localDone && (
            <li className="text-sm font-bold text-g1">
              ✓ {c.localTarget}{c.localCleared}
            </li>
          )}
        </ul>
      )}

      <p className="mt-4 text-xs text-txt3 leading-relaxed">{c.perPcNote}</p>
    </section>
  );
}

// ━━━ 테스트 모드 켜기 — 학생 화면(위저드 칩 줄·허브)에서 이리로 옮겼다 (2026-10-16 화면 점검) ━━━
//   ▸ 빈 허브에서 학생이 처음 보는 버튼이 이 스위치였고, 비밀번호를 window.prompt(평문)로
//     받아 학생 PC 옆자리에 그대로 보였다. 여기서는 가린 입력칸으로 받는다.
//   ▸ PC 단위 설정이라 「이 PC 정리」 안에 둔다. 켜진 표시·끄기는 모든 화면 위 TestModeBanner.
function TestModePanel() {
  const lang = useLang();
  const c = COPY[lang];
  const on = useTestMode();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const failMsg = (f: UnlockFail): string =>
    f.code === "WRONG_PIN"
      ? c.wrongPin
      : f.code === "RATE_LIMITED"
      ? c.tooManyTries
      : f.code === "LOCKED_HOUR"
      ? c.testLockedHour
      : f.code === "NO_SECRET"
      ? c.testNoSecret
      : f.code === "HTTP"
      ? c.testHttpFail(f.status)
      : c.testNetFail;

  return (
    <div className="mt-5 pt-4 border-t border-dashed border-brd">
      <h3 className="text-sm font-extrabold text-txt2 flex items-center gap-1.5">
        <FlaskConical className="w-4 h-4 text-txt3 shrink-0" />
        {c.testTitle}
      </h3>
      <p className="mt-1 text-sm text-txt3 leading-relaxed">{c.testDesc}</p>
      <a href="/teacher/test" target="_blank" rel="noopener" className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-g1 underline underline-offset-4">
        {c.testPage}
        <NewTab lang={lang} />
      </a>
      {on ? (
        <p role="status" className="mt-3 text-sm font-bold text-g1">
          ✓ {c.testOnNow}
        </p>
      ) : (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!pin.trim() || busy) return;
            setBusy(true);
            setMsg(null);
            const fail = await unlockTestMode(pin.trim());
            setBusy(false);
            if (fail) setMsg(failMsg(fail));
            else setPin("");
          }}
        >
          <label className="flex flex-col gap-1 text-xs font-bold text-txt2">
            {c.testPinLabel}
            <input
              type="password"
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="w-44 border border-brd rounded-xl px-3 py-2 text-sm bg-white"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !pin.trim()}
            className="text-sm font-bold text-g1 bg-white border-2 border-g1 rounded-xl px-4 py-2 disabled:opacity-40"
          >
            {c.testOnBtn}
          </button>
        </form>
      )}
      {msg && (
        <p role="alert" className="mt-2 text-sm font-bold text-red">
          {msg}
        </p>
      )}
    </div>
  );
}

// ━━━ 보드 현황판 — 15개 방 보드가 살아 있는지 교탁에서 한눈에 (2026-10-16 화면 점검 D13) ━━━
//   ▸ 실물 수업의 가장 큰 장애는 보드다. 예전에는 학생 PC를 돌아야만 어느 방 보드가
//     조용한지 알 수 있었다. 이미 열려 있는 anon 읽기 GET 두 개만 쓴다(쓰기 경로 없음).
//   ▸ 칸에는 세 가지만 크게(방·보드 상태·STEP 2 점수) — 프로젝터에서 읽히게. 나머지는 펼침.
//   ▸ 기준은 학생 STEP 3 화면과 같다: 50초 안이면 응답(STALE_SEC), 120초 안이면 조용함
//     (hasFreshReading 창). 색만으로 말하지 않게 ● ! – 기호와 글자를 함께 둔다.
const OK_SEC = 50;
const QUIET_SEC = 120;

function BoardGrid({ scores }: { scores: RoomScoreRow[] | null }) {
  const lang = useLang();
  const c = COPY[lang];
  const [devices, setDevices] = useState<EduDevice[]>([]);
  const [readings, setReadings] = useState<EduReading[]>([]);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const [d, r] = await Promise.all([fetchAllDevices(), fetchRecentReadingsAll()]);
        if (!alive) return;
        setDevices(d);
        setReadings(r);
        setFailed(false);
      } catch {
        if (alive) setFailed(true); // 마지막으로 받은 칸은 지우지 않는다
      }
      if (alive) setNow(serverNow());
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const cells = ROOMS.map((room) => {
    const id = `esp32-${room.padStart(2, "0")}`;
    const last = readings.find((r) => r.device_id === id); // 최신순으로 받았다
    const age = last && now ? secondsSince(last.created_at, now) : null;
    const tone = age == null || age > QUIET_SEC ? "none" : age > OK_SEC ? "quiet" : "ok";
    const score = scores?.find((s) => s.room === Number(room))?.val_acc ?? null;
    return { room, last, age, tone, device: devices.find((d) => d.id === id) ?? null, score };
  });
  const quiet = cells.filter((x) => x.tone === "quiet").map((x) => x.room);
  const none = cells.filter((x) => x.tone === "none").map((x) => x.room);

  return (
    <section className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
      <h2 className="text-xl font-extrabold flex items-center gap-2">
        <Cpu className="w-5 h-5 text-g1 shrink-0" />
        {c.boardTitle}
      </h2>
      <p className="mt-1 text-sm text-txt2 leading-relaxed">{c.boardDesc}</p>
      <Link href="/teacher/care" className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-g1 underline underline-offset-4">{lang === "en" ? "Farm care: soil moisture and watering for all 15 boards" : "스마트팜 관리: 15대 흙 수분과 물 줄 방 보기"}</Link>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <a
          href={`/control?room=${TEACHER_ROOM}`}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-g1 px-4 py-2 text-sm font-extrabold text-g1 hover:bg-g5"
        >
          {c.teacherRoom}
          <NewTab lang={lang} />
        </a>
        <span className="text-xs text-txt3 leading-relaxed">{c.teacherRoomNote}</span>
      </div>
      <p className="mt-2 text-xs text-txt3 leading-relaxed">{c.teacherRoomSwitch}</p>
      {failed && (
        <p role="status" className="mt-3 text-sm font-bold text-[#B45309] bg-[#FFF8E7] rounded-xl px-4 py-3 leading-relaxed flex items-start gap-1.5">
          <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{c.boardReadFailed}</span>
        </p>
      )}
      <p className="mt-3 text-base font-bold text-txt2">{c.boardSummary(cells.length - quiet.length - none.length, quiet, none)}</p>
      <div className="mt-4 grid grid-cols-2 min-[480px]:grid-cols-3 md:grid-cols-5 gap-3 items-start">
        {cells.map((x) => (
          <details key={x.room} className="rounded-2xl border border-brd bg-white">
            <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer p-3 rounded-2xl hover:bg-bg-main">
              <span className="block text-2xl font-extrabold text-g1 leading-none">{c.roomShort(x.room)}</span>
              <span
                className={`mt-2 block text-sm lg:text-lg font-bold whitespace-nowrap ${
                  x.tone === "ok" ? "text-g1" : x.tone === "quiet" ? "text-[#B45309]" : "text-txt3"
                }`}
              >
                {x.tone === "ok" ? "● " + c.boardOk(x.age!) : x.tone === "quiet" ? "! " + c.boardQuiet(x.age!) : "- " + c.boardNone}
              </span>
              {/* 반올림 — 아래 리더보드 표의 소수 한 자리와 겹치지 않게, 투영용으로 짧게 */}
              <span className="mt-1 block text-base font-bold text-txt2">
                {x.score != null ? c.scoreShort(`${Math.round(x.score * 100)}%`) : c.noScore}
              </span>
            </summary>
            <div className="px-3 pb-3 pt-2 border-t border-brd text-xs text-txt2 leading-relaxed space-y-1">
              {x.last ? (
                <>
                  <p>{c.lastValues(String(x.last.temp ?? "-"), String(x.last.hum ?? "-"), String(x.last.soil ?? "-"))}</p>
                  {x.last.soil === 0 && (
                    <p className="font-bold text-[#B45309] flex items-start gap-1">
                      <TriangleAlert aria-hidden="true" className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{c.soilZero}</span>
                    </p>
                  )}
                </>
              ) : (
                <p>{c.noReading}</p>
              )}
              {x.device && (
                <p className="flex flex-wrap gap-x-2">
                  {c.deviceLine(x.device.led_on, x.device.fan_on, x.device.pump_on).map((t) => (
                    <span key={t} className="whitespace-nowrap">{t}</span>
                  ))}
                </p>
              )}
              {x.device?.lcd_name && <p>{c.lcdLine(x.device.lcd_name)}</p>}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

// ━━━ 캡스톤 「자동 스마트팜 대결」 순위 (room_farm_scores) ━━━
//   위 리더보드(STEP 2)와 달리 순위를 매긴다 — 모든 방이 같은 날씨·같은 시드로 돌려
//   조건이 같다(app/control/app/farmSim.ts). 생육 대결 순으로 줄 세우고, 병해 대결 순위는
//   칸 안에 함께 적는다. 동점은 같은 순위(1, 1, 3).
const FARM_COPY = {
  ko: {
    title: "자동 스마트팜 대결",
    desc: "캡스톤 대결 두 판에서 방마다 마지막으로 돌린 점수예요. 모든 방이 같은 날씨에서 돌리고, 모델 모드(잎·익음)가 같은 방끼리 순위를 매겨요. 생육 대결 순입니다.",
    group: (m: string) => (m === "ripe" ? "익음 모드" : "잎 모드"),
    board: "전자칠판 보기",
    codes: "자리 코드표",
    thRank: "순위",
    thGrowth: "생육 대결 (가상 순수익)",
    thDisease: "병해 대결 (100점)",
    empty: "아직 올라온 점수가 없어요. 방에서 대결을 돌리면 여기에 올라와요.",
    missing:
      "대결 순위표(room_farm_scores)가 데이터베이스에 아직 없어요. migration-008-farm-scores.sql 을 실행하면 그때부터 점수가 올라옵니다. 학생 화면의 대결은 그대로 돌아가요.",
    failed: "대결 순위를 읽지 못하고 있어요. 인터넷이나 교육용 데이터베이스 상태를 확인해 주세요. 아래 표는 마지막으로 받은 값이에요.",
    rank: (n: number) => `${n}위`,
    won: (v: number) => `${v.toLocaleString("ko-KR")}원`,
    pts: (v: number) => `${v}점`,
  },
  en: {
    title: "Automated farm battle",
    desc: "Each room's latest score from the two capstone battles. Every room runs the same weather, and rooms are ranked against others with the same model mode (leaf or ripeness). Sorted by the growth battle.",
    group: (m: string) => (m === "ripe" ? "Ripeness mode" : "Leaf mode"),
    board: "Open board view",
    codes: "Seat codes",
    thRank: "Rank",
    thGrowth: "Growth battle (virtual net profit)",
    thDisease: "Disease battle (of 100)",
    empty: "No scores yet. They appear here once rooms run a battle.",
    missing:
      "The battle table (room_farm_scores) isn't in the database yet. Run migration-008-farm-scores.sql and scores will start appearing. Student battles still run.",
    failed: "Can't read the battle scores right now. Check your internet or the practice database. The table below is the last snapshot.",
    rank: (n: number) => `#${n}`,
    won: (v: number) => `₩${v.toLocaleString("en-US")}`,
    pts: (v: number) => `${v} pts`,
  },
} as const;

/** 내림차순 동점 같은 순위 — 점수 없는 방은 순위 없음 */
function FarmBattleBoard() {
  const lang = useLang();
  const c = FARM_COPY[lang];
  const t = COPY[lang];
  const [rows, setRows] = useState<FarmScoreRow[] | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const r = await fetchFarmScores();
      if (!alive) return;
      if (r) {
        setRows(r);
        setState("ok");
      } else setState(farmScoresAvailable() ? "failed" : "missing");
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const list = (rows ?? []).filter((r) => r.growth_score != null || r.disease_score != null);
  const { sorted, g, d } = sortFarm(list);
  const mixed = mixedModes(list);

  return (
    <section className="mt-6 bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
      <h2 className="text-xl font-extrabold flex items-center gap-2">
        <Sprout className="w-5 h-5 text-g1 shrink-0" />
        {c.title}
      </h2>
      <p className="mt-1 text-sm text-txt2 leading-relaxed">{c.desc}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href="/teacher/board?view=farm"
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-g1 px-4 py-2 text-sm font-extrabold text-g1 hover:bg-g5"
        >
          {c.board}
          <NewTab lang={lang} />
        </a>
        <a
          href="/teacher/codes"
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-g1 px-4 py-2 text-sm font-extrabold text-g1 hover:bg-g5"
        >
          {c.codes}
          <NewTab lang={lang} />
        </a>
      </div>
      {state === "failed" && sorted.length > 0 && (
        <p role="status" className="mt-4 text-sm font-bold text-[#B45309] bg-[#FFF8E7] rounded-xl px-4 py-3 leading-relaxed flex items-start gap-1.5">
          <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{c.failed}</span>
        </p>
      )}
      {sorted.length === 0 ? (
        // 표가 없거나 읽기가 실패하면 회색 한 줄이 아니라 경고 띠로 — 할 일이 있다
        <p
          role={state === "missing" || state === "failed" ? "status" : undefined}
          className={
            state === "missing" || state === "failed"
              ? "mt-4 rounded-xl bg-[#FFF8E7] px-4 py-3 text-sm font-bold leading-relaxed text-[#B45309]"
              : "text-sm text-txt3 py-6 text-center"
          }
        >
          {state === "loading" ? (lang === "en" ? "Loading…" : "불러오는 중…") : state === "missing" ? c.missing : state === "failed" ? c.failed : c.empty}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto thin-scroll">
          <table className="w-full text-base lg:text-lg">
            <thead>
              <tr className="text-txt3 bg-[#F7F7F4] text-sm">
                <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">{c.thRank}</th>
                <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">{t.thRoom}</th>
                <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">{c.thGrowth}</th>
                <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">{c.thDisease}</th>
                <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">{t.thUpdated}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r, i) => (
                <Fragment key={r.room}>
                {/* 모드가 섞이면 모드마다 1위가 있다 — 전자칠판처럼 모드가 바뀌는 자리에 머리 행 */}
                {mixed && (i === 0 || modeOf(sorted[i - 1]) !== modeOf(r)) && (
                  <tr className="border-t-2 border-g2 bg-bg-main">
                    <th colSpan={5} scope="colgroup" className="text-left px-3 py-2 text-base font-extrabold text-g1">
                      {c.group(modeOf(r))}
                    </th>
                  </tr>
                )}
                <tr className={`border-t border-brd ${g.get(r.room) === 1 ? "bg-g5" : ""}`}>
                  <td className="px-3 py-2.5 font-extrabold text-g1 whitespace-nowrap">
                    {g.has(r.room) ? c.rank(g.get(r.room)!) : "-"}
                  </td>
                  <td className="px-3 py-2.5 font-extrabold text-txt2 whitespace-nowrap">
                    {t.roomLabel(r.room)}
                  </td>
                  <td className={`px-3 py-2.5 font-mono font-extrabold text-xl lg:text-2xl whitespace-nowrap ${r.growth_score != null && r.growth_score < 0 ? "text-red" : "text-g1"}`}>
                    {r.growth_score != null ? c.won(r.growth_score) : "-"}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-txt2 whitespace-nowrap">
                    {r.disease_score != null ? `${c.pts(r.disease_score)} (${c.rank(d.get(r.room)!)})` : "-"}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-txt3 whitespace-nowrap text-sm">{updatedTime(r.updated_at, lang)}</td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ━━━ "이 PC 정리" — 학생 허브에 있던 두 버튼(선생님용)을 그대로 이식 ━━━
//   ▸ 위 ResetPanel과 지우는 대상이 전혀 다르다 — 저건 서버(리더보드·측정값·보드 상태),
//     이건 **지금 이 화면을 보고 있는 PC의 localStorage** 뿐이다. 그래서 일부러 다르게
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
    <section className="rounded-2xl border border-dashed border-brd p-5 sm:p-6">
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
      <TestModePanel />
    </section>
  );
}

export default function TeacherPage() {
  const lang = useLang();
  const c = COPY[lang];
  const [rows, setRows] = useState<RoomScoreRow[] | null>(null);
  const [loaded, setLoaded] = useState(false);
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
      setLoaded(true);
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

  // 방 번호 순 — 화면 문구대로 「등수가 아니라 실험 기록」으로 읽히게 순위 열과 1등 강조를
  //   뺐다 (2026-10-16 본인 결정). 홀드아웃이 방마다 달라 점수끼리 줄 세울 근거도 없다.
  const scored = (rows ?? []).filter((r) => r.val_acc != null).sort((a, b) => a.room - b.room);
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

      {/* 켜진 PC는 어느 화면에서든 보여야 한다: 교사가 /teacher 만 띄워 둔 교탁 PC 도 마찬가지다 */}
      <TestModeBanner />

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-2xl font-extrabold mb-1.5">{c.pageTitle}</h1>
        <p className="text-sm text-txt2 leading-relaxed mb-6">{c.pageDesc}</p>

        {/* 보드 현황은 전체 폭 — 칸이 넓어야 프로젝터에서 「응답 10초 전」이 한 줄로 읽힌다.
            그 아래 넓은 화면은 두 단: 왼쪽 STEP 2 기록, 오른쪽 초기화·이 PC 정리.
            예전에는 표와 패널이 max-w-2xl(672px)에서 멈춰 1440 에서 오른쪽 440px 이 비었다 */}
        {configured ? (
          <BoardGrid scores={rows} />
        ) : (
          <div className="bg-bg-card rounded-2xl p-6 shadow-sm">
            <p className="text-sm text-txt2 leading-relaxed">{c.notConfigured}</p>
          </div>
        )}
        <div className="mt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-7 lg:items-start">
          <div className="min-w-0">
            {configured && (
              <section className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
                <h2 className="text-xl font-extrabold flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-g1 shrink-0" />
                  {c.heading}
                </h2>
                <p className="mt-1 text-sm text-txt2 leading-relaxed">{c.heroDesc(POLL_MS / 1000)}</p>
                {/* 교사용 메모 — 표 아래 12px 회색이던 것을 제목 바로 아래로 올렸다 */}
                <p className="mt-2 text-sm text-txt2 leading-relaxed">{c.heatWarning}</p>
                {staleWhileShowing && (
                  <p
                    role="status"
                    className="mt-4 text-sm font-bold text-[#B45309] bg-[#FFF8E7] rounded-xl px-4 py-3 leading-relaxed flex items-start gap-1.5"
                  >
                    <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{c.staleTable}</span>
                  </p>
                )}
                {scored.length === 0 ? (
                  <p className="text-sm text-txt3 py-6 text-center">
                    {!loaded ? (lang === "en" ? "Loading…" : "불러오는 중…") : tableMissing ? c.tableMissing : readFailed ? c.readFailed : c.noScores}
                  </p>
                ) : (
                  // 띄워 두는 화면이라 투영용 크기 — 방 번호 순, 순위 열·1등 강조 없음
                  <div className="mt-4 overflow-x-auto thin-scroll">
                    <table className="w-full text-base lg:text-lg">
                      <thead>
                        <tr className="text-txt3 bg-[#F7F7F4] text-sm">
                          <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">{c.thRoom}</th>
                          <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">{c.thAcc}</th>
                          <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">{c.thSamples}</th>
                          <th className="text-left font-bold px-3 py-2.5 whitespace-nowrap">
                            {c.thUpdated}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {scored.map((r) => (
                          <tr key={r.room} className="border-t border-brd">
                            <td className="px-3 py-2.5 font-extrabold text-txt2 whitespace-nowrap">
                              {c.roomLabel(r.room)}
                            </td>
                            <td className="px-3 py-2.5 font-mono font-extrabold text-xl lg:text-2xl text-g1">
                              {(r.val_acc! * 100).toFixed(1)}%
                            </td>
                            <td className="px-3 py-2.5 font-mono text-txt2">
                              {r.samples != null ? c.samplesLabel(r.samples) : "-"}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-txt3 whitespace-nowrap text-sm">
                              {updatedTime(r.updated_at, lang)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {scored.length > 0 && (
                  <p className="mt-4 text-sm text-txt3 leading-relaxed">
                    {c.roomsPosted(scored.length, ROOMS.length)}
                    {missingRooms.length > 0 && c.roomsMissing(missingRooms.join("·"))}
                  </p>
                )}
                {lastAt && (
                  <p className="mt-2 text-xs text-txt3 inline-flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    {c.lastUpdated(updatedTime(lastAt, lang))}
                  </p>
                )}
              </section>
            )}
            {configured && <ChallengePanel />}
            {configured && <FarmBattleBoard />}
          </div>

          {/* 리더보드 길이는 올라온 방 수에 따라 달라 두 단 높이를 맞출 수 없다 — 오른쪽 단을
              스크롤에 따라오게 해 옆이 비어 보이지 않게 한다 (헤더 64px 아래) */}
          <div className="mt-6 lg:-m-2 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto thin-scroll lg:p-2 space-y-6 min-w-0">
            {/* 미설정 빌드에는 지울 서버 데이터가 없다 — 패널을 띄우면 눌러 봐야 HTTP 503 만 남는다 */}
            {configured ? (
              <ResetPanel />
            ) : (
              <p className="text-sm text-txt3 leading-relaxed">{c.notConfiguredReset}</p>
            )}

            {/* 서버 설정과 무관하게 항상 뜬다 — 이 구역은 서버가 아니라 이 PC 만 지운다 */}
            <LocalCleanupSection />
          </div>
        </div>
      </main>
    </div>
  );
}
