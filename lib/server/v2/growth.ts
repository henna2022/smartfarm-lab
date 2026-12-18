// ━━━ 서버 전용 · 학습 성장 판정(설계안 docs/design/learning-growth 4·6·8절): AI 없이 규칙만 ━━━
//   자리(방) 단위. 수준은 사전 맞힌 수, 변화는 사후 - 사전. 과정 표시는 저장한 합계로 확인되는 사실만.
//   기관 보고·집계 CSV 는 자리 값을 내보내지 않고, 칸마다 자리 5 미만이면 숫자를 비운다(한 칸만 비면 다음 작은 칸도).
import { ITEMS, UNKNOWN } from "../../r4";
import type { NextRequest } from "next/server";
import { assessRun, DAY, MIN_PAIRS, summarize, type Row } from "./assessment";
import { institutionById, overLimit, rows } from "./db";
import { fail, staff, UUID } from "./http";
import { today } from "./roomAuth";
import { canAct } from "./teacher";

export const STEPS = ["weather", "ai", "sensor", "auto"] as const; // 2·3·4시간판 모두 네 STEP(판마다 세부 단계만 다름)
type StepName = (typeof STEPS)[number];
export type Level = "basic" | "mid" | "deep";
export type Change = "big_up" | "up" | "kept_high" | "same" | "down" | "none";

export type Proc = {
  room: number; step: string; tries: number; fails: Record<string, number>; hints: number; hint_ok?: number;
  active_sec: number; kit_sent: number; kit_ok: number; done_at: string | null;
};
export type Prog = { room: number; weather: boolean; ai: boolean; sensor: boolean; auto: boolean };
export type Rev = { room: number; step: string; correct: number; total: number }; // 챕터 끝 복습(설계안 14-4)

/** 수준(D3): 0~3 기초(모르겠어요 4개 이상도 기초), 4~5 보통, 6~8 심화 */
export const level = (answers: number[], correct: number): Level =>
  correct <= 3 || answers.filter((a) => a === UNKNOWN).length >= 4 ? "basic" : correct <= 5 ? "mid" : "deep";

