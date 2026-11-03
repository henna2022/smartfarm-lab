"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 교육용 로컬 시뮬레이션 스토어 (/control 실습실 전용)
//
//   ▸ 실제 네트워크 / 실제 Supabase 를 전혀 쓰지 않는다.
//   ▸ 모든 데이터는 브라우저(localStorage) 안에서만 살아 있다.
//   ▸ 학생은 방 번호(1~15)별로 자기만의 "실습용 데이터베이스"를 가진다.
//   ▸ 스테이션(날씨·AI 비전·센서)에서 버튼을 누르면 실습용 테이블에 행이 INSERT
//     되고, 이를 화면에서 "Supabase 로 전송되는 것처럼" 보여준다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { useCallback, useSyncExternalStore } from "react";
import { type PlantSelection } from "./crops";
import { getLabCode } from "./v2/labMode";
import { getRoomSession } from "./v2/roomSession";
import { CLASSROOM_PLANT } from "./classroom";
import { legacyTransferStorageKey, upgradeTransferState } from "./transferLegacy";

// 네 번째는 STEP 4 「미니 캡스톤 자동화」(/control/auto). 예전 STEP 4 카메라("camera")는 2026-10-21 에 없앴다 —
// 옛 저장분의 stations.camera 는 load() 가 버린다.
export type Station = "weather" | "transfer" | "sensor" | "auto";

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
  confidence: number | null; // 학습 범위 밖 보류는 신뢰도 없이 null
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

// ━━━ STEP2용 확장 타입 (SimRow 아닌 순수 값 객체) ━━━
export interface TransferRun {
  epoch: number;
  accuracy: number;
} // STEP2 실험 로그
export interface TransferTest {
  truth: "건강" | "병" | "익음" | "아직";
  pred: "건강" | "병" | "익음" | "아직";
  hold?: boolean; // 판단보류였는가(예전 기록에는 없음)
} // STEP2 혼동행렬
export interface TransferQualityRun {
  kind: "양" | "라벨"; // 실험 A(데이터 양) / 실험 B(라벨 오염)
  detail: string; // 예: "클래스당 4장" / "라벨 2장 오염"
  baseAcc: number; // 기준(전체 데이터) 검증 정확도 %
  expAcc: number; // 실험 조건 검증 정확도 %
  at: string; // ISO 시각
} // STEP2 데이터 품질 실험 기록
export interface TransferLossRun {
  epochs: number;
  learningRate: number;
  trainLoss: number; // 이번 학습 마지막 epoch의 훈련 loss (소수 셋째 자리, model.fit() 실측치)
  valAcc: number; // 이번 학습 마지막 epoch의 검증 정확도 %(model.fit()의 validationData=홀드아웃)
  holdoutAcc?: number; // ⑤ 홀드아웃 평가(개별 채점)의 실측 정확도 % — 아직 안 했으면 없음
} // STEP2 실험④ 「loss를 더 낮춰 보기」 기록표 — 학습을 실행할 때마다 한 행씩 쌓인다

export interface StationState {
  active: boolean;
  payload: Record<string, unknown>;
}

export interface RoomState {
  plant: PlantSelection;
  stations: Record<Station, StationState>;
  weather_cache: WeatherRow[];
  diagnoses: DiagnosisRow[];
  sensor_readings: SensorRow[];
  camera_frames: CameraRow[]; // STEP 2 마지막 카메라 판정
  transfer_runs: TransferRun[]; // STEP2 실험 로그(에폭별 정확도)
  transfer_tests: TransferTest[]; // STEP2 혼동행렬(정답 vs 예측)
  transfer_quality: TransferQualityRun[]; // STEP2 데이터 품질 실험(데이터 양·라벨 오염)
  transfer_loss_runs: TransferLossRun[]; // STEP2 실험④ 「loss를 더 낮춰 보기」 기록표
  quiz: { score: number; total: number; at: string } | null; // 마무리 골든벨 퀴즈 결과
  gpio_guesses: Record<string, string>; // STEP3 GPIO 탐구 — 핀 번호별 학생 추측
  sql_attempts: { runs: number; errors: number }; // STEP3 SQL 콘솔 — 실행·오류 횟수 (교사 참고용)
}

