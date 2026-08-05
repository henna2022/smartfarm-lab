import { test, expect, type Page } from "@playwright/test";
import { openVirtualSensorLab, lockRoom } from "./helpers";

// ━━━ 모바일(375px) 가로 오버플로 회귀 테스트 ━━━
//   ▸ 수업 준비물: 학생 폰으로 QR 접속 시 모든 화면이 375px 뷰포트 안에 들어와야 한다.
//   ▸ 각 화면을 연 뒤 document.scrollWidth ≤ viewport 폭을 단언한다.
//     (표·코드 편집기는 자기 컨테이너 안에서만 가로 스크롤 — 본문 스크롤은 금지)
//   ▸ 실행: MOBILE=1 npx playwright test e2e/mobile.spec.ts  (npm run test:mobile)
//     (smoke 스위트(npm run test:e2e)에서는 MOBILE 미설정으로 전부 skip — a11y와 같은 게이트 방식)

const RUN_MOBILE = !!process.env.MOBILE;

// 운영 데이터 보호 — a11y.spec.ts 와 같은 이유로 쓰기 경로를 통째로 끊는다.
// 이 스위트는 가로 오버플로만 재므로 밖으로 쓸 일이 없다. 지금은 위저드 칩만
// 눌러 순회하지만, 제어 버튼을 누르는 테스트가 하나만 늘어도 실물 보드로 나간다.
const WRITE_PATHS = ["**/api/score", "**/api/device", "**/api/reset"];

