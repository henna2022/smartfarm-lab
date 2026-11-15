"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 실습실 공용 컴포넌트 (PC/데스크탑 레이아웃)
//   ▸ LabShell: 왼쪽 사이드바와 페이지 머리, 모바일 상단 바, 공용 알림
//   ▸ LabColumns  — 2단(왼쪽 조작 / 오른쪽 실습용 Supabase 고정)
//   ▸ ConceptCard / StatusPill / StepTitle / StationTitle / FlowDiagram
//   ▸ SupabasePanel — 실습용 Supabase 테이블(행 INSERT 연출) ★핵심
//   ▸ CodeView    — 타이핑 없이 자동으로 값이 채워지는 읽기용 코드
//   ▸ CodeCell    — VSCode풍 다크 코드 입력 셀 (카메라·전이학습·앱·센서 4개 스테이션 공용, memo)
//   ▸ Term        — 어려운 용어에 붙이는 클릭형 설명 말풍선
//
//   세부 단계 위저드는 stepWizard.tsx, 교사확인 버튼·진행 배지는 teacherCheck.tsx,
//   7개 스테이션 공용 셸은 stationShell.tsx, en 표시 전용 맵 모음은 displayMaps.ts 참고.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { memo, useEffect, useId, useRef, useState } from "react";
import { Database, FlaskConical, Wifi, WifiOff, CloudOff, AlertTriangle, Check } from "lucide-react";
import {
  getLockedRoom,
  safeGet, safeSet, clearRoom,
  isStorageLimited,
  NO_ROOM,
  resolveRoomQuery,
  SimRow,
  TEACHER_ROOM,
  useRoom,
  useRoomState,
  useStorageLimited,
} from "@/lib/sim";
import { clearTestAnswers, fillTestAnswers, turnOffTestMode, useTestAnswers, useTestMode } from "@/lib/testMode";
import { getLang, pick, setLang, useLang } from "@/lib/lang";
import { getCrop, getCropLesson, GROWTH_STAGES } from "@/lib/crops";
import { resetRoomFully } from "@/lib/resetLocal";
import { getLabCode } from "@/lib/v2/labMode";
import { setShowAllSteps, useClassHours, useShowAllSteps } from "@/lib/v2/classHours";
import { LeftSideIcon, DesktopIcon, ResetIcon, TuneIcon, WholeWordIcon, MedalIcon, PlayIcon, RefreshIcon, CircleInfoIcon, ChevronDownIcon } from "./icons";

const cell = (row: SimRow, key: string): unknown =>
  (row as unknown as Record<string, unknown>)[key];

// ━━━ 웹캠이 "열리기는 했는데 프레임이 안 오는" 자리를 푸는 상한 (STEP 2·STEP 4 공유) ━━━
//   getUserMedia 가 throw 하면 호출부의 catch 가 체험 모드로 넘겨 주지만, 다른 앱이
//   카메라를 잡고 있거나 가상 카메라가 물린 자리는 getUserMedia 가 **성공**한다. 그때는
//   onLoadedData 가 끝내 안 와서 videoReady 가 false 로 남고 촬영 버튼이 영구히 잠긴다 —
//   세부 단계 게이트가 "한 장 이상 촬영"인 화면(STEP 2 AI 학습·STEP 4 카메라)에서는 그
//   상태로 다음으로 넘어갈 수 없다. 8초 뒤에는 안내와 탈출로(체험 모드 폴백)를 연다.
export const CAM_FIRST_FRAME_MS = 8000;

// ━━━ 언어 토글 — 누르면 바뀔 언어를 보여준다(현재 ko면 "English", en이면 "한국어") ━━━
//   ▸ lib/lang 의 useLang() 이 하이드레이션 게이트를 내장하고 있어 여기서는 그냥 쓰면 된다.
export function LangToggle({
  className = "",
  compact = false,
  sidebar = false,
}: {
  className?: string;
  /** 좁은 헤더용 — lg 미만에서 글자를 숨기고 아이콘만 남긴다 (aria-label 은 항상 유지) */
  compact?: boolean;
  sidebar?: boolean;
}) {
  const lang = useLang();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "ko" : "en")}
      aria-label={lang === "en" ? "한국어로 전환" : "Switch to English"}
      className={`inline-flex items-center gap-1 text-xs font-bold text-label-neutral bg-white border border-line rounded-full px-3 py-1.5 hover:border-line whitespace-nowrap shrink-0 ${className}`}
    >
      <WholeWordIcon className="shrink-0" />
      {/* 누르면 바뀔 언어를 그 언어로 적는다 — 문서 언어와 달라 lang 을 명시해야
          낭독기가 「한국어」를 영어 음성으로 읽지 않는다 (WCAG 3.1.2) */}
      {/* compact 는 sm~lg 구간에서만 아이콘만 남긴다 — 375px 에서까지 글자를 숨기면
          40×28 아이콘 하나가 되어 무슨 버튼인지 알 수 없다(aria-label 만 남는다) */}
      <span
        lang={sidebar ? lang : lang === "en" ? "ko" : "en"}
        className={sidebar ? "lab-menu-label" : compact ? "max-sm:inline hidden lg:inline" : undefined}
      >
        {sidebar ? pick(lang, "언어 전환", "Switch language") : lang === "en" ? "한국어" : "English"}
      </span>
    </button>
  );
}

