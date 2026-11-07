"use client";

// ━━━ T-05 흙 수분 관리: 상태·흐름·시연 키트와 방별 물 주기 ━━━
import { useEffect, useRef, useState } from "react";
import { safeGet, safeSet } from "@/lib/sim";
import { ApiError, ErrorNote, errorMessage, InstitutionPage, jsonBody, PageTitle, request, secondary, type Institution } from "../_ui";
import { elapsed, overviewUrl, roomName, useTeacherPoll, type CareHistory, type Overview, type Room } from "../_overview";
function WaterCell({ institution, room }: { institution: string; room: number }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [until, setUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const inFlight = useRef(false);
  useEffect(() => {
    if (!until) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSeconds(left);
      if (!left) {
        setUntil(0);
        setMessage("다시 물을 줄 수 있습니다");
        setError(false);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [until]);
  async function water() {
    if (inFlight.current || seconds) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const d = await request<{ kit: string }>("/api/v2/teacher/water", jsonBody("POST", { institution, room }));
      setMessage(`물을 줬습니다 · ${d.kit}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "PUMP_COOLDOWN") {
        const wait = Math.max(0, Number(e.data.waitMs) || 0);
        setUntil(Date.now() + wait);
        setSeconds(Math.ceil(wait / 1000));
      } else {
        setError(true);
        setMessage(errorMessage(e, { BOARD_OFF: "키트가 꺼져 있어요", NO_KIT: "키트 없음" }));
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const result = seconds ? `${seconds}초 뒤 다시` : message;
  return (
    <div className="mt-4 min-w-0">
      <button
        onClick={water}
        disabled={busy || seconds > 0}
        aria-busy={busy}
        aria-label={`${room === 0 ? "시연 키트" : `${room}번 방`} 물 주기`}
        className={`${secondary} w-full text-sm`}
      >
        물 주기
      </button>
      <p role={error ? "alert" : "status"} className={`mt-2 min-h-5 text-xs [overflow-wrap:anywhere] ${error ? "text-red" : "text-label-neutral"}`}>
        {result}
      </p>
    </div>
  );
}
type CareState = "need" | "sensor" | "good" | "off" | "none";
const states: Record<CareState, { label: string; order: number; color: string }> = {
  need: { label: "물 필요", order: 0, color: "text-red" },
  sensor: { label: "센서 확인", order: 1, color: "text-orange" },
  good: { label: "괜찮음", order: 2, color: "text-primary-readable" },
  off: { label: "키트 꺼짐", order: 3, color: "text-label-neutral" },
  none: { label: "키트 없음", order: 4, color: "text-label-neutral" },
};
function careState(room: Room, now: string, threshold: number): CareState {
  if (room.kit === null) return "none";
  if (elapsed(now, room.lastAt) > 120_000) return "off";
  if (room.latest?.soil == null) return "sensor";
  return room.latest.soil < threshold ? "need" : "good";
}
function SoilGraph({
  history,
  now,
  range,
  threshold,
  room,
}: {
  history?: CareHistory["rooms"][number];
  now: string;
  range: "24h" | "7d";
  threshold: number;
  room: number;
}) {
  const end = Date.parse(now);
  const duration = range === "24h" ? 86_400_000 : 7 * 86_400_000;
  const start = end - duration;
  const x = (time: string) => 6 + Math.max(0, Math.min(1, (Date.parse(time) - start) / duration)) * 288;
  const y = (soil: number) => 72 - Math.max(0, Math.min(100, soil)) * 0.64;
  const segments: { t: string; soil: number }[][] = [];
  let segment: { t: string; soil: number }[] = [];
  for (const point of history?.series ?? []) {
    if (point.soil == null) {
      if (segment.length) segments.push(segment);
      segment = [];
    } else segment.push({ t: point.t, soil: point.soil });
  }
  if (segment.length) segments.push(segment);
  const count = segments.reduce((total, points) => total + points.length, 0);
  const watering = history?.watered ?? [];
  return (
    <figure className="mt-5">
      <svg
        viewBox="0 0 300 84"
        role="img"
        aria-label={`${roomName(room)} 흙 수분 흐름. 기준 ${threshold}%. 측정 ${count}개, 물 준 구간 ${watering.length}개.`}
        className="h-24 w-full rounded-lg bg-bg-alt"
      >
        <line x1="6" x2="294" y1={y(threshold)} y2={y(threshold)} stroke="currentColor" strokeDasharray="4 3" className="text-orange" />
        {segments.map((points, index) => (
          <g key={index}>
            <polyline
              points={points.map((point) => `${x(point.t)},${y(point.soil)}`).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="text-primary-readable"
            />
            {points.length === 1 && <circle cx={x(points[0].t)} cy={y(points[0].soil)} r="2.5" fill="currentColor" className="text-primary-readable" />}
          </g>
        ))}
        {watering.map((time, index) => (
          <circle key={`${time}-${index}`} cx={x(time)} cy="79" r="3" fill="currentColor" className="text-primary-readable" />
        ))}
      </svg>
      <figcaption className="mt-1 text-xs text-label-neutral">
        <span className="flex justify-between">
          <span>{range === "24h" ? "24시간 전" : "7일 전"}</span>
          <span>지금</span>
        </span>
        <span className="mt-2 block">
          {history ? (count ? (watering.length ? `물 준 구간 ${watering.length}개` : "") : "측정 기록 없음") : "흐름을 불러오는 중"}
        </span>
      </figcaption>
    </figure>
  );
}
function Care({ institution }: { institution: Institution }) {
  const [threshold, setThreshold] = useState(40);
  const [range, setRange] = useState<"24h" | "7d">("24h");
  const [storageNote, setStorageNote] = useState("");
  const overview = useTeacherPoll<Overview>(overviewUrl(institution.id), 30_000);
  const history = useTeacherPoll<CareHistory>(`/api/v2/teacher/care?institution=${encodeURIComponent(institution.id)}&range=${range}`, 30_000);
  useEffect(() => {
    const saved = safeGet("sfl_care_threshold");
    const value = Number(saved);
    if (saved !== null && Number.isFinite(value) && value >= 10 && value <= 80) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 이 PC에 저장한 물 필요 기준은 마운트 뒤 읽는다
      setThreshold(Math.round(value));
    }
  }, []);
  const rooms = (overview.data?.rooms ?? [])
    .map((room) => ({ room, state: careState(room, overview.data!.now, threshold) }))
    .sort((a, b) => states[a.state].order - states[b.state].order || a.room.room - b.room.room);
  const counts = rooms.reduce(
    (result, { state }) => {
      result[state] += 1;
      return result;
    },
    { need: 0, sensor: 0, good: 0, off: 0, none: 0 },
  );
  const historyByRoom = new Map(history.data?.rooms.map((r) => [r.room, r]));
  const reading = (value: number | null | undefined, unit: string) => (value == null ? "-" : `${Math.round(value * 10) / 10}${unit}`);
  return (
    <>
      <PageTitle title="흙 수분 관리">
        <span className="text-sm text-label-neutral">30초마다 갱신</span>
      </PageTitle>
      <div className="mb-6 space-y-3">
        <ErrorNote>{overview.error ? `${overview.error}${overview.data ? " 마지막으로 받은 측정값입니다." : ""}` : ""}</ErrorNote>
        <ErrorNote>{history.error ? `흐름: ${history.error}${history.data ? " 마지막으로 받은 흐름입니다." : ""}` : ""}</ErrorNote>
      </div>
      <section aria-label="흙 수분 기준과 요약" className="mb-6 rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
          <ul className="flex flex-wrap gap-2" aria-label="키트 상태 요약">
            {(["need", "sensor", "off", "good"] as const).map((state) => (
              <li key={state} className={`rounded-lg bg-bg-alt px-3 py-2 text-sm font-bold ${states[state].color}`}>
                {states[state].label} {overview.data ? counts[state] : "-"}
              </li>
            ))}
            {counts.none > 0 && <li className="rounded-lg bg-bg-alt px-3 py-2 text-sm font-bold text-label-neutral">키트 없음 {counts.none}</li>}
          </ul>
          <div className="flex w-full min-w-0 flex-wrap items-center gap-x-6 gap-y-3 xl:w-auto xl:flex-1">
            <div className="min-w-0 flex-1 basis-56">
              <label htmlFor="care-threshold" className="text-sm font-semibold">
                물 필요 기준 · 흙 수분 {threshold}% 미만
              </label>
              <input
                id="care-threshold"
                type="range"
                min={10}
                max={80}
                step={1}
                value={threshold}
                aria-valuetext={`${threshold}% 미만`}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  setThreshold(value);
                  setStorageNote(safeSet("sfl_care_threshold", String(value)) ? "" : "이 브라우저를 닫기 전까지만 기억합니다.");
                }}
                className="block min-h-11 w-full accent-primary-readable"
              />
            </div>
            <div className="flex gap-2" aria-label="흐름 기간">
              {(["24h", "7d"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={range === value}
                  onClick={() => setRange(value)}
                  className={`inline-flex min-h-10 items-center justify-center rounded-lg border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-readable ${range === value ? "border-primary-normal bg-primary-normal text-label-on-primary" : "border-line bg-surface text-label-normal hover:bg-fill-normal"}`}
                >
                  {value === "24h" ? "24시간" : "7일"}
                </button>
              ))}
            </div>
          </div>
        </div>
        {storageNote && (
          <p role="status" className="mt-2 text-sm text-label-neutral">
            {storageNote}
          </p>
        )}
      </section>
      {!overview.data && (
        <p role="status" className="py-5">
          {overview.error ? "측정값을 불러오지 못했습니다." : "불러오는 중입니다."}
        </p>
      )}
      <ul className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-4">
        {rooms.map(({ room, state }) => (
          <li key={room.room} className="min-w-0 rounded-xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold">{roomName(room.room)}</h2>
              <span className={`rounded-lg bg-bg-alt px-2 py-1 text-xs font-bold ${states[state].color}`}>{states[state].label}</span>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
              <div>
                <p className="text-xs text-label-neutral">흙 수분{state === "off" ? " (마지막 값)" : ""}</p>
                <p className={`text-3xl font-bold tabular-nums ${states[state].color}`}>{reading(room.latest?.soil, "%")}</p>
              </div>
              <div className="text-sm text-label-neutral">
                <p>온도 {reading(room.latest?.temp, "°C")}</p>
                <p className="mt-1">습도 {reading(room.latest?.hum, "%")}</p>
              </div>
            </div>
            {history.error && !history.data ? (
              <p className="mt-5 flex h-[136px] items-center justify-center rounded-lg bg-bg-alt text-sm text-label-neutral">흐름을 불러오지 못했습니다.</p>
            ) : (
              <SoilGraph history={historyByRoom.get(room.room)} now={overview.data!.now} range={range} threshold={threshold} room={room.room} />
            )}
            <WaterCell institution={institution.id} room={room.room} />
          </li>
        ))}
      </ul>
    </>
  );
}
export default function CarePage() {
  return (
    <InstitutionPage>
      {(i, me) =>
        me.operator ? (
          <>
            <PageTitle title="흙 수분 관리" />
            <ErrorNote>이 기관 권한이 없습니다.</ErrorNote>
          </>
        ) : (
          <Care institution={i} />
        )
      }
    </InstitutionPage>
  );
}
