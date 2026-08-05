import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openVirtualSensorLab, lockRoom } from "./helpers";
import fs from "node:fs";
import path from "node:path";

// ━━━ axe-core 자동 접근성 감사 ━━━
//   ▸ 각 화면을 실제 조작으로 열어(진행형 렌더) 해당 상태에서 axe 스캔.
//   ▸ 결과 JSON은 test-results/a11y/에 저장 (심각도별 집계용).
//   ▸ critical/serious 위반은 0건이어야 통과. moderate/minor는 기록만.
//   ▸ 실행: A11Y=1 npx playwright test e2e/a11y.spec.ts
//     (smoke 스위트(npm run test:e2e)에서는 A11Y 미설정으로 전부 skip — 8종 green 유지)

const RUN_A11Y = !!process.env.A11Y;
const OUT_DIR = path.join(__dirname, "..", "test-results", "a11y");

// ━━━ 운영 데이터 보호 (전 테스트 공통) ━━━
//   이 스위트는 접근성만 본다 — 밖으로 무언가를 쓸 일이 없다. 그런데 화면을 실제로
//   조작하며 스캔하기 때문에, 막지 않으면 쓰기가 그대로 운영 DB·실물 보드로 나간다.
//   실제로 한 번 새 나갔다: STEP 2 를 학습·평가까지 돌린 끝의 리더보드 upsert 가
//   1번 방 기록을 덮어썼다. 그때 걸어 둔 목은 **/rest/v1/room_scores** 였는데,
//   쓰기가 서버 경유로 바뀌면서 아무것도 잡지 못하는 상태였다.
//   그래서 개별 목에 기대지 않고 쓰기 경로 전부를 여기서 끊는다.
//   (읽기 목은 각 테스트에 그대로 둔다. Playwright 는 나중에 등록한 라우트가
//    이기므로, 개별 테스트가 자기 목을 더 얹는 것도 그대로 동작한다.)
const WRITE_PATHS = ["**/api/score", "**/api/device", "**/api/reset"];

test.beforeEach(async ({ page }) => {
  for (const p of WRITE_PATHS) await page.route(p, (route) => route.abort());
});

const ROOM = "1";
const STATE_KEY = `dg_sim_state:${ROOM}`;

/** 4 STEP 완료 시드 상태 (smoke.spec.ts와 동일) */
function seededState() {
  const now = new Date().toISOString();
  return {
    stations: {
      weather: { active: true, payload: { region: "서울", temp: 25, sky: "맑음" } },
      yolo: { active: true, payload: { accuracy: 92, images: 100 } },
      sensor: { active: true, payload: { device_id: "esp32-01" } },
      camera: { active: true, payload: { url: "https://cam.smartfarm.app/live" } },
    },
    weather_cache: [{ id: 1, created_at: now, region: "서울", temp: 25, sky: "맑음" }],
    diagnoses: [{ id: 2, created_at: now, crop: "딸기", label: "건강한 잎", confidence: 88 }],
    sensor_readings: [
      { id: 3, created_at: now, device_id: "esp32-01", temp: 24, hum: 60, soil: 55 },
    ],
    camera_frames: [{ id: 4, created_at: now, file: "frame_0001.jpg", note: "딸기 잎 감지" }],
    yolo_runs: [{ epoch: 15, accuracy: 92 }],
    yolo_tests: [],
    camera_summary: "",
    automation_rules: [],
    quiz: null,
  };
}

type Impact = "critical" | "serious" | "moderate" | "minor";

