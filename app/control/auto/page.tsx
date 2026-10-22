"use client";

// ━━━ STEP 4 — 미니 캡스톤 자동화 ━━━
//   ▸ 학생은 기준값 세 개와 자동화 스위치만 바꿔 저장한다. 판단은 보드가 직접 한다
//     (firmware/src/main.cpp autoStep: 밝기 < 기준 → LED, 습도 > 기준 → 환기팬, 흙 수분 < 기준 → 펌프 4초 후 180초 쉼).
//   ▸ 실물 모드: 내 방 보드(esp32-NN)의 최근 측정값이 120초 안에 있으면. 2초마다 측정값(밝기·습도·흙 수분과
//     보드가 실제로 한 일)을 읽는다(lib/automation fetchAutoState).
//   ▸ 체험 모드: 보드가 조용하거나 DB 에 닿지 못하면. 가짜 값과 lib/automation decide()(펌웨어와 같은 규칙)로 흐름을 보여 준다.
//   ▸ 완료: 자동화를 켜고 기준값을 한 번 이상 바꿔 저장 → lib/automation markAutoDone.
//     완료 배너는 보드 자동화가 켜져 있을 때만 보인다(끈 채 저장하면 「자동화는 꺼져 있어요」).
//   ▸ 할 일 2~4 체크: 자동화가 켜진 채 LED·환기팬이 켜졌을 때, 흙 수분 기준을 지금 값보다 높게 저장했을 때.
//     방마다 dg_autotasks:<방> 에 남는다(새로고침해도 그대로, 방 초기화가 함께 지운다).
//     체험 모드의 가짜 값은 교실 불·입김을 느끼지 못한다(사람이 직접 하는 일이라 버튼이 없다, 2026-10-22 운영자).
//   ▸ AI 성능 대결 입구: 할 일을 모두 마치면 할 일 목록 아래에 생긴다(실물 1~4, 체험 1·4, 테스트 모드는 바로).
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Lightbulb, Fan, Droplets, RadioTower, FlaskConical, RotateCcw, Bot, Check } from "lucide-react";
import { useRoom, useRoomState, safeGet, safeSet, safeRemove } from "@/lib/sim";
import { eduConfigured, DeviceApiError, teacherOnlyText, pumpRefusalText } from "@/lib/eduSupabase";
import {
  AUTO_DEFAULTS,
  AUTO_PUMP_COOLDOWN_MS,
  FRESH_SEC,
  AutoSchemaMissing,
  decide,
  fetchAutoState,
  markAutoDone,
  readingAgeSec,
  saveAuto,
  type AutoActuators,
  type AutoSettings,
  type Thresholds,
} from "@/lib/automation";
import { LabShell, RoomBadge, StationTitle, DoneBanner, useRequireRoom } from "../shared";
import { StationShell } from "../stationShell";
import { useLang, pick, type Lang } from "@/lib/lang";
import { useTestMode } from "@/lib/testMode";

type Mode = "checking" | "real" | "virtual";
// 체험 모드인 이유 — 배너 문구가 다르다
type VirtualWhy = "chosen" | "quiet" | "db" | "missing" | "unconfigured";

export default function AutoStationPage() {
  const lang = useLang();
  const [room] = useRoom();
  useRequireRoom();
  const deviceId = room ? `esp32-${room.padStart(2, "0")}` : "…";
  const configured = eduConfigured();
  const [mode, setMode] = useState<Mode>(configured ? "checking" : "virtual");
  const [why, setWhy] = useState<VirtualWhy>("unconfigured");
  // 학생이 체험 모드를 직접 고른 사실은 방별로 남긴다(STEP 3 dg_sensormode 와 같은 규약, 초기화가 함께 지운다)
  const modeKey = `dg_automode:${room}`;

  const runProbe = useCallback(async () => {
    if (safeGet(modeKey) === "virtual") {
      setWhy("chosen");
      setMode("virtual");
      return;
    }
    try {
      const { readings } = await fetchAutoState(deviceId);
      const fresh = readings[0] != null && readingAgeSec(readings[0].created_at) <= FRESH_SEC;
      setWhy("quiet");
      setMode(fresh ? "real" : "virtual");
    } catch (e) {
      setWhy(e instanceof AutoSchemaMissing ? "missing" : "db");
      setMode("virtual");
    }
  }, [deviceId, modeKey]);

  useEffect(() => {
    if (!configured || !room) return;
    const t = setTimeout(runProbe, 0);
    return () => clearTimeout(t);
  }, [configured, room, runProbe]);

  if (mode === "checking") {
    return (
      <LabShell backHref="/control" right={<RoomBadge room={room} />}>
        <div className="max-w-md mx-auto mt-16 bg-bg-card border border-brd rounded-2xl p-8 text-center break-keep">
          <RadioTower className="w-10 h-10 text-g1 mx-auto mb-3" aria-hidden="true" />
          <p className="text-base font-extrabold">{pick(lang, "실물 보드를 찾는 중…", "Looking for your real board…")}</p>
          <p className="text-sm text-txt3 mt-1 font-mono">{deviceId}</p>
        </div>
      </LabShell>
    );
  }

  return (
    <AutoLab
      key={`${mode}:${room}`} // 방 번호는 하이드레이션 뒤에 정해진다 — 그때 다시 마운트해 그 방 값으로 시작한다
      room={room}
      deviceId={deviceId}
      real={mode === "real"}
      why={why}
      onVirtual={() => {
        safeSet(modeKey, "virtual");
        setWhy("chosen");
        setMode("virtual");
      }}
      onProbe={
        configured
          ? () => {
              safeRemove(modeKey);
              setMode("checking");
              void runProbe();
            }
          : undefined
      }
    />
  );
}

