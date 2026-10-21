"use client";

// ━━━ 캡스톤 ④·⑤ — 자동 스마트팜 대결 (병해 대결 · 생육 대결) ━━━
//   ②에서 쓴 규칙으로 가상 하우스를 돌려 점수를 낸다(farmSim.ts). 계산은 버튼을 누르는 순간
//   끝나고, 그래프만 6초에 걸쳐 그린다. 끝나면 점수를 선생님 순위표(room_farm_scores)에 올린다.
//   ▸ 실물 보드는 건드리지 않는다 — 실물 연동(RealActuatorBridge)과 완전히 따로다.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  LineChart, Line, XAxis, YAxis, ResponsiveContainer, CartesianGrid, ReferenceLine,
} from "recharts";
// TEACHER_ROOM: 0번 방 없앤 뒤(2026-10-21, lib/sim isRoomId) 닿지 않는 분기, 무해해 남김
import { TEACHER_ROOM, type RoomState } from "@/lib/sim";
import { roomUsesRipeness } from "@/lib/leafModelConstants";
import { eduConfigured, postFarmScore } from "@/lib/eduSupabase";
import { roomToken, setRoomToken } from "@/lib/roomToken";
import { useLang, type Lang } from "@/lib/lang";
import { runFarm, modelSkill, rankable, DEFAULT_SKILL, MIN_RANK_PER_CLASS, SCENARIOS, type BattleKind, type FarmResult } from "./farmSim";
import { Bug, Sprout, Play, Trophy } from "lucide-react";

const PLAY_MS = 6000;
const FRAMES = 60;

const pct = (v: number) => `${Math.round(v * 100)}%`;
const num = (v: number, lang: Lang) => v.toLocaleString(lang === "en" ? "en-US" : "ko-KR");
/** 「720 L · −2,160원」 — 비용이 0이면 「· −0원」을 붙이지 않는다 */
const withCost = (base: string, cost: number, lang: Lang) => (cost > 0 ? `${base} · −${won(cost, lang)}` : base);
const won = (v: number, lang: Lang) =>
  lang === "en" ? `₩${v.toLocaleString("en-US")}` : `${v.toLocaleString("ko-KR")}원`;

