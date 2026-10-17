// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 · 가상 딸기 농장 시뮬레이션 (병해 대결 · 생육 대결)
//   학생이 ②에서 쓴 규칙이 가상 하우스(딸기 100포기)를 1시간마다 움직인다.
//   ▸ 판정은 규칙 시뮬레이터와 같은 evalRule 을 쓴다 — 코드 셀에 쓴 문장이 그대로 농장을 움직인다.
//   ▸ 결정적이다: 날씨는 고정 시나리오, 카메라 판정 난수는 시드 고정. 같은 규칙·같은 모델이면
//     언제 어느 PC에서 돌려도 같은 점수다. 실물 보드·네트워크는 전혀 쓰지 않는다.
//   ▸ 카메라 판정(disease·ripe)은 STEP 2 에서 내가 학습한 모델의 홀드아웃 성적으로 정한다.
//   ponytail: 물리는 1차 완화식 몇 줄로 줄였다(온실 열수지·증산 모델 아님). 숫자는 수업에서
//     「규칙이 있으면 낫다」가 분명히 보이도록 맞춘 가상 값이다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
import type { RoomState } from "@/lib/sim";
import { evalRule, type Sit } from "./ruleDefs";

export type FarmRule = { condition: string; condition2?: string; action: string };
export type BattleKind = "disease" | "growth";
type Sky = "맑음" | "구름" | "비";

/** 카메라가 3시간마다 내는 판정의 확률 — 내 모델이 홀드아웃에서 낸 성적 그대로 */
export interface ModelSkill {
  /** 무엇을 알아보는 모델인가 — 잎 모드는 병해, 익음 모드는 다 익은 딸기 */
  target: "disease" | "ripe";
  /** 정말 있을 때 「있다」고 판정할 확률 (판단보류는 판정하지 않은 것으로 뺀다) */
  detect: number;
  /** 없는데 「있다」고 판정할 확률 */
  falseAlarm: number;
  /** 홀드아웃 시험 장수 (0이면 기록이 없어 기본값을 쓴 것) */
  tests: number;
  holds: number;
  /** 확률을 만든 장수 — 양성(병해·다 익음) pos 장 중 posHit 장을, 음성 neg 장 중 negFalse 장을 「있다」고 판정 */
  pos: number;
  posHit: number;
  neg: number;
  negFalse: number;
}

/** 순위표에 오르려면 양성·음성을 각각 이만큼은 시험해 봤어야 한다 — 1~2장으로 「탐지 100%」를
 *  주장하는 모델이 순위를 가져가지 않게(서버 /api/farm-score 도 같은 기준으로 거절한다) */
export const MIN_RANK_PER_CLASS = 4;
export const rankable = (s: Pick<ModelSkill, "pos" | "neg">) => s.pos >= MIN_RANK_PER_CLASS && s.neg >= MIN_RANK_PER_CLASS;

/** 장수 → 확률. 장수가 0이면 기본값 */
export function skillFromCounts(
  target: ModelSkill["target"],
  c: { pos: number; posHit: number; neg: number; negFalse: number; holds: number }
): ModelSkill {
  return {
    target,
    detect: c.pos ? c.posHit / c.pos : DEFAULT_SKILL.detect,
    falseAlarm: c.neg ? c.negFalse / c.neg : DEFAULT_SKILL.falseAlarm,
    tests: c.pos + c.neg,
    ...c,
  };
}

/** 모델 기록이 없을 때와 익음 모드 방의 병해 탐지에 쓰는 기본값 */
export const DEFAULT_SKILL = { detect: 0.6, falseAlarm: 0.1 } as const;

/** STEP 2 ⑤ 홀드아웃 채점 기록(yolo_tests)에서 탐지·오경보 확률을 뽑는다 */
export function modelSkill(state: RoomState, isRipeness: boolean): ModelSkill {
  const [pos, neg] = isRipeness ? ["익음", "아직"] : ["병", "건강"];
  // 이 방 모드의 정답만 센다 — 모드를 바꾸면 기록이 지워지지만, 다른 모드 기록이 섞여도 엉뚱한 확률이 나오지 않게
  const tests = (state.yolo_tests ?? []).filter((t) => t.truth === pos || t.truth === neg);
  const P = tests.filter((t) => t.truth === pos);
  const N = tests.filter((t) => t.truth === neg);
  const says = (t: (typeof tests)[number]) => t.pred === pos && !t.hold;
  return skillFromCounts(isRipeness ? "ripe" : "disease", {
    pos: P.length,
    posHit: P.filter(says).length,
    neg: N.length,
    negFalse: N.filter(says).length,
    holds: tests.filter((t) => t.hold).length,
  });
}

