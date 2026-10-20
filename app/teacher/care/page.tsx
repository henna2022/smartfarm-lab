"use client";

// ━━━ 스마트팜 관리 (/teacher/care) — 수업 뒤에도 15대 식물을 돌보는 화면 (2026-10-20) ━━━
//   ▸ 방마다 지금 흙 수분·온습도·보드 상태·흙 수분 흐름·물 준 흔적을 한 장에 보고, 급한 방부터 줄 세운다.
//   ▸ 읽기 전용(anon GET 만). 물은 보드 앞에서 준다. 데이터 읽기·판정은 ./care.ts.
//   ▸ 휴대폰에 띄워 둘 화면이라 탭이 가려져 있는 동안은 새로 고치지 않는다.
import Link from "next/link";
import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { Droplets, Sprout, TriangleAlert } from "lucide-react";
import { eduConfigured, secondsSince, serverNow, type EduReading } from "@/lib/eduSupabase";
import { safeGet, safeSet } from "@/lib/sim";
import { useLang } from "@/lib/lang";
import { LangToggle } from "../../control/shared";
import {
  CARE_ROOMS,
  DEFAULT_THRESHOLD,
  RANGES,
  boardState,
  byUrgency,
  careStatus,
  fetchLatest,
  fetchSoilTrend,
  lastWatering,
  sampleTimes,
  type BoardState,
  type CareStatus,
  type RangeKey,
  type TrendPoint,
} from "./care";

// 지금 값 30초. 흐름 표본은 간격 경계(24시간 30분·7일 3시간)에 맞춰 두어, 경계가 바뀔 때만 다시 받는다
//   (그 사이에 받아도 같은 행만 온다). 5분은 경계가 지났는지 보는 주기일 뿐이다
const LATEST_MS = 30_000;
const TREND_CHECK_MS = 5 * 60_000;
const THRESHOLD_KEY = "dg_care_threshold";