// ━━━ 방 번호 1~15 ━━━
export const ROOMS: string[] = Array.from({ length: 15 }, (_, i) => String(i + 1));
// ━━━ 교사용 방 0번 (교탁 시연 보드 esp32-00) ━━━
//   학생 15자리가 다 차도 선생님이 STEP 3 실물 수신·SQL·LED/팬/펌프를 시연하는 방.
//   ROOMS 에 넣지 않는다 — 방 고르기 화면·보드 현황·순위표·자리 코드는 ROOMS(1~15)만 돈다.
//   들어가는 길은 /teacher 「교사용 방 열기」(= /control?room=0)이고, 보드 명령은 테스트 모드인
//   PC에서만 서버가 받는다(app/api/device).
export const TEACHER_ROOM = "0";
const isRoomId = (r: string) => getLabCode()
  ? /^(?:[1-9]|[1-3][0-9]|40)$/.test(r)
  : ROOMS.includes(r) || r === TEACHER_ROOM;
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
// storageBroken이 바뀌는 순간(마운트 후 언제든) 구독한 화면에 알린다 — 예전에는 허브 화면이
// 마운트 시 1회만 프로브해서, 세션 도중(용량 소진 등) 저장이 막히면 그 뒤로 이어지는 어떤
// 화면(STEP·센서·퀴즈)에도 경고가 뜨지 않았고, 그 화면들의 "저장됨" 문구는
// 실패를 모른 채 그대로 성공을 확언했다.
const storageListeners = new Set<() => void>();
function markStorageBroken() {
  if (storageBroken) return;
  storageBroken = true;
  storageListeners.forEach((fn) => fn());
}

export function safeGet(key: string): string | null {
  // 같은 세션에서 우리가 쓴 값이 항상 최신 (setItem 실패 시 localStorage는 구값)
  if (memStore.has(key)) return memStore.get(key)!;
  if (typeof window === "undefined") return null;
  try {
    const current = window.localStorage.getItem(key);
    if (current !== null) return current;
    const legacyKey = legacyTransferStorageKey(key);
    const legacy = legacyKey ? window.localStorage.getItem(legacyKey) : null;
    if (legacy !== null && legacyKey) {
      // Delete the old key only after the replacement is durably stored.
      if (safeSet(key, legacy)) safeRemove(legacyKey);
    }
    return legacy;
  } catch {
    markStorageBroken();
    return null;
  }
}

/** 반환값: 이번 호출이 localStorage에 실제로 남았는지 (false면 이 세션 메모리 폴백뿐 —
 *  새로고침·다른 화면의 "선생님 확인"에는 나타나지 않는다). 호출자가 실패를 구분해
 *  성공 문구를 잘못 확언하지 않게 하려면 이 값을 확인한다. */
export function safeSet(key: string, value: string): boolean {
  memStore.set(key, value);
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    markStorageBroken(); // 접근 차단·quota 초과 — 메모리 폴백만 유지
    return false;
  }
}

export function safeRemove(key: string) {
  memStore.delete(key);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    markStorageBroken();
  }
}

/** 이 PC에서 localStorage 저장이 제한되어 있는지 능동 프로브(실제 쓰기 시도) —
 *  storageBroken을 아직 모르는 상태(예: 화면 진입 직후, 아직 한 번도 safeSet을 안 쓴 시점)에서
 *  미리 알아채려 할 때 쓴다. 렌더 중이 아니라 마운트 후 useEffect에서 호출한다. */
export function isStorageLimited(): boolean {
  if (typeof window === "undefined") return false;
  if (storageBroken) return true;
  try {
    const probe = "__dg_storage_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return false;
  } catch {
    markStorageBroken();
    return true;
  }
}

/** 훅: 이 PC에서 저장이 제한된 상태인가 — safeGet/safeSet/safeRemove가 실패를 감지한
 *  순간(세션 도중이라도) 구독한 모든 화면이 즉시 반응한다. */
export function useStorageLimited(): boolean {
  return useSyncExternalStore(
    (cb) => {
      storageListeners.add(cb);
      return () => storageListeners.delete(cb);
    },
    () => storageBroken,
    () => false
  );
}

