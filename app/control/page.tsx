"use client";

// ━━━ 실습실 허브 (PC 레이아웃) ━━━
import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import {
  ROOMS,
  Station,
  useRoom,
  useRoomState,
  clearRoom,
  completedCount,
  isStorageLimited,
} from "@/lib/sim";
import { resetRoomFully, resetAllRoomsFully } from "@/lib/resetLocal";
import {
  LabShell,
  SupabasePanel,
  RoomBadge,
  ProgressBadge,
  TeacherCheckButton,
  LangToggle,
  fmtTime,
} from "./shared";
import { getLang, useLang } from "@/lib/lang";
import {
  CloudSun,
  Search,
  Thermometer,
  Camera,
  Smartphone,
  Database,
  Flag,
  Sprout,
  type LucideIcon,
} from "lucide-react";

const STATIONS: {
  key: Station;
  href: string;
  n: number;
  Icon: LucideIcon;
  title: Record<"ko" | "en", string>;
  desc: Record<"ko" | "en", string>;
}[] = [
  {
    key: "weather",
    href: "/control/weather",
    n: 1,
    Icon: CloudSun,
    title: { ko: "공공데이터 날씨 연결", en: "Connect open-data weather" },
    desc: { ko: "기상청 API로 날씨를 받아와요", en: "Fetch live weather from a public API" },
  },
  {
    key: "yolo",
    href: "/control/yolo",
    n: 2,
    Icon: Search,
    title: { ko: "AI 비전 학습", en: "Train an AI vision model" },
    desc: { ko: "병해충 찾는 AI를 학습시켜요", en: "Train an AI to spot pests and disease" },
  },
  {
    key: "sensor",
    href: "/control/sensor",
    n: 3,
    Icon: Thermometer,
    title: { ko: "IoT 센서 연결", en: "Connect an IoT sensor" },
    desc: { ko: "센서 값을 실시간으로 보내요", en: "Send sensor readings in real time" },
  },
  {
    key: "camera",
    href: "/control/camera",
    n: 4,
    Icon: Camera,
    title: { ko: "카메라(영상) 연결", en: "Connect the camera" },
    desc: { ko: "작물을 보는 카메라를 연결해요", en: "Connect a camera that watches the crop" },
  },
];