export function change(pre: number | null, post: number | null): Change {
  if (pre === null || post === null) return "none";
  const d = post - pre;
  return d >= 3 ? "big_up" : d >= 1 ? "up" : d <= -1 ? "down" : pre >= 7 ? "kept_high" : "same";
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

export type Flag =
  | { kind: "stuck"; step: string; code: string; n: number }
  | { kind: "slow"; step: string; sec: number; median: number }
  | { kind: "unfinished"; steps: string[] }
  | { kind: "kit"; sent: number; ok: number };

export type Seat = {
  room: number; pre: number | null; post: number | null; level: Level | null; change: Change;
  steps: Record<string, { tries: number; fails: Record<string, number>; hints: number; hintOk: number; sec: number; kitSent: number; kitOk: number; done: boolean }>;
  reported: boolean; flags: Flag[];
  reviews: Record<string, { correct: number; total: number }>;
};

/** 한 회차의 자리별 카드. assess·proc·prog 는 모두 같은 기관·날짜·회차 */
export function seats(assess: Row[], proc: Proc[], prog: Prog[], rev: Rev[] = []): Seat[] {
  const rooms = [...new Set([...assess, ...proc, ...prog, ...rev].map((a) => a.room))].sort((a, b) => a - b);
  // 오래 머묾 기준: STEP 마다 기록이 있는 자리의 머문 시간 중앙값(자리 5 미만이거나 0 이면 안 씀)
  const med = new Map<string, number>();
  for (const step of new Set(proc.map((p) => p.step))) {
    const xs = proc.filter((p) => p.step === step && p.active_sec > 0).map((p) => p.active_sec);
    if (xs.length >= MIN_PAIRS) med.set(step, median(xs));
  }
  return rooms.map((room) => {
    const pre = assess.find((a) => a.room === room && a.phase === "pre");
    const post = assess.find((a) => a.room === room && a.phase === "post");
    const mine = proc.filter((p) => p.room === room);
    const p = prog.find((x) => x.room === room);
    const steps: Seat["steps"] = {};
    for (const r of mine) {
      steps[r.step] = { tries: r.tries, fails: r.fails ?? {}, hints: r.hints ?? 0, hintOk: r.hint_ok ?? 0, sec: r.active_sec, kitSent: r.kit_sent, kitOk: r.kit_ok, done: !!r.done_at };
    }
    const flags: Flag[] = [];
    for (const r of mine) {
      for (const [code, n] of Object.entries(r.fails ?? {})) if (n >= 3) flags.push({ kind: "stuck", step: r.step, code, n });
      const m = med.get(r.step);
      if (m && r.active_sec >= m * 1.5) flags.push({ kind: "slow", step: r.step, sec: r.active_sec, median: m });
    }
    if (p) {
      const left = STEPS.filter((s) => !p[s]);
      if (left.length) flags.push({ kind: "unfinished", steps: left });
    }
    const sent = mine.reduce((a, r) => a + r.kit_sent, 0);
    const ok = mine.reduce((a, r) => a + r.kit_ok, 0);
    if (sent >= 2 && ok * 2 < sent) flags.push({ kind: "kit", sent, ok });
    return {
      room, pre: pre?.correct ?? null, post: post?.correct ?? null,
      level: pre ? level(pre.answers, pre.correct) : null,
      change: change(pre?.correct ?? null, post?.correct ?? null),
      steps, reported: !!p || mine.length > 0, flags,
      reviews: Object.fromEntries(rev.filter((r) => r.room === room).map((r) => [r.step, { correct: r.correct, total: r.total }])),
    };
  });
}

/** 학급 요약: 사전 수준 분포·규칙 권고·STEP 완료·막힘 코드별 자리 수(선생님 화면, 자기 기관) */
export function classSummary(list: Seat[]) {
  const withPre = list.filter((s) => s.level);
  const levels = { basic: 0, mid: 0, deep: 0 };
  for (const s of withPre) levels[s.level!]++;
  const n = withPre.length;
  const advice: string[] = [];
  if (n >= MIN_PAIRS && levels.basic / n >= 0.4) advice.push("기초 수준이 40% 이상: STEP 1·3 칠판 예시를 먼저 보여 주세요");
  if (n >= MIN_PAIRS && levels.deep / n >= 0.3) advice.push("심화 수준이 30% 이상: 4시간판 심화 단계를 여는 것을 권합니다");
  const reported = list.filter((s) => s.reported);
  const done = Object.fromEntries(STEPS.map((st) => [st, reported.filter((s) => s.steps[st]?.done).length]));
  const codes = new Map<string, number>();
  for (const s of list) for (const [st, v] of Object.entries(s.steps)) for (const c of Object.keys(v.fails)) codes.set(`${st}:${c}`, (codes.get(`${st}:${c}`) ?? 0) + 1);
  const stuck = [...codes].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key, rooms]) => ({ step: key.split(":")[0], code: key.split(":")[1], rooms }));
  // 도움 뒤 해결(설계안 14-3): 힌트를 본 자리 수와 그중 힌트 뒤에 통과한 자리 수
  const helped = list.filter((s) => Object.values(s.steps).some((v) => v.hints > 0));
  const help = { rooms: helped.length, solved: helped.filter((s) => Object.values(s.steps).some((v) => v.hintOk > 0)).length };
  return { levels, withPre: n, advice, reported: reported.length, done, stuck, help, review: reviewRates(list.flatMap((s) => Object.entries(s.reviews).map(([step, r]) => ({ room: s.room, step, ...r }))), 1) };
}

/** STEP 마다 복습을 낸 자리 수와 정답률(%). 자리가 min 미만인 STEP 은 정답률을 비운다 */
export function reviewRates(rev: Rev[], min: number) {
  return Object.fromEntries(STEPS.map((st) => {
    const xs = rev.filter((r) => r.step === st);
    const t = xs.reduce((a, r) => a + r.total, 0);
    return [st, { rooms: xs.length, rate: xs.length >= min && t ? Math.round((xs.reduce((a, r) => a + r.correct, 0) / t) * 1000) / 10 : null }];
  }));
}

// ━━━ 기관 보고(8절) ━━━

/** 작은 묶음 숨기기: n < 5 인 칸을 숨기고, 숨긴 칸들의 자리 합이 1~4 면(합계·평균에서 빼서 되살릴 수 있음)
 *  숨긴 합이 5 이상이 될 때까지 다음으로 작은 칸도 숨긴다. 예: [5,0,1] → 모두, [10,7,3] → 7·3 */
