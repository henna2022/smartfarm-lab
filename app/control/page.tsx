"use client";

// ━━━ 실습실 허브 (PC 레이아웃) ━━━
import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import { ROOMS, Station, useRoom, useRoomState, completedCount, clearRoom } from "@/lib/sim";
import { resetRoomFully } from "@/lib/resetLocal";
import { roomUsesRipeness } from "@/lib/leafModelConstants";
import { diagCellText } from "./displayMaps";
import { useTestMode } from "@/lib/testMode";
import { LabShell, SupabasePanel, RoomBadge, LangToggle } from "./shared";
import { ProgressBadge, TeacherCheckButton } from "./teacherCheck";
import { getLang, useLang, fmtTime } from "@/lib/lang";
import {
  CloudSun,
  Search,
  Thermometer,
  Camera,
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

// STEP 2 를 익음 모드로 고른 방 — 카드 부제도 모드에 맞춘다
const YOLO_RIPENESS_DESC = { ko: "딸기 익음 판별 AI를 학습시켜요", en: "Train an AI to judge strawberry ripeness" };

const COPY = {
  ko: {
    labName: "스마트팜 실습실",
    entryHeading: (
      <>선생님이 알려준 <span className="inline-block">내 방 번호를 눌러 시작해요</span></>
    ),
    entrySub: "내 보드에 붙은 스티커 번호와 같아요. 한 번 고르면 이 PC에 고정돼요.",
    entryFoot: (
      <>
        잘못 골랐다면 선생님께 말해요. (선생님: /teacher 화면의 &lsquo;방 배정 다시 하기&rsquo; 또는
        주소 뒤에 <span className="inline-block">?room=번호)</span>
      </>
    ),
    roomAria: (r: string) => `${r}번 방`,
    hubTitle: "스마트팜 실습실",
    hubDesc: (
      <>아래 4단계를 직접 연결해 데이터를 모으고, <b className="text-g1">캡스톤</b>에서 규칙을
      써서 스마트팜이 스스로 판단하게 만들어요.</>
    ),
    credit: "본 교육 프로그램 제작 · 이주원",
    completion: "캡스톤까지",
    capstoneBtn: "캡스톤 시작 →",
    startStep: (n: number) => `STEP ${n} 시작 →`,
    nextBadge: "다음",
    roomLine: (room: string) => `${room}번 방`,
    boardLine: (room: string) => `보드 esp32-${room.padStart(2, "0")}`,
    roomFixedHint: "방 번호는 고정이에요. 바꿔야 하면 선생님께 말해요.",
    connected: "연결됨",
    notConnected: "미연결",
    open: "열기 →",
    quiz: "마무리 퀴즈",
    dbTitle: "실습용 데이터베이스",
    dbHint: "버튼을 누르면 이 PC의 실습용 테이블에 한 줄씩 쌓여요. 클라우드 데이터베이스는 STEP 3 실물 보드에서 봐요",
    emptyWeather: "STEP 1에서 날씨를 받아오면 채워져요.",
    emptyDiag: "STEP 2에서 진단하면 채워져요.",
    emptySensor: "STEP 3에서 측정값을 보내면 채워져요.",
    emptyCamera: "STEP 4에서 라이브를 켜면 채워져요.",
    resetRoomBtn: "↺ 이 방 초기화 (처음부터 다시)",
    // 화면에 안 보이는 것(인증키·변수 이름·학습한 모델)까지 지우므로 무엇이 사라지는지 적는다 —
    // 되돌릴 수 없는 조작이고, 확인은 한 번뿐이다.
    resetRoomConfirm: (room: string) =>
      `${room}번 방을 처음부터 다시 시작할까요?\n\n지웁니다. 4개 STEP 연결 상태와 표의 모든 행, STEP 1 인증키, STEP 2에서 학습한 모델, STEP 3 SQL·GPIO 기록, STEP 4 판정 코드 통과, 캡스톤 변수 이름 아홉 개와 만든 규칙 전부, 위저드 진행 위치.\n\n되돌릴 수 없어요. 지운 뒤에는 방 선택 화면으로 돌아가요. 이 PC의 테스트 모드도 꺼져요. 언어 설정은 그대로예요.`,
    leaderboardLink: "방별 리더보드 (선생님용) ↗",
  },
  en: {
    labName: "Smart Farm Lab",
    entryHeading: (
      <>Pick the <span className="inline-block">room number your teacher gave you</span></>
    ),
    entrySub: "It matches the sticker on your board. Once picked, it's locked to this PC.",
    entryFoot: (
      <>Picked wrong? Tell your teacher. (Teachers: use &lsquo;Reassign room&rsquo; on the /teacher screen, or
      add ?room=number to the address)</>
    ),
    roomAria: (r: string) => `Room ${r}`,
    hubTitle: "Smart Farm Lab",
    hubDesc: (
      <>Connect the 4 steps below to gather data, then write rules in the{" "}
      <b className="text-g1">capstone</b> so the farm decides for itself.</>
    ),
    credit: "Program created by Lee Juwon",
    completion: "To the capstone",
    capstoneBtn: "Start the capstone →",
    startStep: (n: number) => `Start STEP ${n} →`,
    nextBadge: "Next",
    roomLine: (room: string) => `Room ${room}`,
    boardLine: (room: string) => `Board esp32-${room.padStart(2, "0")}`,
    roomFixedHint: "Your room number is fixed. Ask your teacher if it needs to change.",
    connected: "Connected",
    notConnected: "Not connected",
    open: "Open →",
    quiz: "Final quiz",
    dbTitle: "Practice database",
    dbHint: "Each button press adds a row to these practice tables on this PC. The cloud database appears with the real board in STEP 3",
    emptyWeather: "This fills up once you fetch weather in STEP 1.",
    emptyDiag: "This fills up once you diagnose in STEP 2.",
    emptySensor: "This fills up once you send readings in STEP 3.",
    emptyCamera: "This fills up once you turn on live view in STEP 4.",
    resetRoomBtn: "↺ Reset this room (start over)",
    resetRoomConfirm: (room: string) =>
      `Start room ${room} over from the beginning?\n\nThis deletes: all four STEP connections and every table row, the STEP 1 API key, the model trained in STEP 2, STEP 3 SQL/GPIO records, the STEP 4 code gate, the nine capstone variable names and every rule you made, and your wizard position.\n\nIt can't be undone. Afterwards you return to the room selection screen, and test mode on this PC turns off. Your language stays.`,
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
  const next = STATIONS.find((s) => !state.stations[s.key].active);
  const testMode = useTestMode();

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
  const ripeness = roomUsesRipeness(room);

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
        </>
      }
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      {/* 학교 PC 저장 제한 안내는 LabShell의 StorageLimitedBanner가 모든 화면에서 보여준다 —
          이 화면(허브)만 마운트 시 1회 프로브하던 예전 방식은 세션 도중 저장이 막혀도
          다른 화면에는 안 뜨는 사각지대가 있었다. */}

      {/* 상단: 방 선택 + 진행도 */}
      <section className="bg-bg-card rounded-3xl p-6 lg:p-7 mb-7 shadow-sm">
        {/* 두 단: 왼쪽 글은 남는 폭을 다 쓰고, 오른쪽 280px 은 진행률·주 버튼.
            예전에는 글을 max-w-[560px] 로 묶어 첫 문단(592px)이 넓은 화면에서도 「스스로 /
            판단하게」로 꺾였고 가운데 약 300px 가 비었다 (2026-10-16 화면 점검). 이제 쓸 수 있는
            폭은 1024 에서 604px, 1280 이상 780px 이라 한 줄에 든다. lg 미만은 한 단으로 쌓는다. */}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
          <div className="min-w-0">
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
          <div className="min-w-0">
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
            {/* 허브의 주 버튼은 이 자리 하나 — 상태가 바뀌어도 자리가 같아 매번 찾지 않는다.
                예전에는 0~3/4 에 채운 버튼이 하나도 없어, 빈 허브에서 학생이 처음 보는 버튼이
                「테스트 모드」였다 (2026-10-16 화면 점검). 캡스톤 입구는 4/4 에 열린다. */}
            {done === 4 ? (
              <Link
                href="/control/app"
                className="mt-3 inline-flex items-center text-base font-extrabold text-white bg-g1 px-5 py-2.5 rounded-xl active:scale-[0.98] transition"
              >
                {c.capstoneBtn}
              </Link>
            ) : (
              next && (
                <Link
                  href={next.href}
                  className="mt-3 inline-flex items-center text-base font-extrabold text-white bg-g1 px-5 py-2.5 rounded-xl active:scale-[0.98] transition"
                >
                  {c.startStep(next.n)}
                </Link>
              )
            )}
            {/* 테스트 모드(/teacher 에서 켬)는 STEP 잠금과 같은 규칙으로 캡스톤 문도 연다 —
                리허설·화면 점검에서 4 STEP 을 거치지 않고 들어갈 보조 길 */}
            {testMode && done < 4 && (
              <Link
                href="/control/app"
                className="mt-3 ml-3 inline-flex items-center text-sm font-bold text-g1 underline underline-offset-2"
              >
                {c.capstoneBtn}
              </Link>
            )}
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
          // 다음에 할 STEP 은 테두리와 「다음」 배지만 — 채운 버튼은 위 주 버튼 하나뿐이다
          const isNext = next?.key === s.key;
          return (
            <Link
              key={s.key}
              href={s.href}
              className={`group bg-bg-card rounded-3xl p-6 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition ${
                isNext ? "ring-2 ring-g3" : ""
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <s.Icon className="w-9 h-9 text-g1" />
                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                    on ? "bg-g3 text-g1" : isNext ? "bg-g1 text-white" : "bg-[#F2F2EE] text-txt3"
                  }`}
                >
                  {on ? c.connected : isNext ? c.nextBadge : c.notConnected}
                </span>
              </div>
              <p className="text-xs font-extrabold text-g1 mb-1">STEP {s.n}</p>
              <h2 className="text-lg font-extrabold mb-1.5">{s.title[lang]}</h2>
              <p className="text-sm text-txt3 whitespace-nowrap max-sm:whitespace-normal">{(s.key === "yolo" && ripeness ? YOLO_RIPENESS_DESC : s.desc)[lang]}</p>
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
            headerLabel="STEP 1"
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
            headerLabel="STEP 2"
            columns={[
              { key: "id", label: "id" },
              { key: "crop", label: "crop" },
              { key: "label", label: "label" },
              { key: "confidence", label: "conf" },
            ]}
            rows={state.diagnoses}
            emptyHint={c.emptyDiag}
            maxRows={5}
            format={(k, v) => diagCellText(k, v, lang)}
          />
          <SupabasePanel
            table="sensor_readings"
            headerLabel="STEP 3"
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
            headerLabel="STEP 4"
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
                // 데이터를 지운 뒤 방 잠금도 푼다: 다음 반이 앉는 PC는 방 선택 화면부터
                //   다시 시작해야 하는데, 잠금이 남으면 지난 반의 방 번호로 곧장 허브가 떴다.
                //   (resetRoom 의 localStorage 정리는 첫 await 앞이라 clearRoom 보다 먼저 끝난다)
                void resetRoomFully(room);
                clearRoom();
              }
            }}
            className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2.5 hover:border-g3"
          >
            {c.resetRoomBtn}
          </button>
          {/* 「모든 방 초기화」·「방 배정 다시 하기」(선생님용)는 /teacher 로 옮겼다 —
              둘 다 서버가 아니라 이 PC의 localStorage 만 건드리는데, 학생 허브에 있으면
              서버 초기화(/teacher 의 「실습 데이터 초기화」)와 성격이 다르다는 게 한눈에 안 들어왔다.
              방별 리더보드도 같은 이유로 여기서는 찾아갈 수 있는 조용한 링크만 남긴다
              (표는 학생 화면에 그리지 않는다). */}
          <Link
            href="/teacher"
            className="text-xs font-bold text-txt3 px-3 py-2 hover:text-g1 underline underline-offset-2"
          >
            {c.leaderboardLink}
          </Link>
        </div>
      </section>
    </LabShell>
  );
}