const COPY = {
  ko: {
    title: "자동 스마트팜 대결",
    intro: "②의 규칙이 가상 하우스(딸기 100포기)를 1시간마다 움직여요. 모든 방이 같은 날씨예요.",
    noRules: "먼저 ②에서 규칙을 써요.",
    model: (s: ReturnType<typeof modelSkill>, ripe: boolean) =>
      s.tests === 0
        ? `STEP 2 시험 기록이 없어 기본값(탐지 ${pct(DEFAULT_SKILL.detect)} · 오경보 ${pct(DEFAULT_SKILL.falseAlarm)})을 써요.`
        : `카메라 판정은 내 STEP 2 모델의 가장 최근 시험 성적을 따라요(판단보류는 못 알아본 것으로 셈). ${ripe ? "익은 딸기" : "병해"} 탐지 ${pct(s.detect)} · 오경보 ${pct(s.falseAlarm)} (시험 ${s.tests}장, 판단보류 ${s.holds}장)` +
          (ripe ? ` · 병해 탐지는 기본값 ${pct(DEFAULT_SKILL.detect)}` : ""),
    battles: {
      disease: {
        title: "④ 병해 대결 · 가상 7일",
        story: "가을비가 사흘 와요. 습도가 85%를 넘으면 잿빛곰팡이병이 빠르게 번져요.",
        run: "병해 대결 시작",
      },
      growth: {
        title: "⑤ 생육 대결 · 가상 30일",
        story: "더운 날, 비 오는 날, 흙이 빨리 마르는 날이 섞여 있어요. 점수는 가상 순수익이에요.",
        run: "생육 대결 시작",
      },
    },
    rerun: "다시 돌리기",
    playing: (d: number, total: number) => `가상 ${d}일째 / ${total}일`,
    stale: "규칙이 바뀌었어요. 다시 돌려요.",
    posted: "선생님 화면 순위표에 올렸어요.",
    practice: `연습 점수예요. STEP 2 시험 사진이 종류마다 ${MIN_RANK_PER_CLASS}장 이상 있어야 순위표에 올라가요.`,
    noCode: "위 「자리 코드」를 넣고 다시 돌리면 순위표에 올라가요.",
    diseaseScore: (n: number) => `${n}점`,
    growthScore: won,
    rows: {
      healthy: "병 없이 지킨 포기",
      infected: "병든 포기",
      lost: "잃은 포기",
      lostOrSick: "병들거나 잃은 포기",
      falseVisits: "헛걸음(병 없는데 부름)",
      firstCatch: "병을 처음 찾은 때",
      harvest: "수확",
      revenue: "매출",
      water: "물",
      power: "전기(LED·환기팬)",
      visits: "헛걸음 인건비",
      hot: "30°C 넘은 시간",
      dry: "흙이 마른 시간(30% 아래)",
    },
    plants: (n: number) => `${n}포기`,
    times: (n: number) => `${n}번`,
    hours: (n: number) => `${n}시간`,
    catchAt: (t: number | null) => (t === null ? "못 찾음" : `${Math.floor(t / 24) + 1}일째 ${t % 24}시`),
    kg: (kg: number, q: number) => `${kg} kg · 품질 ${q}%`,
    chartTemp: "하우스 안 온도 (°C)",
    chartPct: "습도 · 토양수분 · 병든 포기 (%)",
    legend: { temp: "온도", hum: "습도", soil: "토양수분", sick: "병든 포기" },
    day: (d: number) => `${d}일`,
  },
  en: {
    title: "Automated farm battle",
    intro: "Your rules from step 2 run a virtual greenhouse (100 strawberry plants) every hour. Every room gets the same weather.",
    noRules: "Write a rule in step 2 first.",
    model: (s: ReturnType<typeof modelSkill>, ripe: boolean) =>
      s.tests === 0
        ? `No STEP 2 test record, so defaults are used (detect ${pct(DEFAULT_SKILL.detect)} · false alarm ${pct(DEFAULT_SKILL.falseAlarm)}).`
        : `The camera follows my STEP 2 model's latest test (a held judgment counts as not detected). ${ripe ? "Ripe" : "Disease"} detection ${pct(s.detect)} · false alarm ${pct(s.falseAlarm)} (${s.tests} test photos, ${s.holds} held)` +
          (ripe ? ` · disease detection uses the default ${pct(DEFAULT_SKILL.detect)}` : ""),
    battles: {
      disease: {
        title: "4 Disease battle · 7 virtual days",
        story: "Three days of autumn rain. Above 85% humidity, gray mold spreads fast.",
        run: "Start disease battle",
      },
      growth: {
        title: "5 Growth battle · 30 virtual days",
        story: "Hot days, rainy days and days when the soil dries fast. The score is virtual net profit.",
        run: "Start growth battle",
      },
    },
    rerun: "Run again",
    playing: (d: number, total: number) => `Virtual day ${d} / ${total}`,
    stale: "Your rules changed. Run it again.",
    posted: "Posted to the teacher's ranking.",
    practice: `Practice score. It goes on the ranking once STEP 2 tested at least ${MIN_RANK_PER_CLASS} photos of each kind.`,
    noCode: "Enter the seat code above and run again to post to the ranking.",
    diseaseScore: (n: number) => `${n} pts`,
    growthScore: won,
    rows: {
      healthy: "Plants kept healthy",
      infected: "Sick plants",
      lost: "Plants lost",
      lostOrSick: "Sick or lost plants",
      falseVisits: "Wasted visits (no disease)",
      firstCatch: "Disease first found",
      harvest: "Harvest",
      revenue: "Sales",
      water: "Water",
      power: "Power (LED · fan)",
      visits: "Wasted-visit labor",
      hot: "Hours above 30°C",
      dry: "Hours of dry soil (below 30%)",
    },
    plants: (n: number) => `${n}`,
    times: (n: number) => `${n}`,
    hours: (n: number) => `${n} h`,
    catchAt: (t: number | null) => (t === null ? "Not found" : `Day ${Math.floor(t / 24) + 1}, ${t % 24}:00`),
    kg: (kg: number, q: number) => `${kg} kg · quality ${q}%`,
    chartTemp: "Greenhouse temperature (°C)",
    chartPct: "Humidity · soil moisture · sick plants (%)",
    legend: { temp: "Temp", hum: "Humidity", soil: "Soil", sick: "Sick plants" },
    day: (d: number) => `D${d}`,
  },
} as const;