// 화면에 보여 줄 지금 상태 (실물: 측정값, 체험: 가짜 값)
interface Live {
  light: number | null;
  hum: number | null;
  soil: number | null;
  led: boolean;
  fan: boolean;
  lastPumpAt: number | null; // 마지막으로 펌프가 돈 시각(ms)
  ageSec: number | null; // 실물 측정값이 몇 초 전 것인가
}

const RULES = [
  { key: "light_th", sense: "light", Icon: Lightbulb },
  { key: "hum_th", sense: "hum", Icon: Fan },
  { key: "soil_th", sense: "soil", Icon: Droplets },
] as const;

function ruleText(lang: Lang, key: keyof Thresholds, n: number) {
  switch (key) {
    case "light_th":
      return pick(lang, `밝기가 ${n}%보다 어두우면 LED를 켜요`, `If brightness is below ${n}%, turn the LED on`);
    case "hum_th":
      return pick(lang, `습도가 ${n}%보다 높으면 환기팬을 돌려요`, `If humidity is above ${n}%, run the fan`);
    case "soil_th":
      return pick(lang, `흙 수분이 ${n}%보다 낮으면 물을 4초 줘요`, `If soil moisture is below ${n}%, water for 4 s`);
  }
}

function senseName(lang: Lang, sense: "light" | "hum" | "soil") {
  return sense === "light" ? pick(lang, "밝기", "Brightness") : sense === "hum" ? pick(lang, "습도", "Humidity") : pick(lang, "흙 수분", "Soil moisture");
}

function saveErrorText(e: unknown, lang: Lang): string {
  if (e instanceof DeviceApiError) {
    if (e.code === "BOARD_OFF")
      return pick(
        lang,
        "보드에서 측정값이 2분 넘게 오지 않아 자동화를 켜지 않았어요. 보드 전원과 WiFi를 확인해 주세요.",
        "No readings from the board for over 2 minutes, so automation wasn't turned on. Check its power and WiFi."
      );
    if (e.code === "RATE_LIMITED") return pick(lang, "잠시 뒤 다시 저장해 주세요.", "Wait a moment, then save again.");
    const t = teacherOnlyText(e, lang) ?? pumpRefusalText(e, lang);
    if (t) return t;
  }
  return pick(lang, "저장하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.", "Couldn't save. Check the internet and press again.");
}

// 할 일 2~4 — 한 번 끝나면 체크가 남는다
type Tasks = { lights: boolean; breath: boolean; soil: boolean };
const mark = (k: keyof Tasks) => (t: Tasks) => (t[k] ? t : { ...t, [k]: true });
function loadTasks(key: string): Tasks {
  try {
    const t = JSON.parse(safeGet(key) ?? "null");
    if (t) return { lights: !!t.lights, breath: !!t.breath, soil: !!t.soil };
  } catch {
    /* 손상된 저장분은 처음부터 */
  }
  return { lights: false, breath: false, soil: false };
}

function Task({ lang, done, children }: { lang: Lang; done: boolean; children: React.ReactNode }) {
  return (
    <li data-done={done} className={done ? "text-g1" : undefined}>
      {children}
      {done && (
        <>
          <Check className="inline w-4 h-4 ml-1 align-[-0.15em]" strokeWidth={3} aria-hidden="true" />
          <span className="sr-only">{pick(lang, " 완료", " done")}</span>
        </>
      )}
    </li>
  );
}

