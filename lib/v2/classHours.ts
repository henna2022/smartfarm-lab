"use client";

// ━━━ 수업 판 (2 · 3 · 4시간판) ━━━
//   ▸ 선생님이 「수업 현황」 → 「관리」에서 고른 값(institutions.class_hours)을 학생 화면이 읽는다.
//     2 = STEP 2 잎 모델 실험 단계(⑥~⑨)와 선택 심화 카드를 뺀다, 4 = STEP 1 요청 주소 해부와 STEP 2 파이썬 단계를 더한다.
//   ▸ 테스트 모드 PC도 판을 따른다(팀 시험 주소에서 학생 화면 그대로 보기). 2시간판 강사 시연은 테스트 모드 띠의
//     「빠진 단계 보기」(이 PC에만 남는 sfl:lab:allsteps)를 켠 PC에서만 빠진 단계가 다시 보인다.
//   ▸ 기관 수업이 아니거나(구버전·개인) 못 읽으면 3. 지금까지의 화면 그대로다.
//   ▸ 값은 기관 코드별로 이 PC에 남겨 두고 첫 렌더부터 쓴다. 위저드가 저장된 위치를 복원할 때(방이 정해진 렌더)
//     단계 배열이 이미 판에 맞아 있어야 위치가 어긋나지 않는다. 서버 값은 STEP 화면을 열 때마다 다시 확인한다.
import { useEffect, useSyncExternalStore } from "react";
import { safeGet, safeRemove, safeSet } from "../sim";
import { useTestMode } from "../testMode";
import { getLabCode, LAB_EVENT, labFetch } from "./labMode";

export type ClassHours = 2 | 3 | 4;
const isHours = (h: unknown): h is ClassHours => h === 2 || h === 3 || h === 4;
const cacheKey = (code: string) => `sfl:lab:hours:${code}`;

const ALL_STEPS_KEY = "sfl:lab:allsteps";

const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener(LAB_EVENT, cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener(LAB_EVENT, cb);
  };
}

function snapshot(): ClassHours {
  const code = getLabCode();
  if (!code) return 3;
  const h = Number(safeGet(cacheKey(code)));
  return isHours(h) ? h : 3;
}

/** 서버 값을 받아 이 PC 저장분을 고친다. 실습 시작 때와 STEP 화면을 열 때 부른다 */
export async function refreshClassHours() {
  const code = getLabCode();
  if (!code) return;
  try {
    const res = await labFetch("/api/class-hours", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const data = (await res.json()) as { hours?: unknown };
    if (!isHours(data.hours) || safeGet(cacheKey(code)) === String(data.hours)) return;
    safeSet(cacheKey(code), String(data.hours));
    listeners.forEach((l) => l());
  } catch {
    /* 못 읽으면 저장분(없으면 3)으로 계속한다 */
  }
}

export function useClassHours(): ClassHours {
  const hours = useSyncExternalStore(subscribe, snapshot, () => 3 as const);
  useEffect(() => {
    void refreshClassHours();
  }, []);
  return hours;
}

/** 테스트 모드 띠의 「빠진 단계 보기」. 테스트 모드가 켜져 있을 때만 효과가 있다 */
export function useShowAllSteps(): boolean {
  return useSyncExternalStore(subscribe, () => safeGet(ALL_STEPS_KEY) === "1", () => false);
}
export function setShowAllSteps(on: boolean) {
  if (on) safeSet(ALL_STEPS_KEY, "1");
  else safeRemove(ALL_STEPS_KEY);
  listeners.forEach((l) => l());
}

/** 이 PC에서 2시간판으로 줄일지. STEP 2 위저드와 대시보드 세부 단계 목록이 같은 답을 쓴다 */
export function useShortClass(): boolean {
  const hours = useClassHours();
  const testMode = useTestMode();
  const showAll = useShowAllSteps();
  return hours === 2 && !(testMode && showAll);
}