function emptyState(): RoomState {
  return {
    plant: CLASSROOM_PLANT,
    stations: {
      weather: { active: false, payload: {} },
      transfer: { active: false, payload: {} },
      sensor: { active: false, payload: {} },
      auto: { active: false, payload: {} },
    },
    weather_cache: [],
    diagnoses: [],
    sensor_readings: [],
    camera_frames: [],
    transfer_runs: [],
    transfer_tests: [],
    transfer_quality: [],
    transfer_loss_runs: [],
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

// ━━━ 다른 탭이 이 방의 저장 상태를 바꾸면 이 탭의 캐시도 맞춘다 ━━━
//   load() 는 캐시가 있으면 그대로 돌려주고 localStorage 를 다시 읽지 않는다(아래 load()
//   주석). 그래서 다른 탭/화면이 resetRoom() 으로 localStorage 를 지워도, 이미 이 방을
//   읽어 둔 탭은 그 사실을 모른 채 옛 캐시를 들고 있다가 다음 save() 에서 그대로 다시
//   써 넣어 초기화를 되살려 놓는다 — 실물 센서 폴링 탭(2초마다 insertSensor 가
//   load→save)이 특히 취약하다. storage 이벤트는 "다른 탭이 바꿨을 때만" 뜨므로(같은
//   탭의 변경으로는 안 뜬다) 여기서 그 방의 캐시만 지우면, 다음 load() 가 localStorage 를
//   다시 읽어 최신 값(초기화 포함)을 그대로 따라간다.
//   ▸ memStore(safeGet/safeSet 의 세션 폴백 캐시, 위 116행)도 함께 지워야 한다 — 이 탭이
//     그 방에 한 번이라도 저장한 적이 있으면 safeGet 이 memStore 를 먼저 보고 돌려주므로,
//     cache 만 지우면 load() 가 localStorage 대신 그 폴백의 옛 값을 다시 읽어 버린다.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === "smartfarm_personal_v1") { memStore.delete(e.key); return; }
    if (!e.key) { memStore.delete("smartfarm_personal_v1"); return; } // localStorage.clear() 등 — 방 단위로 알 수 없어 손대지 않는다
    const m = /^dg_sim_state:(.+)$/.exec(e.key);
    if (!m) return;
    const room = m[1];
    memStore.delete(e.key);
    cache.delete(room);
    listeners.forEach((fn) => fn(room));
  });
}

function load(room: string): RoomState {
  const cached = cache.get(room);
  if (cached) return cached;
  let s = emptyState();
  if (typeof window !== "undefined") {
    try {
      const raw = safeGet(stateKey(room));
      if (raw) {
        // 예전에 저장된 상태에도 새 스테이션/테이블이 항상 존재하도록 병합.
        //   스테이션은 지금 네 개만 받는다 — 옛 stations.camera 가 남으면 완료 수(completedCount)가 5가 된다.
        const parsed = upgradeTransferState(JSON.parse(raw)) as Partial<RoomState>;
        const upgraded = JSON.stringify(parsed);
        if (upgraded !== raw) safeSet(stateKey(room), upgraded);
        const base = emptyState();
        const st: Partial<Record<string, StationState>> = parsed.stations ?? {};
        s = {
          ...base,
          ...parsed,
          // 납품 설정이 이전 브라우저의 작물 선택보다 우선한다.
          plant: CLASSROOM_PLANT,
          stations: Object.fromEntries(
            (Object.keys(base.stations) as Station[]).map((k) => [k, st[k] ?? base.stations[k]])
          ) as RoomState["stations"],
        };
      }
    } catch {
      /* 손상된 데이터는 무시하고 빈 상태로 */
    }
  }
  cache.set(room, s);
  return s;
}

/** 반환값: localStorage에 실제로 남았는지 (safeSet 참고 — false면 이 세션 메모리뿐) */
function save(room: string, next: RoomState): boolean {
  cache.set(room, next);
  const persisted = safeSet(stateKey(room), JSON.stringify(next));
  listeners.forEach((fn) => fn(room));
  return persisted;
}