// ━━━ 상단 바 + 넓은 컨테이너 ━━━
export function LabShell({
  pageHeader,
  right,
  progress,
  children,
}: {
  backHref?: string;
  backLabel?: string;
  pageHeader?: React.ReactNode;
  right?: React.ReactNode;
  /** 본문 맨 위에 놓는 방 번호와 4개 스테이션 진행 카드 */
  progress?: React.ReactNode;
  children: React.ReactNode;
}) {
  const lang = useLang();
  const pageRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [room] = useRoom();
  const { plant } = useRoomState(room);
  const crop = getCrop(plant.cropId);
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [teacherHref, setTeacherHref] = useState("/teacher");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore PC preferences after hydration.
    setCollapsed(safeGet("sfl:sidebar:collapsed") === "1");
    setTeacherHref(getLabCode() ? "/t" : "/teacher");
  }, []);
  const titles: Record<string, [string, string]> = {
    weather: ["공공데이터 연결", "Open-data connection"], transfer: ["AI 비전 학습", "AI vision training"],
    sensor: ["IoT 센서 연결", "IoT sensor connection"], auto: ["캡스톤 자동화", "Capstone automation"],
    battle: ["AI 성능 대결", "AI performance battle"], quiz: ["마무리 퀴즈", "Final quiz"],
  };
  const title = titles[pathname.split("/")[2]] ?? ["대시보드", "Dashboard"];
  const reset = () => {
    const l = getLang();
    if (!room || !window.confirm(pick(l,
      `${room}번 방을 처음부터 다시 시작할까요?\n\n지웁니다. 4개 STEP 연결 상태와 표의 모든 행, STEP 1 인증키, STEP 2에서 학습한 잎·딸기 모델, STEP 3 SQL·GPIO 기록, 위저드 진행 위치.\n\n되돌릴 수 없어요. 지운 뒤에는 방 선택 화면으로 돌아가요. 이 PC의 테스트 모드도 꺼져요.`,
      `Start room ${room} over from the beginning?\n\nThis deletes: all four STEP connections and every table row, the STEP 1 API key, the leaf and strawberry models trained in STEP 2, STEP 3 SQL/GPIO records, and your wizard position.\n\nIt can't be undone. Afterwards you return to the room selection screen, and test mode on this PC turns off.`))) return;
    void resetRoomFully(room);
    clearRoom();
    router.push("/control");
  };

  useEffect(() => {
    const page = pageRef.current;
    const bar = barRef.current;
    if (!page || !bar) return;

    const updateBarHeight = () => {
      page.style.setProperty("--lab-bar-h", window.matchMedia("(min-width: 1024px)").matches ? "0px" : `${bar.getBoundingClientRect().height}px`);
    };
    updateBarHeight();
    const observer = new ResizeObserver(updateBarHeight);
    observer.observe(bar);
    window.addEventListener("resize", updateBarHeight);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateBarHeight);
    };
  }, []);

  // 주소의 ?room 이 이 PC에 고른 방과 다르면 바꾸기 전에 묻는다(lib/sim resolveRoomQuery, 하드 로드 때 한 번)
  useEffect(() => {
    const l = getLang();
    const name = (r: string) =>
      r === TEACHER_ROOM ? pick(l, "교사용 방", "the teacher room") : pick(l, `${r}번 방`, `Room ${r}`);
    resolveRoomQuery((from, to) =>
      window.confirm(pick(l, `이 PC는 ${name(from)}이에요. ${name(to)}으로 바꿀까요?`, `This PC is in ${name(from)}. Switch to ${name(to)}?`))
    );
  }, []);

  return (
    <div ref={pageRef} className={`lab-page lab-shell ${collapsed ? "lab-collapsed" : ""}`}>
      <div ref={barRef} className="lab-sidebar">
        <header className="lab-sidebar-inner">
          <div className="lab-brand-row">
            <Link href="/control" aria-label={pick(lang, "스마트팜 실습실", "Smart Farm Lab")} className="lab-logo">
              <span className="lab-logo-dot" /><span>{pick(lang, "스마트팜 실습실", "Smart Farm Lab")}</span>
            </Link>
            <button type="button" className="lab-collapse" aria-label={pick(lang, collapsed ? "사이드바 펼치기" : "사이드바 접기", collapsed ? "Expand sidebar" : "Collapse sidebar")} aria-expanded={!collapsed} onClick={() => {
              setCollapsed(!collapsed); safeSet("sfl:sidebar:collapsed", collapsed ? "0" : "1");
            }}><LeftSideIcon /></button>
          </div>
          <div className="lab-sidebar-actions">
            {right}
            <Link href="/control/quiz" className="lab-sidebar-link" title={pick(lang, "마무리 퀴즈 도전하기", "Take the final quiz")}><MedalIcon /><span className="lab-menu-label">{pick(lang, "마무리 퀴즈 도전하기", "Take the final quiz")}</span></Link>
          </div>
          <div className="lab-sidebar-bottom">
            <button type="button" className="lab-sidebar-link" onClick={reset} disabled={!room} title={pick(lang, "데이터 초기화", "Reset data")}><ResetIcon /><span className="lab-menu-label">{pick(lang, "데이터 초기화", "Reset data")}</span></button>
            <Link href={teacherHref} className="lab-sidebar-link" title={pick(lang, "선생님 모드 전환", "Switch to teacher mode")}><TuneIcon /><span className="lab-menu-label">{pick(lang, "선생님 모드 전환", "Switch to teacher mode")}</span></Link>
            <LangToggle sidebar className="lab-language" />
          </div>
        </header>
      </div>
      <div className="lab-workspace">
        <header className="lab-page-header">
          <div className="lab-header-inner">
            <div className="lab-header-copy">
              {pageHeader ?? <h1>{pick(lang, title[0], title[1])}</h1>}
              <p className="lab-header-subtitle">{pick(lang, "오늘도 한 단계 성장해봐요!", "Let’s grow one step further today!")}</p>
            </div>
            <Image src="/lab/makenew-wordmark.svg" alt="MAKENEW" width={122} height={45} unoptimized />
          </div>
        </header>
        <main className="lab-main">
          <TestModeBanner /><StorageLimitedBanner />
          {room && <section className="sr-only" aria-label={pick(lang, "수업 작물 정보", "Classroom plant information")}>
            <p>{pick(lang, "수업 작물", "Classroom plant")} · {crop.name[lang]} · {GROWTH_STAGES[plant.stageId][lang]}</p>
            {getCropLesson(crop.id).usesExample && <p>{pick(lang, "AI 학습·성능 대결은 딸기 예제로 진행해요. 결과는 수업 작물의 진단이 아니에요.", "AI training and the challenge use strawberry examples. Results do not diagnose the classroom plant.")}</p>}
          </section>}
          {progress && <section className="lab-progress-panel" aria-label={pick(lang, "실습 진행 상황", "Activity progress")}>{progress}</section>}
          {children}
        </main>
      </div>
    </div>
  );
}

// ━━━ 코드 셀·SQL 콘솔 textarea — 내용에 맞춰 세로로 늘어난다 ━━━
//   rows 를 고정하면 넓은 화면에서는 한 줄에 138자가 들어가 문제가 없지만, 375px 에서는
//   한 줄이 41자뿐이라 학생이 방금 친 앞부분이 위로 밀려 **안 보인다**(resize-none 이라
//   손으로 늘릴 수도 없다). SELECT 118자·학습 설정 51자·결합 규칙 38자가 전부 그 자리다.
//   rows 는 최소 높이로 남기고, 내용이 길어지면 그만큼만 커진다.
//   ▸ 자동 줄바꿈(soft wrap)은 껐다(wrap="off") — 긴 한 줄이 칸 폭에서 접히면 두 줄처럼
//     보여 줄 번호 열과 어긋났다(2026-08-25 수업 관찰: 센서 스테이션 118자 SELECT).
//     꺼두면 보이는 줄 수 = 실제 줄 수가 항상 성립하고, 긴 줄은 가로 스크롤로 본다
//     (타이핑 중엔 캐럿을 브라우저가 따라가므로 방금 친 부분은 항상 보인다). auto-grow
//     는 진짜 여러 줄(STEP 3 SQL 은 판서처럼 여러 줄로 쳐도 된다, 2026-10-21)을 위해 그대로 둔다.
export function useAutoGrowTextarea(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
    // wrap="off" 로 생긴 가로 스크롤바가 마지막 줄을 가리지 않게, 스크롤바 높이만큼
    // (offsetHeight - clientHeight — 이 textarea 는 border 가 없어 이 차가 곧 스크롤바 높이)
    // 더 늘려준다.
    el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
  }, [value]);
  return ref;
}

// ━━━ 2단 레이아웃 (오른쪽은 스크롤해도 따라옴) ━━━
export function LabColumns({
  left,
  right,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
}) {
  return (
    <div className="grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] gap-6 items-start">
      <div className="space-y-5 min-w-0">{left}</div>
      <aside className="lg:sticky lg:top-[calc(var(--lab-bar-h,0px)+16px)] space-y-4 min-w-0">{right}</aside>
    </div>
  );
}

// ━━━ 상태 뱃지 ━━━
function StatusPill({ active }: { active: boolean }) {
  const lang = useLang();
  return (
    <span
      className={`text-xs font-bold px-3 py-1 rounded-full whitespace-nowrap shrink-0 ${
        active ? "bg-sub-normal text-label-normal" : "bg-fill-normal text-label-alternative"
      }`}
    >
      {active ? pick(lang, "● 연결됨", "● Connected") : pick(lang, "○ 미연결", "○ Not connected")}
    </span>
  );
}

