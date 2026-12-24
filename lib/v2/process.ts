"use client";

// ━━━ 과정 기록(학습 성장 설계안 5절): 검사 시도·막힘 종류·머문 시간을 이 PC 에 모았다가 진행 보고에 실어 보낸다 ━━━
//   학생이 친 글자는 남기지 않고 숫자와 막힘 코드만. 기관 수업(방 토큰)일 때만 모으고 테스트 모드는 모으지 않는다.
//   보낼 몫은 묶음(번호·회차)으로 굳혀 두고, 서버가 받았다고 답하면 지운다. 같은 묶음을 다시 보내도 서버가 한 번만 더한다.
import { safeGet, safeRemove, safeSet } from "../sim";
import { getLabCode } from "./labMode";
import { getRoomSession } from "./roomSession";

export type Step = "weather" | "ai" | "sensor" | "auto" | "battle" | "quiz";
type Acc = { tries?: number; hints?: number; hint_ok?: number; sec?: number; fails?: Record<string, number> };
type Steps = Partial<Record<Step, Acc>>;
export type Batch = { batch: string; run: number | null; steps: Steps };

const todayKst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

function base(): string | null {
  const code = getLabCode();
  const s = code ? getRoomSession(code) : null;
  return code && s && !s.token.startsWith("test.") ? `sfl:${code}:proc:${s.room}:${todayKst()}` : null;
}
const read = <T,>(k: string): T | null => {
  try {
    return JSON.parse(safeGet(k) ?? "null") as T | null;
  } catch {
    return null;
  }
};