function subscribe(fn: (room: string) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// 표 4종의 id 는 DB identity 처럼 표마다 1, 2, 3… 으로 붙인다. 예전에는 Date.now()
//   시퀀스(13자리)라 허브의 좁은 표에서 id 칸이 값 열을 밀어냈고, 실물 표(48213 같은 작은
//   정수)와 규칙이 달라 보였다 (2026-10-16 화면 점검 D5). 행은 끝에 붙으므로 마지막 id + 1.
const nextRowId = (rows: readonly { id: number }[]) => (rows.length ? rows[rows.length - 1].id : 0) + 1;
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
  const full: WeatherRow = { ...row, id: nextRowId(s.weather_cache), created_at: new Date().toISOString() };
  save(room, { ...s, weather_cache: [...s.weather_cache, full].slice(-ROW_CAP) });
  return full;
}

export function insertDiagnosis(
  room: string,
  row: Omit<DiagnosisRow, "id" | "created_at">
): DiagnosisRow {
  const s = load(room);
  const full: DiagnosisRow = { ...row, id: nextRowId(s.diagnoses), created_at: new Date().toISOString() };
  save(room, { ...s, diagnoses: [...s.diagnoses, full].slice(-ROW_CAP) });
  return full;
}

export function insertSensor(
  room: string,
  row: Omit<SensorRow, "id" | "created_at">
): SensorRow {
  const s = load(room);
  const full: SensorRow = { ...row, id: nextRowId(s.sensor_readings), created_at: new Date().toISOString() };
  save(room, { ...s, sensor_readings: [...s.sensor_readings, full].slice(-ROW_CAP) });
  return full;
}

export function insertCameraFrame(
  room: string,
  row: Omit<CameraRow, "id" | "created_at">
): CameraRow {
  const s = load(room);
  const full: CameraRow = { ...row, id: nextRowId(s.camera_frames), created_at: new Date().toISOString() };
  save(room, { ...s, camera_frames: [...s.camera_frames, full].slice(-ROW_CAP) });
  return full;
}

// ━━━ STEP2: 전이학습 실험 로그(에폭별 정확도) ━━━
export function addTransferRun(room: string, run: TransferRun) {
  const s = load(room);
  save(room, { ...s, transfer_runs: [...s.transfer_runs, run].slice(-12) });
}

export function clearTransferRuns(room: string) {
  const s = load(room);
  save(room, { ...s, transfer_runs: [] });
}

// ━━━ STEP2: 데이터 품질 실험 기록(데이터 양·라벨 오염 비교) ━━━
export function addTransferQuality(room: string, q: TransferQualityRun) {
  const s = load(room);
  // 예전 저장분에는 transfer_quality가 없을 수 있다 (load 병합으로 기본값이 채워지지만 방어)
  save(room, { ...s, transfer_quality: [...(s.transfer_quality ?? []), q].slice(-8) });
}

export function clearTransferQuality(room: string) {
  const s = load(room);
  save(room, { ...s, transfer_quality: [] });
}

// ━━━ STEP2 실험④ 「loss를 더 낮춰 보기」 — 학습(④)을 실행할 때마다 한 행씩 쌓인다 ━━━
//   최근 10행만 보관 — 새로고침해도 남고, 방 초기화(resetRoom)에는 다른 실습 데이터와
//   함께 지워진다(같은 dg_sim_state:<방> 안에 있으므로 별도 스윕 등록이 필요 없다).
export function addTransferLossRun(room: string, run: TransferLossRun) {
  const s = load(room);
  save(room, { ...s, transfer_loss_runs: [...(s.transfer_loss_runs ?? []), run].slice(-10) });
}

/** ⑤ 홀드아웃 평가가 끝나면, 방금 학습(④)이 남긴 마지막 행에 실측 홀드아웃 정확도를
 *  뒤늦게 채운다 — 재채점("다시 채점하기")해도 같은 행을 덮어쓸 뿐이라 안전하다. */
export function setLastTransferLossRunHoldout(room: string, holdoutAcc: number) {
  const s = load(room);
  const runs = s.transfer_loss_runs ?? [];
  if (runs.length === 0) return;
  const next = runs.slice();
  next[next.length - 1] = { ...next[next.length - 1], holdoutAcc };
  save(room, { ...s, transfer_loss_runs: next });
}

export function clearTransferLossRuns(room: string) {
  const s = load(room);
  save(room, { ...s, transfer_loss_runs: [] });
}