// ━━━ 방 배지 — 교사가 배정한 방을 고정 표시 (학생용 변경 버튼 없음) ━━━
export function RoomBadge({ room }: { room: string }) {
  const lang = useLang();
  if (!room) return null;
  return (
    <Link href="/control" className="lab-room-badge" title={room === TEACHER_ROOM ? pick(lang, "교사용 방", "Teacher room") : pick(lang, `${room}번방 • 보드 ESP32-${room.padStart(2, "0")}`, `Room ${room} • Board ESP32-${room.padStart(2, "0")}`)}>
      <DesktopIcon /><span className="lab-menu-label">
        {room === TEACHER_ROOM ? pick(lang, "교사용 방", "Teacher room") : pick(lang, `${room}번방 • 보드 ESP32-${room.padStart(2, "0")}`, `Room ${room} • Board ESP32-${room.padStart(2, "0")}`)}
      </span>
    </Link>
  );
}

// ━━━ 방 배정 가드 — 아직 방이 잠기지 않은 채 STEP 화면에 오면 진입 화면(/control)으로 ━━━
//   ▸ room은 useRoom()(useSyncExternalStore)으로 구독한다 — 마운트 시점 1회만 보면,
//     이미 열려 있는 화면에서 다른 탭이 "방 배정 다시 하기"(clearRoom)를 눌러 room이
//     나중에 NO_ROOM으로 바뀌어도 리다이렉트되지 않는다. 그 상태로 학생이 계속 활동하면
//     저장이 방 이름표 없는 고아 키(dg_sim_state:)에 들어가 어떤 방 초기화로도 지워지지
//     않는다. room을 의존성에 넣어 잠금 해제가 이 화면에도 곧바로 반영되게 한다.
//   ▸ 주소창 직접 입력·새로고침·북마크 같은 "하드 로드"에서는 하이드레이션 첫 커밋이
//     getServerSnapshot(){@link useRoom}이 강제하는 과도기 값 NO_ROOM을 그대로 담고
//     있을 수 있다 — 그 시점에 이 effect가 먼저 돌면 room이 실제로는 정상 배정돼
//     있는데도 클로저로 받은 과도기 값만 보고 잘못 리다이렉트해 버린다. 그래서 이
//     effect 안에서는 클로저 room이 아니라 getLockedRoom()으로 그 순간의 실제 값을
//     다시 확인한다 — 이 함수는 window.localStorage를 직접 읽으므로(캐시가 비어
//     있어도) 하이드레이션 과도기의 영향을 받지 않는다. room을 의존성에는 그대로
//     남겨 다른 탭의 방 해제(위 문단)에도 effect가 다시 돌게 한다.
export function useRequireRoom() {
  const router = useRouter();
  const [room] = useRoom();
  useEffect(() => {
    if (getLockedRoom() === NO_ROOM) router.replace("/control");
  }, [room, router]);
}

// ━━━ 테스트 모드 알림 띠 (켜졌을 때만) ━━━
//   위 토글은 STEP 1~4 의 단계 표시줄 안에만 있다. 허브·캡스톤·퀴즈에는 위저드가 없어
//   켜진 표시가 아예 없었고, 「선생님 확인」 전체화면은 그 표시를 흰 배경으로 덮기까지 했다.
//   자료가 「학생 PC에서는 켜지 마세요」라고 경고하는 만큼, 켜져 있으면 어느 화면에서든
//   보이고 그 자리에서 끌 수 있어야 한다.
// ━━━ 저장 제한 안내 띠 — 이 PC에서 localStorage 저장이 막혀 있을 때 ━━━
//   ▸ 예전에는 허브 화면 마운트 시 1회만 프로브해서, 세션 도중(용량 소진 등) 저장이
//     막히면 그 뒤로 이어지는 어떤 화면(STEP·센서·카메라·AI학습·캡스톤·퀴즈)에도 경고가
//     뜨지 않았다. useStorageLimited()는 safeGet/safeSet/safeRemove가 실패를 감지한
//     순간 곧바로 구독한 화면에 알리므로, LabShell을 쓰는 모든 화면에서 즉시 뜬다.
function StorageLimitedBanner() {
  const lang = useLang();
  const limited = useStorageLimited();
  useEffect(() => {
    // 이 화면에서 아직 한 번도 safeSet 등을 안 써서 storageBroken을 모르는 상태(진입 직후)도
    // 능동 프로브로 미리 잡는다 — 실패하면 위 훅 구독이 곧바로 갱신된다.
    if (!limited) isStorageLimited();
  }, [limited]);
  if (!limited) return null;
  return (
    <div
      role="status"
      className="border-b border-[#fde68a] bg-[#FFF8E7] px-4 sm:px-6 lg:px-8 py-2"
    >
      <p className="max-w-[1200px] mx-auto text-sm font-bold text-[#B45309] flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
        {pick(
          lang,
          "이 PC는 저장이 제한되어 새로고침하면 진행이 사라질 수 있어요",
          "Saving is limited on this PC. Your progress may disappear on refresh"
        )}
      </p>
    </div>
  );
}

export function TestModeBanner() {
  const on = useTestMode();
  // 얇은 래퍼 — busy·fillBusy·fillFailed는 몸통 컴포넌트를 마운트/언마운트해서
  // 껐다 켤 때마다 초기화한다. 하나로 합쳐 두면 이 컴포넌트 자체는 계속 마운트된
  // 채 null만 돌려주므로, 예전 fillFailed 오류 문구가 다음 번 켜짐까지 남는다.
  return on ? <TestModeBannerBody /> : null;
}

function TestModeBannerBody() {
  const lang = useLang();
  const answers = useTestAnswers();
  const hours = useClassHours();
  const showAll = useShowAllSteps();
  const [busy, setBusy] = useState(false);
  const [fillBusy, setFillBusy] = useState(false);
  const [fillFailed, setFillFailed] = useState(false);

  const clickFill = async () => {
    setFillFailed(false);
    if (answers) {
      clearTestAnswers();
      return;
    }
    setFillBusy(true);
    const ok = await fillTestAnswers();
    setFillBusy(false);
    setFillFailed(!ok);
  };

  return (
    <div
      role="status"
      className="border-b border-[#fde68a] bg-[#FFF8E7] px-4 sm:px-6 lg:px-8 py-2"
    >
      <p className="max-w-[1200px] mx-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm font-bold text-[#B45309]">
        <span className="inline-flex items-center gap-2">
          <FlaskConical className="w-4 h-4 shrink-0" />
          {pick(
            lang,
            "이 PC는 테스트 모드예요. 단계 잠금이 풀려 있어요",
            "This PC is in test mode. Step locks are off"
          )}
        </span>
        <button
          type="button"
          disabled={fillBusy}
          onClick={clickFill}
          className="text-xs font-bold text-label-neutral bg-white border border-line rounded-full px-3.5 py-1 hover:border-line disabled:opacity-40"
        >
          {answers
            ? pick(lang, "채운 정답 지우기", "Clear filled answers")
            : pick(lang, "정답 채우기", "Fill in answers")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await turnOffTestMode();
            setBusy(false);
          }}
          className="text-xs font-bold text-label-neutral bg-white border border-line rounded-full px-3.5 py-1 hover:border-line disabled:opacity-40"
        >
          {pick(lang, "테스트 모드 끄기", "Turn test mode off")}
        </button>
        {/* 2시간판에서 빠진 STEP 2 단계를 강사가 시연할 때만 켠다(lib/v2/classHours). 끄면 학생 화면과 같다 */}
        {hours === 2 && (
          <button
            type="button"
            aria-pressed={showAll}
            onClick={() => setShowAllSteps(!showAll)}
            className="text-xs font-bold text-label-neutral bg-white border border-line rounded-full px-3.5 py-1 hover:border-line"
          >
            {showAll ? pick(lang, "학생 화면처럼 보기", "View as students see it") : pick(lang, "빠진 단계 보기", "Show skipped steps")}
          </button>
        )}
      </p>
      {fillFailed && (
        <p className="max-w-[1200px] mx-auto mt-1 text-xs font-bold text-[#C0392B]">
          {pick(
            lang,
            "정답을 받지 못했어요. 테스트 모드를 다시 켜 주세요.",
            "Couldn't get the answers. Turn test mode on again."
          )}
        </p>
      )}
    </div>
  );
}

