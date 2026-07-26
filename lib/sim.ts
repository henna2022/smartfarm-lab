"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 교육용 로컬 시뮬레이션 스토어 (/control 실습실 전용)
//
//   ▸ 실제 네트워크 / 실제 Supabase 를 전혀 쓰지 않는다.
//   ▸ 모든 데이터는 브라우저(localStorage) 안에서만 살아 있다.
//   ▸ 학생은 방 번호(1~15)별로 자기만의 "실습용 데이터베이스"를 가진다.
//   ▸ 스테이션(날씨·YOLO·센서)에서 버튼을 누르면 실습용 테이블에 행이 INSERT
//     되고, 이를 화면에서 "Supabase 로 전송되는 것처럼" 보여준다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { useCallback, useSyncExternalStore } from "react";

export type Station = "weather" | "yolo" | "sensor" | "camera";

// ━━━ 실습용 테이블 행 타입 (실제 Supabase 스키마를 흉내) ━━━
// 공통 베이스: 모든 실습용 테이블 행이 가지는 컬럼.
export interface SimRow {
  id: number;
  created_at: string;
}
export interface WeatherRow extends SimRow {
  region: string;
  temp: number;
  sky: string; // 맑음 / 구름 / 비
}
export interface DiagnosisRow extends SimRow {
  crop: string;
  label: string; // 건강한 잎 / 병해 의심 / 해충 흔적
  confidence: number;
}
export interface SensorRow extends SimRow {
  device_id: string;
  temp: number;
  hum: number;
  soil?: number; // 토양수분(%) — 실물 센서 보드에도 있는 항목, 물 주기(관수) 판단 기준 (구 저장분에는 없음)
}
export interface CameraRow extends SimRow {
  file: string; // 시뮬레이션 스냅샷 파일명 (예: frame_0007.jpg)
  note: string; // 카메라가 본 것 (예: 딸기 잎 감지)
}

// ━━━ STEP2·캡스톤용 확장 타입 (SimRow 아닌 순수 값 객체) ━━━
export interface YoloRun {
  epoch: number;
  accuracy: number;
} // STEP2 실험 로그
export interface YoloTest {
  truth: "건강" | "병";
  pred: "건강" | "병";
} // STEP2 혼동행렬
export interface YoloQualityRun {
  kind: "양" | "라벨"; // 실험 A(데이터 양) / 실험 B(라벨 오염)
  detail: string; // 예: "클래스당 4장" / "라벨 2장 오염"
  baseAcc: number; // 기준(전체 데이터) 검증 정확도 %
  expAcc: number; // 실험 조건 검증 정확도 %
  at: string; // ISO 시각
} // STEP2 데이터 품질 실험 기록
export interface AutoRule {
  id: number;
  source: Station;
  condition: string;
  action: string;
} // 캡스톤 자동화 규칙

export interface StationState {
  active: boolean;
  payload: Record<string, unknown>;
}

export interface RoomState {
  stations: Record<Station, StationState>;
  weather_cache: WeatherRow[];
  diagnoses: DiagnosisRow[];
  sensor_readings: SensorRow[];
  camera_frames: CameraRow[];
  yolo_runs: YoloRun[]; // STEP2 실험 로그(에폭별 정확도)
  yolo_tests: YoloTest[]; // STEP2 혼동행렬(정답 vs 예측)
  yolo_quality: YoloQualityRun[]; // STEP2 데이터 품질 실험(데이터 양·라벨 오염)
  camera_summary: string; // STEP4 카메라가 본 것 요약
  automation_rules: AutoRule[]; // 캡스톤 자동화 규칙
  quiz: { score: number; total: number; at: string } | null; // 마무리 골든벨 퀴즈 결과
  gpio_guesses: Record<string, string>; // STEP3 GPIO 탐구 — 핀 번호별 학생 추측
  sql_attempts: { runs: number; errors: number }; // STEP3 SQL 콘솔 — 실행·오류 횟수 (교사 참고용)
}

// ━━━ 방 번호 1~15 ━━━
export const ROOMS: string[] = Array.from({ length: 15 }, (_, i) => String(i + 1));
/** 방 미배정 상태 — 허브가 방 선택(진입) 화면을 보여주는 기준 */
export const NO_ROOM = "";