const TICK = { fontSize: 12, fill: "var(--color-txt3)" } as const;
const MARGIN = { top: 6, right: 8, bottom: 0, left: 0 } as const;
const LINE = {
  temp: "var(--color-orange)",
  hum: "var(--color-blue)",
  soil: "var(--color-g2)",
  sick: "var(--color-red)",
} as const;

function BattleCharts({ result, shown, lang }: { result: FarmResult; shown: number; lang: Lang }) {
  const c = COPY[lang];
  const data = useMemo(
    () => result.series.map((p, i) => ({ x: i / 24, ...p })),
    [result]
  );
  const ticks = Array.from({ length: result.days + 1 }, (_, d) => d).filter(
    (d) => result.days <= 7 || d % 5 === 0
  );
  const xAxis = (
    <XAxis
      dataKey="x"
      type="number"
      domain={[0, result.days]}
      ticks={ticks}
      tick={TICK}
      tickFormatter={(v: number) => (v === 0 ? "" : c.day(v))}
    />
  );
  const slice = data.slice(0, shown);
  const legend = (k: keyof typeof LINE, dash?: string) => (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <svg width="18" height="6" aria-hidden="true">
        <line x1="0" y1="3" x2="18" y2="3" stroke={LINE[k]} strokeWidth="2.5" strokeDasharray={dash} />
      </svg>
      {c.legend[k]}
    </span>
  );
  // 그래프는 결과 목록과 같은 내용을 그림으로 보여 줄 뿐이라 보조기기에는 감춘다
  // (recharts 의 키보드 접근 층도 끈다 — 감춘 영역 안에 초점이 들어가면 안 된다)
  return (
    <div aria-hidden="true" className="grid min-w-0 gap-4 lg:grid-cols-2">
      <figure className="min-w-0 rounded-xl border border-brd bg-bg-card p-3 sm:p-4">
        <figcaption className="mb-3 min-h-12 text-sm font-medium leading-6 text-txt2">{c.chartTemp}</figcaption>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={slice} margin={MARGIN} accessibilityLayer={false}>
            <CartesianGrid strokeDasharray="3 3" />
            {xAxis}
            <YAxis tick={TICK} width={28} domain={[0, 45]} ticks={[0, 15, 30, 45]} />
            <ReferenceLine y={30} stroke={LINE.sick} strokeDasharray="4 3" />
            <Line dataKey="temp" stroke={LINE.temp} strokeWidth={1.8} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </figure>
      <figure className="min-w-0 rounded-xl border border-brd bg-bg-card p-3 sm:p-4">
        <figcaption className="mb-3 min-h-12 flex flex-wrap gap-x-3 gap-y-1 text-sm font-medium leading-6 text-txt2">
          <span className="w-full">{c.chartPct}</span>
          {legend("hum")}
          {legend("soil", "5 3")}
          {legend("sick")}
        </figcaption>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={slice} margin={MARGIN} accessibilityLayer={false}>
            <CartesianGrid strokeDasharray="3 3" />
            {xAxis}
            <YAxis tick={TICK} width={28} domain={[0, 100]} ticks={[0, 40, 85, 100]} />
            <ReferenceLine y={85} stroke={LINE.hum} strokeDasharray="4 3" />
            <ReferenceLine y={40} stroke={LINE.soil} strokeDasharray="4 3" />
            <Line dataKey="hum" stroke={LINE.hum} strokeWidth={1.8} dot={false} isAnimationActive={false} />
            <Line dataKey="soil" stroke={LINE.soil} strokeWidth={1.8} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
            <Line dataKey="sick" stroke={LINE.sick} strokeWidth={2.4} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </figure>
    </div>
  );
}