// ━━━ 스테이션 헤더(제목 + 상태) ━━━
export function StationTitle({
  as: Heading = "h1",
  step,
  emoji,
  title,
  sub,
  active,
}: {
  as?: "h1" | "h2";
  step: number;
  emoji: React.ReactNode;
  title: string;
  sub: string;
  active: boolean;
}) {
  const lang = useLang();
  const designTitles: Record<number, [string, string]> = { 1: ["공공데이터 연결", "Open-data connection"], 2: ["AI 비전 학습", "AI vision training"], 3: ["IoT 센서 연결", "IoT sensor connection"], 4: ["캡스톤 자동화", "Capstone automation"] };
  const shownTitle = designTitles[step] ? pick(lang, ...designTitles[step]) : title;
  return (
    <div className="lab-station-title flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="text-3xl">{emoji}</span>
        <div>
          <p className="text-xs font-bold text-label-normal">STEP {step}</p>
          <Heading className="text-2xl font-bold leading-[1.4] text-label-strong">{shownTitle}</Heading>
          <p className="text-xs font-medium text-label-alternative mt-1">{sub}</p>
        </div>
      </div>
      <StatusPill active={active} />
    </div>
  );
}

// ━━━ "왜?" 개념 카드 ━━━
export function ConceptCard({
  emoji,
  title,
  headingLevel = 3,
  children,
}: {
  emoji: React.ReactNode;
  title: string;
  /**
   * 기본 h3 — 위저드가 그리는 h2 아래에 놓이는 STEP 화면 기준.
   * 위저드가 없어 h1 바로 다음에 오는 화면(퀴즈)은 2를 넘겨 제목 단계를 건너뛰지 않게 한다.
   */
  headingLevel?: 2 | 3;
  children: React.ReactNode;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="lab-callout">
      <div className="flex items-center gap-2 mb-1.5">
        <CircleInfoIcon /><span className="sr-only">{emoji}</span>
        <Heading className="text-sm font-semibold text-label-normal">{title}</Heading>
      </div>
      <p className="text-sm font-medium text-label-neutral leading-[1.4]">{children}</p>
    </div>
  );
}

// Reusable surfaces for the remaining station passes; content and actions stay with callers.
export function TipCard({ children }: { children: React.ReactNode }) {
  const lang = useLang();
  return <aside className="lab-tip">
    <div className="flex items-center gap-3 mb-2"><span className="lab-tip-label">Tip</span><h3 className="text-base font-bold text-primary-deep">{pick(lang, "한 걸음 더", "One step further")}</h3></div>
    <div className="text-xs font-medium leading-[1.4] text-label-strong">{children}</div>
  </aside>;
}

export function LabAccordion({ title, children, ...props }: React.ComponentProps<"details"> & { title: string }) {
  return <details {...props} className={`lab-accordion ${props.className ?? ""}`}>
    <summary><span>{title}</span><ChevronDownIcon /></summary>{children}
  </details>;
}

// ━━━ 섹션 소제목 ━━━
export function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <span className="w-5 h-5 rounded-full bg-inverse-bg text-inverse-label text-xs font-bold flex items-center justify-center shrink-0">
        {n}
      </span>
      <h2 className="text-sm font-semibold">{children}</h2>
    </div>
  );
}

// ━━━ 전송 흐름 애니메이션: [출발] → 인터넷 → [Supabase] ━━━
export function FlowDiagram({ from, pingKey }: { from: React.ReactNode; pingKey: number }) {
  const lang = useLang();
  return (
    <div className="relative bg-bg-alt rounded-xl px-5 py-3.5 overflow-hidden">
      <div className="flex items-center justify-between gap-2 text-xs font-bold">
        <span className="text-label-neutral whitespace-nowrap">{from}</span>
        <span className="text-label-alternative">{pick(lang, "·· 인터넷 ··", "·· internet ··")}</span>
        <span className="inline-flex items-center gap-1 text-label-normal whitespace-nowrap">
          <Database className="w-3.5 h-3.5 shrink-0" />
          Supabase
        </span>
      </div>
      {pingKey > 0 && (
        <span
          key={pingKey}
          className="absolute top-1/2 w-2.5 h-2.5 rounded-full bg-sub-normal"
          style={{ marginTop: -5, animation: "simFlow 0.9s ease-in-out" }}
        />
      )}
      <p className="mt-2 text-[11px] text-label-alternative font-mono">POST /rest/v1</p>
    </div>
  );
}

// ━━━ 읽기용 코드 뷰 (타이핑 없음 — 슬롯 값이 자동으로 채워짐) ━━━
//   ▸ tone: "param" — 값(예: nx·ny 위치 파라미터)을 일반 슬롯(황색, 예: 인증키)과
//     다른 색으로 구분해 강조할 때만 지정한다. 생략하면 기존 황색 그대로(하위 호환).
type CodePart = string | { slot: string; value: string | null; tone?: "value" | "param" };

export function CodeTrafficLights() {
  return <span className="lab-traffic" aria-hidden="true"><i /><i /><i /></span>;
}

export function CodeView({ parts, filename = "code" }: { parts: CodePart[]; filename?: string }) {
  return (
    <div className="lab-code-view"><div className="lab-code-heading"><CodeTrafficLights /><span className="lab-file-tab">{filename}</span></div><pre className="rounded-xl bg-inverse-bg text-inverse-label font-mono text-[13px] font-normal leading-[1.5] p-4 overflow-x-auto whitespace-pre-wrap thin-scroll">
      {parts.map((p, i) => {
        if (typeof p === "string") return <span key={i}>{p}</span>;
        const isParam = p.tone === "param";
        if (p.value) {
          return (
            <span
              key={i}
              className={
                isParam
                  ? "inline-block bg-dark-accent-light text-dark-bg-inset font-bold rounded px-1.5 py-0.5 mx-0.5"
                  : "inline-block bg-code-value text-dark-bg-inset font-bold rounded px-1.5 py-0.5 mx-0.5"
              }
              style={{ animation: "simPop 0.4s ease-out" }}
            >
              {p.value}
            </span>
          );
        }
        return (
          <span
            key={i}
            className={
              isParam
                ? "inline-block border border-dashed border-dark-accent-light text-dark-accent-light rounded px-2 py-0.5 mx-0.5"
                : "inline-block border border-dashed border-dark-label-assistive text-code-muted rounded px-2 py-0.5 mx-0.5"
            }
          >
            {p.slot}
          </span>
        );
      })}
    </pre></div>
  );
}

