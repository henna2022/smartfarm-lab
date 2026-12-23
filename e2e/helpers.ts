import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import type { ExamMode } from "../lib/examScore";

// ━━━ 방 배정 잠금 헬퍼 ━━━
//   방 번호는 이제 진입 화면에서 한 번 고르면 잠긴다(localStorage dg_sim_room).
//   테스트는 페이지 로드 전에 잠금을 미리 심어(addInitScript) 진입 화면을 건너뛰고
//   결정적으로 실습 화면에서 시작한다.
export const ROOM = "1";
export const STATE_KEY = `dg_sim_state:${ROOM}`;

export async function lockRoom(page: Page, room: string = ROOM) {
  await page.addInitScript((r) => {
    try {
      localStorage.setItem("dg_sim_room", r as string);
      // 기존 수업 테스트는 준비를 마친 딸기 방에서 시작한다. 선택 화면은 plant-setup.spec에서 검증.
      const key = `dg_sim_state:${r}`;
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, JSON.stringify({ plant: { cropId: "strawberry", stageId: "unknown" } }));
      }
    } catch {
      /* 저장 제한 환경이면 앱의 메모리 폴백이 동작 */
    }
  }, room);
}

// ━━━ 테스트 모드 켜기 ━━━
//   스위치는 학생 화면(위저드 칩 줄·허브)에서 빠지고 /teacher 「이 PC 정리」의 가린
//   비밀번호 칸으로 옮겼다(2026-10-16). 켠 상태는 서버가 준 쿠키라 화면을 옮겨도 유지된다.
//   지금 화면이 있으면 켠 뒤 그 주소로 돌아온다(완전 이동이라 모듈 메모리는 비워진다).
export async function enableTestMode(page: Page, pin: string) {
  const back = page.url();
  await page.goto("/teacher");
  await page.getByLabel("테스트 모드 비밀번호").fill(pin);
  await page.getByRole("button", { name: "테스트 모드 켜기" }).click();
  await expect(page.getByText("이 PC는 테스트 모드가 켜져 있습니다.")).toBeVisible();
  if (back.startsWith("http")) await page.goto(back);
}

/** 테스트 모드를 켜려면 서버에 서명 비밀(EDU_TEST_SECRET)이 있어야 한다. 없으면 켜기가 503(NO_SECRET)이라 
 *  켜기가 필요한 시험은 건너뛴다. 올바른 비밀번호로 켜 보니 틀린 시도 한도에는 걸리지 않고, 바로 끄므로 이 시험의 브라우저에 켜진 상태를 남기지 않는다. */
export async function skipWithoutTestSecret(page: Page, pin: string) {
  const res = await page.request.post("/api/test-mode", { data: { pin } });
  await page.request.post("/api/test-mode", { data: { off: true } }); // 켜진 채 두면 /teacher 에 비밀번호 칸이 없어 enableTestMode 가 막힌다
  test.skip(res.status() === 503, "서버에 EDU_TEST_SECRET 이 없어 테스트 모드를 켤 수 없는 빌드");
}

/** 이 빌드에 교육용 Supabase 주소·키가 들어 있는가. 빌드에 박혀서 실행기의 환경변수로는 알 수 없다(E2E_BASE_URL 로 다른 서버를 볼 수도 있다).
 *  /teacher 는 설정된 빌드면 방 점수 표를 읽고, 아니면 「설정되지 않은 빌드」 안내를 띄운다. 읽기만 한다. */
export async function eduBuildConfigured(page: Page): Promise<boolean> {
  const probe = await page.context().newPage();
  let requested = false;
  await probe.route("**/rest/v1/room_scores**", (route) => {
    requested = true;
    return route.fulfill({ json: [] });
  });
  try {
    await probe.goto("/teacher");
    const unconfigured = probe.getByText("교육용 데이터베이스가 설정되지 않은 빌드예요", { exact: false });
    await expect.poll(async () => requested || await unconfigured.isVisible()).toBe(true);
    return requested;
  } finally {
    await probe.close();
  }
}

