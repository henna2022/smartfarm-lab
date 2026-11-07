"use client";

// ━━━ 스마트팜 관리 (/teacher/care) — 수업 뒤에도 15대 식물을 돌보는 화면 (2026-10-20) ━━━
//   ▸ 방마다 지금 흙 수분·온습도·보드 상태·흙 수분 흐름·물 준 흔적을 한 장에 보고, 급한 방부터 줄 세운다.
//   ▸ 읽기는 anon GET. 물 주기는 테스트 모드 기기에서 /api/device 로(서버가 꺼진 보드는 거절, EDU_PUMP_LOCK 이면
//     테스트 모드만). 데이터 읽기·판정은 ./care.ts.
//   ▸ 휴대폰에 띄워 둘 화면이라 탭이 가려져 있는 동안은 새로 고치지 않는다.
import Link from "next/link";
import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { Droplets, Sprout, TriangleAlert } from "lucide-react";
import { DeviceApiError, eduConfigured, secondsSince, serverNow, startDevicePump, type EduReading } from "@/lib/eduSupabase";
import { markPumpSent, pumpReadyAt, pumpWaitLeftMs } from "@/lib/pumpClock";
import { pumpRunMs } from "@/lib/automation";
import { safeGet, safeSet } from "@/lib/sim";
import { useTestMode } from "@/lib/testMode";
import { useLang } from "@/lib/lang";
import { LangToggle, TestModeBanner } from "../../control/shared";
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
// 보드 쿨다운 55초는 물이 나오기 시작한 순간부터 세고, 명령이 닿기까지 실측 최대 45초가 걸린다.
// 요청 시각부터 120초를 두어야 두 번째 명령이 보드에서 조용히 건너뛰어지지 않는다.
const CARE_GAP_MS = 120_000;
const WARN_OVER = 20; // 흙 수분이 기준보다 이만큼(%p) 이상 높으면 확인창에 알린다

type PumpNote = { busy?: boolean; ok?: boolean; text: string; testLink?: boolean };

