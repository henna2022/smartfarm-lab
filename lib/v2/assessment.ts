"use client";

// ━━━ R4 사전·사후 문항(학생 PC): 서버 상태 묻기, 제출, 끊겼을 때 다시 보내기, 이어 풀기 ━━━
//   서버(이번 회차에 냈는지)가 기준이다. 이 PC 기록은 서버가 답하지 못할 때와 테스트 모드(저장 안 함)에만 쓴다.
//   키에 기관·방·오늘 날짜·회차가 들어가 다음 날이나 다른 방, 초기화 뒤 다음 반과 섞이지 않는다. 제출이 실패해도 수업은 멈추지 않는다.
import { safeGet, safeRemove, safeSet } from "../sim";
import { ITEMS, ITEM_SET, type Phase } from "../r4";
import { getLabCode, labFetch } from "./labMode";
import { getRoomSession } from "./roomSession";
import { currentRun, rememberRun } from "./process";

type Status = { pre: boolean; post: boolean; test?: boolean; run?: number };

const todayKst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

/** 기관 수업(방 토큰)으로 들어온 PC 면 키 앞머리, 아니면 null(개인 학습 · 구버전) */
function prefix(): string | null {
  const code = getLabCode();
  const session = code ? getRoomSession(code) : null;
  return code && session ? `sfl:${code}:assess:${session.room}:${todayKst()}` : null;
}
// 초안·낸 표시는 회차마다(초기화 뒤 다음 반이 앞 반 기록을 이어받지 않게). 보내지 못한 답은 회차 없는 키 하나에 두고
//   본문에 실은 회차로 서버가 가른다(지난 회차면 409 STALE_RUN 으로 버림). 회차를 알기 전에 낸 답도 잃지 않는다
const key = (phase: Phase, kind: "draft" | "done" | "pending") => {
  const p = prefix();
  return p ? `${p}${kind === "pending" ? "" : `:r${currentRun() ?? 1}`}:${phase}:${kind}` : null;
};

export const inLab = () => prefix() !== null;

/** 서버가 답하지 못하면 null */
export async function fetchStatus(): Promise<Status | null> {
  try {
    const r = await labFetch("/api/assessment", { signal: AbortSignal.timeout(5_000) });
    if (!r.ok) return null;
    const s = (await r.json()) as Status;
    rememberRun(s.run);
    return s;
  } catch {
    return null;
  }
}

/** 이 단계를 띄워야 하나. 보내지 못한 답이 있으면 낸 것으로 본다 */
export function needs(phase: Phase, status: Status | null): boolean {
  const pending = key(phase, "pending");
  const done = key(phase, "done");
  if (!pending || !done) return false;
  if (safeGet(pending)) return false;
  if (status && !status.test) return !status[phase];
  return safeGet(done) !== "1";
}

// 문항 화면을 연 때의 회차. 푸는 동안 서버가 다음 회차를 알려 와도 답은 연 회차로 보낸다(지난 회차면 서버가 버림)
const openedRun: Partial<Record<Phase, number | null>> = {};

export function loadDraft(phase: Phase): (number | null)[] {
  openedRun[phase] = currentRun();
  const k = key(phase, "draft");
  try {
    const v = JSON.parse((k && safeGet(k)) || "null");
    if (Array.isArray(v) && v.length === ITEMS.length) return v.map((a) => (Number.isInteger(a) ? a : null));
  } catch {
    /* 깨진 초안은 버린다 */
  }
  return ITEMS.map(() => null);
}

export function saveDraft(phase: Phase, answers: (number | null)[]) {
  const k = key(phase, "draft");
  if (k) safeSet(k, JSON.stringify(answers));
}

const post = (body: string) => labFetch("/api/assessment", { method: "POST", body, signal: AbortSignal.timeout(8_000) });
// 201 저장, 409 이미 냄·지난 회차, 400 은 다시 보내도 같다 → 더 보내지 않는다
const settled = (status: number) => status === 201 || status === 200 || status === 409 || status === 400;

/** 제출. 실패하면 이 PC 에 두고 다음에 화면을 열 때 flushPending 이 다시 보낸다 */
export async function submit(phase: Phase, answers: number[]): Promise<void> {
  const done = key(phase, "done");
  const pending = key(phase, "pending");
  const draft = key(phase, "draft");
  if (!done || !pending || !draft) return;
  const run = phase in openedRun ? openedRun[phase] : currentRun();
  const body = JSON.stringify({ phase, set: ITEM_SET, answers, run: run ?? undefined });
  safeSet(done, "1");
  safeRemove(draft);
  safeSet(pending, body); // 답을 기다리는 동안 창을 닫아도 남게 먼저 둔다
  await flushPending();
  // 사후 문항은 수업 끝이라 「다음에 화면을 열 때」가 없을 수 있다. 이 화면이 열려 있는 동안 몇 번 더 보낸다
  for (const sec of [5, 15, 30, 60]) setTimeout(() => void flushPending(), sec * 1000);
}

export async function flushPending(): Promise<void> {
  for (const phase of ["pre", "post"] as const) {
    const k = key(phase, "pending");
    const body = k && safeGet(k);
    if (!k || !body) continue;
    try {
      if (settled((await post(body)).status) && safeGet(k) === body) safeRemove(k); // 그새 다음 회차 답이 들어왔으면 남긴다
    } catch {
      /* 다음 기회에 */
    }
  }
}

/** 이 PC 에서 이 단계를 낸 것으로 둔다. test 주소 자동 입장(app/test/page.tsx)이 화면 목록에서 허브·STEP 을 바로 열게 쓴다.
 *  테스트 모드 PC 는 서버 대신 이 기록으로 관문을 정하고(needs), 사전 문항 화면(/control/pre)은 목록에서 따로 연다 */
export function markDone(phase: Phase) {
  const k = key(phase, "done");
  if (k) safeSet(k, "1");
}