export function hideSmall(ns: number[]): boolean[] {
  const hide = ns.map((n) => n < MIN_PAIRS);
  const hiddenSum = () => ns.reduce((a, n, i) => a + (hide[i] ? n : 0), 0);
  while (hiddenSum() > 0 && hiddenSum() < MIN_PAIRS) {
    const next = ns.map((n, i) => [n, i] as const).filter(([, i]) => !hide[i]).sort((a, b) => a[0] - b[0])[0];
    if (!next) break;
    hide[next[1]] = true;
  }
  return hide;
}

type ClassRun = { run: number; session_date: string; class_hours: number; grade: number | null; class_no: number | null };
type Full = Row & { session_date: string };
type ProcFull = Proc & { session_date: string; run: number };
type ProgFull = Prog & { session_date: string; run: number };

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

/** 회차 하나의 보고 줄. 자리 번호는 넣지 않는다 */
export function reportRow(day: string, run: number, cr: ClassRun | undefined, assess: Row[], proc: Proc[], prog: Prog[], rev: Rev[] = []) {
  const sum = summarize(assess);
  const list = seats(assess, proc, prog).filter((s) => s.change !== "none");
  const by = (["basic", "mid", "deep"] as const).map((lv) => list.filter((s) => s.level === lv));
  const hidden = sum.paired >= MIN_PAIRS ? hideSmall(by.map((g) => g.length)) : [true, true, true];
  const levels = Object.fromEntries((["basic", "mid", "deep"] as const).map((lv, i) => [lv, hidden[i]
    ? { rooms: null, gain: null }
    : { rooms: by[i].length, gain: avg(by[i].map((s) => s.post! - s.pre!)) }]));
  const reported = prog.length;
  const done = Object.fromEntries(STEPS.map((st) => [st, reported >= MIN_PAIRS ? Math.round((prog.filter((p) => p[st as StepName]).length / reported) * 1000) / 10 : null]));
  const codes = new Map<string, Set<number>>();
  for (const p of proc) for (const c of Object.keys(p.fails ?? {})) codes.set(`${p.step}:${c}`, (codes.get(`${p.step}:${c}`) ?? new Set()).add(p.room));
  const stuck = [...codes].map(([k, r]) => ({ key: k, rooms: r.size })).filter((x) => x.rooms >= MIN_PAIRS).sort((a, b) => b.rooms - a.rooms).slice(0, 5);
  return {
    date: day, run, grade: cr?.grade ?? null, classNo: cr?.class_no ?? null, hours: cr?.class_hours ?? null,
    paired: sum.paired >= MIN_PAIRS ? sum.paired : null, preAvg: sum.preAvg, postAvg: sum.postAvg, gainPp: sum.gainPp, improved: sum.improved,
    items: sum.items, levels, reported: reported >= MIN_PAIRS ? reported : null, done, stuck,
    review: Object.fromEntries(Object.entries(reviewRates(rev, MIN_PAIRS)).map(([st, v]) => [st, v.rate])) as Record<string, number | null>,
  };
}

const PAGE = 1000; // PostgREST 기본 최대 행 수. 나눠 읽을 때 순서가 흔들리지 않게 path 에 order 를 넣는다
export async function all<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await rows<T>(`${path}&limit=${PAGE}&offset=${offset}`);
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

/** 기관·기간의 회차별 보고 줄(날짜·회차 순). 진행 중 회차(오늘·지금 회차)는 뺀다:
 *  자리가 하나 늘 때마다 내려받아 차이를 보면 그 자리 점수가 되살아나므로, 초기화로 닫힌 회차만 고정 집계로 낸다 */