// ━━━ 따라 치기 안내(ghost) — 판서 문장을 입력 칸 뒤에 회색으로 깔아 둔다 ━━━
//   한 줄씩 앞에서부터 맞춰, 아직 안 친 안내 나머지를 돌려준다(타자 연습처럼).
//   ▸ 대소문자는 가리지 않는다(검사기도 SQL 단어 대소문자를 가리지 않는다).
//   ▸ 안내의 ___ 는 학생이 값을 쓰는 자리 — ___ 다음 안내 글자가 나올 때까지 아무 글자나 받는다.
//     빈칸에 한 글자라도 쳤으면 ___ 는 감추고 그 뒤 안내부터 잇는다.
//   ▸ 어긋난 글자(오타)가 나오면 null — 그 줄의 회색 나머지는 숨긴다(오류는 검사기가 알려 준다).
export function ghostRest(typed: string, guide: string): string | null {
  const t = typed.toLowerCase();
  const g = guide.toLowerCase();
  let j = 0;
  let filled = 0; // 지금 빈칸(___)에 친 글자 수
  for (let i = 0; i < t.length; ) {
    if (g.startsWith("___", j)) {
      const after = g[j + 3];
      if (after !== undefined && t[i] === after) {
        j += 3; // 빈칸 끝 — 이 글자는 아래 일반 비교로 맞춘다
        filled = 0;
        continue;
      }
      filled++;
      i++;
      continue;
    }
    if (t[i] !== g[j]) return null;
    i++;
    j++;
  }
  return guide.slice(filled > 0 ? j + 3 : j);
}

// 회색 층과 입력 칸이 똑같이 줄을 접도록 — 글자 어디서든 접어야 친 글과 안내가 같은 자리에서 꺾인다
const GHOST_WRAP = "whitespace-pre-wrap break-words [line-break:anywhere]";

/** 줄마다 { 친 글, 회색 나머지 }. 안내가 여럿이면 첫 줄이 맞는 안내를 고른다(없으면 첫 안내). */
export function ghostRows(value: string, ghost: string | readonly string[]) {
  const typed = value.split("\n");
  const guides = typeof ghost === "string" ? [ghost] : ghost;
  const guide = (guides.find((g) => ghostRest(typed[0], g.split("\n")[0]) !== null) ?? guides[0]).split("\n");
  return Array.from({ length: Math.max(typed.length, guide.length) }, (_, k) => ({
    typed: typed[k] ?? "",
    rest: guide[k] == null ? "" : (ghostRest(typed[k] ?? "", guide[k]) ?? ""),
  }));
}

