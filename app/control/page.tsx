"use client";

// ━━━ 실습실 허브 (PC 레이아웃) ━━━
import Link from "next/link";
import { useEffect, useState, useRef, useSyncExternalStore } from "react";
import { ROOMS, Station, TEACHER_ROOM, useRoom, useRoomState, completedCount, safeGet, wizardKey } from "@/lib/sim";
import { diagCellText, noteDisplay, REGION_EN, SKY_EN, WIZARD_LABELS, wizardLabel } from "./displayMaps";
import { LabShell, SupabasePanel, RoomBadge, LangToggle } from "./shared";
import { TeacherCheckButton } from "./teacherCheck";
import { useClassHours, useShortClass } from "@/lib/v2/classHours";
import { useLang, fmtTime, pick } from "@/lib/lang";
import {
  CloudSun,
  Search,
  Thermometer,
  Bot,
  Sprout,
  type LucideIcon,
} from "lucide-react";

import { CheckIcon, ArrowUpRightIcon, RefreshIcon, AiReviewIcon, FolderIcon, InboxIcon } from "./icons";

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
    title: { ko: "공공데이터 연결", en: "Open-data connection" },
    desc: { ko: "기상청 API로 날씨를 받아와요. 받아온 날씨는 weather_cache 테이블에 채워지고, 이후 단계에서 보드가 판단하는 재료가 돼요.", en: "Fetch weather from the public API into weather_cache. The board uses it to make decisions in later steps." },
  },
  {
    key: "transfer",
    href: "/control/transfer",
    n: 2,
    Icon: Search,
    title: { ko: "AI 비전 학습", en: "AI vision training" },
    desc: { ko: "잎 또는 딸기 AI를 골라 학습해요", en: "Choose a leaf or strawberry AI to train" },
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
    key: "auto",
    href: "/control/auto",
    n: 4,
    Icon: Bot,
    title: { ko: "캡스톤 자동화", en: "Capstone automation" },
    desc: { ko: "기준값대로 보드가 스스로 움직여요", en: "The board acts on thresholds" },
  },
];

