"use client";

// ━━━ 실습실 허브 (PC 레이아웃) ━━━
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ROOMS,
  Station,
  useRoom,
  useRoomState,
  resetRoom,
  clearRoom,
  completedCount,
  isStorageLimited,
} from "@/lib/sim";
import {
  eduConfigured,
  fetchRoomScores,
  type RoomScoreRow,
} from "@/lib/eduSupabase";
import {
  LabShell,
  SupabasePanel,
  RoomBadge,
  ProgressBadge,
  TeacherCheckButton,
  fmtTime,
} from "./shared";
import {
  CloudSun,
  Search,
  Thermometer,
  Camera,
  Smartphone,
  Database,
  Flag,
  Sprout,
  Trophy,
  type LucideIcon,
} from "lucide-react";

const STATIONS: {
  key: Station;
  href: string;
  n: number;
  Icon: LucideIcon;
  title: string;
  desc: string;
}[] = [
  {
    key: "weather",
    href: "/control/weather",
    n: 1,
    Icon: CloudSun,
    title: "공공데이터 날씨 연결",
    desc: "기상청 API로 날씨를 받아와요",
  },
  {
    key: "yolo",
    href: "/control/yolo",
    n: 2,
    Icon: Search,
    title: "AI 비전 학습",
    desc: "병해충 찾는 AI를 학습시켜요",
  },
  {
    key: "sensor",
    href: "/control/sensor",
    n: 3,
    Icon: Thermometer,
    title: "IoT 센서 연결",
    desc: "센서 값을 실시간으로 보내요",
  },
  {
    key: "camera",
    href: "/control/camera",
    n: 4,
    Icon: Camera,
    title: "카메라(영상) 연결",
    desc: "작물을 보는 카메라를 연결해요",
  },
];

// ━━━ 진입 화면 — 첫 방문 시 선생님이 배정한 방 번호를 한 번 고르면 잠긴다 ━━━
function RoomEntryScreen({ onSelect }: { onSelect: (room: string) => void }) {
  return (
    <main className="lab-page min-h-screen flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-2xl text-center">
        <div className="flex items-center justify-center gap-2 font-extrabold text-g1 mb-6">
          <Sprout className="w-6 h-6 shrink-0" />
          <span className="text-base">스마트팜 실습실</span>
        </div>
        <h1 className="text-3xl font-extrabold mb-2">
          {/* 좁은 화면에서 두 줄로 접힐 때 아랫줄이 더 길게 끊기도록 뒷부분을 묶는다 */}
          선생님이 알려준 <span className="inline-block">내 방 번호를 눌러 시작해요</span>
        </h1>
        <p className="text-sm text-txt2 mb-8">
          내 보드에 붙은 스티커 번호와 같아요. 한 번 고르면 이 PC에 고정돼요.
        </p>
        <div className="grid grid-cols-5 gap-3 max-w-md mx-auto">
          {ROOMS.map((r) => (
            <button
              key={r}
              onClick={() => onSelect(r)}
              aria-label={`${r}번 방`}
              className="h-16 rounded-2xl text-xl font-extrabold bg-bg-card border border-brd text-txt2 hover:border-g3 hover:text-g1 active:scale-[0.97] transition"
            >
              {r}
            </button>
          ))}
        </div>
        <p className="mt-8 text-xs text-txt3">
          잘못 골랐다면 선생님께 말해요. (선생님: 허브의 ‘방 배정 다시 하기’ 또는 주소 뒤에
          ?room=번호)
        </p>
      </div>
    </main>
  );
}