const COPY = {
  ko: {
    labName: "스마트팜 실습실",
    badge: "선생님용",
    back: "수업 현황으로",
    title: "스마트팜 관리",
    desc: "15개 방의 흙 수분과 보드 상태입니다. 지금 값은 30초마다 새로 고칩니다. 흐름은 24시간 보기에서 30분, 7일 보기에서 3시간 간격의 표본입니다. 이 화면은 보기 전용이며 펌프를 움직이지 않습니다.",
    notConfigured: "교육용 데이터베이스가 설정되지 않은 빌드라 보드 값을 읽을 수 없습니다.",
    readFailed: "일부 방의 값을 읽지 못했습니다. 인터넷과 교육용 데이터베이스 상태를 확인해 주세요. 칸에는 마지막으로 받은 값이 남아 있습니다.",
    status: { water: "물 필요", sensor: "센서 확인", off: "보드 꺼짐", ok: "괜찮음" } as Record<CareStatus, string>,
    threshold: "물 필요 기준",
    thresholdValue: (n: number) => `흙 수분 ${n}% 미만`,
    range: "흐름 기간",
    rangeName: { day: "24시간", week: "7일" } as Record<RangeKey, string>,
    updated: (t: string) => `${t} 갱신`,
    room: (r: string) => `${r}번 방`,
    soil: "흙 수분",
    lastKnown: "마지막 값",
    airLine: (t: string, h: string) => `${t}°C · 습도 ${h}%`,
    board: {
      on: (a: string) => `켜짐 · ${a}`,
      quiet: (a: string) => `조용함 · ${a}`,
      off: (a: string) => `꺼짐 · ${a}`,
      never: "측정 기록 없음",
    } as Record<Exclude<BoardState, "never">, (a: string) => string> & { never: string },
    soilZero: "흙 0%: 센서가 흙에 꽂혀 있는지 확인",
    airMissing: "온습도 값 없음: 센서 선 확인",
    watered: (span: string, rise: number) => `물 준 흔적 ${span} (+${rise}%p)`,
    noWater: (r: string) => `최근 ${r} 안 물 준 흔적 없음`,
    noTrend: "흐름 기록 없음",
    trendLabel: (r: string, a: number, b: number) => `최근 ${r} 흙 수분 ${a}%에서 ${b}%`,
    ago: (s: number) =>
      s < 60 ? `${s}초 전` : s < 3600 ? `${Math.floor(s / 60)}분 전` : s < 86400 ? `${Math.floor(s / 3600)}시간 전` : `${Math.floor(s / 86400)}일 전`,
    start: (r: string) => `${r} 전`,
    now: "지금",
  },
  en: {
    labName: "Smart Farm Lab",
    badge: "Teacher",
    back: "Back to class status",
    title: "Farm care",
    desc: "Soil moisture and board status for the 15 rooms. Current values refresh every 30 seconds. Trends are sampled every 30 minutes (24 hours) or every 3 hours (7 days). This page is view only and never runs the pumps.",
    notConfigured: "This build has no practice database, so board values can't be read.",
    readFailed: "Some rooms couldn't be read. Check your internet and the practice database. Cards keep the last values received.",
    status: { water: "Needs water", sensor: "Check sensor", off: "Board off", ok: "OK" } as Record<CareStatus, string>,
    threshold: "Needs water below",
    thresholdValue: (n: number) => `soil ${n}%`,
    range: "Trend range",
    rangeName: { day: "24 hours", week: "7 days" } as Record<RangeKey, string>,
    updated: (t: string) => `Updated ${t}`,
    room: (r: string) => `Room ${r}`,
    soil: "Soil moisture",
    lastKnown: "last value",
    airLine: (t: string, h: string) => `${t}°C · humidity ${h}%`,
    board: {
      on: (a: string) => `On · ${a}`,
      quiet: (a: string) => `Quiet · ${a}`,
      off: (a: string) => `Off · ${a}`,
      never: "No readings yet",
    } as Record<Exclude<BoardState, "never">, (a: string) => string> & { never: string },
    soilZero: "Soil 0%: check the sensor is in the soil",
    airMissing: "No temperature or humidity: check the sensor wire",
    watered: (span: string, rise: number) => `Watered ${span} (+${rise}%p)`,
    noWater: (r: string) => `No watering in the last ${r}`,
    noTrend: "No trend data",
    trendLabel: (r: string, a: number, b: number) => `Soil moisture over the last ${r}, from ${a}% to ${b}%`,
    ago: (s: number) =>
      s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`,
    start: (r: string) => `${r} ago`,
    now: "Now",
  },
};

/** 「17:45」. 같은 날이 아니면 「10/18 17:45」 */
const hm = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const md = (ms: number) => `${new Date(ms).getMonth() + 1}/${new Date(ms).getDate()} `;
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
function when(ms: number): string {
  return (sameDay(ms, Date.now()) ? "" : md(ms)) + hm(ms);
}
/** 물 준 흔적 구간. 날이 바뀌면 끝에도 날짜를 붙인다(보드가 며칠 꺼져 있던 사이의 흔적) */
const waterSpan = (a: number, b: number) => `${when(a)}~${sameDay(a, b) ? "" : md(b)}${hm(b)}`;

const TONE: Record<CareStatus, { chip: string; text: string; mark: string }> = {
  water: { chip: "bg-[#FDECEA] text-red", text: "text-red", mark: "!" },
  sensor: { chip: "bg-[#FFF8E7] text-orange", text: "text-orange", mark: "?" },
  off: { chip: "bg-bg-main text-txt3", text: "text-txt3", mark: "-" },
  ok: { chip: "bg-g5 text-g1", text: "text-g1", mark: "●" },
};

function readThreshold(): number {
  const n = Number(safeGet(THRESHOLD_KEY));
  return Number.isFinite(n) && n >= 10 && n <= 80 ? n : DEFAULT_THRESHOLD;
}

export default function CarePage() {
  const lang = useLang();
  const c = COPY[lang];
  const configured = eduConfigured();
  const [latest, setLatest] = useState<Record<string, EduReading | null>>({});
  const [trends, setTrends] = useState<Record<string, TrendPoint[]>>({});
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);
  const [range, setRange] = useState<RangeKey>("day");
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장된 기준은 마운트 뒤에만 읽을 수 있다(SSR 과 첫 렌더 일치)
  useEffect(() => setThreshold(readThreshold()), []);

  // 지금 값 — 탭이 가려져 있으면 건너뛰고, 다시 보이면 바로 한 번
  useEffect(() => {
    if (!configured) return;
    let alive = true;
    const tick = async () => {
      if (document.hidden) return;
      const got = await Promise.allSettled(CARE_ROOMS.map((r) => fetchLatest(r.deviceId)));
      if (!alive) return;
      setLatest((prev) => {
        const next = { ...prev };
        got.forEach((g, i) => {
          if (g.status === "fulfilled") next[CARE_ROOMS[i].deviceId] = g.value;
        });
        return next;
      });
      setFailed(got.some((g) => g.status === "rejected"));
      setNow(serverNow());
    };
    tick();
    const id = setInterval(tick, LATEST_MS);
    const onShow = () => !document.hidden && tick();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [configured]);

  // 흐름 — 기간마다 따로 담아 두어(키 「기간:보드」) 기간을 바꿔도 다른 기간의 선이 섞이지 않는다
  useEffect(() => {
    if (!configured) return;
    let alive = true;
    let doneEnd = 0; // 모든 방을 받은 마지막 경계 — 일부가 실패했으면 다음 확인 때 다시 받는다
    const tick = async () => {
      if (document.hidden) return;
      const at = serverNow();
      const end = sampleTimes(range, at).at(-1)!;
      if (end === doneEnd) return;
      const got = await Promise.allSettled(CARE_ROOMS.map((r) => fetchSoilTrend(r.deviceId, range, at)));
      if (!alive) return;
      setTrends((prev) => {
        const next = { ...prev };
        got.forEach((g, i) => {
          if (g.status === "fulfilled") next[`${range}:${CARE_ROOMS[i].deviceId}`] = g.value;
        });
        return next;
      });
      if (got.every((g) => g.status === "fulfilled")) doneEnd = end;
    };
    tick();
    const id = setInterval(tick, TREND_CHECK_MS);
    const onShow = () => !document.hidden && tick();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [configured, range]);

  const changeThreshold = (n: number) => {
    setThreshold(n);
    safeSet(THRESHOLD_KEY, String(n));
  };

  const cards = CARE_ROOMS.map(({ room, deviceId }) => {
    const last = latest[deviceId] ?? null;
    const age = last && now ? secondsSince(last.created_at, now) : null;
    const board = boardState(last, age);
    const status = careStatus(last, board, threshold);
    // 흐름 끝에 지금 값을 붙인다(표본은 최대 간격만큼 늦다). 꺼진 보드의 옛 값은 붙이지 않는다
    const points = [...(trends[`${range}:${deviceId}`] ?? [])];
    if (last?.soil != null && board !== "off" && board !== "never") points.push({ t: now, soil: last.soil });
    return { room, last, age, board, status, soil: last?.soil ?? null, points, water: lastWatering(points) };
  }).sort(byUrgency);

  const counts = (["water", "sensor", "off", "ok"] as CareStatus[]).map((s) => ({
    s,
    n: cards.filter((x) => x.status === s).length,
  }));
  const rangeName = c.rangeName[range];

  return (
    <div className="lab-page min-h-screen">
      <header className="border-b border-brd bg-white/85 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 max-sm:h-auto max-sm:py-2 flex flex-wrap sm:flex-nowrap items-center gap-4 max-sm:gap-x-2.5 max-sm:gap-y-1.5">
          <span className="flex items-center gap-2 font-extrabold text-g1">
            <Sprout className="w-5 h-5 shrink-0" />
            <span className="text-[15px] hidden sm:inline">{c.labName}</span>
          </span>
          <span className="text-sm font-bold text-white bg-g1 px-3.5 py-1.5 rounded-full whitespace-nowrap">{c.badge}</span>
          <div className="ml-auto flex items-center gap-3">
            <LangToggle />
            <Link href="/teacher" className="text-sm font-bold text-txt3 hover:text-g1 whitespace-nowrap">
              {c.back}
            </Link>
          </div>
        </div>
      </header>

      <main className="w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 [word-break:keep-all]">
        <h1 className="text-2xl font-extrabold mb-1.5 flex items-center gap-2">
          <Droplets className="w-6 h-6 text-g1 shrink-0" />
          {c.title}
        </h1>
        <p className="text-sm text-txt2 leading-relaxed mb-6">{c.desc}</p>

        {!configured ? (
          <p className="bg-bg-card rounded-2xl p-6 shadow-sm text-sm text-txt2 leading-relaxed">{c.notConfigured}</p>
        ) : (
          <>
            <section aria-label={c.title} className="bg-bg-card border border-brd rounded-2xl p-4 sm:p-5 shadow-sm flex flex-wrap items-center gap-x-6 gap-y-4">
              <ul className="grid grid-cols-2 min-[480px]:flex min-[480px]:flex-wrap gap-2 w-full xl:w-auto">
                {counts.map(({ s, n }) => (
                  <li key={s} className={`rounded-lg px-3 py-2 text-sm font-bold whitespace-nowrap ${TONE[s].chip}`}>
                    {TONE[s].mark} {c.status[s]} {n}
                  </li>
                ))}
              </ul>
              <label className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-3 gap-y-1.5 w-full sm:w-auto sm:flex-1 text-sm font-bold text-txt2">
                <span className="whitespace-nowrap">{c.threshold}</span>
                <input
                  type="range"
                  min={10}
                  max={80}
                  step={5}
                  value={threshold}
                  onChange={(e) => changeThreshold(Number(e.target.value))}
                  className="col-span-2 row-start-2 w-full sm:w-36 h-6 accent-g1 cursor-pointer"
                />
                <span className="whitespace-nowrap text-txt text-right">{c.thresholdValue(threshold)}</span>
              </label>
              <div role="group" aria-label={c.range} className="flex gap-1">
                {(Object.keys(RANGES) as RangeKey[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={range === k}
                    onClick={() => setRange(k)}
                    className={`rounded-xl px-3.5 py-2 text-sm font-bold whitespace-nowrap border-2 ${
                      range === k ? "border-g1 bg-g1 text-white" : "border-brd bg-white text-txt2"
                    }`}
                  >
                    {c.rangeName[k]}
                  </button>
                ))}
              </div>
              {now > 0 && <span className="ml-auto text-xs text-txt3 whitespace-nowrap">{c.updated(when(now))}</span>}
            </section>

            {failed && (
              <p role="status" className="mt-4 text-sm font-bold text-orange bg-[#FFF8E7] rounded-xl px-4 py-3 leading-relaxed flex items-start gap-1.5">
                <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{c.readFailed}</span>
              </p>
            )}

            <ul className="mt-5 flex flex-wrap gap-3 sm:gap-4">
              {cards.map((x, index) => {
                const tone = TONE[x.status];
                const stale = x.board === "off";
                if (x.status === "off") {
                  if (index > 0 && cards[index - 1].status === "off") return null;
                  return (
                    <li key="off-rooms" className="w-full min-w-0">
                      <ul
                        className="flex flex-wrap gap-1.5 sm:gap-3"
                        style={{
                          "--off-columns": Math.ceil(
                            cards.filter((card) => card.status === "off").length /
                            Math.ceil(cards.filter((card) => card.status === "off").length / 7),
                          ),
                        } as CSSProperties}
                      >
                        {cards.filter((card) => card.status === "off").map((card) => (
                          <li key={card.room} className="min-w-0 basis-[calc((100%-0.375rem)/2)] sm:basis-[calc((100%-1.5rem)/3)] lg:basis-[calc((100%-(var(--off-columns)-1)*0.75rem)/var(--off-columns))]">
                            <article aria-labelledby={`care-${card.room}`} className="h-full rounded-xl border border-brd bg-bg-card px-2 py-2 sm:p-4 shadow-sm">
                              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                                <h2 id={`care-${card.room}`} className="text-sm sm:text-base font-extrabold text-txt whitespace-nowrap">{c.room(card.room)}</h2>
                                <span className={`rounded-full px-1.5 py-0.5 sm:px-2 sm:py-1 text-xs font-bold ${TONE.off.chip}`}>
                                  {TONE.off.mark} {c.status.off}
                                </span>
                              </div>
                              <p className="mt-1 sm:mt-2 text-xs text-txt2 leading-snug sm:leading-relaxed">
                                {card.board === "never" ? c.board.never : c.board[card.board](c.ago(card.age ?? 0))}
                              </p>
                              {card.soil != null && (
                                <p className="mt-1 text-xs text-txt3 leading-snug sm:leading-relaxed">
                                  <span className="inline-block">{c.soil}</span> <span className="inline-block">({c.lastKnown})</span> <span className="inline-block font-mono font-bold tabular-nums">{card.soil}%</span>
                                </p>
                              )}
                            </article>
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                }
                return (
                  <li key={x.room} className="@container min-w-0 basis-full md:basis-[calc(50%-0.5rem)] xl:basis-[calc(33.333%-0.667rem)]">
                    <article aria-labelledby={`care-${x.room}`} className="h-full bg-bg-card rounded-2xl p-4 sm:p-5 shadow-sm border border-brd grid content-start gap-2 @[600px]:grid-cols-[260px_minmax(0,1fr)] @[600px]:gap-x-8">
                      <div className="min-w-0 grid grid-cols-2 content-start gap-x-3 gap-y-2">
                        <div className="col-span-2 flex flex-wrap items-center justify-between gap-2">
                          <h2 id={`care-${x.room}`} className="text-lg font-extrabold text-txt whitespace-nowrap">
                            {c.room(x.room)}
                          </h2>
                          <span className={`rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${tone.chip}`}>
                            {tone.mark} {c.status[x.status]}
                          </span>
                        </div>
                        <p className={`row-span-2 self-center ${stale ? "text-txt3" : tone.text}`}>
                          <span className="text-xs font-bold text-txt3 block">
                            {c.soil}
                            {stale && x.soil != null ? ` (${c.lastKnown})` : ""}
                          </span>
                          <span className="text-[52px] sm:text-6xl font-extrabold font-mono tracking-tight leading-none">{x.soil != null ? `${x.soil}%` : "-"}</span>
                        </p>
                        {x.last && (
                          <p className="self-end text-xs sm:text-sm text-txt2 leading-relaxed">
                            {c.airLine(String(x.last.temp ?? "-"), String(x.last.hum ?? "-")).split(" · ").map((part, i, all) => (
                              <Fragment key={i}>
                                {i > 0 && " "}
                                <span className="inline-block whitespace-nowrap">{part}{i < all.length - 1 ? " ·" : ""}</span>
                              </Fragment>
                            ))}
                          </p>
                        )}
                        <p className="text-xs sm:text-sm text-txt2 leading-relaxed">
                          {x.board === "never" ? c.board.never : c.board[x.board](c.ago(x.age ?? 0))}
                        </p>
                        {x.status === "sensor" && (
                          <p className="col-span-2 text-xs font-bold text-orange flex items-start gap-1 mt-1">
                            <TriangleAlert aria-hidden="true" className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{x.last?.soil === 0 || x.last?.soil == null ? c.soilZero : c.airMissing}</span>
                          </p>
                        )}
                      </div>
                      <div className="min-w-0 grid content-start gap-2 @[600px]:[&_figure]:mt-0 @[600px]:[&_svg]:h-32">
                        <Sparkline points={x.points} range={range} now={now} threshold={threshold} label={c} rangeName={rangeName} />
                        <p className="col-span-2 text-xs text-txt2 leading-relaxed">
                          {x.water
                            ? c.watered(waterSpan(x.water.from, x.water.to), x.water.rise)
                            : x.points.length > 0
                              ? c.noWater(rangeName)
                              : c.noTrend}
                        </p>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}

/** 흙 수분 흐름 — 0~100% 세로, 표본이 두 칸 넘게 비면(보드 꺼짐) 선을 끊는다. 점선은 물 필요 기준 */
function Sparkline({
  points,
  range,
  now,
  threshold,
  label,
  rangeName,
}: {
  points: TrendPoint[];
  range: RangeKey;
  now: number;
  threshold: number;
  label: (typeof COPY)["ko"] | (typeof COPY)["en"];
  rangeName: string;
}) {
  const W = 200;
  const H = 56;
  const span = RANGES[range].hours * 3_600_000;
  const step = RANGES[range].stepMin * 60_000;
  const x = (t: number) => ((t - (now - span)) / span) * W;
  const y = (s: number) => H - (s / 100) * H;
  const joined = (i: number) => i > 0 && i < points.length && points[i].t - points[i - 1].t <= step * 2;
  const at = (p: TrendPoint) => `${x(p.t).toFixed(1)},${y(p.soil).toFixed(1)}`;
  const d = points.map((p, i) => `${joined(i) ? "L" : "M"}${at(p)}`).join("");
  // 앞뒤가 다 끊긴 표본(잠깐 켜졌던 보드)은 선이 안 생기므로 점으로 찍는다
  const dots = points.filter((_, i) => !joined(i) && !joined(i + 1)).map((p) => `M${at(p)}l0.01,0`).join("");
  return (
    <figure className="col-span-2 min-w-0 mt-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="w-full h-16 sm:h-20 bg-bg-main rounded-lg overflow-visible"
        role="img"
        aria-label={points.length ? label.trendLabel(rangeName, points[0].soil, points[points.length - 1].soil) : label.noTrend}
      >
        <line x1={0} x2={W} y1={y(threshold)} y2={y(threshold)} stroke="#B45309" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        {d && <path d={d} fill="none" stroke="#0F4636" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {dots && <path d={dots} fill="none" stroke="#0F4636" strokeWidth={5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
      </svg>
      <figcaption className="flex justify-between text-xs text-txt3 mt-0.5">
        <span>{label.start(rangeName)}</span>
        <span>{label.now}</span>
      </figcaption>
    </figure>
  );
}
