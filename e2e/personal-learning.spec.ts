import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { blockWrites, enterPersonal } from "./helpers";

// 개인 미션은 서버·교실 장치를 조작하지 않는다. 예상치 못한 요청도 전송 전에 막고 실패시킨다.
const forbiddenRequests = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  await enterPersonal(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem("smartfarm_personal_v1")) localStorage.setItem("smartfarm_personal_v1", JSON.stringify({ plant: { cropId: "strawberry", stageId: "unknown" } }));
  });
  const requests: string[] = [];
  forbiddenRequests.set(page, requests);
  await blockWrites(page);
  await page.route(/\/api\/(?:device|score|battle|reset|tune-limit|room-code|test-mode)(?:\?|$)|\/rest\/v1\//, async route => {
    requests.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    await route.abort();
  });
});
test.afterEach(async ({ page }) => {
  expect(forbiddenRequests.get(page), "개인 학습이 공용 장치·점수·초기화 API 또는 DB를 호출하면 안 된다").toEqual([]);
});

async function rangeEnd(page: Page, label: string, end: "Home" | "End") {
  await page.getByRole("slider", { name: label, exact: true }).press(end);
}

async function audit(page: Page) {
  await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important}" });
  const results = await new AxeBuilder({ page }).analyze();
  const severe = results.violations.filter(v => v.impact === "critical" || v.impact === "serious");
  if (severe.length) await test.info().attach(`axe-${new URL(page.url()).pathname.replaceAll("/", "_")}-${page.viewportSize()?.width}`, { body: JSON.stringify(severe, null, 2), contentType: "application/json" });
  expect.soft(severe.map(v => ({ id: v.id, help: v.help, nodes: v.nodes.map(n => ({ target: n.target, html: n.html, summary: n.failureSummary })) }))).toEqual([]);
}

test("개인 홈의 세 과정과 학교 방 선택 경로가 공존한다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "오늘은 어떤 발견을 해볼까요?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "첫 미션 시작하기" })).toHaveAttribute("href", "/learn/kit-intro");
  await expect(page.locator(".mission-row")).toHaveCount(3);
  await page.getByRole("button", { name: /초보/ }).click();
  await expect(page.getByRole("link", { name: /우리 농장 밖의 날씨 읽기/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "첫 미션 시작하기" })).toHaveAttribute("href", "/learn/weather");
  await page.getByRole("button", { name: /고급/ }).click();
  await expect(page.getByRole("link", { name: /잎을 구분하는 AI 만들기/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /고급/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /입문/ }).click();
  await page.getByRole("link", { name: "첫 미션 시작하기" }).click();
  await expect(page).toHaveURL(/\/learn\/kit-intro$/);
  await page.goto("/control");
  await expect(page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")).toBeVisible();
  await expect(page.getByRole("button", { name: /^\d+번 방$/ })).toHaveCount(15);
});

test("키트 준비는 브라우저 기록이며 실제 연결로 표시되지 않는다", async ({ page }) => {
  await page.goto("/learn/kit");
  await expect(page.getByRole("heading", { name: "내 키트 연결하기" })).toBeVisible();
  await expect(page.getByText("실제 키트 연결됨", { exact: true })).toHaveCount(0);
  await page.getByLabel("나의 농장 이름").fill("창가의 실험 농장");
  const checks = page.getByRole("checkbox");
  await expect(checks).toHaveCount(3);
  for (let i = 0; i < 3; i++) await checks.nth(i).check();
  await page.reload();
  await expect(page.getByLabel("나의 농장 이름")).toHaveValue("창가의 실험 농장");
  for (let i = 0; i < 3; i++) await expect(checks.nth(i)).toBeChecked();
  await expect(page.getByRole("heading", { name: "내 키트 연결하기" })).toBeVisible();
  await expect(page.getByText("실제 키트 연결됨", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "키트 알아보기 미션" }).click();
  await expect(page.getByRole("button", { name: "준비 내용 확인하기" })).toBeEnabled();
});

test("센서 실험은 두 값을 모두 움직여야 관찰이 확인된다", async ({ page }) => {
  await page.goto("/learn/sensors");
  await page.getByRole("button", { name: "관찰 결과 확인하기" }).click();
  await expect(page.getByRole("status")).toContainText("각각 한 번씩");
  await rangeEnd(page, "공기 상대습도", "End");
  await rangeEnd(page, "흙 수분 센서 상대값", "Home");
  await page.getByRole("button", { name: "관찰 결과 확인하기" }).click();
  await expect(page.getByRole("status")).toContainText("공기 100%RH / 흙 센서 상대값 0%");
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
});

test("밝기 조건문은 LED 켜짐과 꺼짐을 실제로 전환한다", async ({ page }) => {
  await page.goto("/learn/light");
  await rangeEnd(page, "주변 밝기", "Home");
  await expect(page.locator(".output-tile").filter({ hasText: "LED" })).toContainText("켜짐");
  await rangeEnd(page, "주변 밝기", "End");
  await expect(page.locator(".output-tile").filter({ hasText: "LED" })).toContainText("꺼짐");
  await expect(page.getByRole("status")).toContainText("LED");
  await expect(page.getByRole("status")).not.toContainText("급수");
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
});