// ━━━ STEP 3 공용 헬퍼 — 어떤 환경에서든 "체험 모드 · 전원 꺼짐" 상태로 진입 ━━━
//   ▸ 프로덕션은 교육용 Supabase가 빌드에 들어 있어, 실물 보드(esp32-NN)가 살아 있으면
//     프로브("실물 보드를 찾는 중…") 후 실물 모드로 진입한다. 수업 당일엔 보드 15대가
//     전부 live일 수 있으므로, 실물 모드를 만나면 "체험 모드로 전환" 버튼으로 빠져나와
//     시뮬레이션 시나리오를 결정적으로 이어간다.
//   ▸ 실물 모드가 이미 첫 측정값을 받아 스테이션을 연결(전원 켜짐)했을 수 있으므로,
//     그 경우 '연결 해제'로 표준 시작 상태(전원 꺼짐)로 되돌린다.
export async function openVirtualSensorLab(page: Page) {
  await lockRoom(page); // 방 잠금이 없으면 /control 진입 화면으로 리다이렉트되므로 선행
  await page.goto("/control/sensor");

  const powerOnBtn = page.getByRole("button", { name: "전원 켜기" });
  const powerOffBtn = page.getByRole("button", { name: "전원 끄기" });
  const toVirtualBtn = page.getByRole("button", {
    name: "체험 모드로 전환 (시뮬레이션 실습)",
  });

  // 프로브 단계가 끝나면 체험 모드("전원 켜기") 또는 실물 모드("체험 모드로 전환")
  // 둘 중 하나가 나타난다 — 원격 Supabase 왕복을 감안해 여유 있게 대기.
  await expect(powerOnBtn.or(toVirtualBtn).first()).toBeVisible({ timeout: 30_000 });

  if (await toVirtualBtn.isVisible()) {
    await toVirtualBtn.click();
    // 체험 모드 화면 렌더 완료 대기 — 전원 버튼(켜기/끄기 중 하나)이 뜬다
    await expect(powerOnBtn.or(powerOffBtn).first()).toBeVisible();
    if (await powerOffBtn.isVisible()) {
      // 실물 모드에서 이미 연결됨 → 해제하면 전원도 꺼진 초기 상태로 돌아온다
      //   「연결 해제」는 학생 실수를 막으려고 「문제가 생겼을 때」 접힌 칸 안에 있다
      await page.getByText("문제가 생겼을 때").click();
      await page.getByRole("button", { name: "연결 해제" }).click();
    }
  }

  await expect(powerOnBtn).toBeVisible();
}

// ━━━ 실물 보드 목(mock) 픽스처 ━━━
//   교육용 Supabase REST 를 라우트 목으로 대체해 "실물 모드"를 결정적으로 재현할 때
//   a11y·mobile·smoke 세 스위트가 똑같이 필요로 하는 두 조각이다. 각자 복사해 두면
//   앱의 실물 판정 기준(아래 freshReadings 주석)이 바뀔 때 한 곳만 고치고 나머지가
//   조용히 어긋난다 — 실제로 스위트마다 조금씩 다른 사본이 돌아다니고 있었다.
export const REAL_DEVICE_ID = "esp32-01";

/** devices 테이블 한 행. over 로 필요한 칸만 덮어쓴다. */
export function deviceRow(over: Record<string, unknown> = {}) {
  return {
    id: REAL_DEVICE_ID,
    led_on: false,
    fan_on: false,
    pump_on: false,
    lcd_name: null,
    probe_pin: null,
    updated_at: new Date().toISOString(),
    ...over,
  };
}

/** PostgREST 규약대로 최신순(desc) 5행. 전부 최근 10초 안이라 앱이 실물 모드로 판정한다. */
export function freshReadings(deviceId: string = REAL_DEVICE_ID) {
  return Array.from({ length: 5 }, (_, i) => ({
    id: 100 - i,
    device_id: deviceId,
    temp: 24,
    hum: 60,
    soil: 55,
    created_at: new Date(Date.now() - i * 2000).toISOString(),
  }));
}