// ━━━ 시나리오 — 대결은 모두 같은 날씨에서 겨룬다 ━━━
type Day = { sky: Sky; lo: number; hi: number };
const day = (s: string, lo: number, hi: number): Day => ({
  sky: s === "맑" ? "맑음" : s === "구" ? "구름" : "비",
  lo,
  hi,
});
const days = (sky: string, lo: number[], hi: number[]) => [...sky].map((s, i) => day(s, lo[i], hi[i]));

// 병해 대결: 가을비 사흘 — 서늘하고 습해 잿빛곰팡이병이 번지기 좋은 한 주
const DISEASE_DAYS = days("맑맑비비비구구", [11, 12, 14, 14, 13, 12, 11], [23, 24, 18, 17, 18, 21, 22]);
// 생육 대결: 한 달 — 더운 맑은 날(환기·차광, 바깥 30°C를 넘는 날 이틀), 비 오는 날(병해·빛 부족), 마르는 날(물)이 섞였다
const GROWTH_DAYS = days(
  "맑맑맑구맑맑맑비비구맑맑맑맑구구비비비구맑맑구맑맑맑구비구맑",
  [12, 13, 14, 13, 15, 16, 16, 14, 13, 12, 11, 12, 14, 15, 13, 12, 13, 13, 12, 11, 10, 11, 11, 12, 13, 13, 11, 12, 11, 10],
  [24, 26, 28, 22, 29, 32, 29, 19, 18, 21, 23, 25, 27, 31, 21, 20, 17, 17, 18, 20, 22, 24, 21, 25, 26, 27, 20, 17, 19, 22]
);
export const SCENARIOS: Record<BattleKind, { days: Day[]; seed: number }> = {
  disease: { days: DISEASE_DAYS, seed: 20261017 },
  growth: { days: GROWTH_DAYS, seed: 20261018 },
};

// ━━━ 가상 단가 (원) ━━━
export const PRICE = {
  strawberryPerKg: 15000,
  waterPerL: 3,
  kwh: 120,
  visit: 1000, // 헛걸음 한 번의 인건비
};
const PLANTS = 100;
const WATER_L = 20; // give_water 한 번 (포기당 0.2 L)
const LED_KW = 0.6;
const FAN_KW = 0.3;
const SKY_SUN: Record<Sky, number> = { 맑음: 1, 구름: 0.5, 비: 0.25 };
const SKY_HUM: Record<Sky, number> = { 맑음: 55, 구름: 72, 비: 88 };
const LIGHT_NEED = 6; // 하루 빛 필요량 — 맑은 날 햇빛만으로 약 7.6
const GRAMS_PER_PLANT_DAY = 3;

// mulberry32 — 시드가 같으면 같은 수열
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (x: number, x0: number, x1: number, y0: number, y1: number) =>
  y0 + ((clamp(x, Math.min(x0, x1), Math.max(x0, x1)) - x0) / (x1 - x0)) * (y1 - y0);

/** 낮 기온 적합도 — 18~25°C 가 가장 좋다 */
const tempFit = (t: number) => (t < 18 ? lerp(t, 10, 18, 0.3, 1) : t <= 25 ? 1 : lerp(t, 25, 35, 1, 0.2));
/** 토양수분 적합도 — 40~65% (앱의 마름 40%·젖음 60% 경계와 같은 범위) */
const soilFit = (s: number) => (s < 40 ? lerp(s, 25, 40, 0.3, 1) : s <= 65 ? 1 : lerp(s, 65, 85, 1, 0.6));

/** 병해 대결 점수(0~100): 병 없이 지킨 포기에서 헛걸음·전기·가뭄만큼 뺀다.
 *  전기와 가뭄을 빼지 않으면 「늘 환기」가 공짜로 이기고, 물을 안 줘도 병해 점수가 같았다. */
export const DISEASE_PENALTY = { visit: 1, kwhPerPoint: 5, dryHoursPerPoint: 10 } as const;
export function diseaseScore(healthy: number, falseVisits: number, kwh: number, dryHours: number) {
  const p = DISEASE_PENALTY;
  return Math.max(0, healthy - falseVisits * p.visit - Math.round(kwh / p.kwhPerPoint) - Math.floor(dryHours / p.dryHoursPerPoint));
}

