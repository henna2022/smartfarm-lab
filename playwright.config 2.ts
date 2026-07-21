import { defineConfig, devices } from "@playwright/test";

// ━━━ 수업 전 배포 회귀 스모크 테스트 설정 ━━━
//   ▸ `npm run test:e2e` 한 번으로 /control 전 STEP 핵심 흐름을 검증한다.
//   ▸ 시뮬레이션 애니메이션(라벨링 ~10초 + 학습)이 있으므로 타임아웃을 여유 있게 둔다.
//   ▸ 각 테스트는 독립된 브라우저 컨텍스트에서 실행 — localStorage가 항상 빈 상태로 시작.
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000, // 테스트당 (STEP 2 학습 시뮬레이션 감안)
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1, // dev 서버 최초 컴파일 경합을 피해 순차 실행 (전체 ~1분대)
  retries: 0, // 재시도 없이 green이어야 통과로 본다
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    navigationTimeout: 60_000,
    actionTimeout: 15_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          // 헤드리스에서 setTimeout/setInterval 기반 시뮬레이션이 스로틀되지 않게
          args: [
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
          ],
        },
      },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000/control",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