// ━━━ 방별 리더보드 (선생님용) — room_scores 를 10초 폴링으로 읽는 접이식 표 ━━━
//   ▸ 각 방이 STEP 2 홀드아웃 평가에서 낸 최고 검증 정확도 (실측치 upsert).
//   ▸ 기본은 접힘 — 학생 화면에서 눈에 띄지 않게 하고, 선생님이 펼쳐서 본다.
//   ▸ room_scores 테이블이 없는 DB(migration-003 이전)나 네트워크 순단이면
//     fetchRoomScores 가 null 을 돌려준다 — 오류 UI 없이 빈 안내만 보여준다.
function TeacherLeaderboard() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<RoomScoreRow[] | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const tick = async () => {
      const r = await fetchRoomScores();
      // null(미설치·순단)은 조용히 무시 — 마지막으로 받은 표를 그대로 둔다
      if (alive && r) setRows(r);
    };
    tick();
    const id = setInterval(tick, 10_000); // 펼쳐져 있는 동안만 폴링
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [open]);

  // 교육용 Supabase 미설정 빌드에서는 아예 그리지 않는다 (죽은 UI 방지)
  if (!eduConfigured()) return null;

  const scored = (rows ?? []).filter((r) => r.val_acc != null);

  return (
    <section className="mt-8">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-2 text-sm font-bold text-txt2 border border-brd rounded-xl px-4 py-2.5 hover:border-g3"
      >
        <Trophy className="w-4 h-4 text-g1 shrink-0" />
        방별 리더보드 (선생님용)
        <span className="text-txt3 font-normal">{open ? "접기" : "펼치기"}</span>
      </button>

      {open && (
        <div className="mt-3 bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
          <p className="text-xs text-txt3 mb-3">
            각 방이 STEP 2 홀드아웃 평가에서 낸 최고 검증 정확도예요. 10초마다 새로
            고쳐요.
          </p>
          {scored.length === 0 ? (
            <p className="text-sm text-txt3 py-4">
              아직 올라온 기록이 없어요. 방에서 홀드아웃 평가를 마치면 최고 기록이
              여기에 올라와요.
            </p>
          ) : (
            <div className="overflow-x-auto thin-scroll">
              <table className="w-full text-sm max-w-xl">
                <thead>
                  <tr className="text-txt3 bg-[#F7F7F4]">
                    <th className="text-left font-semibold px-3 py-2">순위</th>
                    <th className="text-left font-semibold px-3 py-2">방</th>
                    <th className="text-left font-semibold px-3 py-2">검증 정확도</th>
                    <th className="text-left font-semibold px-3 py-2">표본 수</th>
                    <th className="text-left font-semibold px-3 py-2 whitespace-nowrap">
                      갱신 시각
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {scored.map((r, i) => (
                    <tr key={r.room} className={`border-t border-brd ${i === 0 ? "bg-g5" : ""}`}>
                      <td className="px-3 py-2 font-mono font-bold text-txt3">{i + 1}</td>
                      <td className="px-3 py-2 font-extrabold text-txt2 whitespace-nowrap">
                        {r.room}번 방
                      </td>
                      <td
                        className={`px-3 py-2 font-mono font-extrabold ${
                          i === 0 ? "text-g1" : "text-txt2"
                        }`}
                      >
                        {(r.val_acc! * 100).toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 font-mono text-txt2">
                        {r.samples != null ? `${r.samples}장` : "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-txt3 whitespace-nowrap">
                        {fmtTime(r.updated_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function ControlHubPage() {
  const [room, setRoom] = useRoom();
  const state = useRoomState(room);
  const done = completedCount(state);

  // 학교 PC(키오스크·시크릿 모드 등)에서 localStorage 저장이 막힌 경우 안내
  const [storageLimited, setStorageLimited] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- isStorageLimited()는 localStorage 쓰기 프로브라 렌더 중 호출 불가, SSR 불일치 방지 위해 마운트 후 1회만 반영(설계 의도)
    setStorageLimited(isStorageLimited());
  }, []);

  // SSR/하이드레이션 중에는 방 값이 아직 없어(NO_ROOM) 진입 화면이 잘못 스치듯 보일 수
  // 있다 → 마운트 후에 진입 화면/허브를 결정한다.
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 하이드레이션 완료 후에만 잠긴 방 값을 신뢰할 수 있어 마운트 1회 게이트가 설계 의도
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="lab-page min-h-screen" />;

  // 아직 방이 배정되지 않은 첫 방문 → 전용 진입 화면 (고르면 바로 허브로)
  if (!room) return <RoomEntryScreen onSelect={setRoom} />;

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
            <Flag className="w-4 h-4" /> 마무리 퀴즈
          </Link>
          <Link
            href="/control/app"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-white bg-g1 px-3.5 py-1.5 rounded-full"
          >
            <Smartphone className="w-4 h-4" /> 내 앱
          </Link>
        </>
      }
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      {/* 학교 PC 저장 제한 안내 (localStorage 차단 시에만 표시) */}
      {storageLimited && (
        <p className="mb-4 text-xs text-txt3 bg-bg-card rounded-xl px-4 py-2.5 shadow-sm">
          ⚠️ 이 PC는 저장이 제한되어 새로고침하면 진행이 사라질 수 있어요
        </p>
      )}

      {/* 상단: 방 선택 + 진행도 */}
      <section className="bg-bg-card rounded-3xl p-6 lg:p-7 mb-7 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="max-w-[560px]">
            <h1 className="text-2xl font-extrabold mb-1.5">스마트팜 실습실</h1>
            <p className="text-sm text-txt2 leading-relaxed">
              아래 4단계를 직접 연결해서 <b className="text-g1">나만의 스마트팜 앱</b>을
              완성해요. 연습용 공간이라 마음껏 눌러봐도 괜찮아요.
            </p>
            <p className="mt-2.5 text-xs font-bold text-txt3">
              본 교육 프로그램 제작 · 이주원
            </p>
          </div>
          <div className="w-full sm:w-[280px]">
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <span className="text-g1">내 앱 완성도</span>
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
          <span className="text-base font-extrabold text-g1">{room}번 방</span>
          <span className="text-txt3">·</span>
          <span className="text-sm font-mono font-bold text-txt2">
            보드 esp32-{room.padStart(2, "0")}
          </span>
          <span className="text-xs text-txt3">
            방 번호는 고정이에요. 바꿔야 하면 선생님께 말해요.
          </span>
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
                  {on ? "연결됨" : "미연결"}
                </span>
              </div>
              <p className="text-xs font-extrabold text-g1 mb-1">STEP {s.n}</p>
              <h2 className="text-lg font-extrabold mb-1.5">{s.title}</h2>
              <p className="text-sm text-txt3 whitespace-nowrap max-sm:whitespace-normal">{s.desc}</p>
              <span className="inline-block mt-4 text-sm font-bold text-g1 group-hover:translate-x-0.5 transition-transform">
                열기 →
              </span>
            </Link>
          );
        })}
      </section>

      {/* 실습용 데이터베이스 개요 */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Database className="w-5 h-5 text-g1 shrink-0" />
          <h2 className="text-lg font-extrabold">실습용 데이터베이스</h2>
          <span className="text-xs text-txt3">
            버튼을 누르면 데이터가 이 테이블들로 전송돼요
          </span>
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
            emptyHint="STEP 1에서 날씨를 받아오면 채워져요."
            maxRows={5}
            format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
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
            emptyHint="STEP 2에서 진단하면 채워져요."
            maxRows={5}
            format={(k, v) =>
              k === "confidence" ? `${v}%` : k === "created_at" ? fmtTime(v) : String(v ?? "—")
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
            emptyHint="STEP 3에서 측정값을 보내면 채워져요."
            maxRows={5}
            format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
          />
          <SupabasePanel
            table="camera_frames"
            columns={[
              { key: "id", label: "id" },
              { key: "file", label: "file" },
              { key: "note", label: "note" },
            ]}
            rows={state.camera_frames}
            emptyHint="STEP 4에서 라이브를 켜면 채워져요."
            maxRows={5}
            format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              if (confirm(`${room}번 방의 실습 데이터를 모두 지울까요?`)) resetRoom(room);
            }}
            className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2.5 hover:border-g3"
          >
            ↺ 이 방 초기화 (처음부터 다시)
          </button>
          <button
            onClick={() => {
              if (
                confirm("모든 방(1~15번)의 데이터를 초기화할까요?") &&
                confirm("15개 방의 모든 학생 기록이 삭제됩니다. 정말 진행할까요?")
              ) {
                ROOMS.forEach((r) => resetRoom(r));
              }
            }}
            className="text-xs font-bold text-txt3 px-3 py-2 hover:text-red"
          >
            모든 방 초기화 (선생님용)
          </button>
          <button
            onClick={() => {
              if (
                confirm("이 PC의 방 배정을 다시 할까요? 방 선택 화면으로 돌아갑니다.") &&
                confirm(
                  "방 잠금만 풀립니다. 방 데이터는 남아 있어요. 정말 진행할까요?"
                )
              ) {
                clearRoom();
              }
            }}
            className="text-xs font-bold text-txt3 px-3 py-2 hover:text-red"
          >
            방 배정 다시 하기 (선생님용)
          </button>
        </div>

        {/* 방별 리더보드 — 선생님용 접이식 (학생 화면에서는 접혀 있어 눈에 안 띈다) */}
        <TeacherLeaderboard />
      </section>
    </LabShell>
  );
}