// ━━━ STEP2: 혼동행렬 테스트 결과(정답 vs 예측) ━━━
export function addTransferTest(room: string, t: TransferTest) {
  const s = load(room);
  // 상한은 시험 문제 최대 장수보다 커야 한다(견본 50장씩이면 클래스당 최대 47장). 작으면
  // 혼동행렬이 앞쪽 채점을 잘라 위의 정확도(전체 장수 기준)와 어긋난다.
  save(room, { ...s, transfer_tests: [...s.transfer_tests, t].slice(-200) });
}

export function clearTransferTests(room: string) {
  const s = load(room);
  save(room, { ...s, transfer_tests: [] });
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
//   반환값: 실제로 이 PC에 저장됐는지 — 저장 제한(용량 초과 등)이면 false. 호출자가
//   "저장됨" 문구를 실제와 다르게 확언하지 않도록 화면에서 이 값을 확인한다.
export function setQuizResult(room: string, score: number, total: number): boolean {
  const s = load(room);
  return save(room, { ...s, quiz: { score, total, at: new Date().toISOString() } });
}

// ━━━ 세부 단계 위저드 위치 저장 키 (STEP 페이지의 StepWizard 가 사용) ━━━
//   variant 는 같은 STEP 안에서 단계 구성이 다른 화면을 가를 때 쓴다.
//   STEP 3 이 그렇다 — 실물 6단계(board·lcd·gpio·measure·control·sql)와 체험 4단계
//   (power·measure·detective·sql)가 키를 공유하면, 실물 ⑥에서 체험으로 넘어갈 때
//   위치가 마지막 단계로 잘려 전원도 안 켠 채 엉뚱한 단계에 떨어진다.
export type WizardVariant = "real" | "virtual";

//   방이 아직 안 정해진 순간(하이드레이션 첫 렌더는 useRoom 의 서버 스냅샷 NO_ROOM 으로
//   그려진다)에는 **빈 문자열**을 돌려준다. 그대로 `dg_wizard:transfer:` 같은 방 없는 키를
//   만들면 StepWizard 가 거기에 위치를 써 버리는데, 그 키는 방 이름표가 없어
//   roomScopedKeys 의 초기화 스윕(`:<방>` 끝 / `:<방>:` 중간)에 걸리지 않아 영원히 남는다.
//   StepWizard 는 빈 키를 "복원도 저장도 하지 않음"으로 다룬다.
export const wizardKey = (station: Station, room: string, variant?: WizardVariant) =>
  room === NO_ROOM
    ? ""
    : `dg_wizard:${station}:${room}` + (variant ? `:${variant}` : "");

/**
 * 이 방에 속한 저장 키(`dg_*:<room>`)를 전부 찾아낸다.
 *
 * 초기화가 키를 하나씩 손으로 나열하던 시절에는, 새 활동이 저장 키를 추가할 때마다
 * 여기에 등록하는 걸 잊으면 "초기화했는데 안 지워지는 진행"이 조용히 생겼다
 * (실제로 dg_urlparts·dg_farmvars·dg_hysteresis 셋이 그렇게 빠져 있었고, 다음 학생
 * 화면에 앞 학생의 정답과 풀린 잠금이 그대로 남았다). 이제는 접두사로 쓸어 담는다.
 *
 * 방과 무관한 전역 키(dg_sim_room·dg_lang)는 `:room` 꼬리가 없어 걸리지 않는다 —
 * 방 잠금과 언어 설정은 초기화해도 유지되는 것이 맞다.
 */
function roomScopedKeys(room: string): string[] {
  // 방 번호가 **키 끝**에 오는 것(dg_kma_key:1)과 **중간**에 오는 것(dg_wizard:sensor:1:real)
  // 둘 다 잡아야 한다 — 끝만 보면 위저드의 variant 저장분이 살아남아, 초기화 직후
  // STEP 3 이 3단계에서 가짜 ✓ 와 함께 열린다.
  //   ":1:" 로 검사하므로 11번 방(":11:")은 걸리지 않는다.
  const suffix = `:${room}`;
  const middle = `:${room}:`;
  const keys = new Set<string>();
  const match = (k: string | null) =>
    !!k && k.startsWith("dg_") && (k.endsWith(suffix) || k.includes(middle));
  for (const k of memStore.keys()) if (match(k)) keys.add(k);
  if (typeof window !== "undefined") {
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (match(k)) keys.add(k!);
      }
    } catch {
      /* 저장 제한 PC — localStorage 열거가 막히면 메모리 폴백분만 지운다 */
    }
  }
  return [...keys];
}