const COPY = {
  ko: {
    labName: "스마트팜 실습실",
    entryHeading: (
      <>선생님이 알려준 <span className="inline-block">내 방 번호를 눌러 시작해요</span></>
    ),
    entrySub: "내 보드에 붙은 스티커 번호와 같아요.",
    entryFoot: "잘못 골랐다면 선생님께 말해요.",
    roomAria: (r: string) => `${r}번 방`,
    hubTitle: "스마트팜 실습실",
    hubDesc: (
      <>4단계를 연결해 보드가 스스로 판단하게 만들고, <b className="text-label-normal">AI 성능 대결</b>에서 내 AI를 겨뤄요.</>
    ),
    credit: "본 교육 프로그램 제작 · 이주원",
    completion: "AI 성능 대결까지",
    startStep: (n: number) => `STEP ${n} 시작 →`,
    nextBadge: "다음",
    roomLine: (room: string) => (room === TEACHER_ROOM ? "교사용 방" : `${room}번 방`),
    boardLine: (room: string) => `보드 esp32-${room.padStart(2, "0")}`,
    connected: "연결됨",
    notConnected: "미연결",
    open: "열기 →",
    quiz: "마무리 퀴즈",
    dbTitle: "실습용 데이터베이스",
    emptyWeather: "STEP 1에서 날씨를 받아오면 채워져요.",
    emptyDiag: "STEP 2에서 진단하면 채워져요.",
    emptySensor: "STEP 3에서 측정값을 보내면 채워져요.",
    emptyCamera: "STEP 2 끝에서 카메라로 판정하면 채워져요.",
    resetRoomBtn: "↺ 이 방 초기화 (처음부터 다시)",
    // 화면에 안 보이는 것(인증키·변수 이름·학습한 모델)까지 지우므로 무엇이 사라지는지 적는다 —
    // 되돌릴 수 없는 조작이고, 확인은 한 번뿐이다.
    resetRoomConfirm: (room: string) =>
      `${room}번 방을 처음부터 다시 시작할까요?\n\n지웁니다. 4개 STEP 연결 상태와 표의 모든 행, STEP 1 인증키, STEP 2에서 학습한 잎·딸기 모델, STEP 3 SQL·GPIO 기록, 위저드 진행 위치.\n\n되돌릴 수 없어요. 지운 뒤에는 방 선택 화면으로 돌아가요. 이 PC의 테스트 모드도 꺼져요.`,
    leaderboardLink: "방별 리더보드 (선생님용)",
  },
  en: {
    labName: "Smart Farm Lab",
    entryHeading: (
      <>Pick the <span className="inline-block">room number your teacher gave you</span></>
    ),
    entrySub: "It matches the sticker on your board.",
    entryFoot: "Picked wrong? Tell your teacher.",
    roomAria: (r: string) => `Room ${r}`,
    hubTitle: "Smart Farm Lab",
    hubDesc: (
      <>Connect the 4 steps so the board decides for itself, then test your AI in the <b className="text-label-normal">AI performance battle</b>.</>
    ),
    credit: "Program created by Lee Juwon",
    completion: "To the AI battle",
    startStep: (n: number) => `Start STEP ${n} →`,
    nextBadge: "Next",
    roomLine: (room: string) => (room === TEACHER_ROOM ? "Teacher room" : `Room ${room}`),
    boardLine: (room: string) => `Board esp32-${room.padStart(2, "0")}`,
    connected: "Connected",
    notConnected: "Not connected",
    open: "Open →",
    quiz: "Final quiz",
    dbTitle: "Practice database",
    emptyWeather: "This fills up once you fetch weather in STEP 1.",
    emptyDiag: "This fills up once you diagnose in STEP 2.",
    emptySensor: "This fills up once you send readings in STEP 3.",
    emptyCamera: "This fills up once you run the camera check at the end of STEP 2.",
    resetRoomBtn: "↺ Reset this room (start over)",
    resetRoomConfirm: (room: string) =>
      `Start room ${room} over from the beginning?\n\nThis deletes: all four STEP connections and every table row, the STEP 1 API key, the leaf and strawberry models trained in STEP 2, STEP 3 SQL/GPIO records, and your wizard position.\n\nIt can't be undone. Afterwards you return to the room selection screen, and test mode on this PC turns off.`,
    leaderboardLink: "Room leaderboard (for teachers)",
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
        <div className="flex items-center justify-center gap-2 font-bold text-label-normal mb-6">
          <Sprout className="w-6 h-6 shrink-0" />
          <span className="text-base">{c.labName}</span>
        </div>
        <h1 className="text-3xl font-bold mb-2">
          {/* 좁은 화면에서 두 줄로 접힐 때 아랫줄이 더 길게 끊기도록 뒷부분을 묶는다 */}
          {c.entryHeading}
        </h1>
        <p className="text-sm text-label-neutral mb-8">{c.entrySub}</p>
        <div className="grid grid-cols-5 gap-3 max-w-md mx-auto">
          {ROOMS.map((r) => (
            <button
              key={r}
              onClick={() => onSelect(r)}
              aria-label={c.roomAria(r)}
              className="h-16 rounded-xl text-xl font-bold bg-surface border border-line text-label-neutral hover:border-line hover:text-label-normal active:scale-[0.97] transition"
            >
              {r}
            </button>
          ))}
        </div>
        <p className="mt-8 text-xs text-label-alternative">{c.entryFoot}</p>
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

  // 아직 방이 배정되지 않은 첫 방문 → 방 선택 → 납품 작물로 바로 허브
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
  const current = next ?? STATIONS[3];
  const table = current.key === "weather" ? "weather_cache" : current.key === "transfer" ? "diagnoses" : "sensor_readings";
  const columns = {
    weather_cache: [{ key: "id", label: "id" }, { key: "region", label: "region" }, { key: "temp", label: "temp" }, { key: "sky", label: "sky" }],
    diagnoses: [{ key: "id", label: "id" }, { key: "crop", label: "crop" }, { key: "label", label: "label" }, { key: "confidence", label: "conf" }],
    sensor_readings: [{ key: "id", label: "id" }, { key: "device_id", label: "device" }, { key: "temp", label: "temp" }, { key: "hum", label: "hum" }, { key: "soil", label: "soil" }],
    camera_frames: [{ key: "id", label: "id" }, { key: "file", label: "file" }, { key: "note", label: "note" }],
  };
  return (
    <LabShell
      pageHeader={<p>{pick(lang, "대시보드", "Dashboard")}</p>}
      right={<><RoomBadge room={room} /><TeacherCheckButton room={room} state={state} /></>}
    >
      <div className="lab-dashboard">
        <section className="lab-hero">
          <div>
            <h1 ref={hubHeadingRef} tabIndex={-1} className="outline-none">{c.labName}</h1>
            <h2>{pick(lang, <>4단계 데이터 연결로<br />보드가 스스로 판단하게</>, <>Connect data in 4 steps<br />Let your board decide</>)}</h2>
            <p className="lab-hero-description">{pick(lang, <>데이터를 연결해 보드가 스스로 판단하게 만들어요.<br />AI 성능 대결에서 내 AI의 완성도를 겨룰 수 있어요.</>, <>Connect data so your board can decide for itself.<br />Put your AI to the test in the performance battle.</>)}</p>
          </div>
          <div className="lab-hero-bottom">
            <p>{pick(lang, "성능 대결까지", "To the AI battle")}</p>
            <div className="lab-hero-progress" aria-label={pick(lang, `${done}/4 완료`, `${done}/4 completed`)}>
              <span className="lab-progress-dots" aria-hidden="true">{[0, 1, 2, 3].map(i => <i key={i} className={`${i < done ? "filled" : ""} ${i === Math.max(0, done - 1) ? "active" : ""}`} />)}</span>
              <strong>{done} / 4</strong>
            </div>
            <Link href={next?.href ?? "/control/battle/intro"} className="lab-hero-cta">{next ? pick(lang, `STEP ${next.n} 시작하기`, `Start STEP ${next.n}`) : pick(lang, "FINAL 시작하기", "Start FINAL")}</Link>
          </div>
        </section>
        <div className="lab-dashboard-right">
          <section className="lab-overview">
            <h2>{pick(lang, "실습 현황", "Activity overview")}</h2>
            <div className="lab-station-cards">
              {STATIONS.map(station => {
                const on = state.stations[station.key].active;
                const here = next?.key === station.key;
                return <Link key={station.key} href={station.href} className={`lab-station-card ${on ? "is-done" : here ? "is-current" : "is-todo"}`}>
                  <div aria-disabled={!on && !here ? true : undefined}><small>STEP {station.n}</small><span className="lab-state-mark">{on ? <CheckIcon /> : here ? <ArrowUpRightIcon /> : station.key === "auto" ? <RefreshIcon /> : <station.Icon size={24} aria-hidden="true" />}</span></div>
                  <h3 aria-disabled={!on && !here ? true : undefined}>{station.title[lang]}</h3><span className="sr-only">{on ? c.connected : here ? c.nextBadge : c.notConnected}</span>
                </Link>;
              })}
              <Link href="/control/battle/intro" className={`lab-station-card ${done === 4 ? "is-current" : "is-todo"}`}>
                <div aria-disabled={done < 4 ? true : undefined}><small>FINAL</small><span className="lab-state-mark">{done === 4 ? <ArrowUpRightIcon /> : <AiReviewIcon />}</span></div><h3 aria-disabled={done < 4 ? true : undefined}>{pick(lang, "AI 성능 대결", "AI performance battle")}</h3>
              </Link>
            </div>
          </section>
          <div className="lab-dashboard-bottom">
            <section className="lab-current-step thin-scroll">
              <div className="lab-current-heading"><span className="lab-step-badge">{next ? `STEP ${next.n}` : "FINAL"}</span><h2>{next ? next.title[lang] : pick(lang, "AI 성능 대결", "AI performance battle")}</h2></div>
              <p className="lab-current-description">{next ? next.desc[lang] : pick(lang, "네 STEP을 연결했어요. AI 성능 대결에서 내 AI의 완성도를 겨뤄 보세요.", "All four steps are connected. Put your AI to the test in the performance battle.")}</p>
              {next ? <HubSubSteps room={room} station={next.key} sensorMode={state.stations.sensor.payload?.mode === "real" ? "real" : "virtual"} /> : <Link className="lab-hero-cta" href="/control/battle/intro">{pick(lang, "FINAL 시작하기", "Start FINAL")}</Link>}
            </section>
            <section className="lab-dashboard-data">
              <div className="lab-data-heading"><h2>{pick(lang, "만들어지는 데이터", "Data being created")}</h2><span className="lab-storage-chip">{pick(lang, "저장 위치 : 이 PC", "Saved on this PC")}</span></div>
              <p className="lab-data-folder"><FolderIcon />{table}</p>
              <div className="lab-data-frame thin-scroll">
                {state[table].length === 0 ? <div className="lab-data-empty"><InboxIcon aria-hidden="true" className="text-sub-muted" /><p aria-hidden="true" data-label={pick(lang, "아직 비어 있어요", "Nothing here yet")} className="text-sub-muted text-sm font-semibold" /><span className="sr-only">{pick(lang, "아직 비어 있어요", "Nothing here yet")}</span></div> :
                  <SupabasePanel table={table} columns={columns[table]} rows={state[table]} maxRows={5} showInsert={false} format={(key, value, row) => {
                    if (table === "diagnoses") return diagCellText(key, value, lang, row);
                    if (key === "created_at") return fmtTime(value, lang);
                    if (key === "note") return noteDisplay(lang, String(value ?? "-"));
                    if (lang === "en" && typeof value === "string" && (key === "sky" || key === "region")) return (key === "sky" ? SKY_EN : REGION_EN)[value] ?? value;
                    return String(value ?? "-");
                  }} />}
              </div>
            </section>
          </div>
        </div>
      </div>
    </LabShell>
  );
}

function subscribeHubProgress(check: () => void) {
  window.addEventListener("storage", check);
  window.addEventListener("focus", check);
  const timer = window.setInterval(check, 1000);
  return () => { window.removeEventListener("storage", check); window.removeEventListener("focus", check); window.clearInterval(timer); };
}

function HubSubSteps({ room, station, sensorMode }: { room: string; station: Station; sensorMode: "real" | "virtual" }) {
  const lang = useLang();
  const hours = useClassHours();
  const short = useShortClass(); // transfer/page.tsx 위저드와 같은 답
  const snapshot = useSyncExternalStore(subscribeHubProgress, () => {
    const variant = station === "sensor" ? (safeGet(`dg_sensormode:${room}`) === "virtual" ? "virtual" : sensorMode) : undefined;
    const ripeness = station === "transfer" && safeGet(`dg_transfer_task:${room}`) === "ripeness";
    const key = wizardKey(station, room, variant) + (ripeness ? ":ripeness" : "");
    return JSON.stringify({ key, variant, ripeness, raw: safeGet(key), sqlDone: safeGet(`dg_sqldone:${room}:${variant}`) === "1" });
  }, () => "{}");
  const saved = JSON.parse(snapshot) as { key?: string; variant?: string; ripeness?: boolean; raw?: string; sqlDone?: boolean };
  let position: { i?: number; done?: string[] } = {};
  try { position = JSON.parse(saved.raw ?? "{}") ?? {}; } catch { /* Corrupt saved progress starts at step one, just like StepWizard. */ }
  if (station === "auto") return <div className="lab-substep-list"><Link href="/control/auto" className="lab-substep-name is-current">{pick(lang, "자동화 규칙 · 밝기 · 습도 · 흙 수분", "Automation rules · Light · Humidity · Soil moisture")}</Link></div>;
  // STEP 2 목록은 transfer/page.tsx 위저드와 같은 규칙: 딸기·2시간판은 실험 단계 빼기, 파이썬은 4시간판 잎 모드만
  const keys = station === "sensor" ? saved.variant === "real" ? ["board", "lcd", "gpio", "measure", "control", "sql"] : ["power", "measure", "detective", "sql"] : Object.keys(WIZARD_LABELS[station]).filter(key => !((saved.ripeness || short) && ["quality", "threshold", "diagnose", "bias"].includes(key)) && (key !== "python" || (hours === 4 && !saved.ripeness)));
  const i = typeof position.i === "number" && Number.isFinite(position.i) ? Math.min(Math.max(0, Math.floor(position.i)), keys.length - 1) : 0;
  const doneKeys = Array.isArray(position.done) ? position.done : [];
  return <ol className="lab-substep-list">{keys.map((key, index) => {
    const status = index === i ? "is-current" : doneKeys.includes(key) ? "is-done" : "is-todo";
    return <li key={key} className="lab-substep-row" aria-current={index === i ? "step" : undefined} aria-disabled={status === "is-todo" ? true : undefined}>
      <span className={`lab-substep-number ${status}`}>{index + 1}</span><span className={`lab-substep-name ${status}`}>{wizardLabel(saved.key ?? wizardKey(station, room), key, lang)}{key === "sql" && saved.sqlDone ? " ✓" : ""}</span>
    </li>;
  })}</ol>;
}