const ROOM_KEY = "dg_sim_room";
const stateKey = (room: string) => `dg_sim_state:${room}`;

// ━━━ 학교 PC 안전 저장소 래퍼 ━━━
//   ▸ 키오스크/보안 정책 PC에서는 localStorage 접근 자체가 throw 되거나(quota 0,
//     SecurityError) 시크릿 모드로 저장이 막힐 수 있다.
//   ▸ 아래 래퍼는 절대 throw 하지 않고, 저장 불가 시 세션 내 메모리 폴백으로 동작한다.
//     (새로고침하면 사라지지만 앱이 백지가 되지는 않는다)
const memStore = new Map<string, string>();
let storageBroken = false;

export function safeGet(key: string): string | null {
  // 같은 세션에서 우리가 쓴 값이 항상 최신 (setItem 실패 시 localStorage는 구값)
  if (memStore.has(key)) return memStore.get(key)!;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    storageBroken = true;
    return null;
  }
}

export function safeSet(key: string, value: string) {
  memStore.set(key, value);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    storageBroken = true; // 접근 차단·quota 초과 — 메모리 폴백만 유지
  }
}

export function safeRemove(key: string) {
  memStore.delete(key);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    storageBroken = true;
  }
}

/** 이 PC에서 localStorage 저장이 제한되어 있는지 (마운트 후 useEffect에서 호출) */
export function isStorageLimited(): boolean {
  if (typeof window === "undefined") return false;
  if (storageBroken) return true;
  try {
    const probe = "__dg_storage_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return false;
  } catch {
    storageBroken = true;
    return true;
  }
}

function emptyState(): RoomState {
  return {
    stations: {
      weather: { active: false, payload: {} },
      yolo: { active: false, payload: {} },
      sensor: { active: false, payload: {} },
      camera: { active: false, payload: {} },
    },
    weather_cache: [],
    diagnoses: [],
    sensor_readings: [],
    camera_frames: [],
    yolo_runs: [],
    yolo_tests: [],
    yolo_quality: [],
    camera_summary: "",
    automation_rules: [],
    quiz: null,
    gpio_guesses: {},
    sql_attempts: { runs: 0, errors: 0 },
  };
}
// 참고: 예전 저장분에 있던 reflections("생각 정리") 필드는 load()의 스프레드 병합으로
// 읽기는 그대로 허용된다(크래시 없음). 쓰기·표시만 하지 않는다.

// ━━━ 인메모리 캐시 + 구독자 (간단한 외부 스토어) ━━━
const cache = new Map<string, RoomState>();
const listeners = new Set<(room: string) => void>();
const EMPTY: RoomState = emptyState(); // 서버 스냅샷용 안정 참조

// ━━━ 자동화 규칙 조건 라벨 마이그레이션 (구 라벨 → 신 라벨) ━━━
//   조건 문자열은 화면의 CONDITION_EVAL 키와 일치해야 작동한다.
//   라벨 문구가 바뀌면 여기에 한 줄만 추가하면 구 저장 규칙이 로드 시 자동 치환된다.
const LEGACY_CONDITION_LABELS: Record<string, string> = {
  "토양수분이 30% 아래로 내려가면(마름)": "토양수분이 40% 아래로 내려가면(마름)",
  // 2026-07-25 — 온도 조건 둘이 이름만 다르고 판정은 똑같이 센서 온도를 봤다.
  // 날씨 조건이 날씨를 보도록 고치면서 출처가 드러나는 이름으로 나눴다.
  "기온이 30°C를 넘으면": "바깥 기온이 30°C를 넘으면",
  "온도가 30°C를 넘으면": "센서 온도가 30°C를 넘으면",
};