export async function report(id: string, from: string, to: string, open: { day: string; run: number }) {
  const range = `institution_id=eq.${id}&session_date=gte.${from}&session_date=lte.${to}`;
  const [assess, proc, prog, runs, rev] = await Promise.all([
    all<Full>(`assessments?${range}&select=room,run,phase,answers,correct,total,item_set,session_date&order=session_date,run,room,phase`),
    all<ProcFull>(`room_process?${range}&select=room,run,session_date,step,tries,fails,hints,active_sec,kit_sent,kit_ok,done_at&order=session_date,run,room,step`),
    all<ProgFull>(`room_progress?${range}&select=room,run,session_date,weather,ai,sensor,auto&order=session_date,run,room`),
    all<ClassRun & { session_date: string }>(`class_runs?${range}&select=run,session_date,class_hours,grade,class_no&order=run`),
    all<Rev & { session_date: string; run: number }>(`room_reviews?${range}&select=room,run,session_date,step,correct,total&order=session_date,run,room,step`),
  ]);
  const keys = [...new Set([...assess, ...proc, ...prog].filter((r) => r.run >= 1).map((r) => `${r.session_date}|${r.run}`))]
    .filter((k) => k !== `${open.day}|${open.run}`)
    .sort();
  return keys.map((k) => {
    const [day, r] = k.split("|");
    const run = Number(r);
    const at = <T extends { session_date: string; run: number }>(xs: T[]) => xs.filter((x) => x.session_date === day && x.run === run);
    return reportRow(day, run, runs.find((c) => c.run === run), at(assess), at(proc), at(prog), at(rev));
  });
}

const LV = { basic: "기초", mid: "보통", deep: "심화" } as const;
const STEP_NAME: Record<string, string> = { weather: "STEP1", ai: "STEP2", sensor: "STEP3", auto: "STEP4", battle: "대결", quiz: "퀴즈" };
const cell = (v: number | null) => (v === null ? "" : String(v));

/** 집계 CSV(엑셀용 BOM). 회차 한 줄, 자리·짝 번호·응답 원본 없음 */
export function reportCsv(list: Awaited<ReturnType<typeof report>>) {
  const head = [
    "날짜", "회차", "학년", "반", "수업판", "둘다낸학생수", "사전평균%", "사후평균%", "변화%p", "사후에더맞힌학생%",
    ...(["basic", "mid", "deep"] as const).flatMap((lv) => [`${LV[lv]}_자리수`, `${LV[lv]}_평균변화`]),
    "진행보고자리", ...STEPS.map((s) => `${STEP_NAME[s]}_완료%`), ...STEPS.map((s) => `${STEP_NAME[s]}_복습정답%`),
    ...ITEMS.flatMap((it, i) => [`문${i + 1}_${it.concept}_사전%`, `문${i + 1}_${it.concept}_사후%`]),
    "막힘상위(코드:자리수)",
  ];
  const lines = list.map((r) => [
    r.date, r.run, cell(r.grade), cell(r.classNo), cell(r.hours), r.paired === null ? "5 미만" : r.paired,
    cell(r.preAvg), cell(r.postAvg), cell(r.gainPp), cell(r.improved),
    ...(["basic", "mid", "deep"] as const).flatMap((lv) => [r.levels[lv].rooms === null ? "비공개" : r.levels[lv].rooms, cell(r.levels[lv].gain)]),
    r.reported === null ? "5 미만" : r.reported, ...STEPS.map((s) => cell(r.done[s])), ...STEPS.map((s) => cell(r.review[s] ?? null)),
    ...r.items.flatMap((it) => [cell(it.pre), cell(it.post)]),
    r.stuck.map((s) => `${STEP_NAME[s.key.split(":")[0]] ?? ""} ${s.key.split(":")[1]}:${s.rooms}`).join(" / "),
  ].join(","));
  return "﻿" + [head.join(","), ...lines].join("\r\n") + "\r\n";
}

const yearStart = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return `${m >= 3 ? y : y - 1}-03-01`;
};

/** 기관 보고·집계 CSV 공통 검사. 통과하면 { id, from, to, inst } */
export async function reportParams(req: NextRequest, limitKey: string) {
  const s = await staff(req);
  if (s instanceof Response) return s;
  const q = req.nextUrl.searchParams;
  const id = q.get("institution") ?? "";
  if (!UUID.test(id)) return fail("BAD_INSTITUTION", 400);
  if (!canAct(s, id, ["admin", "teacher"], true)) return fail("FORBIDDEN", 403);
  const to = q.get("to") ?? today();
  const from = q.get("from") ?? yearStart(to);
  if (!DAY.test(from) || !DAY.test(to) || from > to || Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return fail("BAD_RANGE", 400);
  if (await overLimit(`${limitKey}:${id}`, 60, 10)) return fail("RATE_LIMITED", 429);
  const inst = await institutionById(id);
  if (!inst) return fail("BAD_INSTITUTION", 400);
  return { id, from, to, inst, open: { day: today(), run: await assessRun(id) } };
}