/** 4 STEP 완료 + 각 테이블 1행씩 채운 시드 상태 (AI 성능 대결·초기화 테스트용) */
export function seededState() {
  const now = new Date().toISOString();
  return {
    stations: {
      weather: { active: true, payload: { region: "서울", temp: 25, sky: "맑음" } },
      transfer: { active: true, payload: { accuracy: 92, images: 100 } },
      sensor: { active: true, payload: { device_id: "esp32-01" } },
      auto: { active: true, payload: { auto_on: true, light_th: 40, hum_th: 70, soil_th: 55 } },
    },
    weather_cache: [{ id: 1, created_at: now, region: "서울", temp: 25, sky: "맑음" }],
    diagnoses: [{ id: 2, created_at: now, crop: "딸기", label: "건강한 잎", confidence: 88 }],
    sensor_readings: [
      { id: 3, created_at: now, device_id: "esp32-01", temp: 24, hum: 60, soil: 55 },
    ],
    camera_frames: [{ id: 4, created_at: now, file: "frame_0001.jpg", note: "딸기 잎 감지" }],
    transfer_runs: [{ epoch: 15, accuracy: 92 }],
    transfer_tests: [],
    quiz: null,
  };
}

/**
 * STEP 2 ② — 내 사진 찍기(필수) 단계를 실제로 통과한다.
 * 웹캠 샘플이 camQuota 만큼 모여야 다음 버튼이 열린다: 잎 모드는 건강한 잎 버튼 하나로 4장,
 * 익음 모드는 단계마다 2장 (playwright 는 --use-fake-device-for-media-stream 으로 가짜 카메라를 쓴다).
 * 가짜 카메라 화면은 견본과 너무 달라 학습에 들어가지 않는다 — 연속으로 막혀(CAM_MISS_LIMIT 5)
 * 「다음 단계는 열려 있어요」가 뜰 때까지 찍는다. 그래서 이 도우미를 거친 학습은 견본만 쓴다.
 */
export async function passWebcamStep(page: Page) {
  await expect(
    page.getByRole("heading", { name: "웹캠으로 내 데이터 만들기" })
  ).toBeVisible();
  await page.getByRole("button", { name: "웹캠 켜기" }).click();
  const shots = page.getByRole("button", { name: /으로 캡처$/ });
  await expect(shots.first()).toBeEnabled({ timeout: 30_000 });
  const n = await shots.count();
  const unlocked = page.getByText("다음 단계는 열려 있어요", { exact: false });
  for (let i = 0; i < 10 && !(await unlocked.isVisible()); i++) {
    await shots.nth(i % n).click();
    // 임베딩 추출·견본 비교가 끝나야 다음 촬영이 열린다
    await expect(shots.nth(i % n)).toBeEnabled({ timeout: 60_000 });
  }
  await expect(unlocked).toBeVisible();
}

/** 위쪽 진행 띠(ProgressBadge)에서 그 STEP 이 완료로 표시됐는가. 띠에는 「STEP 3」「IoT 센서 연결」과 낭독용 「완료」/「미완료」가 따로 적힌다.
 *  name: 띠에 적힌 이름(날씨 연결·AI 비전 학습·IoT 센서 연결·자동화).「미완료」는 걸리지 않는다. */
export const stationDone = (page: Page, name: string) =>
  page.locator(".lab-upper-step").filter({ hasText: new RegExp(`${name}\\s*완료`) });

export const WRITE_PATHS = ["**/api/score", "**/api/battle", "**/api/device", "**/api/reset", "**/api/tune-limit"];