function ResultRows({ result, lang }: { result: FarmResult; lang: Lang }) {
  const c = COPY[lang];
  const r = c.rows;
  const rows: [string, string][] =
    result.kind === "disease"
      ? [
          [r.healthy, c.plants(result.healthy)],
          [r.infected, c.plants(result.infected)],
          [r.lost, c.plants(result.lost)],
          [r.falseVisits, c.times(result.falseVisits)],
          [r.power, `${num(result.kwh, lang)} kWh`],
          [r.dry, c.hours(result.dryHours)],
          [r.firstCatch, c.catchAt(result.firstCatchHour)],
        ]
      : [
          [r.harvest, c.kg(result.harvestKg, result.quality)],
          [r.revenue, won(result.revenue, lang)],
          [r.water, withCost(`${num(result.waterL, lang)} L`, result.waterCost, lang)],
          [r.power, withCost(`${num(result.kwh, lang)} kWh`, result.powerCost, lang)],
          // 인건비 칸이라 값은 금액 — 헛걸음이 없으면 「0원」(예전에는 「0번」만 보였다)
          [r.visits, result.falseVisits ? `${c.times(result.falseVisits)} · −${won(result.visitCost, lang)}` : won(0, lang)],
          [r.lostOrSick, c.plants(result.lost + result.infected)],
          [r.hot, c.hours(result.hotHours)],
          [r.dry, c.hours(result.dryHours)],
        ];
  return (
    <dl className={`grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 ${result.kind === "disease" ? "xl:grid-cols-4 [&>div:first-child]:sm:col-span-2" : "xl:grid-cols-4"}`}>
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0 rounded-xl border border-brd bg-bg-card p-4 first:[&>dd]:text-xl first:[&>dd]:text-g1">
          <dt className="text-sm leading-6 text-txt2">{k}</dt>
          <dd className="mt-2 text-base font-semibold tabular-nums leading-7 text-txt">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

type Run = { result: FarmResult; rulesKey: string; shown: number; done: boolean; post: "posted" | "noCode" | "practice" | null };

function BattlePanel({
  kind,
  room,
  rules,
  rulesKey,
  skill,
}: {
  kind: BattleKind;
  room: string;
  rules: RoomState["automation_rules"];
  rulesKey: string;
  skill: ReturnType<typeof modelSkill>;
}) {
  const lang = useLang();
  const c = COPY[lang];
  const b = c.battles[kind];
  const [run, setRun] = useState<Run | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const start = () => {
    if (timer.current) clearInterval(timer.current);
    const result = runFarm(kind, rules, skill);
    const total = result.series.length;
    const finish = () => {
      setRun((r) => (r ? { ...r, shown: total, done: true } : r));
      // 시험 기록이 없거나 모자라면 연습 판이라 올리지 않는다(평가를 건너뛰거나 1~2장으로 「100%」를 낸 쪽이
      // 유리해지지 않게 — 서버도 같은 기준으로 거절한다)
      if (!rankable(skill)) return setRun((r) => (r && r.result === result ? { ...r, post: "practice" } : r));
      if (!eduConfigured() || room === TEACHER_ROOM) return; // DB 없는 수업·교사용 방은 순위표에 올리지 않는다
      const token = roomToken(room);
      if (!token) return setRun((r) => (r && r.result === result ? { ...r, post: "noCode" } : r));
      // 점수가 아니라 규칙·모델 성적을 보낸다 — 서버가 같은 시뮬레이션으로 다시 계산한다
      postFarmScore({
        room: Number(room),
        kind,
        token,
        rules: rules.map(({ condition, condition2, action }) => (condition2 ? { condition, condition2, action } : { condition, action })),
        skill,
      }).then((p) => {
        if (p === "badToken") setRoomToken(room, null);
        if (p !== "failed") setRun((r) => (r && r.result === result ? { ...r, post: p === "badToken" ? "noCode" : p } : r));
      });
    };
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setRun({ result, rulesKey, shown: reduce ? total : 0, done: false, post: null });
    if (reduce) return finish();
    let frame = 0;
    timer.current = setInterval(() => {
      frame++;
      if (frame >= FRAMES) {
        clearInterval(timer.current!);
        timer.current = null;
        finish();
      } else {
        setRun((r) => (r ? { ...r, shown: Math.round((total * frame) / FRAMES) } : r));
      }
    }, PLAY_MS / FRAMES);
  };

  const days = SCENARIOS[kind].days.length;
  const Icon = kind === "disease" ? Bug : Sprout;
  return (
    <div role="group" aria-labelledby={`battle-${kind}`} className="min-w-0 rounded-2xl border border-brd bg-bg-main p-4 sm:p-6">
      <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-start sm:gap-6">
        <div className="min-w-0 flex-1">
          <h3 id={`battle-${kind}`} className="flex items-start gap-2 text-lg font-extrabold leading-7">
            <Icon className="mt-1 h-5 w-5 shrink-0 text-g1" /> {b.title}
          </h3>
          <p className="mt-2 text-sm text-txt2 leading-7">{b.story}</p>
        </div>
        <button
          type="button"
          onClick={start}
          disabled={rules.length === 0 || (run !== null && !run.done)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-g1 px-5 py-3 text-sm font-bold text-bg-card whitespace-nowrap transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed sm:min-w-40"
        >
          <Play className="w-4 h-4" /> {run?.done ? c.rerun : b.run}
        </button>
      </div>

      {run && (
        <div className="mt-6 space-y-5 border-t border-brd pt-5">
          {run.done ? (
            <div role="status" className="grid min-h-32 content-start grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
              <Trophy className="h-6 w-6 text-g2 shrink-0" />
              <span className="text-4xl font-extrabold leading-tight tracking-tight text-g1 tabular-nums sm:text-5xl">
                {kind === "disease" ? c.diseaseScore(run.result.score) : c.growthScore(run.result.score, lang)}
              </span>
              <div className="col-span-2 flex min-h-12 flex-col gap-1 text-sm leading-6">
                {run.rulesKey !== rulesKey && (
                  <span className="text-sm font-bold text-orange">{c.stale}</span>
                )}
                {run.post === "posted" && <span className="text-sm text-txt3">{c.posted}</span>}
                {run.post === "practice" && <span className="text-sm font-bold text-orange">{c.practice}</span>}
                {run.post === "noCode" && <span className="text-sm font-bold text-orange">{c.noCode}</span>}
              </div>
            </div>
          ) : (
            // 하루마다 바뀌는 글이라 알림 영역(role=status)으로 두지 않는다 — 화면 낭독기가 30번 읽는다
            <p className="text-base font-bold leading-7 text-txt2 tabular-nums">
              {c.playing(Math.min(days, Math.floor(run.shown / 24) + 1), days)}
            </p>
          )}
          <div className={run.done ? undefined : "hidden"} aria-hidden={run.done ? undefined : true}>
            <ResultRows result={run.result} lang={lang} />
          </div>
          <BattleCharts result={run.result} shown={run.shown} lang={lang} />
        </div>
      )}
    </div>
  );
}

export function FarmBattle({ room, state }: { room: string; state: RoomState }) {
  const lang = useLang();
  const c = COPY[lang];
  const ripe = roomUsesRipeness(room);
  const skill = useMemo(() => modelSkill(state, ripe), [state, ripe]);
  const rules = state.automation_rules;
  const rulesKey = JSON.stringify(rules.map((r) => [r.condition, r.condition2 ?? "", r.action]));
  return (
    <section className="mt-8 min-w-0 break-keep rounded-3xl bg-bg-card p-5 text-txt shadow-sm sm:p-8">
      <h2 className="mb-4 flex items-center gap-3 text-xl font-extrabold leading-8 sm:text-2xl">
        <Trophy className="w-5 h-5 text-g1" /> {c.title}
      </h2>
      <p className="text-base text-txt2 leading-7">{c.intro}</p>
      <p className="mt-2 text-sm text-txt2 leading-7">{c.model(skill, ripe)}</p>
      {rules.length === 0 && <p className="mt-3 text-sm font-bold text-txt3">{c.noRules}</p>}
      <div className="mt-7 space-y-6">
        {(["disease", "growth"] as const).map((k) => (
          <BattlePanel key={k} kind={k} room={room} rules={rules} rulesKey={rulesKey} skill={skill} />
        ))}
      </div>
    </section>
  );
}