function migrateRules(rules: AutoRule[]): AutoRule[] {
  const seen = new Set<string>();
  const out: AutoRule[] = [];
  for (const r of rules) {
    const condition = LEGACY_CONDITION_LABELS[r.condition] ?? r.condition;
    // 치환 결과가 기존 규칙과 겹치면(같은 소스·조건·행동) 중복 제거
    const key = `${r.source}|${condition}|${r.action}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(condition === r.condition ? r : { ...r, condition });
  }
  return out;
}

function load(room: string): RoomState {
  const cached = cache.get(room);
  if (cached) return cached;
  let s = emptyState();
  if (typeof window !== "undefined") {
    try {
      const raw = safeGet(stateKey(room));
      if (raw) {
        // 예전에 저장된 상태에도 새 스테이션/테이블(카메라 등)이 항상 존재하도록 병합
        const parsed = JSON.parse(raw) as Partial<RoomState>;
        const base = emptyState();
        s = {
          ...base,
          ...parsed,
          stations: { ...base.stations, ...(parsed.stations ?? {}) },
        };
        // 구 라벨로 저장된 자동화 규칙을 현재 라벨로 치환 (매핑 실패로 항상 false가 되는 것 방지)
        s.automation_rules = migrateRules(s.automation_rules);
      }
    } catch {
      /* 손상된 데이터는 무시하고 빈 상태로 */
    }
  }
  cache.set(room, s);
  return s;
}

function save(room: string, next: RoomState) {
  cache.set(room, next);
  safeSet(stateKey(room), JSON.stringify(next));
  listeners.forEach((fn) => fn(room));
}

function subscribe(fn: (room: string) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// ━━━ id 시퀀스 (항상 증가) ━━━
let idSeq = Date.now();
const nextId = () => ++idSeq;
const ROW_CAP = 80; // 테이블당 최근 N행만 보관

// ━━━ 쓰기(액션) — 항상 새 객체/배열을 만들어 React 가 변화를 감지하게 함 ━━━
export function activateStation(
  room: string,
  station: Station,
  payload: Record<string, unknown> = {}
) {
  const s = load(room);
  save(room, {
    ...s,
    stations: { ...s.stations, [station]: { active: true, payload } },
  });
}

export function deactivateStation(room: string, station: Station) {
  const s = load(room);
  save(room, {
    ...s,
    stations: { ...s.stations, [station]: { active: false, payload: {} } },
  });
}

export function insertWeather(
  room: string,
  row: Omit<WeatherRow, "id" | "created_at">
): WeatherRow {
  const s = load(room);
  const full: WeatherRow = { ...row, id: nextId(), created_at: new Date().toISOString() };
  save(room, { ...s, weather_cache: [...s.weather_cache, full].slice(-ROW_CAP) });
  return full;
}

export function insertDiagnosis(
  room: string,
  row: Omit<DiagnosisRow, "id" | "created_at">
): DiagnosisRow {
  const s = load(room);
  const full: DiagnosisRow = { ...row, id: nextId(), created_at: new Date().toISOString() };
  save(room, { ...s, diagnoses: [...s.diagnoses, full].slice(-ROW_CAP) });
  return full;
}

export function insertSensor(
  room: string,
  row: Omit<SensorRow, "id" | "created_at">
): SensorRow {
  const s = load(room);
  const full: SensorRow = { ...row, id: nextId(), created_at: new Date().toISOString() };
  save(room, { ...s, sensor_readings: [...s.sensor_readings, full].slice(-ROW_CAP) });
  return full;
}

export function insertCameraFrame(
  room: string,
  row: Omit<CameraRow, "id" | "created_at">
): CameraRow {
  const s = load(room);
  const full: CameraRow = { ...row, id: nextId(), created_at: new Date().toISOString() };
  save(room, { ...s, camera_frames: [...s.camera_frames, full].slice(-ROW_CAP) });
  return full;
}

// ━━━ STEP2: YOLO 실험 로그(에폭별 정확도) ━━━
export function addYoloRun(room: string, run: YoloRun) {
  const s = load(room);
  save(room, { ...s, yolo_runs: [...s.yolo_runs, run].slice(-12) });
}

export function clearYoloRuns(room: string) {
  const s = load(room);
  save(room, { ...s, yolo_runs: [] });
}

// ━━━ STEP2: 데이터 품질 실험 기록(데이터 양·라벨 오염 비교) ━━━
export function addYoloQuality(room: string, q: YoloQualityRun) {
  const s = load(room);
  // 예전 저장분에는 yolo_quality가 없을 수 있다 (load 병합으로 기본값이 채워지지만 방어)
  save(room, { ...s, yolo_quality: [...(s.yolo_quality ?? []), q].slice(-8) });
}

export function clearYoloQuality(room: string) {
  const s = load(room);
  save(room, { ...s, yolo_quality: [] });
}

// ━━━ STEP2: 혼동행렬 테스트 결과(정답 vs 예측) ━━━
export function addYoloTest(room: string, t: YoloTest) {
  const s = load(room);
  save(room, { ...s, yolo_tests: [...s.yolo_tests, t].slice(-40) });
}

export function clearYoloTests(room: string) {
  const s = load(room);
  save(room, { ...s, yolo_tests: [] });
}

// ━━━ STEP4: 카메라가 본 것 요약 ━━━
export function setCameraSummary(room: string, text: string) {
  const s = load(room);
  save(room, { ...s, camera_summary: text });
}

// ━━━ 캡스톤: 자동화 규칙(추가 시 id 부여 후 반환) ━━━
export function addRule(room: string, rule: Omit<AutoRule, "id">): AutoRule {
  const s = load(room);
  const full: AutoRule = { ...rule, id: nextId() };
  save(room, { ...s, automation_rules: [...s.automation_rules, full].slice(-20) });
  return full;
}

export function removeRule(room: string, id: number) {
  const s = load(room);
  save(room, { ...s, automation_rules: s.automation_rules.filter((r) => r.id !== id) });
}

// ━━━ STEP3: GPIO 탐구 — 핀 번호별 학생 추측 저장 ━━━
export function setGpioGuess(room: string, pin: number, guess: string) {
  const s = load(room);
  save(room, { ...s, gpio_guesses: { ...s.gpio_guesses, [String(pin)]: guess } });
}

export function clearGpioGuesses(room: string) {
  const s = load(room);
  save(room, { ...s, gpio_guesses: {} });
}

// ━━━ STEP3: SQL 콘솔 실행 기록 (교사 참고용 — 몇 번 시도하고 몇 번 틀렸는지) ━━━
export function recordSqlAttempt(room: string, ok: boolean) {
  const s = load(room);
  // 예전 저장분에는 sql_attempts가 없을 수 있다 (load 병합으로 기본값이 채워지지만 방어)
  const cur = s.sql_attempts ?? { runs: 0, errors: 0 };
  save(room, {
    ...s,
    sql_attempts: { runs: cur.runs + 1, errors: cur.errors + (ok ? 0 : 1) },
  });
}

// ━━━ 마무리 골든벨 퀴즈 결과(불변 갱신) ━━━
export function setQuizResult(room: string, score: number, total: number) {
  const s = load(room);
  save(room, { ...s, quiz: { score, total, at: new Date().toISOString() } });
}

// ━━━ 세부 단계 위저드 위치 저장 키 (STEP 페이지의 StepWizard 가 사용) ━━━
//   variant 는 같은 STEP 안에서 단계 구성이 다른 화면을 가를 때 쓴다.
//   STEP 3 이 그렇다 — 실물 5단계(board·lcd·gpio·measure·control)와 체험 3단계
//   (power·measure·detective)가 키를 공유하면, 실물 ⑤에서 체험으로 넘어갈 때
//   위치가 마지막 단계로 잘려 전원도 안 켠 채 "이상치 탐정"에 떨어진다.
export const WIZARD_VARIANTS = ["real", "virtual"] as const;
export type WizardVariant = (typeof WIZARD_VARIANTS)[number];

export const wizardKey = (station: Station, room: string, variant?: WizardVariant) =>
  `dg_wizard:${station}:${room}` + (variant ? `:${variant}` : "");

export function resetRoom(room: string) {
  // "처음부터 다시"이므로 STEP1 인증키(dg_kma_key)도 함께 지워 잠금 상태로 되돌린다
  safeRemove("dg_kma_key:" + room);
  // 세부 단계 위저드 위치도 첫 단계로 되돌린다 (STEP별 저장분 + variant 저장분 전부)
  (Object.keys(emptyState().stations) as Station[]).forEach((st) => {
    safeRemove(wizardKey(st, room));
    WIZARD_VARIANTS.forEach((v) => safeRemove(wizardKey(st, room, v)));
  });
  save(room, emptyState());
}

export function completedCount(s: RoomState): number {
  return (Object.keys(s.stations) as Station[]).filter((k) => s.stations[k].active).length;
}

// ━━━ 교사확인·검증용 파생값 ━━━
/** 자동화 규칙에서 실제로 사용된 데이터 소스(Station)의 유니크 목록 */
export function automationSourcesUsed(s: RoomState): Station[] {
  return [...new Set(s.automation_rules.map((r) => r.source))];
}

/** 학생 활동의 "깊이" 요약 (교사확인 배지 + 검증에 사용) */
export function depthSummary(s: RoomState): {
  rules: number;
  sources: number;
  experiments: number;
  camera: boolean;
  quiz: string | null;
} {
  return {
    rules: s.automation_rules.length,
    sources: automationSourcesUsed(s).length,
    experiments: s.yolo_runs.length,
    camera: s.camera_summary.trim().length > 0,
    quiz: s.quiz ? s.quiz.score + "/" + s.quiz.total : null,
  };
}

// ━━━ 현재 방 번호 외부 스토어 (교사 배정 후 잠금) ━━━
//   ▸ 학생은 진입 화면에서 한 번 고르면 그 뒤로 바꿀 수 없다(잠금).
//   ▸ 선생님용 예외: ① URL ?room=N 으로 덮어쓰기(하드 로드 시 반영),
//     ② 허브의 "방 배정 다시 하기"(clearRoom)로 잠금 해제.
let currentRoom: string | null = null;
const roomListeners = new Set<() => void>();

// ?room 덮어쓰기는 1회용 — 소비했으면 주소에서 지운다. 남겨두면 새로고침 때마다
// 다시 적용되어 "방 배정 다시 하기"·새 방 선택이 옛 번호로 되돌아간다.
function stripRoomParam() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("room")) return;
  url.searchParams.delete("room");
  // Next 라우터의 history.state는 그대로 유지한 채 주소만 정리
  window.history.replaceState(window.history.state, "", url);
}

function getRoomSnapshot(): string {
  if (currentRoom == null) {
    if (typeof window === "undefined") return NO_ROOM;
    // 선생님용: ?room=N 이 있으면 잠긴 방보다 우선한다 (PC 사전 세팅·잘못 고른 방 교정)
    const fromQuery = new URLSearchParams(window.location.search).get("room");
    if (fromQuery && ROOMS.includes(fromQuery)) {
      currentRoom = fromQuery;
      safeSet(ROOM_KEY, fromQuery);
      stripRoomParam(); // 소비 완료 — 주소에 남은 ?room이 이후 재배정을 되돌리지 않게
    } else {
      const saved = safeGet(ROOM_KEY);
      currentRoom = saved && ROOMS.includes(saved) ? saved : NO_ROOM;
    }
  }
  return currentRoom;
}

/** 현재 잠긴 방 번호 (미배정이면 NO_ROOM) — 훅 밖(가드·이벤트 핸들러)에서 사용 */
export function getLockedRoom(): string {
  return getRoomSnapshot();
}

export function setRoom(r: string) {
  if (!ROOMS.includes(r)) return; // 유효하지 않은 값은 무시 (잠금 유지)
  currentRoom = r;
  safeSet(ROOM_KEY, currentRoom);
  stripRoomParam(); // 주소에 옛 ?room이 남아 있으면 새 배정이 새로고침에 되돌아간다
  roomListeners.forEach((fn) => fn());
}

/** 선생님용: 방 배정 잠금 해제 — 진입 화면으로 돌아간다 (방별 데이터는 그대로 유지) */
export function clearRoom() {
  currentRoom = NO_ROOM;
  safeRemove(ROOM_KEY);
  stripRoomParam(); // 주소에 남은 ?room이 해제 직후 새로고침으로 재배정되지 않게
  roomListeners.forEach((fn) => fn());
}

// ━━━ 훅: 현재 방 번호 ━━━
export function useRoom(): [string, (room: string) => void] {
  const room = useSyncExternalStore(
    (cb) => {
      roomListeners.add(cb);
      return () => roomListeners.delete(cb);
    },
    getRoomSnapshot,
    () => NO_ROOM
  );
  return [room, setRoom];
}

// ━━━ 훅: 특정 방의 실습 상태 (변경 시 자동 리렌더) ━━━
export function useRoomState(room: string): RoomState {
  const subscribeRoom = useCallback(
    (cb: () => void) => subscribe((changed) => (changed === room ? cb() : undefined)),
    [room]
  );
  const getSnapshot = useCallback(() => load(room), [room]);
  return useSyncExternalStore(subscribeRoom, getSnapshot, () => EMPTY);
}