export interface HourPoint {
  temp: number;
  hum: number;
  soil: number;
  /** 병든 포기 + 잃은 포기 (0~100) */
  sick: number;
}

export interface FarmResult {
  kind: BattleKind;
  days: number;
  score: number;
  /** 병 없이 남은 포기 (0~100) */
  healthy: number;
  infected: number;
  lost: number;
  /** 병든 포기가 처음 카메라에 잡힌 시각(시간) — 못 잡았으면 null */
  firstCatchHour: number | null;
  falseVisits: number;
  harvestKg: number;
  quality: number; // 수확한 딸기 평균 품질 %
  revenue: number;
  waterL: number;
  waterCost: number;
  kwh: number;
  powerCost: number;
  visitCost: number;
  hotHours: number; // 하우스 안 30°C 넘은 시간
  dryHours: number; // 토양수분 30% 아래였던 시간
  series: HourPoint[];
}

export function runFarm(kind: BattleKind, rules: FarmRule[], skill: ModelSkill): FarmResult {
  const { days: dayList, seed } = SCENARIOS[kind];
  const rand = rng(seed);
  const disSkill = skill.target === "disease" ? skill : { ...DEFAULT_SKILL };
  const ripeSkill = skill.target === "ripe" ? skill : null;

  let temp = dayList[0].lo + 4;
  let hum = 70;
  let soil = 55;
  let infected = 0; // 비율 0~1
  let lost = 0;
  let aiDisease = false;
  let aiRipe = false;
  let farmerFreeAt = 0; // 농장주가 다시 올 수 있는 시각
  let firstCatchHour: number | null = null;
  let falseVisits = 0;
  let waterL = 0;
  let kwh = 0;
  let hotHours = 0;
  let dryHours = 0;
  // 열매: 「오늘 자란 몫」(grow*) → 10시에 익음(pending) → 수확
  let growEnv = 0;
  let growLight = 0;
  let growHealth = 0;
  let growHours = 0;
  let stress = 0;
  let pending: { g: number; q: number } | null = null;
  let harvestG = 0;
  let harvestValue = 0; // g × 품질 × 수확 시점 계수
  let harvestQ = 0;
  const series: HourPoint[] = [];

  const ripenBatch = () => {
    if (growHours === 0) return;
    const g =
      GRAMS_PER_PLANT_DAY * PLANTS * (growEnv / growHours) * Math.min(1, growLight / LIGHT_NEED) * (growHealth / growHours) * (growHours / 24);
    const q = clamp(100 - stress, 40, 100);
    pending = pending ? { g: pending.g + g, q: (pending.q * pending.g + q * g) / (pending.g + g || 1) } : { g, q };
    growEnv = growLight = growHealth = growHours = stress = 0;
  };
  const harvest = (factor: number) => {
    if (!pending) return;
    harvestG += pending.g;
    harvestQ += pending.g * pending.q;
    harvestValue += pending.g * (pending.q / 100) * factor;
    pending = null;
  };

  const hours = dayList.length * 24;
  for (let t = 0; t < hours; t++) {
    const d = dayList[Math.floor(t / 24)];
    const h = t % 24;
    const outT = d.lo + (d.hi - d.lo) * (1 + Math.cos((2 * Math.PI * (h - 15)) / 24)) / 2;
    const night = h < 6 || h >= 19;
    const outH = clamp(SKY_HUM[d.sky] + (night ? 12 : 0), 30, 97);
    const sun = h > 6 && h < 18 ? Math.sin((Math.PI * (h - 6)) / 12) * SKY_SUN[d.sky] : 0;

    // 아침 8시 농장주 순회 — 어제 익은 딸기를 딴다(하루 묵어 품질 10% 낮음)
    if (h === 8) harvest(0.9);
    if (h === 10) ripenBatch();

    // 카메라 판정 — 3시간마다. 판정이 없는 시간은 앞 판정이 그대로다(실제 앱의 「가장 최근 판정」과 같다)
    const visible = infected >= 0.02;
    if (h % 3 === 0) {
      const u = rand();
      aiDisease = u < (visible ? disSkill.detect : disSkill.falseAlarm);
      const v = rand();
      aiRipe = ripeSkill ? v < (pending ? ripeSkill.detect : ripeSkill.falseAlarm) : false;
      if (aiDisease && visible && firstCatchHour === null) firstCatchHour = t;
    }

    const sit: Sit = {
      sky: d.sky,
      airTemp: outT,
      temp,
      hum,
      soil,
      aiLabel: aiDisease ? "병해 의심" : "건강한 잎",
      fruit: !night, // 열매가 달리는 시기지만 카메라는 밝을 때만 열매를 알아본다(밤에는 거짓)
      wilt: soil < 30 || (temp > 33 && soil < 45),
      ripe: aiRipe,
    };
    const acts = new Set(rules.filter((r) => evalRule(r, sit)).map((r) => r.action));
    const fan = acts.has("환기팬을 켠다");
    const shade = acts.has("차광 커튼을 친다");
    const led = acts.has("조명(LED)을 켠다");

    if (acts.has("물을 준다")) {
      const l = acts.has("물 주기를 줄인다") ? WATER_L / 2 : WATER_L;
      waterL += l;
      soil += (l / WATER_L) * 15;
    }
    if (acts.has("농장주에게 알림을 보낸다") && t >= farmerFreeAt) {
      farmerFreeAt = t + 12;
      const useful = (visible && aiDisease) || (aiRipe && pending !== null);
      if (visible) infected *= 0.2; // 병든 잎을 떼 낸다
      if (aiRipe && pending) harvest(1); // 익자마자 딴다
      if (!useful) falseVisits++;
    }
    if (fan) kwh += FAN_KW;
    if (led) kwh += LED_KW;

    // ── 하우스 안 기후 (1시간) ──
    const gain = sun * 14 * (shade ? 0.5 : 1) * (fan ? 0.25 : 1);
    temp = Math.max(8, temp + 0.6 * (outT + gain - temp)); // 난방기는 8°C 아래로 안 떨어지게 따로 돈다
    const wet = soil > 70 ? 8 : 0;
    const humTarget = fan
      ? outH - 6 + wet / 2 - 0.6 * Math.max(0, temp - outT)
      : outH + 12 + wet - 1.2 * Math.max(0, temp - outT);
    hum = clamp(hum + 0.4 * (humTarget - hum), 20, 99);
    soil = clamp(soil - (0.25 + 0.06 * Math.max(0, temp - 10) * (sun > 0 ? 1 : 0.3)), 0, 100);

    // ── 잿빛곰팡이병 — 서늘(15~27°C)하고 습할수록 번진다 ──
    const risk = hum >= 85 && temp >= 15 && temp <= 27 ? 0.06 : hum >= 80 && temp >= 12 && temp <= 28 ? 0.01 : 0;
    const healthy = 1 - infected - lost;
    if (risk > 0) infected += healthy * (risk * infected + 0.001);
    const rot = infected * 0.006;
    infected -= rot;
    lost += rot;

    // ── 생육 ──
    growEnv += (sun > 0 ? tempFit(temp) : 1) * soilFit(soil);
    growLight += sun * (shade ? 0.5 : 1) + (led ? 0.5 : 0); // 차광 커튼은 열과 함께 빛도 절반
    growHealth += 1 - lost - infected * 0.5;
    growHours++;
    if (temp > 30) { hotHours++; stress += 3; }
    if (soil < 30) { dryHours++; stress += 1.5; }
    if (hum > 90) stress += 0.5;

    series.push({ temp, hum, soil, sick: (infected + lost) * 100 });
  }
  ripenBatch();
  harvest(0.9);

  const healthyN = Math.round((1 - infected - lost) * PLANTS);
  const revenue = Math.round((harvestValue / 1000) * PRICE.strawberryPerKg);
  const waterCost = Math.round(waterL * PRICE.waterPerL);
  const powerCost = Math.round(kwh * PRICE.kwh);
  const visitCost = falseVisits * PRICE.visit;
  return {
    kind,
    days: dayList.length,
    score: kind === "disease" ? diseaseScore(healthyN, falseVisits, kwh, dryHours) : revenue - waterCost - powerCost - visitCost,
    healthy: healthyN,
    infected: Math.round(infected * PLANTS),
    lost: Math.round(lost * PLANTS),
    firstCatchHour,
    falseVisits,
    harvestKg: Math.round(harvestG / 100) / 10,
    quality: harvestG ? Math.round(harvestQ / harvestG) : 0,
    revenue,
    waterL: Math.round(waterL),
    waterCost,
    kwh: Math.round(kwh * 10) / 10,
    powerCost,
    visitCost,
    hotHours,
    dryHours,
    series,
  };
}
