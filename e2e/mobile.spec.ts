import { test, expect, type Page } from "@playwright/test";
import { openVirtualSensorLab, lockRoom } from "./helpers";

// ━━━ 모바일(375px) 가로 오버플로 회귀 테스트 ━━━
//   ▸ 수업 준비물: 학생 폰으로 QR 접속 시 모든 화면이 375px 뷰포트 안에 들어와야 한다.
//   ▸ 각 화면을 연 뒤 document.scrollWidth ≤ viewport 폭을 단언한다.
//     (표·코드 편집기는 자기 컨테이너 안에서만 가로 스크롤 — 본문 스크롤은 금지)
//   ▸ 실행: MOBILE=1 npx playwright test e2e/mobile.spec.ts  (npm run test:mobile)
//     (smoke 스위트(npm run test:e2e)에서는 MOBILE 미설정으로 전부 skip — a11y와 같은 게이트 방식)

const RUN_MOBILE = !!process.env.MOBILE;

const ROOM = "1";
const STATE_KEY = `dg_sim_state:${ROOM}`;

/** 4 STEP 완료 시드 상태 (a11y.spec.ts와 동일 취지 — 데이터가 채워진 최악 폭 상태로 측정) */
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
    sensor_readings: Array.from({ length: 12 }, (_, i) => ({
      id: 3 + i,
      created_at: now,
      device_id: "esp32-01",
      temp: +(24 + i * 0.1).toFixed(1),
      hum: 60,
      soil: 55,
    })),
    camera_frames: [{ id: 40, created_at: now, file: "frame_0001.jpg", note: "딸기 잎 감지" }],
    yolo_runs: [{ epoch: 15, accuracy: 92 }],
    yolo_tests: [],
    camera_summary: "",
    automation_rules: [
      {
        id: 1,
        source: "sensor",
        condition: "토양수분이 40% 아래로 내려가면(마름)",
        action: "물을 준다",
      },
    ],
    quiz: null,
  };
}

async function seedState(page: Page) {
  await page.addInitScript(
    ([key, state]) => {
      localStorage.setItem(key as string, JSON.stringify(state));
    },
    [STATE_KEY, seededState()] as const
  );
}

/** 본문 가로 스크롤이 없어야 통과 — scrollWidth가 뷰포트 폭을 넘지 않는다 */
async function expectNoHorizontalOverflow(page: Page, screen: string) {
  // 폰트 로딩·차트 리사이즈가 끝난 정지 상태에서 측정
  await page.waitForTimeout(400);
  const m = await page.evaluate(() => ({
    vw: document.documentElement.clientWidth,
    sw: document.documentElement.scrollWidth,
    bw: document.body.scrollWidth,
  }));
  expect(m.sw, `${screen}: document.scrollWidth ${m.sw} > viewport ${m.vw}`).toBeLessThanOrEqual(
    m.vw
  );
  expect(m.bw, `${screen}: body.scrollWidth ${m.bw} > viewport ${m.vw}`).toBeLessThanOrEqual(
    m.vw
  );
}

test.describe("모바일 375px — 가로 오버플로 없음", () => {
  test.skip(!RUN_MOBILE, "MOBILE=1일 때만 실행 (smoke 스위트와 분리)");
  test.use({ viewport: { width: 375, height: 812 } });

  test("진입 — 방 선택 화면", async ({ page }) => {
    await page.goto("/control");
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toBeVisible();
    await expectNoHorizontalOverflow(page, "room-entry");
  });

  test("허브 /control — 4 STEP 시드 상태", async ({ page }) => {
    await lockRoom(page);
    await seedState(page);
    await page.goto("/control");
    await expect(page.getByText("4 / 4")).toBeVisible();
    await expectNoHorizontalOverflow(page, "hub");
  });

  test("STEP 1 /control/weather — 잠김(편집기) 상태", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control/weather");
    await expect(page.getByText("잠김")).toBeVisible();
    await expect(page.getByText("weather.js")).toBeVisible();
    await expectNoHorizontalOverflow(page, "weather");
  });

  test("STEP 2 /control/yolo — 위저드 5개 화면 전부", async ({ page }) => {
    test.setTimeout(180_000); // 특징 추출기(MobileNet) 로딩 대기
    await lockRoom(page);
    await seedState(page);
    // 위저드 완료 목록을 시드 — 5개 칩이 전부 눌리는 상태로 만들어 화면별 폭을 검사
    await page.addInitScript(() => {
      localStorage.setItem(
        "dg_wizard:yolo:1",
        JSON.stringify({ i: 0, done: ["samples", "webcam", "train", "eval", "diagnose"] })
      );
    });
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({
      timeout: 90_000,
    });
    const screens: [string, string][] = [
      ["1단계 견본 데이터", "yolo-samples"],
      ["2단계 웹캠 추가", "yolo-webcam"],
      ["3단계 학습", "yolo-train"],
      ["4단계 홀드아웃 평가", "yolo-eval"],
      ["5단계 진단", "yolo-diagnose"],
    ];
    for (const [chip, name] of screens) {
      await page.getByRole("button", { name: chip }).click();
      await expectNoHorizontalOverflow(page, name);
    }
  });

  test("STEP 3 /control/sensor — 체험 모드, 전원 켜고 전송 후", async ({ page }) => {
    await openVirtualSensorLab(page);
    await page.getByRole("button", { name: "전원 켜기" }).click();
    await page.getByRole("button", { name: "측정값 1회 전송" }).click();
    await expect(page.getByText("센서✓")).toBeVisible();
    await expectNoHorizontalOverflow(page, "sensor");
  });

  test("STEP 4 /control/camera — 시드 상태", async ({ page }) => {
    await lockRoom(page);
    await seedState(page);
    await page.goto("/control/camera");
    await expect(page.getByText("내 AI 모델 불러오기")).toBeVisible();
    await expectNoHorizontalOverflow(page, "camera");
  });

  test("캡스톤 /control/app — 4 STEP 완료 + 규칙 1개 시드", async ({ page }) => {
    await lockRoom(page);
    await seedState(page);
    await page.goto("/control/app");
    await expect(page.getByText("내 스마트팜 앱 완성!")).toBeVisible();
    await expectNoHorizontalOverflow(page, "app");
  });

  test("퀴즈 /control/quiz", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control/quiz");
    await expect(page.locator("fieldset")).toHaveCount(7);
    await expectNoHorizontalOverflow(page, "quiz");
  });
});

// 390px(아이폰류)·768px(태블릿)에서도 허브가 넘치지 않는지 스팟 체크
test.describe("모바일 스팟 체크 — 390 / 768", () => {
  test.skip(!RUN_MOBILE, "MOBILE=1일 때만 실행 (smoke 스위트와 분리)");

  test("허브 390px", async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await lockRoom(page);
    await seedState(page);
    await page.goto(`${baseURL}/control`);
    await expect(page.getByText("4 / 4")).toBeVisible();
    await expectNoHorizontalOverflow(page, "hub-390");
    await ctx.close();
  });

  test("허브 768px", async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    const page = await ctx.newPage();
    await lockRoom(page);
    await seedState(page);
    await page.goto(`${baseURL}/control`);
    await expect(page.getByText("4 / 4")).toBeVisible();
    await expectNoHorizontalOverflow(page, "hub-768");
    await ctx.close();
  });
});