export function resetRoom(room: string) {
  // "처음부터 다시" — 이 방 이름표가 붙은 저장분을 전부 지운다.
  //   STEP1 인증키(dg_kma_key), 세부 단계 위저드 위치(dg_wizard:*, variant 포함),
  //   STEP1 URL 해부(dg_urlparts), STEP 4 체험 모드 선택(dg_automode),
  //   진행 상태(dg_sim_state) 까지 한 번에.
  roomScopedKeys(room).forEach(safeRemove);
  save(room, emptyState());
}

export function completedCount(s: RoomState): number {
  return (Object.keys(s.stations) as Station[]).filter((k) => s.stations[k].active).length;
}

// ━━━ 현재 방 번호 외부 스토어 (교사 배정 후 잠금) ━━━
//   ▸ 학생은 진입 화면에서 한 번 고르면 그 뒤로 바꿀 수 없다(잠금).
//   ▸ 선생님용 예외: ① URL ?room=N 으로 덮어쓰기(하드 로드 시 반영),
//     ② /teacher 화면의 "방 배정 다시 하기"(clearRoom)로 잠금 해제.
//   ▸ ①은 이 PC에 이미 고른 방과 다르면 묻고 바꾼다(링크 하나로 남의 방이 되지 않게, 2026-10-22).
//     스냅샷(렌더 중)에서는 묻지 않고 pendingRoom 에 담아 두기만 한다 — 마운트 뒤 resolveRoomQuery 가 한 번 묻는다.
let currentRoom: string | null = null;
let pendingRoom: string | null = null;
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
  const code = getLabCode();
  if (code) return String(getRoomSession(code)?.room ?? NO_ROOM);
  if (currentRoom == null) {
    if (typeof window === "undefined") return NO_ROOM;
    // 선생님용: ?room=N 이 있으면 잠긴 방보다 우선한다 (PC 사전 세팅·잘못 고른 방 교정)
    //   ▸ 보드 이름이 esp32-02 라 교사는 자연스럽게 `?room=02` 를 친다. 예전에는 그 값이
    //     ROOMS("1"~"15")에 없어 **조용히 무시**되고 주소에는 그대로 남았다 — 주소창은
    //     02번을 가리키는데 PC 는 앞 시간 방인 상태로 수업이 시작된다. 숫자로 읽어 정규화한다.
    //   ▸ 그래도 범위 밖(16·문자)이면 주소에서 지운다. 0 은 교사용 방(TEACHER_ROOM)이다. 남겨 두면 새로고침할 때마다
    //     같은 거짓말이 반복되고, 교사가 「방 배정 다시 하기」로 고친 것도 되돌아간다.
    const rawQuery = new URLSearchParams(window.location.search).get("room");
    const fromQuery =
      rawQuery && /^\d+$/.test(rawQuery.trim()) ? String(Number(rawQuery.trim())) : rawQuery;
    const saved = safeGet(ROOM_KEY);
    if (fromQuery && isRoomId(fromQuery) && saved && isRoomId(saved) && saved !== fromQuery) {
      currentRoom = saved; // 고른 방이 따로 있다 — 바꿀지는 마운트 뒤에 묻는다(주소의 room 은 그때 지운다)
      pendingRoom = fromQuery;
    } else if (fromQuery && isRoomId(fromQuery)) {
      currentRoom = fromQuery;
      safeSet(ROOM_KEY, fromQuery);
      stripRoomParam(); // 소비 완료 — 주소에 남은 ?room이 이후 재배정을 되돌리지 않게
    } else {
      if (rawQuery != null) stripRoomParam(); // 못 알아들은 값은 주소에 남기지 않는다
      currentRoom = saved && isRoomId(saved) ? saved : NO_ROOM;
    }
  }
  return currentRoom;
}