test("날씨 예제는 누락을 맑음으로 만들지 않고 비교 후 확인된다", async ({ page }) => {
  await page.goto("/learn/weather");
  await expect(page.getByRole("button", { name: "비교 결과 확인하기" })).toBeDisabled();
  await expect(page.locator(".output-tile").filter({ hasText: "하늘 예보" })).toContainText("확인 불가");
  await page.getByRole("button", { name: "하늘상태가 있는 예제 보기" }).click();
  await expect(page.locator(".output-tile").filter({ hasText: "하늘 예보" })).toContainText("구름");
  await page.getByRole("button", { name: "하늘상태 누락 예제 보기" }).click();
  await expect(page.locator(".output-tile").filter({ hasText: "하늘 예보" })).toContainText("확인 불가");
  await page.getByRole("button", { name: "비교 결과 확인하기" }).click();
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
});

test("급수 조건은 같은 시각의 반복 요청을 대기시키고 3회 제한을 지킨다", async ({ page }) => {
  await page.goto("/learn/rules");
  const run = page.getByRole("button", { name: "규칙 실행하기" });
  const clock = page.getByRole("button", { name: "실험 시계 +180초", exact: true });
  await run.click();
  await expect(page.getByRole("status")).toContainText("급수 1회 요청");
  await run.click();
  await expect(page.getByRole("status")).toContainText("급수 대기");
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
  await expect(page.locator(".output-tile")).toContainText("1 / 3회");
  for (let i = 0; i < 2; i++) { await clock.click(); await run.click(); }
  await expect(page.locator(".output-tile")).toContainText("3 / 3회");
  await clock.click(); await run.click();
  await expect(page.getByRole("status")).toContainText("연속 3회 한도");
});

test("데이터 실험은 잘못된 변화량을 거절하고 +16%p를 계산한다", async ({ page }) => {
  await page.goto("/learn/data");
  await page.getByRole("spinbutton").fill("46");
  await page.getByRole("button", { name: "계산 확인하기" }).click();
  await expect(page.getByRole("status")).toContainText("3으로 나눈 뒤");
  await page.getByRole("spinbutton").fill("16");
  await page.getByRole("button", { name: "계산 확인하기" }).click();
  await expect(page.getByRole("status")).toContainText("변화 +16%p");
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
});

test("확신 점수는 판단보류 기준에 따라 표시가 달라진다", async ({ page }) => {
  await page.goto("/learn/confidence");
  await expect(page.getByRole("button", { name: "해석 확인하기" })).toBeDisabled();
  await expect(page.locator(".experiment-result")).toContainText("판단보류");
  await rangeEnd(page, "예제 모델의 분류 점수", "End");
  await expect(page.locator(".experiment-result")).toContainText("높은 점수여도 틀릴 수 있어요");
  await page.getByRole("button", { name: "해석 확인하기" }).click();
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
});

test("종합 설계의 환경을 바꾸면 LED·팬·급수 출력이 달라진다", async ({ page }) => {
  await page.goto("/learn/capstone");
  await page.getByRole("button", { name: "규칙 실행하기" }).click();
  await expect(page.getByRole("status")).toContainText("LED 꺼짐 · 팬 꺼짐 · 급수 1회 요청");
  await rangeEnd(page, "주변 밝기", "Home");
  await rangeEnd(page, "공기 상대습도", "End");
  await rangeEnd(page, "흙 수분 센서 상대값", "End");
  await page.getByRole("button", { name: "규칙 실행하기" }).click();
  await expect(page.getByRole("status")).toContainText("LED 켜짐 · 팬 켜짐 · 급수 조건 아님");
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
});

for (const width of [375, 768, 1440]) {
  test(`개인 화면 ${width}px에서 가로 넘침이 없고 심각한 접근성 위반이 없다`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/learn/kit-intro", "/learn/kit", "/learn/journal"]) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), { message: `${path} ${width}px 가로 넘침` }).toBeLessThanOrEqual(1);
      await audit(page);
    }
  });
}

test("모든 개인 미션에서 서술형 입력과 작성 안내를 표시하지 않는다", async ({ page }) => {
  for (const id of ["kit-intro", "sensors", "light", "weather", "rules", "data", "ai", "confidence", "capstone"]) {
    await page.goto(`/learn/${id}`);
    await expect(page.getByRole("button", { name: "미션 완료하기", exact: true })).toBeVisible();
    await expect(page.locator("textarea")).toHaveCount(0);
    await expect(page.getByText(/나의 발견 기록|어떤 발견을 했나요|10자 이상|관찰 노트를 완성|이유를 기록하세요/)).toHaveCount(0);
    await expect(page.getByRole("group", { name: "학습 단계 1/3" })).toBeVisible();
  }
});