async function scan(page: Page, screen: string) {
  // 진행 중인 fadeIn 등 애니메이션의 중간 색(반투명)을 axe가 집지 않도록
  // 정지 상태(최종 스타일)에서 스캔한다.
  await page.addStyleTag({
    content:
      "*, *::before, *::after { animation: none !important; transition: none !important; }",
  });
  const results = await new AxeBuilder({ page }).analyze();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(OUT_DIR, `${screen}.json`),
    JSON.stringify(results.violations, null, 2)
  );
  const counts: Record<Impact, number> = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const v of results.violations) {
    counts[(v.impact ?? "minor") as Impact] += v.nodes.length;
  }
  const summary = results.violations
    .map((v) => `  [${v.impact}] ${v.id} ×${v.nodes.length} — ${v.help}`)
    .join("\n");
  console.log(`\n■ ${screen}: ${JSON.stringify(counts)}\n${summary || "  (위반 없음)"}`);
  // critical/serious는 0건이어야 통과
  expect
    .soft(counts.critical, `${screen}: critical 위반`)
    .toBe(0);
  expect
    .soft(counts.serious, `${screen}: serious 위반`)
    .toBe(0);
}

/**
 * STEP 2 ② — 내 사진 찍기(필수) 단계를 실제로 통과한다.
 * 웹캠 샘플이 클래스마다 MIN_CAM_PER_CLASS(2)장 모여야 다음 버튼이 열린다
 * (playwright 는 --use-fake-device-for-media-stream 으로 가짜 카메라를 쓴다).
 */
async function passWebcamStep(page: Page) {
  await expect(
    page.getByRole("heading", { name: "웹캠으로 내 데이터 만들기" })
  ).toBeVisible();
  await page.getByRole("button", { name: "웹캠 켜기" }).click();
  const shots = page.getByRole("button", { name: /으로 캡처$/ });
  await expect(shots.first()).toBeEnabled({ timeout: 30_000 });
  const n = await shots.count();
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < n; i++) {
      await shots.nth(i).click();
      // 임베딩 추출이 끝나야 배지 숫자가 오른다
      await expect(shots.nth(i)).toBeEnabled({ timeout: 30_000 });
    }
  }
}