const COPY = {
  ko: {
    labName: "스마트팜 실습실",
    badge: "선생님용",
    back: "수업 현황으로",
    title: "스마트팜 관리",
    desc: "15개 방의 흙 수분과 보드 상태입니다. 지금 값은 30초마다 새로 고칩니다. 흐름은 24시간 보기에서 30분, 7일 보기에서 3시간 간격의 표본입니다.",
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
    pumpButton: (r: string) => `물 주기 (${pumpRunMs(r) / 1000}초)`,
    pumpBusy: "보내는 중",
    pumpChecking: "확인 중",
    recheckFailed: "지금 값을 다시 읽지 못해 보내지 않았습니다. 인터넷을 확인하고 다시 눌러 주세요.",
    pumpConfirm: (r: string, soil: number | null, ago: string, th: number) =>
      [
        `${r}번 방에 ${pumpRunMs(r) / 1000}초 동안 물을 줍니다.`,
        soil != null && `지금 흙 수분 ${soil}% (${ago} 측정)`,
        soil != null && soil >= th + WARN_OVER && `흙 수분이 물 필요 기준(${th}%)보다 ${WARN_OVER}%p 이상 높습니다.`,
        !soil && "흙 수분 값이 없거나 0%라 흙 상태를 알 수 없습니다.",
        "보낼까요?",
      ].filter(Boolean).join("\n"),
    pumpSent: (r: string) => `급수 명령을 보냈습니다. 보드가 가져가면 ${pumpRunMs(r) / 1000}초 동안 물을 줍니다. 2분쯤 뒤 흙 수분이 오르지 않았으면 물이 나가지 않은 것이니 다시 눌러 주세요.`,
    pumpWait: (t: string) => `${t}부터 다시 누를 수 있습니다.`,
    pumpWaiting: "기다리는 중",
    quietHint: "보드 응답이 늦어 물 주기를 잠시 감췄습니다. 30초 뒤 다시 확인합니다.",
    noDevice: "보드 정보를 찾지 못했습니다. 보드 설정을 확인해 주세요.",
    boardOff: "보드가 2분 넘게 측정값을 보내지 않아 물을 주지 않았습니다. 보드 전원과 WiFi, 온습도 센서 선을 확인해 주세요.",
    checkFailed: "보드 상태를 확인하지 못해 보내지 않았습니다. 잠시 뒤 다시 눌러 주세요.",
    locked: "테스트 모드가 꺼져 있어 보내지 않았습니다.",
    cooldown: (s: number) => `이 방은 방금 물을 받았습니다. ${s}초 뒤에 다시 눌러 주세요.`,
    rateLimited: "요청이 잦습니다. 1분 뒤에 다시 눌러 주세요.",
    pumpUnknown: "명령이 전달됐는지 확인하지 못했습니다. 2분쯤 뒤 흙 수분이 오르지 않았으면 다시 눌러 주세요.",
    testHint: "물 주기 버튼은 테스트 모드를 켠 기기에서만 나타납니다.",
    testLink: "테스트 모드 켜기",
  },
  en: {
    labName: "Smart Farm Lab",
    badge: "Teacher",
    back: "Back to class status",
    title: "Farm care",
    desc: "Soil moisture and board status for the 15 rooms. Current values refresh every 30 seconds. Trends are sampled every 30 minutes (24 hours) or every 3 hours (7 days).",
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
    pumpButton: (r: string) => `Water (${pumpRunMs(r) / 1000} s)`,
    pumpBusy: "Sending",
    pumpChecking: "Checking",
    recheckFailed: "Couldn't re-read the current value, so nothing was sent. Check your internet and press again.",
    pumpConfirm: (r: string, soil: number | null, ago: string, th: number) =>
      [
        `Water room ${r} for ${pumpRunMs(r) / 1000} seconds.`,
        soil != null && `Soil moisture now ${soil}% (measured ${ago})`,
        soil != null && soil >= th + WARN_OVER && `Soil moisture is already at least ${WARN_OVER} points above the needs-water level (${th}%).`,
        !soil && "No soil reading or 0%, so the soil state is unknown.",
        "Send?",
      ].filter(Boolean).join("\n"),
    pumpSent: (r: string) => `Watering command sent. The board waters for ${pumpRunMs(r) / 1000} seconds when it picks it up. If soil moisture hasn't risen in about 2 minutes, no water went out, so press again.`,
    pumpWait: (t: string) => `You can press again from ${t}.`,
    pumpWaiting: "Waiting",
    quietHint: "Watering is hidden while the board responds slowly. Checking again in 30 seconds.",
    noDevice: "Couldn't find this board's info. Check the board setup.",
    boardOff: "The board hasn't sent readings for over 2 minutes, so it didn't water. Check its power, WiFi and temperature sensor wire.",
    checkFailed: "Couldn't check the board, so nothing was sent. Try again shortly.",
    locked: "Test mode is off, so nothing was sent.",
    cooldown: (s: number) => `This room was just watered. Try again in ${s} s.`,
    rateLimited: "Too many requests. Try again in a minute.",
    pumpUnknown: "Couldn't confirm the command was delivered. If soil moisture hasn't risen in about 2 minutes, press again.",
    testHint: "Watering buttons appear only on a device with test mode on.",
    testLink: "Turn on test mode",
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
  water: { chip: "bg-error-bg text-red", text: "text-red", mark: "!" },
  sensor: { chip: "bg-warning-bg text-orange", text: "text-orange", mark: "?" },
  off: { chip: "bg-bg-alt text-label-alternative", text: "text-label-alternative", mark: "-" },
  ok: { chip: "bg-sub-normal text-inverse-bg", text: "text-inverse-bg", mark: "●" },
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
  const testOn = useTestMode();
  const [pumpNote, setPumpNote] = useState<Record<string, PumpNote>>({});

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

  // 같은 브라우저의 다른 창에서 물을 주면 이 창의 2분 잠금도 바로 맞춘다(다른 기기 사이는 서버 쿨다운 55초뿐)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key?.startsWith("dg_pumpat:")) setNow(serverNow());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // 2분 잠금이 풀리는 순간 한 번 다시 그린다(30초 갱신을 기다리지 않게)
  useEffect(() => {
    if (!now) return;
    const left = CARE_ROOMS.map((r) => pumpWaitLeftMs(r.room, CARE_GAP_MS)).filter((ms) => ms > 0);
    if (left.length === 0) return;
    const t = setTimeout(() => setNow(serverNow()), Math.min(...left) + 100);
    return () => clearTimeout(t);
  }, [now, pumpNote]);

  const changeThreshold = (n: number) => {
    setThreshold(n);
    safeSet(THRESHOLD_KEY, String(n));
  };

  const water = async (room: string, deviceId: string) => {
    const note = (n: PumpNote | null) =>
      setPumpNote((p) => {
        const next = { ...p };
        if (n) next[room] = n;
        else delete next[room];
        return next;
      });
    note({ busy: true, text: c.pumpChecking });
    // 확인창 직전에 그 방 값을 다시 읽는다. 가려져 있던 휴대폰을 켠 직후나 30초 갱신 사이에는 카드가 옛 값이라,
    // 그 값으로 묻으면 이미 젖은 흙에 「기준보다 높음」 경고 없이 보낸다
    const last = await fetchLatest(deviceId).catch(() => undefined);
    if (last === undefined) return note({ text: c.recheckFailed });
    const at = serverNow();
    const age = last ? secondsSince(last.created_at, at) : null;
    setLatest((p) => ({ ...p, [deviceId]: last }));
    setNow(at);
    // 그새 켜짐(50초 안)이 아니게 됐으면 보내지 않는다. 카드가 조용함·꺼짐으로 바뀌어 버튼도 사라진다
    if (boardState(last, age) !== "on") return note(null);
    if (!window.confirm(c.pumpConfirm(room, last!.soil, c.ago(age ?? 0), threshold))) return note(null);
    note({ busy: true, text: c.pumpBusy });
    try {
      // 200 인데 바뀐 행이 없으면(devices 에 그 보드가 없음) 아무 명령도 저장되지 않았다
      if (!(await startDevicePump(deviceId))) return note({ text: c.noDevice });
      markPumpSent(room);
      note({ ok: true, text: c.pumpSent(room) });
    } catch (e) {
      const err = e instanceof DeviceApiError ? e : null;
      if (err?.code === "BOARD_OFF") note({ text: c.boardOff });
      else if (err?.code === "CHECK_FAILED") note({ text: c.checkFailed });
      else if (err?.code === "PUMP_LOCKED" || err?.code === "TEACHER_ONLY") note({ text: c.locked, testLink: true });
      else if (err?.code === "PUMP_COOLDOWN") note({ text: c.cooldown(Math.ceil((err.waitMs ?? 55_000) / 1000)) });
      else if (err?.code === "RATE_LIMITED") note({ text: c.rateLimited });
      else {
        // 네트워크·시간 초과·상류 오류: 명령이 나갔는지 알 수 없으니 나간 것으로 보고 2분 잠근다
        markPumpSent(room);
        note({ text: c.pumpUnknown });
      }
    }
  };

  const cards = CARE_ROOMS.map(({ room, deviceId }) => {
    const last = latest[deviceId] ?? null;
    const age = last && now ? secondsSince(last.created_at, now) : null;
    const board = boardState(last, age);
    const status = careStatus(last, board, threshold);
    // 흐름 끝에 지금 값을 붙인다(표본은 최대 간격만큼 늦다). 꺼진 보드의 옛 값은 붙이지 않는다
    const points = [...(trends[`${range}:${deviceId}`] ?? [])];
    if (last?.soil != null && board !== "off" && board !== "never") points.push({ t: now, soil: last.soil });
    return { room, deviceId, last, age, board, status, soil: last?.soil ?? null, points, water: lastWatering(points) };
  }).sort(byUrgency);

  const counts = (["water", "sensor", "off", "ok"] as CareStatus[]).map((s) => ({
    s,
    n: cards.filter((x) => x.status === s).length,
  }));
  const activeCards = cards.filter((card) => card.status !== "off");
  const offCards = cards.filter((card) => card.status === "off");
  const rangeName = c.rangeName[range];

  return (
    <div className="lab-page min-h-screen">
      <header className="border-b border-line bg-surface sticky top-0 z-20">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 max-sm:h-auto max-sm:py-2 flex flex-wrap sm:flex-nowrap items-center gap-4 max-sm:gap-x-2.5 max-sm:gap-y-1.5">
          <span className="flex items-center gap-2 font-bold text-inverse-bg">
            <Sprout className="w-5 h-5 shrink-0" />
            <span className="text-sm hidden sm:inline">{c.labName}</span>
          </span>
          <span className="text-xs font-semibold text-label-on-primary bg-primary-normal px-3 py-1.5 rounded-lg whitespace-nowrap">{c.badge}</span>
          <div className="ml-auto flex items-center gap-3">
            <LangToggle />
            <Link href="/teacher" className="text-sm font-bold text-primary-readable hover:underline whitespace-nowrap">
              {c.back}
            </Link>
          </div>
        </div>
      </header>

      {/* 켜진 기기는 이 화면에서도 켜짐 표시와 끄기가 보여야 한다(/teacher 와 같은 띠) */}
      <TestModeBanner />

      <main className="w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 [word-break:keep-all]">
        <h1 className="text-2xl font-bold mb-1.5 flex items-center gap-2 text-label-strong">
          <Droplets className="w-6 h-6 text-inverse-bg shrink-0" />
          {c.title}
        </h1>
        <p className="text-xs font-medium text-label-neutral leading-relaxed mb-6">{c.desc}</p>

        {!configured ? (
          <p className="bg-surface rounded-xl p-5 border-r border-b border-line text-sm text-label-neutral leading-relaxed">{c.notConfigured}</p>
        ) : (
          <>
            <section aria-label={c.title} className="bg-surface rounded-xl p-5 border-r border-b border-line flex flex-wrap items-center gap-x-6 gap-y-4">
              <ul className="grid grid-cols-2 min-[480px]:flex min-[480px]:flex-wrap gap-2 w-full xl:w-auto">
                {counts.map(({ s, n }) => (
                  <li key={s} className={`rounded-lg px-3 py-2 text-sm font-bold whitespace-nowrap ${TONE[s].chip}`}>
                    {TONE[s].mark} {c.status[s]} {n}
                  </li>
                ))}
              </ul>
              <label className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-3 gap-y-1.5 w-full sm:w-auto sm:flex-1 text-sm font-bold text-label-neutral">
                <span className="whitespace-nowrap">{c.threshold}</span>
                <input
                  type="range"
                  min={10}
                  max={80}
                  step={5}
                  value={threshold}
                  onChange={(e) => changeThreshold(Number(e.target.value))}
                  className="col-span-2 row-start-2 w-full sm:w-36 h-6 accent-inverse-bg cursor-pointer"
                />
                <span className="whitespace-nowrap text-label-normal text-right">{c.thresholdValue(threshold)}</span>
              </label>
              <div role="group" aria-label={c.range} className="flex gap-1">
                {(Object.keys(RANGES) as RangeKey[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={range === k}
                    onClick={() => setRange(k)}
                    className={`min-h-10 rounded-lg px-3.5 py-2 text-sm font-semibold whitespace-nowrap border ${
                      range === k ? "border-primary-normal bg-primary-normal text-label-on-primary" : "border-line bg-surface text-label-neutral"
                    }`}
                  >
                    {c.rangeName[k]}
                  </button>
                ))}
              </div>
              {now > 0 && <span className="ml-auto text-xs text-label-alternative whitespace-nowrap">{c.updated(when(now))}</span>}
              {/* 첫 값을 받은 뒤에만 그린다: 테스트 모드 확인 전에 그렸다가 지우면 목록이 위로 튄다 */}
              {now > 0 && !testOn && (
                <p className="w-full min-w-0 border-t border-line pt-3 text-sm text-label-neutral leading-7">
                  {c.testHint}{" "}
                  <Link href="/teacher/test" className="inline-block font-bold text-primary-readable underline underline-offset-4 whitespace-nowrap">
                    {c.testLink}
                  </Link>
                </p>
              )}
            </section>

            {failed && (
              <p role="status" className="mt-4 text-sm font-bold text-orange bg-warning-bg rounded-xl px-4 py-3 leading-relaxed flex items-start gap-1.5">
                <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{c.readFailed}</span>
              </p>
            )}

            <ul className="mt-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3 sm:gap-4">
              {activeCards.map((x, index) => {
                const tone = TONE[x.status];
                const stale = x.board === "off";
                const note = pumpNote[x.room];
                const canWater = testOn && x.board === "on";
                // 마운트 뒤에만 잰다(now 가 0 이면 서버 렌더). 풀리는 순간은 위 타이머가 다시 그린다
                const waiting = now > 0 && pumpWaitLeftMs(x.room, CARE_GAP_MS) > 0;
                const statusText = [
                  note && !note.busy ? note.text : "",
                  canWater && waiting ? c.pumpWait(hm(pumpReadyAt(x.room, CARE_GAP_MS))) : "",
                  // 조용함(50~120초)은 버튼을 감춘다. 왜 없는지 한 줄로 알린다
                  testOn && x.board === "quiet" ? c.quietHint : "",
                ].filter(Boolean).join(" ");
                // 마지막 줄이 남는 열 없이 차게 한다. 혼자 한 줄을 다 쓰는 카드(md 홀수 · xl 3으로 나눠 1 남음)는
                // 버튼·그래프가 늘어나지 않게 안을 좌우로 나누고, xl 에서 2가 남으면 마지막 두 카드가 반씩(6열 중 3열) 쓴다.
                // 내부 열 간격 = 양쪽 패딩·테두리(42px) + 카드 간격(16px): 왼쪽은 일반 카드 내부와 같은 폭.
                const lastCard = index === activeCards.length - 1;
                const mdSpan = lastCard && activeCards.length % 2 === 1 ? "md:col-span-2 care-wide-md" : "";
                const xlSpan = lastCard && activeCards.length % 3 === 1
                  ? "xl:col-span-6 care-wide-xl care-three-xl"
                  : activeCards.length % 3 === 2 && index >= activeCards.length - 2 ? "xl:col-span-3" : "xl:col-span-2";
                return (
                  <li key={x.room} className={`group min-w-0 row-span-3 grid grid-rows-subgrid ${mdSpan} ${xlSpan}`}>
                    <article aria-labelledby={`care-${x.room}`} className="min-w-0 row-span-3 grid grid-rows-subgrid md:max-xl:group-[.care-wide-md]:grid-cols-2 md:max-xl:group-[.care-wide-md]:gap-x-[calc(2.5rem+2px+1rem)] xl:group-[.care-three-xl]:grid-cols-3 xl:group-[.care-wide-xl]:gap-x-[calc(2.5rem+2px+1rem)] bg-surface rounded-xl p-5 border-r border-b border-line">
                      <div className="min-w-0 grid grid-cols-2 content-start gap-x-3 gap-y-2 md:max-xl:group-[.care-wide-md]:col-start-1 md:max-xl:group-[.care-wide-md]:row-start-1 xl:group-[.care-wide-xl]:col-start-1 xl:group-[.care-wide-xl]:row-start-1">
                        <div className="col-span-2 flex flex-wrap items-center justify-between gap-2">
                          <h2 id={`care-${x.room}`} className="text-base font-bold text-label-strong whitespace-nowrap">
                            {c.room(x.room)}
                          </h2>
                          <span className={`rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${tone.chip}`}>
                            {tone.mark} {c.status[x.status]}
                          </span>
                        </div>
                        <p className={`row-span-2 self-center ${stale ? "text-label-alternative" : tone.text}`}>
                          <span className="text-xs font-bold text-label-alternative block">
                            {c.soil}
                            {stale && x.soil != null ? ` (${c.lastKnown})` : ""}
                          </span>
                          <span className="text-[52px] sm:text-6xl font-bold font-mono tracking-tight leading-none">{x.soil != null ? `${x.soil}%` : "-"}</span>
                        </p>
                        {x.last && (
                          <p className="self-end text-xs sm:text-sm text-label-neutral leading-relaxed">
                            {c.airLine(String(x.last.temp ?? "-"), String(x.last.hum ?? "-")).split(" · ").map((part, i, all) => (
                              <Fragment key={i}>
                                {i > 0 && " "}
                                <span className="inline-block whitespace-nowrap">{part}{i < all.length - 1 ? " ·" : ""}</span>
                              </Fragment>
                            ))}
                          </p>
                        )}
                        <p className="text-xs sm:text-sm text-label-neutral leading-relaxed">
                          {x.board === "never" ? c.board.never : c.board[x.board](c.ago(x.age ?? 0))}
                        </p>
                        {x.status === "sensor" && (
                          <p className="col-span-2 text-xs font-bold text-orange flex items-start gap-1 mt-1">
                            <TriangleAlert aria-hidden="true" className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{x.last?.soil === 0 || x.last?.soil == null ? c.soilZero : c.airMissing}</span>
                          </p>
                        )}
                      </div>
                      <div className="min-w-0 flex flex-col items-start gap-2 md:max-xl:group-[.care-wide-md]:col-start-1 md:max-xl:group-[.care-wide-md]:row-start-2 xl:group-[.care-wide-xl]:col-start-1 xl:group-[.care-wide-xl]:row-start-2">
                        {canWater && (
                          <button
                            type="button"
                            disabled={note?.busy || waiting}
                            onClick={() => water(x.room, x.deviceId)}
                            className={`w-full rounded-lg border border-inverse-bg px-4 text-sm font-semibold whitespace-nowrap inline-flex items-center justify-center gap-2 ${x.status === "water" ? "min-h-11 bg-primary-normal py-2 text-label-on-primary" : "min-h-11 bg-surface py-2 text-inverse-bg"} disabled:border-line disabled:bg-bg-alt disabled:text-label-alternative disabled:cursor-not-allowed`}
                          >
                            <Droplets aria-hidden="true" className="w-4 h-4 shrink-0" />
                            {note?.busy ? note.text : waiting ? c.pumpWaiting : c.pumpButton(x.room)}
                          </button>
                        )}
                        {(canWater || note || statusText) && (
                          <p role="status" className={`col-span-2 min-w-0 self-stretch mb-2 text-sm leading-6 empty:hidden ${note && !note.busy && !note.ok ? "rounded-lg bg-warning-bg px-3 py-2.5 font-bold text-orange" : "text-label-neutral"}`}>
                            {statusText}
                            {note?.testLink && (
                              <>
                                {" "}
                                <Link href="/teacher/test" className="inline-block font-bold text-primary-readable underline underline-offset-4 whitespace-nowrap">
                                  {c.testLink}
                                </Link>
                              </>
                            )}
                          </p>
                        )}
                      </div>
                      <div className="min-w-0 grid content-start gap-2 md:max-xl:group-[.care-wide-md]:col-start-2 md:max-xl:group-[.care-wide-md]:col-end-[-1] md:max-xl:group-[.care-wide-md]:row-start-1 md:max-xl:group-[.care-wide-md]:row-span-3 md:max-xl:group-[.care-wide-md]:content-center xl:group-[.care-wide-xl]:col-start-2 xl:group-[.care-wide-xl]:col-end-[-1] xl:group-[.care-wide-xl]:row-start-1 xl:group-[.care-wide-xl]:row-span-3 xl:group-[.care-wide-xl]:content-center">
                        <Sparkline points={x.points} range={range} now={now} threshold={threshold} label={c} rangeName={rangeName} />
                        <p className="col-span-2 text-xs text-label-neutral leading-relaxed">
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
            {offCards.length > 0 && (
              <ul
                className="mt-4 flex flex-wrap gap-1.5 sm:gap-3"
                style={{
                  "--off-columns": Math.ceil(
                    offCards.length /
                    Math.ceil(offCards.length / 7),
                  ),
                } as CSSProperties}
              >
                {offCards.map((card) => (
                  <li key={card.room} className="min-w-0 basis-[calc((100%-0.375rem)/2)] sm:basis-[calc((100%-1.5rem)/3)] lg:basis-[calc((100%-(var(--off-columns)-1)*0.75rem)/var(--off-columns))]">
                    <article aria-labelledby={`care-${card.room}`} className="h-full rounded-xl bg-surface p-5 border-r border-b border-line">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <h2 id={`care-${card.room}`} className="text-base font-bold text-label-strong whitespace-nowrap">{c.room(card.room)}</h2>
                        <span className={`rounded-full px-1.5 py-0.5 sm:px-2 sm:py-1 text-xs font-bold ${TONE.off.chip}`}>
                          {TONE.off.mark} {c.status.off}
                        </span>
                      </div>
                      <p className="mt-1 sm:mt-2 text-xs text-label-neutral leading-snug sm:leading-relaxed">
                        {card.board === "never" ? c.board.never : c.board[card.board](c.ago(card.age ?? 0))}
                      </p>
                      {card.soil != null && (
                        <p className="mt-1 text-xs text-label-alternative leading-snug sm:leading-relaxed">
                          <span className="inline-block">{c.soil}</span> <span className="inline-block">({c.lastKnown})</span> <span className="inline-block font-mono font-bold tabular-nums">{card.soil}%</span>
                        </p>
                      )}
                    </article>
                  </li>
                ))}
              </ul>
            )}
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
        className="w-full h-16 sm:h-20 bg-bg-alt rounded-lg overflow-visible"
        role="img"
        aria-label={points.length ? label.trendLabel(rangeName, points[0].soil, points[points.length - 1].soil) : label.noTrend}
      >
        <line x1={0} x2={W} y1={y(threshold)} y2={y(threshold)} className="stroke-orange" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        {d && <path d={d} fill="none" className="stroke-primary-readable" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {dots && <path d={dots} fill="none" className="stroke-primary-readable" strokeWidth={5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
      </svg>
      <figcaption className="flex justify-between text-xs text-label-alternative mt-0.5">
        <span>{label.start(rangeName)}</span>
        <span>{label.now}</span>
      </figcaption>
    </figure>
  );
}