/** 서버가 알려 준 지금 회차(진행 보고·문항 상태 응답). 사전·사후 문항 키와 묶음에 쓴다 */
export function rememberRun(run: unknown) {
  const b = base();
  if (!b || !Number.isInteger(run) || (run as number) < 1) return;
  const prev = safeGet(`${b}:run`);
  // 회차가 넘어가면(선생님 초기화) 아직 묶지 않은 앞 반 기록은 버린다. 이미 묶은 것은 옛 회차 번호로 가서 서버가 버린다
  if (prev && prev !== String(run)) safeRemove(`${b}:acc`);
  safeSet(`${b}:run`, String(run));
  if (prev && prev !== String(run)) window.dispatchEvent(new Event("sfl-help")); // 앞 반의 「선생님 부르기」는 새 회차 키에 없음
}
export function currentRun(): number | null {
  const b = base();
  const n = b ? Number(safeGet(`${b}:run`)) : NaN;
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function add(step: Step, f: (a: Acc) => void) {
  const b = base();
  if (!b) return;
  const all = read<Steps>(`${b}:acc`) ?? {};
  const a = (all[step] ??= {});
  f(a);
  safeSet(`${b}:acc`, JSON.stringify(all));
}

// 힌트·「선생님 부르기」 상태는 회차·입력 칸마다(초기화 뒤 다음 반에 남지 않게, 다른 칸 통과가 이 칸 해결로 세지지 않게)
const runKey = (b: string) => `${b}:r${currentRun() ?? 0}`;

/** 검사 버튼 한 번. 틀렸으면 막힘 코드도 하나 센다. 같은 칸에서 힌트를 본 뒤 처음 통과하면 「도움 뒤 해결」 하나 */
export function recordTry(step: Step, failCode: string | null, cell = step as string) {
  const b = base();
  const hinted = !!b && !failCode && safeGet(`${runKey(b)}:hinted:${cell}`) === "1";
  add(step, (a) => {
    a.tries = (a.tries ?? 0) + 1;
    if (failCode) a.fails = { ...a.fails, [failCode]: (a.fails?.[failCode] ?? 0) + 1 };
    if (hinted) a.hint_ok = (a.hint_ok ?? 0) + 1;
  });
  if (b && !failCode) {
    safeRemove(`${runKey(b)}:hinted:${cell}`);
    if (helpCell() === cell) setHelp(null);
  }
}

/** 「도움 받기」로 힌트 한 단계를 열었음 */
export function recordHint(step: Step, cell = step as string) {
  const b = base();
  if (b) safeSet(`${runKey(b)}:hinted:${cell}`, "1");
  add(step, (a) => {
    a.hints = (a.hints ?? 0) + 1;
  });
}

/** 힌트를 다 봐도 막혀 「선생님 부르기」를 누른 STEP·칸. 진행 보고에 실려 선생님 화면 급한 일에 뜬다. 그 칸을 통과하면 지운다 */
export function setHelp(step: Step | null, cell = step as string | null) {
  const b = base();
  if (!b) return;
  if (step) safeSet(`${runKey(b)}:help`, `${step}|${cell}`);
  else safeRemove(`${runKey(b)}:help`);
  window.dispatchEvent(new Event("sfl-help")); // 진행 보고가 바로 다시 나가게(layout Progress), 도움 상자도 따라 바뀜
}
const help = () => {
  const b = base();
  return (b ? safeGet(`${runKey(b)}:help`) : null)?.split("|") ?? null;
};
export const helpStep = (): Step | null => (help()?.[0] as Step | undefined) ?? null;
export const helpCell = (): string | null => help()?.[1] ?? null;

/** 화면이 앞에 떠 있던 초 */
export function recordSeconds(step: Step, sec: number) {
  add(step, (a) => {
    a.sec = (a.sec ?? 0) + sec;
  });
}

/** 보낼 묶음. 앞 묶음이 아직 안 갔으면 그것을 그대로(같은 번호로) 다시 보낸다 */
export function takeBatch(): Batch | null {
  const b = base();
  if (!b) return null;
  const out = read<Batch>(`${b}:out`);
  if (out) return out;
  const acc = read<Steps>(`${b}:acc`);
  if (!acc || !Object.keys(acc).length) return null;
  const next: Batch = { batch: crypto.randomUUID().replaceAll("-", ""), run: currentRun(), steps: acc };
  safeSet(`${b}:out`, JSON.stringify(next));
  safeRemove(`${b}:acc`);
  return next;
}

/** 서버가 받았거나(같은 번호 포함) 지난 회차라 버렸으면 지운다 */
export function batchSettled(batch: string) {
  const b = base();
  if (b && read<Batch>(`${b}:out`)?.batch === batch) safeRemove(`${b}:out`);
}

// ━━━ 막힘 종류 코드(설계안 5-3). 학생에게 보인 문장(한국어·영어)으로 가른다 ━━━
//   ponytail: 문장 정규식이라 검사기 문구를 크게 바꾸면 「other」로 몰린다. 그때는 검사기가 code 를 직접 돌려주게 바꾼다
const rule = (list: [string, RegExp][]) => (msg: string) => list.find(([, re]) => re.test(msg))?.[0] ?? "other";

export const envFailCode = rule([
  ["hangul", /한글|한\/영|Korean|Hangul/i],
  ["semicolon", /세미콜론|semicolon/i],
  ["quote", /따옴표|quote/i],
  ["spacing", /표기 약속|빈칸|space/i],
  ["short", /짧아요|too short/i],
  ["case", /대문자|upper/i],
  ["equals", /등호|equal/i],
  ["name", /이름|name/i],
]);

export const sqlFailCode = rule([
  ["empty", /입력한 뒤|Type an? SQL|enter/i],
  ["quote", /따옴표|quote/i],
  ["semicolon", /세미콜론|semicolon/i],
  ["comma", /콤마|comma\b/i], // 시연 수업에서 가장 많던 오류라 띄어쓰기와 따로 센다(설계안 14-3)
  ["bracket", /COUNT\(\*\) 형태|as COUNT\(\*\)/],
  ["spacing", /표기 약속|빈칸|space/i],
  // 아래 셋은 문장 속 다른 낱말(이름·핀·board·WHERE·LIMIT)에 먼저 걸리지 않게 앞에 둔다
  ["where_col", /보드를 가리키는 칸은|the board column is|WHERE 다음에는 (id|device_id)가|id should come after WHERE/],
  ["value", /핀만 시험|핀 번호는 숫자로|only try pins|pin number as digits|LIMIT은|LIMIT as/],
  ["where", /WHERE 절이 빠졌|WHERE clause is missing/],
  ["device", /내 보드|board/i],
  ["table", /테이블|table/i],
  ["where", /WHERE/],
  ["keyword", /명령|다음에는 (ORDER|BY|DESC|LIMIT|FROM|SET)|(SET|DESC) should come after|command|SELECT|UPDATE|ORDER|LIMIT|FROM/i],
  ["column", /컬럼|핀|만 바꿀|only change|column|pin/i],
  ["value", /숫자|이름|number|name|value/i],
]);