/** 오류 문장에서 「…」·"…"(학생이 친 틀린 부분)만 칠해, 어디가 틀렸는지 문장을 다 읽지 않아도 보이게 한다(2026-11-03 민재 QA) */
export function ErrorText({ text, markClass }: { text: string; markClass: string }) {
  return (
    <>
      {text.split(/(「[^」]*」|"[^"]*")/).map((part, i) =>
        i % 2 ? (
          <mark key={i} className={`rounded px-1 font-mono font-bold ${markClass}`}>
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

// ━━━ VSCode풍 다크 코드 입력 셀 — 카메라·전이학습·앱·센서 4개 스테이션 공용 ━━━
//   ▸ 컨테이너·타이틀 바(점 3개)·오류/안내/성공 콘솔·실행 바 구조는 네 스테이션이 전부
//     같았고, 스테이션마다 그 부분집합만 복붙해 썼다 — 여기서 하나로 합친다.
//   ▸ gutterRows 를 주면 왼쪽에 줄 번호 열이 생긴다(카메라의 코드 셀·센서의 SQL 콘솔).
//     생략하면 줄 번호 없이 좌우 패딩만 준다(전이학습·앱의 코드 셀 — prefixLines 읽기 전용
//     안내 줄은 이쪽에서만 쓴다). taRows 는 textarea 자체의 rows(생략 시 gutterRows ?? 1).
//   ▸ label 을 생략하면 filename 이 그대로 스크린리더용 이름이 된다(전이학습·앱의 기존 방식) —
//     SQL 콘솔·카메라 코드 셀처럼 파일명과 다른 이름이 필요할 때만 label 을 넘긴다.
//   ▸ 학생이 문장 전체를 직접 타이핑한다 — 빈칸 채우기 없음.
//   ▸ memo — 학습 epoch 진행·방 상태 변경 등 부모의 잦은 리렌더에 안 흔들리도록.
export const CodeCell = memo(function CodeCell({
  id,
  label,
  filename,
  value,
  onChange,
  onRun,
  runLabel,
  gutterRows,
  taRows,
  prefixLines,
  enterRuns,
  placeholder,
  inputDisabled,
  runDisabled,
  error,
  notice,
  success,
  statusText,
  extraButtons,
  running = false,
  runProgress = 0,
  ghost,
  highlight,
}: {
  id: string;
  /** sr-only 접근성 이름 — 생략하면 filename 을 그대로 쓴다 */
  label?: string;
  filename: string;
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  runLabel: string;
  /** 줄 번호 열의 줄 수 — 생략하면 줄 번호 없이 좌우 패딩만(전이학습·앱 형) */
  gutterRows?: number;
  /** textarea rows 속성 — 생략하면 gutterRows ?? 1 */
  taRows?: number;
  /** textarea 위 읽기 전용 안내 줄(들) — 전이학습 의 실측값·목표 수식 힌트 등 */
  prefixLines?: string[];
  /** 한 줄 셀에서 Enter로 바로 실행 (여러 줄 셀은 Enter가 줄바꿈이어야 하므로 끔) */
  enterRuns?: boolean;
  placeholder?: string;
  inputDisabled?: boolean;
  runDisabled?: boolean;
  error?: string | null;
  notice?: string | null;
  /** 실행 결과 줄(초록 콘솔) — SQL 실행 성공 등, 오류와 동시에 뜨지 않는다 */
  success?: string | null;
  /** 실행 바 오른쪽 끝 상태 문구(예: "문장을 다 쓰고 실행을 눌러요") */
  statusText?: string;
  /** 실행 버튼 옆 추가 버튼(예: 구제 버튼·지우기 버튼) */
  extraButtons?: React.ReactNode;
  /** 기존 실행 상태를 받아 조작을 흐리게 표시한다. 잠금 조건은 호출부가 유지한다. */
  running?: boolean;
  /** 현재 epoch / 전체 epoch. 화면 표시만 하며 학습 값을 변경하지 않는다. */
  runProgress?: number;
  /** 따라 칠 문장(줄은 \n, 학생이 정하는 값은 ___). 주면 입력 칸 뒤에 회색으로 깔고, 줄 번호와
   *  함께 칸 폭에서 줄을 접는다(회색이 칸 밖으로 잘리지 않게). 여럿이면 첫 줄이 맞는 것을 보여 준다. */
  ghost?: string | readonly string[];
  /** Optional syntax layer for the plain editor; typing/validation stay on the textarea. */
  highlight?: React.ReactNode;
}) {
  const lang = useLang();
  const taRef = useAutoGrowTextarea(value);
  const highlightRef = useRef<HTMLPreElement>(null);
  const srLabel = label ?? filename;
  const onKeyDown = enterRuns
    ? (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        // 한글 조합 중 Enter(조합 확정)에는 실행하지 않는다
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onRun();
        }
      }
    : undefined;
  return (
    // 오류가 나면 셀 테두리도 빨갛게 — 콘솔 줄을 못 보고 지나쳐도 칸 자체가 틀렸다고 알린다
    <div className={`lab-code-cell ${running ? "lab-code-running" : ""} ${error ? "border-[#f87171]" : "border-inverse-bg"}`}>
      {/* 창 타이틀 바 */}
      <div className="lab-code-heading">
        <CodeTrafficLights /><span className="lab-file-tab">{filename}</span>
        <span className="sr-only">{pick(lang, "편집 가능", "Editable")}</span>
      </div>
      {/* 입력 영역 — gutterRows 가 있으면 줄 번호 열 + 자유 타이핑(카메라·센서),
          없으면 줄 번호 없이 좌우 패딩 + prefixLines 안내 줄(전이학습·앱).
          ghost 가 있으면 회색 안내 층(줄 번호 포함)이 칸 크기를 정하고 입력 칸이 그 위에 겹친다.
          두 층은 글꼴·크기·여백·줄 접기(GHOST_WRAP)가 같고, 친 글자는 회색 층에서 투명하게 자리만
          차지해 안내 나머지가 학생 글자 바로 뒤에 이어진다. 회색 층은 읽히거나 눌리거나 복사되지 않는다. */}
      {ghost != null ? (
        <div className="lab-code-body bg-inverse-bg py-3">
          <div className="relative font-mono text-[13px] font-normal leading-[1.5]">
            <div
              aria-hidden="true"
              data-ghost={id}
              className={`pointer-events-none select-none ${inputDisabled ? "opacity-60" : ""}`}
            >
              {(() => {
                const rows = ghostRows(value, ghost);
                const numbered = rows.length;
                while (rows.length < (taRows ?? 1)) rows.push({ typed: "", rest: "" });
                return rows.map((r, k) => (
                  <div key={k} className="flex">
                    <span className="w-10 max-sm:w-7 shrink-0 pr-3 max-sm:pr-2 text-right text-code-muted">
                      {k < numbered ? k + 1 : ""}
                    </span>
                    <span className={`flex-1 min-w-0 pr-4 ${GHOST_WRAP}`}>
                      <span className="text-transparent">{r.typed}</span>
                      <span data-ghost-rest="" className="text-code-muted">
                        {r.rest || (r.typed ? "" : " ")}
                      </span>
                    </span>
                  </div>
                ));
              })()}
            </div>
            <label htmlFor={id} className="sr-only">
              {srLabel}
            </label>
            <div className="absolute inset-y-0 right-0 left-10 max-sm:left-7">
              <textarea
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={onKeyDown}
                disabled={inputDisabled}
                wrap="soft"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                className={`block w-full h-full resize-none bg-transparent font-mono text-[13px] font-normal leading-[1.5] text-inverse-label focus:outline-none code-focus disabled:opacity-60 pr-4 overflow-hidden ${GHOST_WRAP}`}
              />
            </div>
          </div>
        </div>
      ) : gutterRows != null ? (
        <div className="lab-code-body bg-inverse-bg flex py-3">
          <span
            aria-hidden="true"
            className="w-10 max-sm:w-7 shrink-0 pr-3 max-sm:pr-2 text-right text-code-muted select-none font-mono text-[13px] font-normal leading-[1.5] whitespace-pre"
          >
            {Array.from({ length: gutterRows }, (_, i) => i + 1).join("\n")}
          </span>
          <label htmlFor={id} className="sr-only">
            {srLabel}
          </label>
          <textarea
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            ref={taRef}
            disabled={inputDisabled}
            rows={taRows ?? gutterRows}
            placeholder={placeholder}
            wrap="off"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="min-w-0 w-full resize-none bg-transparent font-mono text-[13px] font-normal leading-[1.5] text-inverse-label placeholder:text-code-muted focus:outline-none code-focus disabled:opacity-60 pr-4 thin-scroll whitespace-pre overflow-x-auto overflow-y-hidden"
          />
        </div>
      ) : (
        <div className="lab-code-body bg-inverse-bg py-3 px-3.5">
          {prefixLines?.map((line, idx) => (
            <p
              key={idx}
              className="font-mono text-[13px] font-medium leading-[1.5] text-code-muted select-none"
            >
              {line}
            </p>
          ))}
          <label htmlFor={id} className="sr-only">
            {srLabel}
          </label>
          <div className={`lab-code-editor ${highlight != null ? "is-highlighted" : ""}`}>
            {highlight != null && <pre ref={highlightRef} aria-hidden="true" className="lab-code-highlight font-mono">{highlight}{"\n"}</pre>}
            <textarea
              ref={taRef}
              id={id}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={onKeyDown}
              onScroll={(e) => {
                if (highlightRef.current) {
                  highlightRef.current.scrollLeft = e.currentTarget.scrollLeft;
                  highlightRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
              disabled={inputDisabled}
              rows={taRows ?? 1}
              placeholder={placeholder}
              wrap="off"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="min-w-0 w-full resize-none bg-transparent font-mono text-[13px] font-normal leading-[1.5] text-inverse-label placeholder:text-code-muted focus:outline-none code-focus disabled:opacity-60 thin-scroll whitespace-pre overflow-x-auto overflow-y-hidden"
            />
          </div>
        </div>
      )}
      {/* 오류 콘솔 — 처음 어긋난 지점을 짚어 스스로 고치게 한다.
          막힌 학생이 읽는 유일한 문장이라 본문 글꼴·14px. font-mono 로 두면 한글이 시스템
          글꼴로 떨어져 11.5px 에 자간까지 벌어졌다 (2026-10-16 화면 점검 A1). 접두어만 mono. */}
      {error && (
        <div
          role="alert"
          className="lab-code-message px-3.5 py-2.5 bg-[#2a1215] border-t border-[#7f1d1d] text-sm leading-[1.4] text-[#fca5a5]"
          style={{ animation: "fadeIn 0.2s ease-out" }}
        >
          <span className="font-mono font-bold">{pick(lang, "오류:", "ERROR:")}</span>{" "}
          <ErrorText text={error} markClass="bg-[#b91c1c] text-white" />
        </div>
      )}
      {/* 안내 줄 — 오류는 아니지만 값이 조정된 경우(클램프) 등 */}
      {!error && notice && (
        <div
          role="status"
          className="lab-code-message px-3.5 py-2.5 bg-[#2a2411] border-t border-[#7f6a1d] text-sm leading-[1.4] text-[#fde68a]"
          style={{ animation: "fadeIn 0.2s ease-out" }}
        >
          {notice}
        </div>
      )}
      {/* 실행 결과 줄(초록 콘솔) — SQL 실행 성공 등 */}
      {!error && success && (
        <div
          role="status"
          className="lab-code-message lab-code-success px-3.5 py-2.5 bg-inverse-bg border-t border-line text-sm leading-[1.4] text-dark-accent-light"
          style={{ animation: "fadeIn 0.2s ease-out" }}
        >
          {success}
        </div>
      )}
      {/* 실행 바 */}
      <div className="lab-code-actions">
        <button
          type="button"
          onClick={onRun}
          disabled={runDisabled}
          data-rerun={!running && runLabel === pick(lang, "다시 실행", "Run again") ? "true" : undefined}
          className={`relative inline-flex items-center gap-1.5 font-semibold text-sm px-4 py-2 rounded-lg active:scale-[0.98] transition disabled:text-label-neutral disabled:cursor-not-allowed disabled:active:scale-100 shrink-0 ${running ? "bg-fill-normal text-label-neutral pb-5 pt-3" : "bg-primary-normal text-label-on-primary disabled:bg-brd"}`}
        >
          {running ? <RefreshIcon className="shrink-0 animate-spin" /> : runLabel === pick(lang, "다시 실행", "Run again") ? <RefreshIcon className="shrink-0" /> : <PlayIcon className="shrink-0" />}
          {runLabel}
          {running && <span className="absolute inset-x-3 bottom-2 h-1 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-label-neutral" style={{ width: `${Math.min(100, Math.max(0, runProgress * 100))}%` }} /></span>}
        </button>
        {extraButtons}
        {statusText && (
          <span className="text-xs font-medium text-label-alternative leading-[1.4]" role="status">
            {statusText}
          </span>
        )}
      </div>
    </div>
  );
});

// ━━━ 실습용 Supabase 테이블 패널 ★수업의 핵심 시각화 ★ ━━━
export type Column = { key: string; label: string };

export function SupabasePanel({
  table,
  columns,
  rows,
  emptyHint,
  format,
  maxRows = 8,
  headerLabel,
  footer,
  showInsert = true,
  source = "local",
  status,
}: {
  table: string;
  columns: Column[];
  rows: readonly SimRow[];
  emptyHint?: string;
  format?: (key: string, value: unknown, row?: SimRow) => string;
  maxRows?: number;
  /** 헤더 좌측 라벨 — 기본은 source 에 따라 "실습용 데이터베이스" / "클라우드 데이터베이스 (Supabase)" */
  headerLabel?: string;
  /** 하단 상태 줄: 기본은 "rows: N" 문구 */
  footer?: React.ReactNode;
  /** false 면 방금 들어간 INSERT 문 미리보기를 생략한다 (기본 true) */
  showInsert?: boolean;
  /** 이 표가 실제로 사는 곳. local = 이 PC 브라우저(lib/sim), cloud = 교육용 Supabase.
   *  예전에는 모든 표에 초록 「● live」가 붙어 이 PC 표 5곳도 실시간 클라우드처럼 보였다
   *  (2026-10-16 화면 점검 D1). 슬라이드의 「STEP 3에서 실제 클라우드 데이터베이스」와 맞춘다. */
  source?: "local" | "cloud";
  /** cloud 표의 보드 연결 상태 — 머리에 늘 보인다 (D2). text 는 「마지막 수신 8초 전」처럼 매초 바뀌고,
   *  낭독기에는 tone 이 바뀔 때만 알린다(아래 sr-only status). */
  status?: { tone: "ok" | "warn" | "down"; text: string };
}) {
  const lang = useLang();
  // 호출부(각 화면)가 넘긴 emptyHint 는 다음 단계 몫이라 그대로 두고, 이 컴포넌트가
  // 스스로 그리는 기본값만 언어에 맞춘다.
  const shownEmptyHint = emptyHint ?? pick(lang, "아직 데이터가 없어요.", "No data yet.");
  const shownHeaderLabel =
    headerLabel ??
    (source === "cloud"
      ? pick(lang, "클라우드 데이터베이스 (Supabase)", "Cloud database (Supabase)")
      : pick(lang, "실습용 데이터베이스", "Practice database"));
  const toneText = status
    ? {
        ok: pick(lang, "보드 연결 정상", "Board connected"),
        warn: pick(lang, "보드가 조용해요", "Board is quiet"),
        down: pick(lang, "데이터베이스 연결 끊김", "Database connection lost"),
      }[status.tone]
    : "";
  const view = [...rows].reverse().slice(0, maxRows);
  const fmt = (k: string, v: unknown, r?: SimRow) =>
    format ? format(k, v, r) : v == null ? "-" : String(v);

  const latest = rows[rows.length - 1];
  // 최신 행에 값이 없는 컬럼(예: 구 저장분의 soil)은 INSERT 연출에서 컬럼 자체를 생략
  const insertCols = columns.filter(
    (c) => c.key !== "id" && c.key !== "created_at" && (!latest || cell(latest, c.key) != null)
  );
  const insertSql = latest
    ? `INSERT INTO ${table} (${insertCols.map((c) => c.key).join(", ")})\n  VALUES (${insertCols
        .map((c) => {
          const v = cell(latest, c.key);
          return typeof v === "number" ? String(v) : `'${fmt(c.key, v)}'`;
        })
        .join(", ")});`
    : null;

  return (
    <div className="min-w-0 rounded-xl overflow-hidden bg-surface p-5">
      {/* @container: 허브(272px)·STEP 오른쪽 단(약 526px)처럼 576px 안 되는 패널에서는 「public.」
          접두어를 숨겨 표 이름 자리를 만든다 (긴 라벨·상태 칩과 함께여도 sensor_readings 가 다 보이게) */}
      <div className="@container flex flex-wrap items-center gap-2 pb-3">
        {/* 칩 자리를 남기고 표 이름은 통째로 줄바꿈한다 */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-label-normal whitespace-nowrap">
            <Database className="w-4 h-4 text-primary shrink-0" />
            {shownHeaderLabel}
          </span>
          <span className="shrink-0 text-xs font-mono text-label-neutral whitespace-nowrap">
            <span className="hidden @xl:inline">public.</span>
            {table}
          </span>
        </div>
        {/* 출처·상태 칩 — 실제로 갱신되는 표(cloud)만 연결 상태를 말하고, 이 PC 표는 「이 PC」만.
            색만으로 말하지 않게 아이콘과 글자를 함께 둔다 */}
        {source === "cloud" && status ? (
          <span
            className={`ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
              status.tone === "ok"
                ? "bg-sub-normal text-label-normal"
                : status.tone === "warn"
                ? "bg-[#B45309] text-white"
                : "bg-red text-white"
            }`}
          >
            {status.tone === "ok" ? (
              <Wifi className="w-3.5 h-3.5 shrink-0" />
            ) : status.tone === "warn" ? (
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CloudOff className="w-3.5 h-3.5 shrink-0" />
            )}
            {status.text}
          </span>
        ) : source === "local" ? (
          <span className="ml-auto shrink-0 text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-fill-normal text-label-neutral">
            {pick(lang, "이 PC", "This PC")}
          </span>
        ) : null}
        {/* 매초 바뀌는 「n초 전」은 읽지 않고, 정상·조용함·끊김이 바뀔 때만 알린다 */}
        {status && (
          <span className="sr-only" role={status.tone === "down" ? "alert" : "status"}>
            {toneText}
          </span>
        )}
      </div>

      {showInsert && insertSql && (
        <pre
          key={String(latest?.id)}
          // 가로 스크롤 영역은 키보드로도 스크롤할 수 있어야 한다 —
          //   ko 에서는 문장이 짧아 안 넘치다가 en 에서 넘쳐 드러난 자리다.
          tabIndex={0}
          role="region"
          aria-label={pick(lang, `${table} 에 방금 들어간 INSERT 문`, `INSERT statement just added to ${table}`)}
          className="px-4 py-3 bg-inverse-bg text-dark-accent-light font-mono text-[11.5px] leading-[1.4] overflow-x-auto whitespace-pre-wrap thin-scroll focus-visible:outline-2 focus-visible:outline-dark-accent-light"
          style={{ animation: "fadeIn 0.3s ease-out" }}
        >
          {insertSql}
        </pre>
      )}

      {rows.length === 0 ? (
        <p className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-line px-4 py-10 text-xs font-medium text-label-alternative text-center"><Database aria-hidden="true" className="h-5 w-5" />{shownEmptyHint}</p>
      ) : (
        <div className="overflow-x-auto thin-scroll">
          <table className="w-full table-auto text-xs">
            <thead>
              <tr className="text-label-alternative bg-fill-normal">
                {columns.map((c) => (
                  <th
                    key={c.key}
                    className={`text-left font-semibold px-2 py-2 whitespace-nowrap ${c.key === "id" ? "w-px" : ""}`}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.map((r, idx) => (
                <tr
                  key={String(r.id)}
                  className="border-t border-line"
                  style={idx === 0 ? { animation: "simPop 0.5s ease-out" } : undefined}
                >
                  {columns.map((c) => {
                    const text = fmt(c.key, cell(r, c.key), r);
                    return (
                      <td
                        key={c.key}
                        // 이 표의 값은 **저장 데이터**라 en 모드에서도 한국어로 남는 칸이 있다
                        //   (i18n 불변식). 한글이 든 칸만 lang 을 명시해 낭독기가 한국어를 영어
                        //   음성으로 읽지 않게 하고(WCAG 3.1.2), format 이 영어로 바꿔 보인 칸은
                        //   문서 언어를 따른다.
                        lang={/[가-힣]/.test(text) ? "ko" : undefined}
                        // 시각·짧은 값은 보존하고 파일 이름만 칸 안에서 나눈다.
                        className={`px-2 py-2 font-mono text-label-neutral ${
                          c.key === "created_at" || c.key === "id"
                            ? "whitespace-nowrap"
                            : c.key === "file"
                            ? "max-w-32 whitespace-normal break-normal [overflow-wrap:anywhere]"
                            : "whitespace-normal break-keep [overflow-wrap:normal]"
                        }`}
                      >
                        {c.key === "id" && idx === 0 ? <span className="text-label-normal font-bold">{text}</span> : text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="px-4 py-2 text-[11px] text-label-alternative border-t border-line bg-bg-alt">
        {footer ?? (
          <>
            {/* 저장 위치는 머리의 「이 PC」 칩이 이미 말한다 */}
            {`rows: ${rows.length}`}
            {rows.length > maxRows
              ? pick(lang, `\u00a0· 최근 ${maxRows}행만 표시`, `\u00a0· showing the latest ${maxRows} rows`)
              : ""}
          </>
        )}
      </div>
    </div>
  );
}

// ━━━ 다음 단계로 이동하는 성공 배너 ━━━
export function DoneBanner({
  children,
  href,
  cta,
  warn = false,
}: {
  children: React.ReactNode;
  href: string;
  cta: React.ReactNode;
  /** true면 이번 결과가 실제로는 이 PC에 저장되지 않았다 — 초록 체크로 성공을 확언하지
   *  않고 경고 색으로 보여준다 (safeSet/save가 실패를 알려줬을 때 호출부에서 넘긴다) */
  warn?: boolean;
}) {
  return (
    <div
      className={`rounded-xl p-5 flex flex-wrap items-center gap-x-4 gap-y-3 ${
        warn ? "bg-[#FFF8E7] border-2 border-[#fde68a] text-[#B45309]" : "bg-inverse-bg text-white"
      }`}
      style={{ animation: "fadeIn 0.4s" }}
    >
      <p className="text-sm font-bold leading-[1.4] flex-1 min-w-[200px]">
        {warn ? (
          <AlertTriangle className="inline w-4 h-4 mr-1 align-[-0.15em]" aria-hidden="true" />
        ) : (
          <Check className="inline w-4 h-4 mr-1 align-[-0.15em]" strokeWidth={3} aria-hidden="true" />
        )}
        {children}
      </p>
      <Link
        href={href}
        className={`inline-block font-bold text-sm px-4 py-2.5 rounded-xl active:scale-[0.98] transition shrink-0 ${
          warn ? "bg-white text-[#B45309] border border-[#fde68a]" : "bg-white text-label-normal"
        }`}
      >
        {cta}
      </Link>
    </div>
  );
}

// ━━━ 위저드 중간의 연결 확인 줄 — 나가는 버튼 없이 알리기만 한다 ━━━
//   STEP 이 연결되는 순간은 대개 위저드 중간(STEP 2 ⑤, STEP 3 ②)이다. 예전에는 여기에
//   DoneBanner(「실습실로 돌아가기」·「STEP 4로」)가 떠서 남은 단계(⑨ 편향 찾기, SQL 조회)를
//   건너뛰게 했다. 나가는 길은 위저드 마지막 단계의 finish 버튼 하나뿐이다 (2026-10-16 화면 점검).
export function DoneNote({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-xl bg-sub-normal border border-line text-label-normal text-sm font-bold leading-[1.4] px-4 py-3"
      style={{ animation: "fadeIn 0.4s" }}
    >
      <Check className="inline w-4 h-4 mr-1 align-[-0.15em]" strokeWidth={3} aria-hidden="true" />
      {children}
    </p>
  );
}

// ━━━ 「연결 해제」처럼 되돌리기 어려운 조작을 학생 주 흐름 밖으로 접어 둔다 ━━━
//   확인창(window.confirm)은 쓰지 않는다 — 기본 포커스가 「확인」이라 Enter 한 번에 실행되고,
//   대화상자 동안 폴링·학습 타이머가 멈춘다. 접어 두면 수업 중 실수로 누를 일만 사라진다.
export function TroubleFold({ children }: { children: React.ReactNode }) {
  const lang = useLang();
  return (
    <details className="text-sm text-label-alternative">
      <summary className="cursor-pointer select-none font-bold w-fit hover:text-label-normal">
        {pick(lang, "문제가 생겼을 때", "If something went wrong")}
      </summary>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="leading-[1.4]">
          {pick(
            lang,
            "연결을 끊으면 이 STEP이 「미연결」로 돌아가고 AI 성능 대결이 잠겨요. 선생님과 함께 눌러요.",
            "Disconnecting sets this STEP back to “not connected” and locks the AI performance battle. Press it together with your teacher."
          )}
        </p>
        {children}
      </div>
    </details>
  );
}

// ━━━ 용어 설명 말풍선 (클릭 토글이 기본, hover는 보조) ━━━
export function Term({ word, desc }: { word: string; desc: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const tipId = useId();

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  return (
    <span ref={ref} className="relative inline-block group">
      {/* title 속성은 쓰지 않는다 — 아래 말풍선과 네이티브 툴팁이 겹쳐 뜨고,
          보조기술에서 버튼 이름이 낱말 대신 설명문으로 읽힐 수 있다.
          설명은 aria-describedby 로 말풍선에 연결한다. */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-describedby={tipId}
        className="underline decoration-dotted underline-offset-2 cursor-help font-bold text-label-normal"
      >
        {word}
      </button>
      <span
        id={tipId}
        role="tooltip"
        className={`absolute z-30 bottom-full left-1/2 -translate-x-1/2 mb-2 w-56 max-w-[calc(100vw-24px)] rounded-xl bg-inverse-bg text-white text-xs leading-[1.4] px-3 py-2.5 shadow-lg ${
          // 닫힘 상태는 display:none — opacity-0으로 남겨두면 화면 밖으로 뻗은
          // 말풍선 폭만큼 좁은 화면에서 가로 스크롤이 생긴다
          open ? "block" : "hidden group-hover:block"
        }`}
      >
        {desc}
        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-inverse-bg" />
      </span>
    </span>
  );
}