test.beforeEach(async ({ page }) => {
  for (const p of WRITE_PATHS) await page.route(p, (route) => route.abort());
});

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
    yolo_quality: [
      { kind: "양", detail: "클래스당 4장", baseAcc: 92, expAcc: 75, at: now },
      { kind: "라벨", detail: "라벨 4장 오염", baseAcc: 92, expAcc: 62.5, at: now },
    ],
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

  test("선생님 화면 /teacher — 리더보드 표가 채워진 상태", async ({ page }) => {
    // 표가 채워진 최악 폭 상태로 측정
    await page.route("**/rest/v1/room_scores**", (route) =>
      route.fulfill({
        json: [
          { room: 13, val_acc: 0.917, samples: 32, updated_at: new Date().toISOString() },
          { room: 1, val_acc: 0.875, samples: 24, updated_at: new Date().toISOString() },
        ],
      })
    );
    await page.goto("/teacher");
    await expect(page.getByRole("heading", { name: "방별 리더보드" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "teacher-leaderboard");
  });

  test("STEP 1 /control/weather — 위저드 3개 화면 전부", async ({ page }) => {
    await lockRoom(page);
    // 위저드 완료 목록을 시드 — 3개 칩이 전부 눌리는 상태로 만들어 화면별 폭을 검사
    await page.addInitScript(() => {
      localStorage.setItem(
        "dg_wizard:weather:1",
        JSON.stringify({ i: 0, done: ["guide", "editor", "live"] })
      );
    });
    await page.goto("/control/weather");
    const screens: [string, string][] = [
      ["1단계 발급 절차", "weather-guide"],
      ["2단계 .env 만들기", "weather-editor"],
      ["3단계 실황 확인", "weather-live"],
    ];
    for (const [chip, name] of screens) {
      await page.getByRole("button", { name: chip }).click();
      await expectNoHorizontalOverflow(page, name);
    }
    // 편집기 파일 탭이 화면 안에 있는지 확인 (컨테이너 안에서만 가로 스크롤)
    await page.getByRole("button", { name: "2단계 .env 만들기" }).click();
    await expect(page.getByText("weather.js", { exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page, "weather-editor-2");
  });

  test("STEP 2 /control/yolo — 위저드 8개 화면 전부", async ({ page }) => {
    test.setTimeout(180_000); // 특징 추출기(MobileNet) 로딩 대기
    await lockRoom(page);
    await seedState(page);
    // 위저드 완료 목록을 시드 — 8개 칩이 전부 눌리는 상태로 만들어 화면별 폭을 검사
    await page.addInitScript(() => {
      localStorage.setItem(
        "dg_wizard:yolo:1",
        JSON.stringify({
          i: 0,
          done: [
            "samples",
            "webcam",
            "holdout",
            "train",
            "eval",
            "quality",
            "threshold",
            "diagnose",
          ],
        })
      );
    });
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({
      timeout: 90_000,
    });
    const screens: [string, string][] = [
      ["1단계 견본 데이터", "yolo-samples"],
      ["2단계 내 사진 찍기", "yolo-webcam"],
      ["3단계 시험 문제", "yolo-holdout"],
      ["4단계 학습", "yolo-train"],
      ["5단계 홀드아웃 평가", "yolo-eval"],
      ["6단계 데이터 실험", "yolo-quality"],
      ["7단계 판단보류 실험", "yolo-threshold"],
      ["8단계 진단", "yolo-diagnose"],
    ];
    for (const [chip, name] of screens) {
      await page.getByRole("button", { name: chip }).click();
      await expectNoHorizontalOverflow(page, name);
    }
  });

  test("STEP 3 /control/sensor — 체험 모드 위저드 4개 화면 전부", async ({ page }) => {
    // 위저드 완료 목록 시드 → 칩으로 화면별 순회 (openVirtualSensorLab는 1단계에서 시작)
    await lockRoom(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        "dg_wizard:sensor:1:virtual",
        JSON.stringify({ i: 0, done: ["power", "measure", "detective", "sql"] })
      );
    });
    // 교육용 Supabase 호출을 차단해 체험 모드로 결정적으로 진입한다.
    //   (실물/체험은 저장 키가 나뉘어 있어 시드가 서로를 덮어쓰지는 않지만,
    //    실물 보드가 live면 실물 화면이 먼저 뜨므로 진입 자체를 못 박는다)
    await page.route("**/rest/v1/**", (route) => route.abort());
    await openVirtualSensorLab(page);
    await page.getByRole("button", { name: "전원 켜기" }).click();
    await expectNoHorizontalOverflow(page, "sensor-power");

    await page.getByRole("button", { name: "2단계 측정 실험" }).click();
    await page.getByRole("button", { name: "측정값 1회 전송" }).click();
    await expect(page.getByText("센서✓")).toBeVisible();
    await expectNoHorizontalOverflow(page, "sensor-measure");

    await page.getByRole("button", { name: "3단계 이상치 탐정" }).click();
    await expect(page.getByRole("button", { name: "탐정 시작" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "sensor-detective");

    // ④ SELECT 조회 (U3-1/U3-3, STEP 3 위저드가 4단계로 늘어난 신설 화면)
    await page.getByRole("button", { name: "4단계 SQL 조회" }).click();
    await expect(page.getByText("이번엔 바꾸지 않고 읽기만 해요")).toBeVisible();
    await expectNoHorizontalOverflow(page, "sensor-sql");
  });

  test("STEP 3 /control/sensor — 실물 모드(목) 위저드 6개 화면 전부", async ({ page }) => {
    // 교육용 Supabase REST 라우트 목으로 실물 모드 재현 (env 미설정 빌드는 skip)
    await lockRoom(page);
    const deviceId = "esp32-01";
    await page.addInitScript(() => {
      localStorage.setItem(
        "dg_wizard:sensor:1:real",
        JSON.stringify({ i: 0, done: ["board", "lcd", "gpio", "measure", "control", "sql"] })
      );
    });
    await page.route("**/rest/v1/sensor_readings**", (route) =>
      route.fulfill({
        json: Array.from({ length: 5 }, (_, i) => ({
          id: 100 - i,
          device_id: deviceId,
          temp: 24,
          hum: 60,
          soil: 55,
          created_at: new Date(Date.now() - i * 2000).toISOString(),
        })),
      })
    );
    await page.route("**/rest/v1/devices**", (route) =>
      route.fulfill({
        json: [
          {
            id: deviceId,
            led_on: false,
            fan_on: false,
            pump_on: false,
            lcd_name: null,
            probe_pin: null,
            updated_at: new Date().toISOString(),
          },
        ],
      })
    );
    await page.goto("/control/sensor");

    const realBadge = page.getByText("실물 모드");
    const powerBtn = page.getByRole("button", { name: /전원 (켜|끄)기/ });
    await expect(realBadge.or(powerBtn).first()).toBeVisible({ timeout: 30_000 });
    if (!(await realBadge.isVisible())) {
      test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
    }

    const screens: [string, string][] = [
      ["1단계 내 보드", "sensor-real-board"],
      ["2단계 LCD 이름", "sensor-real-lcd"],
      ["3단계 GPIO 탐구", "sensor-real-gpio"],
      ["4단계 센서 실험", "sensor-real-measure"],
      ["5단계 원격 제어", "sensor-real-control"],
      ["6단계 SQL 조회", "sensor-real-sql"],
    ];
    for (const [chip, name] of screens) {
      await page.getByRole("button", { name: chip }).click();
      await expectNoHorizontalOverflow(page, name);
    }
  });

  test("STEP 4 /control/camera — 위저드 3개 화면 전부 (시드 상태)", async ({ page }) => {
    await lockRoom(page);
    await seedState(page);
    // 위저드 완료 목록 시드 → 칩으로 화면별 순회
    await page.addInitScript(() => {
      localStorage.setItem(
        "dg_wizard:camera:1",
        JSON.stringify({ i: 0, done: ["connect", "judge", "record"] })
      );
    });
    await page.goto("/control/camera");
    const screens: [string, string][] = [
      ["1단계 웹캠 연결", "camera-connect"],
      ["2단계 AI 판정", "camera-judge"],
      ["3단계 기록·요약", "camera-record"],
    ];
    for (const [chip, name] of screens) {
      await page.getByRole("button", { name: chip }).click();
      await expectNoHorizontalOverflow(page, name);
    }
    await page.getByRole("button", { name: "2단계 AI 판정" }).click();
    await expect(page.getByText("내 AI 모델 불러오기")).toBeVisible();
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
    await expect(page.locator("fieldset")).toHaveCount(9);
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