const COPY = {
  ko: {
    labName: "스마트팜 실습실",
    entryHeading: (
      <>선생님이 알려준 <span className="inline-block">내 방 번호를 눌러 시작해요</span></>
    ),
    entrySub: "내 보드에 붙은 스티커 번호와 같아요. 한 번 고르면 이 PC에 고정돼요.",
    entryFoot: (
      <>
        잘못 골랐다면 선생님께 말해요. (선생님: 허브의 &lsquo;방 배정 다시 하기&rsquo; 또는
        주소 뒤에 <span className="inline-block">?room=번호)</span>
      </>
    ),
    roomAria: (r: string) => `${r}번 방`,
    storageLimited: "⚠️ 이 PC는 저장이 제한되어 새로고침하면 진행이 사라질 수 있어요",
    hubTitle: "스마트팜 실습실",
    hubDesc: (
      <>아래 4단계를 직접 연결해서 <b className="text-g1">나만의 스마트팜 앱</b>을
      완성해요. 연습용 공간이라 마음껏 눌러봐도 괜찮아요.</>
    ),
    credit: "본 교육 프로그램 제작 · 이주원",
    completion: "내 앱 완성도",
    roomLine: (room: string) => `${room}번 방`,
    boardLine: (room: string) => `보드 esp32-${room.padStart(2, "0")}`,
    roomFixedHint: "방 번호는 고정이에요. 바꿔야 하면 선생님께 말해요.",
    connected: "연결됨",
    notConnected: "미연결",
    open: "열기 →",
    quiz: "마무리 퀴즈",
    myApp: "내 앱",
    dbTitle: "실습용 데이터베이스",
    dbHint: "버튼을 누르면 데이터가 이 테이블들로 전송돼요",
    emptyWeather: "STEP 1에서 날씨를 받아오면 채워져요.",
    emptyDiag: "STEP 2에서 진단하면 채워져요.",
    emptySensor: "STEP 3에서 측정값을 보내면 채워져요.",
    emptyCamera: "STEP 4에서 라이브를 켜면 채워져요.",
    resetRoomBtn: "↺ 이 방 초기화 (처음부터 다시)",
    // 화면에 안 보이는 것(인증키·변수 이름·학습한 모델)까지 지우므로 무엇이 사라지는지 적는다 —
    // 되돌릴 수 없는 조작이고, 확인은 한 번뿐이다.
    resetRoomConfirm: (room: string) =>
      `${room}번 방을 처음부터 다시 시작할까요?\n\n지웁니다 — 4개 STEP 연결 상태와 표의 모든 행, STEP 1 인증키, STEP 2에서 학습한 모델, STEP 3 SQL·GPIO 기록, STEP 4 판정 코드 통과, 캡스톤 변수 이름 아홉 개와 만든 규칙 전부, 위저드 진행 위치.\n\n되돌릴 수 없어요. 방 번호와 언어 설정은 그대로예요.`,
    resetAllBtn: "모든 방 초기화 (선생님용)",
    resetAllDone: "이 PC 의 15개 방 기록과 학습 모델, 테스트 모드를 지웠어요.",
    resetAllConfirm1: "모든 방(1~15번)의 데이터를 초기화할까요?",
    resetAllConfirm2: "이 PC에 저장된 15개 방의 기록이 전부 지워집니다 (다른 PC와 서버 기록은 그대로예요). 되돌릴 수 없어요. 정말 진행할까요?",
    reassignBtn: "방 배정 다시 하기 (선생님용)",
    reassignConfirm1: "이 PC의 방 배정을 다시 할까요? 방 선택 화면으로 돌아갑니다.",
    reassignConfirm2: "방 잠금만 풀립니다. 방 데이터는 남아 있어요. 정말 진행할까요?",
    leaderboardLink: "방별 리더보드 (선생님용) ↗",
  },
  en: {
    labName: "Smart Farm Lab",
    entryHeading: (
      <>Pick the <span className="inline-block">room number your teacher gave you</span></>
    ),
    entrySub: "It matches the sticker on your board. Once picked, it's locked to this PC.",
    entryFoot: (
      <>Picked wrong? Tell your teacher. (Teachers: use &lsquo;Reassign room&rsquo; on the hub, or
      add ?room=number to the address)</>
    ),
    roomAria: (r: string) => `Room ${r}`,
    storageLimited: "⚠️ Saving is limited on this PC — your progress may disappear on refresh",
    hubTitle: "Smart Farm Lab",
    hubDesc: (
      <>Connect the 4 steps below yourself to build <b className="text-g1">your own smart farm app</b>.
      This is a practice space, so feel free to click around.</>
    ),
    credit: "Program created by Lee Juwon",
    completion: "App completion",
    roomLine: (room: string) => `Room ${room}`,
    boardLine: (room: string) => `Board esp32-${room.padStart(2, "0")}`,
    roomFixedHint: "Your room number is fixed. Ask your teacher if it needs to change.",
    connected: "Connected",
    notConnected: "Not connected",
    open: "Open →",
    quiz: "Final quiz",
    myApp: "My app",
    dbTitle: "Practice database",
    dbHint: "Pressing a button sends data to these tables",
    emptyWeather: "This fills up once you fetch weather in STEP 1.",
    emptyDiag: "This fills up once you diagnose in STEP 2.",
    emptySensor: "This fills up once you send readings in STEP 3.",
    emptyCamera: "This fills up once you turn on live view in STEP 4.",
    resetRoomBtn: "↺ Reset this room (start over)",
    resetRoomConfirm: (room: string) =>
      `Start room ${room} over from the beginning?\n\nThis deletes: all four STEP connections and every table row, the STEP 1 API key, the model trained in STEP 2, STEP 3 SQL/GPIO records, the STEP 4 code gate, the nine capstone variable names and every rule you made, and your wizard position.\n\nIt can't be undone. Your room number and language stay.`,
    resetAllBtn: "Reset all rooms (for teachers)",
    resetAllDone: "Cleared this PC's 15 rooms, the trained model, and test mode.",
    resetAllConfirm1: "Reset data for all rooms (1–15)?",
    resetAllConfirm2: "This wipes the records of all 15 rooms stored on this PC (other PCs and the server are untouched). It can't be undone. Continue?",
    reassignBtn: "Reassign room (for teachers)",
    reassignConfirm1: "Reassign this PC's room? You'll return to the room selection screen.",
    reassignConfirm2: "Only the room lock is released — room data stays. Continue?",
    leaderboardLink: "Room leaderboard (for teachers) ↗",
  },
} as const;