/** ?room 이 고른 방과 달라 미뤄 둔 전환을 마운트 뒤 한 번 처리한다(LabShell).
 *  ask 가 true 면 바꾸고, 아니면 지금 방 그대로 두고 주소의 room 만 지운다. */
export function resolveRoomQuery(ask: (from: string, to: string) => boolean) {
  // 하이드레이션 첫 렌더는 서버 스냅샷만 쓰고, 부모의 스냅샷 확인 effect 는 이 자식 effect 뒤에 돈다 —
  //   그래서 ?room 을 아직 아무도 안 읽었을 수 있다. 여기서 먼저 읽는다.
  if (getLabCode()) {
    pendingRoom = null;
    stripRoomParam();
    return;
  }
  const from = getRoomSnapshot();
  const to = pendingRoom;
  if (to == null) return;
  pendingRoom = null;
  if (ask(from, to)) setRoom(to);
  else stripRoomParam();
}

/** 현재 잠긴 방 번호 (미배정이면 NO_ROOM) — 훅 밖(가드·이벤트 핸들러)에서 사용 */
export function getLockedRoom(): string {
  return getRoomSnapshot();
}

export function setRoom(r: string) {
  const code = getLabCode();
  if (code && String(getRoomSession(code)?.room ?? NO_ROOM) !== r) return;
  if (!isRoomId(r)) return; // 유효하지 않은 값은 무시 (잠금 유지)
  currentRoom = r;
  safeSet(ROOM_KEY, currentRoom);
  stripRoomParam(); // 주소에 옛 ?room이 남아 있으면 새 배정이 새로고침에 되돌아간다
  roomListeners.forEach((fn) => fn());
}

/** 방 배정 잠금 해제 — 진입 화면으로 돌아간다 (방별 데이터는 건드리지 않는다).
 *  /teacher 「방 배정 다시 하기」와 허브 「이 방 초기화」(resetRoomFully 뒤)가 부른다 */
export function clearRoom() {
  currentRoom = NO_ROOM;
  safeRemove(ROOM_KEY);
  stripRoomParam(); // 주소에 남은 ?room이 해제 직후 새로고침으로 재배정되지 않게
  roomListeners.forEach((fn) => fn());
}

// ━━━ 다른 탭에서 방 배정이 바뀌면 이 탭의 방 잠금도 맞춘다 ━━━
//   /teacher 의 "방 배정 다시 하기"(clearRoom)·?room= 재배정(setRoom)은 그 탭의
//   localStorage 만 바로 바꾼다. currentRoom 은 모듈 메모리 캐시라, 새로고침 없이
//   열려 있는 다른 /control 탭은 이 변화를 저절로 모른다 — 그 탭은 옛 방 번호로
//   계속 잠긴 채 정상 동작을 계속하고, 다음 학생이 그 탭을 이어 쓰면 전 학생의
//   진행 상태(dg_sim_state:<옛 방>) 위에 그대로 이어 쓰게 된다. 위(194행) dg_sim_state:*
//   리스너는 이 키(방 이름표 `:<room>`이 없는 dg_sim_room)에 안 걸리므로 따로 듣는다.
//   ▸ currentRoom 을 비우는 것만으로는 부족하다 — safeGet(116행)은 memStore(이 탭이
//     한 번이라도 그 키에 safeSet 한 적이 있으면 남는 세션 폴백 캐시)를 localStorage
//     보다 먼저 본다. 이 탭이 처음 방을 배정받을 때 이미 safeSet(ROOM_KEY, ...)을 한
//     번 거쳤으므로(587·606행), memStore 를 같이 지우지 않으면 currentRoom 을 null로
//     비워도 getRoomSnapshot() 이 safeGet 을 통해 그 옛 값을 다시 돌려줘 아무 것도
//     안 바뀐 것처럼 보인다 — 위 dg_sim_state:* 리스너(211행)가 memStore.delete 를
//     먼저 하는 것과 같은 이유다.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== ROOM_KEY) return;
    memStore.delete(ROOM_KEY);
    currentRoom = null; // 캐시를 비워 다음 getRoomSnapshot() 이 storage 를 다시 읽게 한다
    roomListeners.forEach((fn) => fn());
  });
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