// 체험 모드 가짜 환경 — 밝은 교실·보통 습도·마르는 흙
const SIM_BRIGHT = 86;
const SIM_HUM = 58;

function AutoLab({
  room,
  deviceId,
  real,
  why,
  onVirtual,
  onProbe,
}: {
  room: string;
  deviceId: string;
  real: boolean;
  why: VirtualWhy;
  onVirtual: () => void;
  onProbe?: () => void;
}) {
  const lang = useLang();
  const state = useRoomState(room);
  const [saved, setSaved] = useState<AutoSettings>({ auto_on: false, ...AUTO_DEFAULTS });
  const [draft, setDraft] = useState<AutoSettings>({ auto_on: false, ...AUTO_DEFAULTS });
  const loaded = useRef(!real); // 실물은 보드 행을 처음 읽었을 때 draft 를 맞춘다
  const [live, setLive] = useState<Live>({ light: null, hum: null, soil: null, led: false, fan: false, lastPumpAt: null, ageSec: null });
  const [pollFails, setPollFails] = useState(0);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const done = state.stations.auto.active;
  const changedTh = useRef(false); // 기준값을 바꿔 저장한 적이 있나 (완료 조건의 절반)
  const [now, setNow] = useState(() => Date.now());
  const tasksKey = `dg_autotasks:${room}`;
  const [tasks, setTasks] = useState<Tasks>(() => loadTasks(tasksKey));
  useEffect(() => {
    // 체크는 켜지기만 한다 — 하나라도 켜진 뒤에만 쓴다(방이 정해지기 전 빈 키에 쓰지 않게)
    if (room && (tasks.lights || tasks.breath || tasks.soil)) safeSet(tasksKey, JSON.stringify(tasks));
  }, [room, tasksKey, tasks]);
  const testMode = useTestMode();
  // 체험 모드의 할 일 2·3(교실 불·입김)은 가짜 값이 느끼지 못하므로 대결 입구 조건에서 뺀다
  const battleOpen = testMode || (done && tasks.soil && (!real || (tasks.lights && tasks.breath)));

  // ━━━ 실물: 2초마다 읽기 ━━━
  useEffect(() => {
    if (!real) return;
    let stop = false;
    const tick = async () => {
      try {
        const { device, readings } = await fetchAutoState(deviceId);
        if (stop) return;
        setPollFails(0);
        if (device) {
          const s: AutoSettings = { auto_on: device.auto_on, light_th: device.light_th, hum_th: device.hum_th, soil_th: device.soil_th };
          setSaved(s);
          if (!loaded.current) {
            loaded.current = true;
            setDraft(s);
          }
        }
        const r = readings[0];
        if (device?.auto_on && r) {
          if (r.led_on ?? device.led_on) setTasks(mark("lights"));
          if (r.fan_on ?? device.fan_on) setTasks(mark("breath"));
        }
        setLive((prev) => {
          let lastPumpAt = prev.lastPumpAt;
          for (const x of readings) if (x.pump_ran) lastPumpAt = Math.max(lastPumpAt ?? 0, Date.parse(x.created_at));
          if (!r) return { ...prev, lastPumpAt, ageSec: null };
          return {
            light: r.light,
            hum: r.hum,
            soil: r.soil,
            // 예전 펌웨어 행은 실제 상태 칸이 비어 있다 → 명령값으로
            led: r.led_on ?? device?.led_on ?? false,
            fan: r.fan_on ?? device?.fan_on ?? false,
            lastPumpAt,
            ageSec: readingAgeSec(r.created_at),
          };
        });
      } catch {
        if (!stop) setPollFails((n) => n + 1);
      }
    };
    void tick();
    const t = setInterval(tick, 2000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [real, deviceId]);

  // ━━━ 체험: 2초마다 가짜 값 + 펌웨어와 같은 판단 ━━━
  const sim = useRef({
    soil: 45,
    saved: { auto_on: false, ...AUTO_DEFAULTS } as AutoSettings, // 체험 보드가 아는 저장값 (save 가 넣는다)
    act: { led: false, fan: false, lastPumpAt: null, runs: 0 } as AutoActuators,
  });
  useEffect(() => {
    if (real) return;
    const step = () => {
      const t = Date.now();
      const s = sim.current;
      s.soil = Math.max(20, s.soil - 0.4); // 흙은 조금씩 마른다
      const light = SIM_BRIGHT;
      const cfg = s.saved;
      if (cfg.auto_on) {
        const { next, pumped } = decide(s.act, { light, hum: SIM_HUM, soil: Math.round(s.soil) }, cfg, t);
        s.act = next;
        if (pumped) s.soil = Math.min(80, s.soil + 15);
        // 할 일 2·3(교실 불·입김)은 체크하지 않는다: 가짜 값이 사람이 한 일을 느끼지 못한다
      } else {
        s.act = { ...s.act, led: false, fan: false };
      }
      setNow(t);
      setLive({ light, hum: SIM_HUM, soil: Math.round(s.soil), led: s.act.led, fan: s.act.fan, lastPumpAt: s.act.lastPumpAt, ageSec: 0 });
    };
    step();
    const t = setInterval(step, 2000);
    return () => clearInterval(t);
  }, [real]);

  // 실물도 펌프 「쉬는 중」 초를 세려면 시계가 돌아야 한다
  useEffect(() => {
    if (!real) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [real]);

  const stale = real && (pollFails >= 3 || live.ageSec == null || live.ageSec > FRESH_SEC);
  // 밝기 칸이 빈 측정값 = STEP 4판 이전 펌웨어. 자동화 칸을 읽지 않아 LED·팬·펌프 모두 자동화가 돌지 않는다
  const oldFw = real && !stale && live.light == null;

  const changedKeys = (Object.keys(draft) as (keyof AutoSettings)[]).filter((k) => draft[k] !== saved[k]);
  const dirty = changedKeys.length > 0;

  const save = async () => {
    // 바뀐 칸만 보낸다 — 수업 밖 잠금(EDU_PUMP_LOCK)에서도 「자동화 끄기」 하나는 통하게
    const patch = Object.fromEntries(changedKeys.map((k) => [k, draft[k]])) as Partial<AutoSettings>;
    setSaving(true);
    setMsg(null);
    try {
      let next: AutoSettings = { ...saved, ...patch };
      if (real) {
        const row = await saveAuto(deviceId, patch);
        if (row) next = { auto_on: row.auto_on, light_th: row.light_th, hum_th: row.hum_th, soil_th: row.soil_th };
      }
      setSaved(next);
      // 체험 보드도 펌웨어처럼 자동화를 껐다 켜면 연속 급수 횟수를 다시 센다(firmware/src/main.cpp pollControl AUTO 바뀜)
      if (next.auto_on !== sim.current.saved.auto_on) sim.current.act = { ...sim.current.act, runs: 0 };
      sim.current.saved = next;
      if (changedKeys.some((k) => k !== "auto_on")) changedTh.current = true;
      if (changedTh.current && next.auto_on && !done) {
        markAutoDone(room, next);
      }
      if (next.auto_on && live.soil != null && next.soil_th > live.soil) setTasks(mark("soil"));
      setMsg({
        ok: true,
        text: !next.auto_on
          ? pick(lang, "저장했어요. 자동화는 꺼져 있어요.", "Saved. Automation is off.")
          : real && !oldFw
            ? pick(lang, "저장했어요. 몇 초 안에 보드가 반응해요.", "Saved. The board reacts within a few seconds.")
            : pick(lang, "저장했어요.", "Saved."),
      });
    } catch (e) {
      setMsg({ ok: false, text: saveErrorText(e, lang) });
    } finally {
      setSaving(false);
    }
  };

  const pumpLeftSec =
    live.lastPumpAt != null ? Math.ceil((AUTO_PUMP_COOLDOWN_MS - (now - live.lastPumpAt)) / 1000) : 0;
  const justWatered = live.lastPumpAt != null && now - live.lastPumpAt < 15_000;
  const resting = !justWatered && saved.auto_on && pumpLeftSec > 0;
  const pumpText = justWatered
    ? pick(lang, "방금 물을 줬어요", "Just watered")
    : resting
      ? pick(lang, `쉬는 중 ${pumpLeftSec}초`, `Resting ${pumpLeftSec}s`)
      : pick(lang, "대기", "Waiting");
  const onOff = (on: boolean) => (on ? pick(lang, "켜짐", "On") : pick(lang, "꺼짐", "Off"));
  const value = (v: number | null) => (v == null ? "—" : `${Math.round(v)}%`);

  return (
    <StationShell room={room} state={state}>
      <div className="max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 flex min-w-0 flex-col gap-5 sm:gap-6 break-keep">
        <StationTitle
          step={4}
          emoji={<Bot className="w-8 h-8 text-g1" aria-hidden="true" />}
          title={pick(lang, "미니 캡스톤 자동화", "Mini capstone: automation")}
          sub={pick(lang, "기준값을 정하면 보드가 스스로 판단해요", "Set the thresholds and the board decides by itself")}
          active={done}
        />

        {!real && (
          <div className="rounded-2xl bg-[#FFF8E7] p-4 flex flex-wrap items-center gap-3">
            <FlaskConical className="w-5 h-5 text-[#B45309] shrink-0" aria-hidden="true" />
            <p className="text-sm text-txt2 flex-1 min-w-0 basis-[220px]">
              <b className="text-[#B45309]">{pick(lang, "체험 모드", "Practice mode")}</b>
              {": "}
              {why === "missing"
                ? pick(lang, "자동화가 아직 데이터베이스에 없어요. 선생님께 알려 주세요.", "Automation isn't in the database yet. Tell your teacher.")
                : why === "db"
                  ? pick(lang, "데이터베이스에 닿지 못했어요. 가짜 값으로 움직여요.", "Couldn't reach the database. Running on fake values.")
                  : why === "quiet"
                    ? pick(lang, `내 보드(${deviceId})의 최근 측정값이 없어 가짜 값으로 움직여요.`, `No recent readings from ${deviceId}, so fake values are used.`)
                    : pick(lang, "가짜 값으로 움직여요.", "Running on fake values.")}
            </p>
            {onProbe && (
              <button
                type="button"
                onClick={onProbe}
                className="max-w-full border border-[#B45309]/30 text-[#B45309] font-bold text-xs px-3 py-2.5 rounded-xl hover:border-[#B45309] inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                {pick(lang, "실물 보드 다시 찾기", "Look for the real board again")}
              </button>
            )}
          </div>
        )}

        {stale && (
          <div role="status" className="rounded-2xl bg-[#FFF8E7] p-4 flex flex-wrap items-center gap-3">
            <p className="text-sm font-bold text-[#B45309] flex-1 min-w-0 basis-[220px]">
              {pick(lang, "보드에서 측정값이 오지 않아요. 전원과 WiFi를 확인해 주세요.", "No readings from the board. Check its power and WiFi.")}
            </p>
            <button type="button" onClick={onVirtual} className="max-w-full border border-brd font-extrabold text-xs px-4 py-2 rounded-xl">
              {pick(lang, "체험 모드로 전환", "Switch to practice mode")}
            </button>
          </div>
        )}

        {/* 대결 입구는 할 일 목록 바로 아래 — 같은 상자에 묶어 캡처(make_guide_captures cap-auto)가 둘을 한 덩어리로 잡는다 */}
        <div className="flex flex-col items-start gap-4">
          <ol className="grid w-full gap-x-10 gap-y-1.5 sm:grid-cols-2 text-sm leading-relaxed text-txt2 list-decimal pl-5 marker:text-txt3">
            <Task lang={lang} done={done}>{pick(lang, "기준값을 정하고 자동화를 켠 뒤 저장해요", "Set the thresholds, turn automation on, then save")}</Task>
            <Task lang={lang} done={tasks.lights}>{pick(lang, "교실 불을 꺼 보세요", "Turn off the classroom lights")}</Task>
            <Task lang={lang} done={tasks.breath}>{pick(lang, "습도 센서에 입김을 불어 보세요", "Breathe on the humidity sensor")}</Task>
            <Task lang={lang} done={tasks.soil}>{pick(lang, "흙 수분 기준을 지금 값보다 높여 저장해 보세요", "Raise the soil threshold above the current value and save")}</Task>
          </ol>
          {battleOpen && (
            <Link
              href="/control/battle"
              className="inline-flex items-center text-base font-extrabold text-white bg-g1 px-5 py-2.5 rounded-xl active:scale-[0.98] transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1"
            >
              {pick(lang, "AI 성능 대결 →", "AI performance battle →")}
            </Link>
          )}
        </div>

        <section aria-label={pick(lang, "자동화 규칙", "Automation rules")} className="grid gap-4 md:grid-cols-3">
          {RULES.map(({ key, sense, Icon }) => {
            const actOn = key === "light_th" ? live.led : key === "hum_th" ? live.fan : null;
            const actName =
              key === "light_th" ? "LED" : key === "hum_th" ? pick(lang, "환기팬", "Fan") : pick(lang, "펌프", "Pump");
            return (
              <div key={key} className="min-w-0 bg-bg-card border border-brd rounded-2xl p-5 lg:p-6 flex flex-col gap-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-txt2">{senseName(lang, sense)}</p>
                  <p className="text-4xl leading-none tracking-tight font-extrabold tabular-nums" data-testid={`now-${sense}`}>
                    {value(live[sense])}
                  </p>
                </div>
                <label className="flex flex-1 flex-col justify-end gap-2 border-t border-brd pt-5">
                  <span className="text-sm leading-relaxed font-bold md:min-h-12">{ruleText(lang, key, draft[key])}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={draft[key]}
                    aria-label={pick(lang, `${senseName(lang, sense)} 기준값`, `${senseName(lang, sense)} threshold`)}
                    onChange={(e) => setDraft((d) => ({ ...d, [key]: Number(e.target.value) }))}
                    className="w-full min-w-0 h-7 cursor-pointer accent-[var(--color-g1)] rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1"
                  />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2 min-h-12 border-t border-brd pt-4">
                  <span className="inline-flex shrink-0 items-center gap-2 text-sm font-bold text-txt2">
                    <Icon className={`w-4 h-4 ${actOn || (actOn == null && (justWatered || resting)) ? "text-g1" : "text-txt3"}`} aria-hidden="true" />
                    {actName}
                  </span>
                  <span className={`rounded-lg px-2.5 py-1.5 text-sm font-bold tabular-nums ${actOn || (actOn == null && (justWatered || resting)) ? "bg-g5 text-g1" : "text-txt3"}`} data-testid={`act-${sense}`}>
                    {actOn == null ? pumpText : onOff(actOn)}
                  </span>
                </div>
                {sense === "light" && oldFw && (
                  <p className="text-sm font-bold text-[#B45309]">
                    {pick(lang, "이 보드는 예전 펌웨어라 자동화가 돌지 않아요. 선생님께 알려요.", "This board has old firmware, so automation won't run. Tell your teacher.")}
                  </p>
                )}
              </div>
            );
          })}
          {/* 펌프 카드 바로 아래 칸(넓은 화면은 셋째 단). 카드 안에 두면 그 카드만 규칙 줄이 위로 밀린다 */}
          {resting && (
            <p className="md:col-start-3 -mt-1 text-sm text-txt2">
              {pick(lang, "물을 준 뒤 3분은 쉬어요(물 넘침 방지).", "After watering, the pump rests for 3 minutes (prevents overflow).")}
            </p>
          )}
        </section>

        <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 rounded-2xl border border-g4 bg-bg-card p-4 sm:flex sm:flex-wrap sm:gap-5 sm:px-6 sm:py-5">
          <button
            type="button"
            role="switch"
            aria-checked={draft.auto_on}
            onClick={() => setDraft((d) => ({ ...d, auto_on: !d.auto_on }))}
            className="order-1 inline-flex min-h-11 items-center gap-3 justify-self-start rounded-lg font-extrabold text-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1"
          >
            <span className={`w-11 h-6 shrink-0 rounded-full p-0.5 transition ${draft.auto_on ? "bg-g1" : "bg-brd"}`}>
              <span className={`block w-5 h-5 rounded-full bg-white transition ${draft.auto_on ? "translate-x-5" : ""}`} />
            </span>
            {pick(lang, "자동화", "Automation")}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!dirty || saving || stale}
            className="order-2 sm:order-3 sm:ml-auto bg-g1 text-white font-extrabold text-sm px-5 py-3 rounded-xl transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {saving ? pick(lang, "저장 중…", "Saving…") : pick(lang, "보드에 저장", "Save to board")}
          </button>
          <span className={`order-3 col-span-2 sm:order-2 text-sm ${oldFw ? "text-[#B45309]" : saved.auto_on ? "text-g1" : "text-txt3"}`}>
            {oldFw
              ? pick(lang, "보드: 예전 펌웨어", "Board: old firmware")
              : saved.auto_on
                ? pick(lang, "보드: 자동화 켜짐", "Board: automation on")
                : pick(lang, "보드: 자동화 꺼짐", "Board: automation off")}
          </span>
        </div>
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={`text-sm font-bold ${msg.ok ? "text-g1" : "text-[#C0392B]"}`}>
            {msg.text}
          </p>
        )}

        {done && saved.auto_on && (
          <DoneBanner href="/control" cta={pick(lang, "실습실로", "Back to the lab")}>
            {pick(lang, "자동화를 켜고 기준값을 바꿔 저장했어요.", "You turned automation on and saved new thresholds.")}
          </DoneBanner>
        )}
      </div>
    </StationShell>
  );
}