// ━━━ 진입 화면 — 첫 방문 시 선생님이 배정한 방 번호를 한 번 고르면 잠긴다 ━━━
function RoomEntryScreen({ onSelect }: { onSelect: (room: string) => void }) {
  const lang = useLang();
  const c = COPY[lang];
  return (
    <main className="lab-page min-h-screen relative flex items-center justify-center px-6 py-12">
      {/* 이 화면은 LabShell 밖(로그인 전)이라 헤더가 없다 — 오른쪽 위 구석에 토글만 얹는다 */}
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
        <LangToggle />
      </div>
      <div className="w-full max-w-2xl text-center">
        <div className="flex items-center justify-center gap-2 font-extrabold text-g1 mb-6">
          <Sprout className="w-6 h-6 shrink-0" />
          <span className="text-base">{c.labName}</span>
        </div>
        <h1 className="text-3xl font-extrabold mb-2">
          {/* 좁은 화면에서 두 줄로 접힐 때 아랫줄이 더 길게 끊기도록 뒷부분을 묶는다 */}
          {c.entryHeading}
        </h1>
        <p className="text-sm text-txt2 mb-8">{c.entrySub}</p>
        <div className="grid grid-cols-5 gap-3 max-w-md mx-auto">
          {ROOMS.map((r) => (
            <button
              key={r}
              onClick={() => onSelect(r)}
              aria-label={c.roomAria(r)}
              className="h-16 rounded-2xl text-xl font-extrabold bg-bg-card border border-brd text-txt2 hover:border-g3 hover:text-g1 active:scale-[0.97] transition"
            >
              {r}
            </button>
          ))}
        </div>
        <p className="mt-8 text-xs text-txt3">{c.entryFoot}</p>
      </div>
    </main>
  );
}