test.describe("axe-core 접근성 감사", () => {
  test.skip(!RUN_A11Y, "A11Y=1일 때만 실행 (smoke 8종과 분리)");

  test("진입 — 방 선택 화면", async ({ page }) => {
    await page.goto("/control");
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toBeVisible();
    await scan(page, "00-room-entry");
  });

  test("허브 /control", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control");
    await expect(page.getByText("0 / 4")).toBeVisible();
    await scan(page, "01-hub");
  });

  test("선생님 화면 /teacher — 리더보드 표", async ({ page }) => {
    // REST는 목으로 결정적 렌더 (방 잠금 없이 열려야 하는 화면)
    await page.route("**/rest/v1/room_scores**", (route) =>
      route.fulfill({
        json: [{ room: 3, val_acc: 0.917, samples: 24, updated_at: new Date().toISOString() }],
      })
    );
    await page.goto("/teacher");
    await expect(page.getByRole("heading", { name: "방별 리더보드" })).toBeVisible();
    await scan(page, "01b-teacher-leaderboard");
  });

  test("허브 — 선생님 확인 오버레이", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control");
    await page.getByRole("button", { name: "선생님 확인" }).click();
    await scan(page, "02-hub-teacher-overlay");
  });

  test("STEP 1 /control/weather — 위저드 단계별(발급 절차·편집기·실황) 스캔", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control/weather");
    const nextBtn = page.getByRole("button", { name: "다음 ›" });

    // 1단계 — 발급 절차
    await expect(page.getByRole("heading", { name: "인증키 발급 받기" })).toBeVisible();
    await scan(page, "03-weather-guide");

    // 2단계 — 편집기 (키 입력 전)
    await nextBtn.click();
    await expect(page.getByText("weather.js", { exact: true })).toBeVisible();
    await scan(page, "03b-weather-editor");

    // .env.local 한 줄을 저장한 뒤 (저장 카드)
    await page
      .getByLabel(".env.local 한 줄 — 변수 이름과 값")
      .fill("KMA_SERVICE_KEY=TESTKEY1234567890ABCDEF");
    await page.getByRole("button", { name: "저장" }).click();
    await expect(page.getByText(".env.local 저장됨")).toBeVisible();
    await scan(page, "04-weather-unlocked");

    // 3단계 — 실황 (켜짐 배지 + 호출 버튼, 클릭 안 함)
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "진짜 날씨 받아오기" })).toBeVisible();
    await expect(page.getByText("켜짐")).toBeVisible();
    await scan(page, "04b-weather-live");
  });

  test("STEP 2 /control/yolo — 위저드 단계별(견본·웹캠·시험 문제·학습·평가·품질 실험·판단보류 실험·진단) 스캔", async ({ page }) => {
    test.setTimeout(300_000); // 실제 tfjs 학습(임베딩 추출 포함)이 도는 화면
    await lockRoom(page);
    // 평가 후 리더보드 upsert는 파일 상단 beforeEach 가 /api/score 에서 막는다
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({
      timeout: 90_000,
    });
    const nextBtn = page.getByRole("button", { name: "다음 ›" });

    // 1단계 — 견본 데이터 불러오기
    await page.getByRole("button", { name: "건강한 잎 견본 불러오기" }).click();
    await expect(page.getByText("16장", { exact: true })).toHaveCount(1, {
      timeout: 120_000,
    });
    await page.getByRole("button", { name: "병해 잎 견본 불러오기" }).click();
    await expect(page.getByText("16장", { exact: true })).toHaveCount(2, {
      timeout: 120_000,
    });
    await scan(page, "05-yolo-samples");

    // 2단계 — 내 사진 찍기(전원 필수 · 클래스마다 2장)
    await nextBtn.click();
    await passWebcamStep(page);
    await scan(page, "05b-yolo-webcam");

    // 3단계 — 시험 문제 고르기 (기본 자동 선택 상태 그대로 스캔)
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "시험 문제 고르기" })
    ).toBeVisible();
    await scan(page, "05c-yolo-holdout");

    // 4단계 — 학습 (F3: epoch·learningRate 코드 셀은 빈칸(___) 게이트 — 판서 그대로 15를 타이핑한 뒤 실행)
    await nextBtn.click();
    await page
      .locator("#yolo-config-cell")
      .fill("const config = { epochs: 15, learningRate: 0.001 };");
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.getByRole("button", { name: "다시 실행" })).toBeVisible({
      timeout: 120_000,
    });
    await scan(page, "06-yolo-trained");

    // 5단계 — 홀드아웃 평가 (혼동행렬·실험 기록 렌더 상태)
    await nextBtn.click();
    await page.getByRole("button", { name: "홀드아웃 테스트 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({
      timeout: 60_000,
    });
    await scan(page, "06b-yolo-eval");

    // 6단계 — 데이터 품질 실험 (실험 A 결과·비교 숫자까지 렌더된 상태)
    await nextBtn.click();
    await page.getByRole("button", { name: /실험 A 시작/ }).click();
    // 결론 문구는 결과에 따라 갈린다 — 정확도가 떨어졌으면 "배울 재료가 부족해요",
    // 오르거나 같으면 "이번 판은 적은 데이터가 더 나았네요…". 홀드아웃이 8장뿐이라
    // 절반 가까이 후자가 나오므로 둘 중 하나가 뜨는 것으로 검증한다.
    await expect(
      page
        .getByText(/데이터가 적으면 모델이 배울 재료가 부족해요|이번 판은 적은 데이터가 더 나았네요/)
        .first()
    ).toBeVisible({ timeout: 120_000 });
    await scan(page, "06d-yolo-quality");

    // 7단계 — 판단보류 기준 실험 (슬라이더를 움직여 통계가 갱신된 상태)
    await nextBtn.click();
    await page.getByLabel("판단보류 기준 신뢰도 (50~95%)").press("End");
    await expect(page.getByText("판정한 비율")).toBeVisible();
    await scan(page, "06e-yolo-threshold");

    // 8단계 — 진단 (판정 결과·실습용 Supabase 패널 렌더 상태)
    await nextBtn.click();
    await page.getByRole("button", { name: "새 잎 사진 진단하기" }).click();
    await expect(page.getByAltText("방금 진단한 잎 사진")).toBeVisible({
      timeout: 30_000,
    });
    await scan(page, "06f-yolo-diagnose");
  });

  test("STEP 3 /control/sensor — 체험 모드 위저드 단계별(전원·측정·탐정) 스캔", async ({ page }) => {
    // 실물 보드가 live인 환경이면 실물 모드로 진입하므로 체험 모드로 맞춘 뒤 진행
    await openVirtualSensorLab(page);
    const nextBtn = page.getByRole("button", { name: "다음 ›" });

    // 1단계 — 전원 켠 상태
    await page.getByRole("button", { name: "전원 켜기" }).click();
    await scan(page, "07-sensor-power");

    // 2단계 — 측정 실험 (전송 후 배지·그래프·테이블 렌더 상태)
    await nextBtn.click();
    await page.getByRole("button", { name: "측정값 1회 전송" }).click();
    await expect(page.getByText("센서✓")).toBeVisible();
    await scan(page, "07b-sensor-measure");

    // 3단계 — 이상치 탐정
    await nextBtn.click();
    await expect(page.getByRole("button", { name: "탐정 시작" })).toBeVisible();
    await scan(page, "07c-sensor-detective");
  });

  test("STEP 3 /control/sensor — 실물 모드(목) LCD·GPIO SQL 콘솔 스캔", async ({ page }) => {
    // 교육용 Supabase REST를 라우트 목으로 대체해 실물 모드를 결정적으로 재현
    // (환경변수 없는 빌드는 요청이 없어 체험 모드 → skip)
    await lockRoom(page);
    const deviceId = "esp32-01";
    const deviceRow = () => ({
      id: deviceId,
      led_on: false,
      fan_on: false,
      pump_on: false,
      lcd_name: null,
      probe_pin: null,
      updated_at: new Date().toISOString(),
    });
    const freshReadings = () =>
      Array.from({ length: 5 }, (_, i) => ({
        id: 100 - i,
        device_id: deviceId,
        temp: 24,
        hum: 60,
        soil: 55,
        created_at: new Date(Date.now() - i * 2000).toISOString(),
      }));
    await page.route("**/rest/v1/sensor_readings**", (route) =>
      route.fulfill({ json: freshReadings() })
    );
    await page.route("**/rest/v1/devices**", (route) =>
      route.fulfill({ json: [deviceRow()] })
    );
    // 제어 쓰기는 서버(/api/device)를 거친다 — 실물 보드를 건드리지 않도록 여기서 막는다
    await page.route("**/api/device", (route) =>
      route.fulfill({ json: [{ ...deviceRow(), lcd_name: "HANA" }] })
    );
    await page.goto("/control/sensor");

    const realBadge = page.getByText("실물 모드");
    const powerBtn = page.getByRole("button", { name: /전원 (켜|끄)기/ });
    await expect(realBadge.or(powerBtn).first()).toBeVisible({ timeout: 30_000 });
    if (!(await realBadge.isVisible())) {
      test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
    }

    const nextBtn = page.getByRole("button", { name: "다음 ›" });
    await scan(page, "07d-sensor-real-board");

    // LCD SQL 콘솔 — 오류 콘솔까지 띄운 상태로 스캔 (빨간 패널 대비 검증)
    await nextBtn.click();
    await page
      .getByLabel("LCD 이름 변경 SQL 입력")
      .fill(`UPDATE public.devices set lcd_name = 'HANA' where id = '${deviceId}';`);
    await page.getByRole("button", { name: "실행" }).click();
    await expect(page.getByText("SQL 키워드는 소문자로 써요")).toBeVisible();
    await scan(page, "07e-sensor-lcd-sql");

    // 오류를 고쳐 한 번 성공해야 다음 단계가 열린다 (단계 잠금)
    await expect(nextBtn).toBeDisabled();
    await page
      .getByLabel("LCD 이름 변경 SQL 입력")
      .fill(`update public.devices set lcd_name = 'HANA' where id = '${deviceId}';`);
    await page.getByRole("button", { name: "실행" }).click();
    await expect(nextBtn).toBeEnabled();

    // GPIO 탐구 — 관찰 기록 셀렉트까지 렌더된 상태로 스캔
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "GPIO 탐구", exact: true })
    ).toBeVisible();
    await scan(page, "07f-sensor-gpio");
  });

  test("STEP 4 /control/camera — 위저드 단계별(연결·판정·기록) 스캔", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control/camera");
    const nextBtn = page.getByRole("button", { name: "다음 ›" });

    // 1단계 — 실물 웹캠(가짜 카메라) 라이브 켠 후
    await page.getByRole("button", { name: "웹캠 연결하기" }).click();
    await expect(page.getByText("LIVE", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await scan(page, "08-camera-live");

    // 2단계 — 모델 안내 + F10: 판정 코드 2줄을 직접 타이핑해 게이트를 통과한 뒤 촬영
    await nextBtn.click();
    await page
      .getByPlaceholder("판서의 코드 두 줄을 그대로 입력해요")
      .fill("const shot = webcam.capture();\nconst result = model.predict(shot);");
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.getByText("코드를 실행했어요", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "촬영 (스냅샷 저장)" }).click();
    await expect(page.getByAltText("방금 촬영한 스냅샷")).toBeVisible({
      timeout: 30_000,
    });
    await scan(page, "08b-camera-judge");

    // 3단계 — 타임라인 + 오늘 농장 요약
    await nextBtn.click();
    await expect(page.getByText("판정 로그 타임라인")).toBeVisible();
    await scan(page, "08c-camera-record");
  });

  test("캡스톤 /control/app — 4 STEP 완료 시드", async ({ page }) => {
    await lockRoom(page);
    await page.addInitScript(
      ([key, state]) => {
        localStorage.setItem(key as string, JSON.stringify(state));
      },
      [STATE_KEY, seededState()] as const
    );
    await page.goto("/control/app");
    await expect(page.getByText("내 스마트팜 앱 완성!")).toBeVisible();
    await scan(page, "09-app-seeded");
  });

  test("퀴즈 /control/quiz", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control/quiz");
    await expect(page.locator("fieldset")).toHaveCount(9);
    await scan(page, "10-quiz");
  });

  // ━━━ 영어 모드 스캔 ━━━
  //   위 스캔은 전부 한국어로만 돈다. 2026-07-29 보안 감사 §6 이 「영어 모드 axe 스캔」을
  //   권고했고, 8회차에서 en 문구를 대량으로 고쳤다(초기화 결과·테스트 모드 실패·표시 맵
  //   네 곳·lang 속성). 영어는 같은 자리에서 글자가 길어져 대비·겹침이 달라질 수 있으므로
  //   대표 화면을 en 으로 한 바퀴 더 돈다.
  test("영어 모드 — 허브·캡스톤·퀴즈·선생님 화면 axe 스캔", async ({ page }) => {
    await lockRoom(page);
    await page.addInitScript(
      ([key, state]) => {
        try {
          localStorage.setItem("dg_lang", "en");
        } catch {
          /* 저장 제한 환경 — 앱의 메모리 폴백이 동작 */
        }
        localStorage.setItem(key as string, JSON.stringify(state));
      },
      [STATE_KEY, seededState()] as const
    );
    await page.route("**/rest/v1/room_scores**", (route) =>
      route.fulfill({
        json: [{ room: 3, val_acc: 0.917, samples: 24, updated_at: new Date().toISOString() }],
      })
    );

    await page.goto("/control");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await scan(page, "11-en-hub");

    await page.goto("/control/app");
    await expect(page.getByText("My smart farm app is complete!")).toBeVisible();
    await scan(page, "12-en-app");

    await page.goto("/control/quiz");
    await expect(page.locator("fieldset")).toHaveCount(9);
    await scan(page, "13-en-quiz");

    await page.goto("/teacher");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await scan(page, "14-en-teacher");
  });
});
