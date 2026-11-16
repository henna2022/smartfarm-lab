"use client";

// ━━━ 전시 화면(/video)의 키트 연동: 영상이 흐르는 대로 이 방 키트에 명령을 보낸다 ━━━
//   ▸ 수업 코드로 들어온 PC(방 토큰)에서만 보낸다. 명령은 STEP 3 「원격 제어」와 같은 길(/api/device → 서버 검사 → 키트)이다.
//   ▸ 고르는 규칙은 lib/expoCues.ts. 여기서는 영상 시각을 받아 차례대로 보내고, 결과를 화면에 알려 준다.
//   ▸ 설정(연동 켜기, 펌프 포함, 미리 보내는 초)은 이 PC 에만 남는다.
import { type RefObject, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Cue, type KitPatch, stepCues } from "@/lib/expoCues";
import { safeGet, safeSet } from "@/lib/sim";
import { getLabCode, LAB_EVENT, labFetch } from "@/lib/v2/labMode";
import { getRoomSession } from "@/lib/v2/roomSession";

export const EXPO_VIDEO = "/expo/smartfarm-lab-expo.mp4";
export const EXPO_POSTER = "/expo/smartfarm-lab-expo.jpg";
const EXPO_CUES = "/expo/cues.json";

const KEY = { on: "sfl:expo:on", pump: "sfl:expo:pump", lead: "sfl:expo:lead" } as const;
export const LEAD_DEFAULT = 5; // 키트가 명령을 따르기까지 걸리는 시간 어림(초). 현장에서 맞춘다
export const LEAD_MAX = 15;

const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener(LAB_EVENT, cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener(LAB_EVENT, cb);
  };
}
function save(key: string, value: string) {
  safeSet(key, value);
  listeners.forEach((l) => l());
}
const roomNow = () => {
  const code = getLabCode();
  return (code && getRoomSession(code)?.room) || 0;
};
const leadNow = () => {
  const n = Number(safeGet(KEY.lead) ?? LEAD_DEFAULT);
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), LEAD_MAX) : LEAD_DEFAULT;
};

export interface ExpoResult {
  label: string;
  ok: boolean;
  /** 실패했을 때 운영자에게 보일 문장 */
  message: string | null;
}

const REFUSALS: Record<string, string> = {
  NO_KIT: "이 방에 연결된 키트가 없습니다.",
  BOARD_OFF: "키트에서 측정값이 오지 않습니다. 전원과 Wi-Fi를 확인해 주세요.",
  PUMP_LOCKED: "키트 조작이 잠겨 있습니다.",
  PUMP_COOLDOWN: "펌프 대기 시간이라 물 주기를 건너뛰었습니다.",
  RATE_LIMITED: "요청이 많아 잠시 쉬는 중입니다.",
  BAD_TOKEN: "수업 입장이 만료됐습니다. 수업 코드로 다시 들어와 주세요.",
  FORBIDDEN: "이 PC에서는 키트를 움직일 수 없습니다.",
  NETWORK: "인터넷 연결을 확인해 주세요.",
};

async function sendPatch(patch: KitPatch): Promise<string | null> {
  try {
    const res = await labFetch("/api/device", { method: "POST", body: JSON.stringify({ patch }), signal: AbortSignal.timeout(8000) });
    if (res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { error?: unknown };
    return res.status === 401 ? "BAD_TOKEN" : typeof data.error === "string" ? data.error : `HTTP_${res.status}`;
  } catch (e) {
    return e instanceof Error && e.message === "BAD_TOKEN" ? "BAD_TOKEN" : "NETWORK";
  }
}

export function useExpoSync(video: RefObject<HTMLVideoElement | null>) {
  const room = useSyncExternalStore(subscribe, roomNow, () => 0);
  const enabled = useSyncExternalStore(subscribe, () => safeGet(KEY.on) !== "0", () => true);
  const withPump = useSyncExternalStore(subscribe, () => safeGet(KEY.pump) === "1", () => false);
  const lead = useSyncExternalStore(subscribe, leadNow, () => LEAD_DEFAULT);
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [second, setSecond] = useState(0);
  const [last, setLast] = useState<ExpoResult | null>(null);
  const sent = useRef<ReadonlySet<number>>(new Set());
  const prev = useRef<number | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const linked = room > 0;
  const active = linked && enabled && !!cues;

  useEffect(() => {
    let alive = true;
    fetch(EXPO_CUES, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: { cues?: Cue[] }) => { if (alive && Array.isArray(d.cues)) setCues(d.cues); })
      .catch(() => { if (alive) setCues([]); });
    return () => { alive = false; };
  }, []);

  const push = useCallback((label: string, patch: KitPatch) => {
    queue.current = queue.current.then(async () => {
      const code = await sendPatch(patch);
      setLast({ label, ok: code === null, message: code === null ? null : (REFUSALS[code] ?? `명령을 보내지 못했습니다(${code}).`) });
    });
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const tick = () => {
      setSecond(Math.floor(el.currentTime));
      if (!active || !cues) return;
      const step = stepCues(cues, sent.current, prev.current, el.currentTime, lead, withPump);
      sent.current = step.sent;
      prev.current = el.currentTime;
      for (const s of step.send) push(s.label, s.patch);
    };
    // 연동을 켜거나 설정을 바꾼 직후에는 지금 영상 위치의 상태부터 맞춘다
    prev.current = null;
    el.addEventListener("timeupdate", tick);
    el.addEventListener("seeked", tick);
    el.addEventListener("play", tick);
    return () => {
      el.removeEventListener("timeupdate", tick);
      el.removeEventListener("seeked", tick);
      el.removeEventListener("play", tick);
    };
  }, [video, active, cues, lead, withPump, push]);

  /** 키트를 처음 상태(영상 0초의 명령)로 돌린다 */
  const resetKit = useCallback(() => {
    if (linked && cues?.length) push("키트 처음 상태", cues[0].patch);
  }, [linked, cues, push]);

  const upcoming = cues?.find((c) => c.t - lead > second && (withPump || !c.pump)) ?? null;
  return {
    /** 이 PC 가 들어가 있는 방 번호. 0 이면 수업 코드로 들어오지 않은 PC 라 영상만 나온다 */
    room,
    linked,
    /** 명령 목록을 읽었는가(빈 목록이면 영상만 나온다) */
    ready: cues !== null,
    cueCount: cues?.length ?? 0,
    enabled,
    setEnabled: (on: boolean) => save(KEY.on, on ? "1" : "0"),
    withPump,
    setWithPump: (on: boolean) => save(KEY.pump, on ? "1" : "0"),
    lead,
    setLead: (n: number) => save(KEY.lead, String(Math.min(Math.max(Math.round(n), 0), LEAD_MAX))),
    /** 마지막으로 보낸 명령과 결과 */
    last,
    /** 다음에 보낼 명령과 남은 초(없으면 null) */
    next: active && upcoming ? { label: upcoming.label, inSec: Math.max(0, Math.round(upcoming.t - lead - second)) } : null,
    resetKit,
  };
}