test("서술형 작성 없이 실험·개념 확인만으로 완료하고 결과를 복원·다운로드한다", async ({ page }) => {
  await page.goto("/learn/kit-intro");
  const save = page.getByRole("button", { name: "미션 완료하기", exact: true });
  await expect(save).toBeDisabled();
  await expect(page.getByRole("button", { name: "준비 내용 확인하기" })).toBeDisabled();
  await expect(page.locator("textarea")).toHaveCount(0);
  await page.getByRole("radio", { name: "급수 펌프", exact: true }).check();
  await page.getByRole("button", { name: "답 확인하기" }).click();
  await expect(page.getByRole("status")).toContainText("다시 생각해 보세요");
  await expect(save).toBeDisabled();
  await page.getByRole("radio", { name: "토양수분 센서", exact: true }).check();
  await page.getByRole("button", { name: "답 확인하기" }).click();
  await expect(save).toBeDisabled();
  for (const checkbox of await page.getByRole("checkbox").all()) await checkbox.check();
  await page.getByRole("button", { name: "준비 내용 확인하기" }).click();
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByRole("heading", { name: "미션을 완료했어요!" })).toBeVisible();
  await expect(page.getByRole("button", { name: "미션 완료됨" })).toBeDisabled();
  await page.getByRole("link", { name: "내 기록 확인하기" }).click();
  await expect(page).toHaveURL(/\/learn\/journal$/);
  await expect(page.locator(".record-result")).toContainText("입력·판단·출력");
  await expect(page.locator(".record-note")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".record-note")).toHaveCount(0);
  await expect(page.locator(".record-result")).toContainText("입력·판단·출력");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "기록 내려받기" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("smartfarm-experiment-notes.json");
  const file = await download.path();
  expect(file).toBeTruthy();
  const exported = JSON.parse(await readFile(file!, "utf8"));
  expect(exported.format).toBe("smartfarm-learning-notes");
  expect(exported.records).toHaveLength(1);
  expect(exported.records[0]).toMatchObject({ lesson: "kit-intro", note: "" });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "이어서 학습하기" })).toHaveAttribute("href", "/learn/sensors");
});

test("AI는 24장 특징 추출과 실제 학습을 실행하고 별도 8장 검증값을 남긴다", async ({ page }) => {
  test.setTimeout(240_000);
  let modelLoaded = false;
  let samplesLoaded = 0;
  page.on("response", response => {
    if (response.url().includes("/models/mobilenet_v2_050_224/model.json") && response.ok()) modelLoaded = true;
    if (/\/train-samples\/(healthy|diseased)\/.+\.jpg/.test(response.url()) && response.ok()) samplesLoaded++;
  });
  await page.goto("/learn/ai");
  await expect(page.getByText("브라우저에서 실제 학습", { exact: true })).toBeVisible();
  await rangeEnd(page, "학습 반복 횟수", "Home");
  await page.getByRole("button", { name: "AI 학습 시작", exact: true }).click();
  await expect(page.getByTestId("personal-ai-accuracy")).toBeVisible({ timeout: 180_000 });
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  expect(modelLoaded).toBe(true);
  expect(samplesLoaded).toBeGreaterThanOrEqual(32);
  await expect(page.getByRole("status")).toHaveText(/검증 사진 8장 중 \d장을 맞혔어요\./);
  await expect(page.getByLabel("실제 학습 기록")).toContainText("5 epoch");
  await expect(page.getByText("실험 확인 완료", { exact: false })).toBeVisible();
  const text = await page.getByTestId("personal-ai-accuracy").innerText();
  const accuracy = Number(text.match(/[\d.]+/)?.[0]);
  expect(Number.isFinite(accuracy)).toBe(true);
  expect(accuracy).toBeGreaterThanOrEqual(0);
  expect(accuracy).toBeLessThanOrEqual(100);
});

test("저장이 제한되면 임시 저장을 알리고 같은 페이지 세션에서 준비 기록을 유지한다", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Storage.prototype, "setItem", {
      configurable: true,
      value() { throw new DOMException("저장 공간 제한 시험", "QuotaExceededError"); },
    });
  });
  await page.goto("/learn/kit");
  await expect(page.getByText("임시 저장 · 새로고침 주의")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "새로고침하면 진행이 사라질 수 있어요" })).toBeVisible();
  await page.getByLabel("나의 농장 이름").fill("임시로 기억하는 농장");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("link", { name: "키트 알아보기 미션" }).click();
  await expect(page.getByRole("checkbox").first()).toBeChecked();
  await page.getByRole("navigation", { name: "개인 학습 메뉴" }).getByRole("link", { name: "내 키트 준비" }).click();
  await expect(page.getByLabel("나의 농장 이름")).toHaveValue("임시로 기억하는 농장");
  await expect(page.getByRole("checkbox").first()).toBeChecked();
  await page.reload();
  await expect(page.getByText("임시 저장 · 새로고침 주의")).toBeVisible();
  await expect(page.getByLabel("나의 농장 이름")).not.toHaveValue("임시로 기억하는 농장");
});