export default function ControlHubPage() {
  const lang = useLang();
  const c = COPY[lang];
  const [room, setRoom] = useRoom();
  const state = useRoomState(room);
  const done = completedCount(state);

  // 학교 PC(키오스크·시크릿 모드 등)에서 localStorage 저장이 막힌 경우 안내
  const [storageLimited, setStorageLimited] = useState(false);
  // 「모든 방 초기화」는 지운 뒤 화면이 조용해서 눌렸는지 알 수 없었다 — 결과를 한 줄로 남긴다
  const [resetAllDone, setResetAllDone] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- isStorageLimited()는 localStorage 쓰기 프로브라 렌더 중 호출 불가, SSR 불일치 방지 위해 마운트 후 1회만 반영(설계 의도)
    setStorageLimited(isStorageLimited());
  }, []);

  // SSR/하이드레이션 중에는 방 값이 아직 없어(NO_ROOM) 진입 화면이 잘못 스치듯 보일 수
  // 있다 → 마운트 후에 진입 화면/허브를 결정한다.
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 하이드레이션 완료 후에만 잠긴 방 값을 신뢰할 수 있어 마운트 1회 게이트가 설계 의도
  useEffect(() => setMounted(true), []);

  // 방을 막 고른 직후에만 허브 제목으로 포커스를 옮긴다 (새로고침·직접 진입에는 건드리지 않는다)
  const hubHeadingRef = useRef<HTMLHeadingElement>(null);
  const justPicked = useRef(false);
  useEffect(() => {
    if (room && justPicked.current) {
      justPicked.current = false;
      hubHeadingRef.current?.focus();
    }
  }, [room]);
  if (!mounted) return <div className="lab-page min-h-screen" />;

  // 아직 방이 배정되지 않은 첫 방문 → 전용 진입 화면 (고르면 바로 허브로)
  //   고른 뒤에는 화면이 통째로 바뀌므로, 허브 제목으로 포커스를 옮기고 낭독에 싣는다
  //   (아래 hubHeadingRef·justPicked). 안 하면 포커스가 <body> 로 날아가고 침묵만 남는다.
  if (!room)
    return (
      <RoomEntryScreen
        onSelect={(r) => {
          justPicked.current = true;
          setRoom(r);
        }}
      />
    );

  return (
    <LabShell
      right={
        <>
          <RoomBadge room={room} />
          <TeacherCheckButton room={room} state={state} />
          <Link
            href="/control/quiz"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-g1 bg-white border-2 border-g1 px-3.5 py-1.5 rounded-full whitespace-nowrap"
          >
            <Flag className="w-4 h-4" /> {c.quiz}
          </Link>
          <Link
            href="/control/app"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-white bg-g1 px-3.5 py-1.5 rounded-full"
          >
            <Smartphone className="w-4 h-4" /> {c.myApp}
          </Link>
        </>
      }
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      {/* 학교 PC 저장 제한 안내 (localStorage 차단 시에만 표시) */}
      {storageLimited && (
        <p className="mb-4 text-xs text-txt3 bg-bg-card rounded-xl px-4 py-2.5 shadow-sm">
          {c.storageLimited}
        </p>
      )}

      {/* 상단: 방 선택 + 진행도 */}
      <section className="bg-bg-card rounded-3xl p-6 lg:p-7 mb-7 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="max-w-[560px]">
            <h1
              ref={hubHeadingRef}
              tabIndex={-1}
              className="text-2xl font-extrabold mb-1.5 focus:outline-none"
            >
              {c.hubTitle}
            </h1>
            <p className="text-sm text-txt2 leading-relaxed">{c.hubDesc}</p>
            <p className="mt-2.5 text-xs font-bold text-txt3">{c.credit}</p>
          </div>
          <div className="w-full sm:w-[280px]">
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <span className="text-g1">{c.completion}</span>
              <span className="text-txt2">{done} / 4</span>
            </div>
            <div className="h-2.5 rounded-full bg-g5 overflow-hidden">
              <div
                className="h-full bg-g3 transition-all duration-500"
                style={{ width: `${(done / 4) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {/* 배정된 방 — 고정 표시 (학생용 변경 버튼 없음) */}
        <div className="mt-6 pt-5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="text-base font-extrabold text-g1">{c.roomLine(room)}</span>
          <span className="text-txt3">·</span>
          <span className="text-sm font-mono font-bold text-txt2">{c.boardLine(room)}</span>
          <span className="text-xs text-txt3">{c.roomFixedHint}</span>
        </div>
      </section>

      {/* 4개 스테이션 */}
      <section className="grid sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-8">
        {STATIONS.map((s) => {
          const on = state.stations[s.key].active;
          return (
            <Link
              key={s.key}
              href={s.href}
              className="group bg-bg-card rounded-3xl p-6 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition"
            >
              <div className="flex items-center justify-between mb-3">
                <s.Icon className="w-9 h-9 text-g1" />
                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                    on ? "bg-g3 text-g1" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  {on ? c.connected : c.notConnected}
                </span>
              </div>
              <p className="text-xs font-extrabold text-g1 mb-1">STEP {s.n}</p>
              <h2 className="text-lg font-extrabold mb-1.5">{s.title[lang]}</h2>
              <p className="text-sm text-txt3 whitespace-nowrap max-sm:whitespace-normal">{s.desc[lang]}</p>
              <span className="inline-block mt-4 text-sm font-bold text-g1 group-hover:translate-x-0.5 transition-transform">
                {c.open}
              </span>
            </Link>
          );
        })}
      </section>

      {/* 실습용 데이터베이스 개요 */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Database className="w-5 h-5 text-g1 shrink-0" />
          <h2 className="text-lg font-extrabold">{c.dbTitle}</h2>
          <span className="text-xs text-txt3">{c.dbHint}</span>
        </div>
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <SupabasePanel
            table="weather_cache"
            columns={[
              { key: "id", label: "id" },
              { key: "region", label: "region" },
              { key: "temp", label: "temp" },
              { key: "sky", label: "sky" },
            ]}
            rows={state.weather_cache}
            emptyHint={c.emptyWeather}
            maxRows={5}
            format={(k, v) => (k === "created_at" ? fmtTime(v, lang) : String(v ?? "—"))}
          />
          <SupabasePanel
            table="diagnoses"
            columns={[
              { key: "id", label: "id" },
              { key: "crop", label: "crop" },
              { key: "label", label: "label" },
              { key: "confidence", label: "conf" },
            ]}
            rows={state.diagnoses}
            emptyHint={c.emptyDiag}
            maxRows={5}
            format={(k, v) =>
              k === "confidence" ? `${v}%` : k === "created_at" ? fmtTime(v, lang) : String(v ?? "—")
            }
          />
          <SupabasePanel
            table="sensor_readings"
            columns={[
              { key: "id", label: "id" },
              { key: "device_id", label: "device" },
              { key: "temp", label: "temp" },
              { key: "hum", label: "hum" },
              { key: "soil", label: "soil" },
            ]}
            rows={state.sensor_readings}
            emptyHint={c.emptySensor}
            maxRows={5}
            format={(k, v) => (k === "created_at" ? fmtTime(v, lang) : String(v ?? "—"))}
          />
          <SupabasePanel
            table="camera_frames"
            columns={[
              { key: "id", label: "id" },
              { key: "file", label: "file" },
              { key: "note", label: "note" },
            ]}
            rows={state.camera_frames}
            emptyHint={c.emptyCamera}
            maxRows={5}
            format={(k, v) => (k === "created_at" ? fmtTime(v, lang) : String(v ?? "—"))}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {/* 학습 모델은 IndexedDB 에 따로 있다 — resetRoom 만으로는 남아서
              STEP 4 가 옛 모델을 집어 든다. resetRoomFully 가 둘 다 지운다. */}
          <button
            onClick={() => {
              const cc = COPY[getLang()];
              if (confirm(cc.resetRoomConfirm(room))) {
                void resetRoomFully(room);
              }
            }}
            className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2.5 hover:border-g3"
          >
            {c.resetRoomBtn}
          </button>
          <button
            onClick={() => {
              const cc = COPY[getLang()];
              if (confirm(cc.resetAllConfirm1) && confirm(cc.resetAllConfirm2)) {
                setResetAllDone(false);
                void resetAllRoomsFully().then(() => setResetAllDone(true));
              }
            }}
            className="text-xs font-bold text-txt3 px-3 py-2 hover:text-red"
          >
            {c.resetAllBtn}
          </button>
          <button
            onClick={() => {
              const cc = COPY[getLang()];
              if (confirm(cc.reassignConfirm1) && confirm(cc.reassignConfirm2)) {
                clearRoom();
              }
            }}
            className="text-xs font-bold text-txt3 px-3 py-2 hover:text-red"
          >
            {c.reassignBtn}
          </button>
          {/* 방별 리더보드는 학생 화면에서 떼어내 /teacher 로 옮겼다.
              여기에는 찾아갈 수 있게 조용한 링크만 남긴다 (표는 학생 화면에 그리지 않는다) */}
          <Link
            href="/teacher"
            className="text-xs font-bold text-txt3 px-3 py-2 hover:text-g1 underline underline-offset-2"
          >
            {c.leaderboardLink}
          </Link>
        </div>
        {resetAllDone && (
          <p role="status" className="mt-3 text-xs font-bold text-g1">
            ✓ {c.resetAllDone}
          </p>
        )}
      </section>
    </LabShell>
  );
}