// ━━━ 운영 데이터 보호 (a11y·mobile 스위트 공통) ━━━
//   a11y·mobile 두 스위트가 함께 쓰는 가드다 — 화면을 실제로 조작해 접근성을
//   스캔하거나(a11y) 가로 폭을 재는데(mobile), 둘 다 밖으로 무언가를 쓸 일이
//   없어야 한다. 그런데 조작이 실제 조작이다 보니, 막지 않으면 쓰기가 그대로
//   운영 DB·실물 보드로 나간다. 실제로 한 번 새 나갔다: STEP 2 를 학습·평가까지
//   돌린 끝의 리더보드 upsert 가 1번 방 기록을 덮어썼다. 그때 걸어 둔 목은
//   **/rest/v1/room_scores** 였는데, 쓰기가 서버 경유로 바뀌면서 아무것도
//   잡지 못하는 상태였다. 그래서 개별 목에 기대지 않고 쓰기 경로 전부를
//   여기서 끊는다.
//   (읽기 목은 각 테스트에 그대로 둔다. Playwright 는 나중에 등록한 라우트가
//    이기므로, 개별 테스트가 자기 목을 더 얹는 것도 그대로 동작한다.)
export async function blockWrites(page: Page) {
  for (const p of WRITE_PATHS) await page.route(p, (route) => route.abort());
}

/** 자리 코드를 맞힌 것처럼 그 방·오늘의 방 확인 표시를 넣어 둔다(서버 검증은 각 테스트의 목이 받는다).
 *  형식은 lib/roomCode.ts 의 v1.<방>.<날짜>.<서명> — 화면은 방·날짜만 본다. */
export const fakeRoomToken = (room = "1") =>
  `v1.${room}.${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" })}.e2e-not-signed`;
export async function seedRoomToken(page: Page, room = "1") {
  await page.addInitScript(([r, t]) => localStorage.setItem("dg_room_tokens", JSON.stringify({ [r]: t })), [room, fakeRoomToken(room)] as const);
}

/** 이 PC 저장소에 그 방(기본 1)의 잎·딸기 모델을 넣는다(lib/trainer 의 모드별 자리와 같은 이름). bias: 마지막 층 치우침(가장 큰 칸으로 99.9% 답한다) */
export async function seedModels(page: Page, models: Partial<Record<ExamMode, number[]>>, room = ROOM) {
  await page.goto("/teacher/board?view=battle");
  await page.addScriptTag({ path: join(__dirname, "..", "node_modules", "@tensorflow", "tfjs", "dist", "tf.min.js") });
  await page.evaluate(async ([models, room]) => {
    const tf = (window as unknown as { tf: typeof import("@tensorflow/tfjs") }).tf;
    for (const [mode, bias] of Object.entries(models)) {
      const k = bias!.length;
      const head = tf.sequential({
        layers: [tf.layers.dense({ inputShape: [1280], units: 64, activation: "relu" }), tf.layers.dense({ units: k, activation: "softmax" })],
      });
      head.layers[1].setWeights([tf.zeros([64, k]), tf.tensor1d(bias!)]);
      await head.save(`indexeddb://dg-head-${mode}:${room}`);
      const classNames = mode === "leaf" ? ["건강한 잎", "병해 잎"] : ["덜 익음", "반쯤 익음", "다 익음"];
      localStorage.setItem(
        `dg_model_meta_${mode}:${room}`,
        JSON.stringify({
          task: mode, classNames, accuracy: 90, samples: 80, epochs: 15, savedAt: new Date().toISOString(),
          scope: { centroids: classNames.map(() => new Array(1280).fill(0)), threshold: -1 },
        })
      );
    }
  }, [models, room] as const);
}

/** 개인 학습 화면은 키트 연결코드로 연 세션(쿠키)이 있어야 열린다(입장 화면, reference/FIRST_PAGE.md).
 *  입장 자체를 보지 않는 시험은 그 세션이 이미 있는 것으로 받는다. */
export async function enterPersonal(page: Page) {
  await page.route("**/api/personal/session", (route) =>
    route.fulfill({
      json: route.request().method() === "GET"
        ? { configured: true, device: { id: "sf-test-kit", name: "시험용 키트", lastSeen: null, telemetry: null } }
        : { ok: true },
    })
  );
}

/** trainHead 가 Python(train.py)을 못 띄워 tfjs 로 학습했다는 경고를 모은다 — 학습이 끝난 뒤 빈 배열이어야 한다 */
export function watchTfjsFallback(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("tfjs 로 학습")) seen.push(m.text());
  });
  return seen;
}
