import { defineConfig, devices } from "@playwright/test";
import { loadEnvConfig } from "@next/env";

// Next.js 앱 코드와 동일한 방식으로 .env.local 을 로딩 — EDU_TEST_PIN 등 앱 전용 env가
// 테스트에도 그대로 보이게 한다 (Playwright는 기본적으로 .env.local을 읽지 않는다).
loadEnvConfig(process.cwd());

// ━━━ 수업 전 배포 회귀 스모크 테스트 설정 ━━━
//   ▸ `npm run test:e2e` 한 번으로 /control 전 STEP 핵심 흐름을 검증한다.
//   ▸ 시뮬레이션 애니메이션(라벨링 ~10초 + 학습)이 있으므로 타임아웃을 여유 있게 둔다.
//   ▸ 각 테스트는 독립된 브라우저 컨텍스트에서 실행 — localStorage가 항상 빈 상태로 시작.
//   ▸ `E2E_BASE_URL=https://… npm run test:e2e:prod` — 배포된 프로덕션을 상대로 같은 스위트 실행
//     (webServer 생략, 원격 컴파일 지연이 없어 더 빠름).
//   ▸ 로컬 서버도 .env.local 의 서비스 키로 운영 교육용 DB 에 붙는다. 그래서 어느 쪽이든 쓰기 경로
//     (/api/score·battle·device·reset, e2e/helpers.ts WRITE_PATHS)는 스펙마다
//     blockWrites 로 끊어야 운영 데이터가 안전하다. 테스트 모드 켜기(/api/test-mode)는 이 PC 쿠키만 바꾼다.
//   ▸ 예외: 서버 검증 시험(teacher-room 교탁 보드 esp32-00)은 서버가 DB 에 닿기 전에 거절하는지 보려고
//     막지 않은 POST 를 보낸다.
//     로컬 서버도 운영 키를 쓰므로 거절 로직이 회귀하면 그 POST 가 그대로 운영 쓰기가 된다. 그래서
//     기본 실행(로컬·운영 모두)에서는 빼고, SERVER_PROBES=1(npm run test:probes)일 때만 이것만 돌린다.
//     서버 검사 코드(app/api/device·test-mode)를 고친 날 로컬에서만 돌린다.
//     (AI 성능 대결 점수 검사는 Node 함수 시험이라 서버에 보내지 않으므로 여기서 빼지 않는다.)
//     제목으로 고르므로 제목을 바꾸면 SERVER_PROBES 도 함께 고친다.
//     예전 셋(캡스톤 대결·공통 시험 API 배선, 시험 PIN 무차별 대입 차단)은 2026-10-21 에 API 와 함께 없앴다.
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const SERVER_PROBES = /esp32-00 명령은 테스트 모드 PC 에서만 받는다/;
const runProbes = !!process.env.SERVER_PROBES;

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000, // 테스트당 (STEP 2 학습 시뮬레이션 감안)
  expect: { timeout: 15_000 },
  fullyParallel: !!process.env.CI, // CI shards split independent tests; serial suites stay together.
  workers: 1, // One browser per runner; GitHub splits tests across isolated shards.
  retries: 0, // 재시도 없이 green이어야 통과로 본다
  grep: runProbes ? SERVER_PROBES : undefined,
  grepInvert: runProbes ? undefined : SERVER_PROBES,
  reporter: [["list"]],
  use: {
    baseURL,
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
          // + STEP 2 웹캠 흐름 검증용 가짜 카메라 (권한 팝업 자동 수락)
          args: [
            ...(process.env.CI ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : []),
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
          ],
        },
      },
    },
  ],
  // E2E_BASE_URL이 지정되면(프로덕션 검증) 로컬 dev 서버를 띄우지 않는다
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: process.env.CI ? "npm run start" : "npm run dev",
        url: "http://localhost:3000/control",
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
