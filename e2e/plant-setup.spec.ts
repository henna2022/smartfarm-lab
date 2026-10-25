import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { blockWrites, seededState } from "./helpers";

test.beforeEach(async ({ page }) => {
  await blockWrites(page);
  await page.route("**/rest/v1/**", route => route.fulfill({ json: [] }));
});

async function choose(page: Page, crop: string, stage: string, editing = false) {
  await page.getByRole("radio", { name: crop, exact: true }).check();
  await page.getByRole("button", { name: "성장 상태 선택", exact: true }).click();
  await page.getByRole("radio", { name: stage, exact: true }).check();
  await page.getByRole("button", { name: editing ? "변경 저장" : "실습 시작하기", exact: true }).click();
}

test("개인용 8종 SVG·4분류 → 성장 상태를 선택하고 새로고침·수정·취소해도 선택이 유지된다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "어떤 식물을 키우고 있나요?" })).toBeFocused();
  await expect(page.getByRole("radio")).toHaveCount(8);
  await expect(page.locator("fieldset label svg")).toHaveCount(8);
  await expect(page.getByRole("radio", { name: "해바라기" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "성장 상태 선택", exact: true })).toBeDisabled();
  for (const category of ["잎채소", "허브", "열매 식물", "씨앗부터 관찰"]) {
    await page.getByRole("button", { name: category, exact: true }).click();
    await expect(page.getByRole("radio")).toHaveCount(2);
  }
  await page.getByRole("button", { name: "전체 8종" }).click();
  await page.getByRole("radio", { name: "바질", exact: true }).check();
  await page.getByRole("button", { name: "성장 상태 선택", exact: true }).click();
  await expect(page.getByRole("button", { name: "실습 시작하기" })).toBeDisabled();
  await expect(page.getByRole("radio", { name: "열매가 달렸어요" })).toHaveCount(0);
  await page.getByRole("radio", { name: "싹·어린 모종이에요" }).check();
  await page.getByRole("button", { name: "실습 시작하기" }).click();
  const summary = page.getByRole("region", { name: "내 작물 정보" });
  await expect(summary).toContainText("바질");
  await expect(summary).toContainText("싹·어린 모종이에요");
  await expect(summary).toContainText("딸기 예제");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("smartfarm_personal_v1")!).plant)).toEqual({ cropId: "basil", stageId: "seedling" });
  await page.reload();
  await expect(summary).toContainText("바질");
  await page.getByRole("button", { name: "작물·성장 상태 변경" }).click();
  await page.getByRole("radio", { name: "방울토마토", exact: true }).check();
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(summary).toContainText("바질");
  await page.getByRole("button", { name: "작물·성장 상태 변경" }).click();
  await choose(page, "방울토마토", "열매가 달렸어요", true);
  await expect(summary).toContainText("방울토마토");
  await expect(summary).toContainText("열매가 달렸어요");
});

test("단체 수업은 개인 선택·옛 방 선택과 무관하게 지정 작물로 바로 시작한다", async ({ page }) => {
  await page.goto("/");
  await choose(page, "바질", "싹·어린 모종이에요");
  const legacy = seededState();
  await page.evaluate(state => {
    localStorage.setItem("dg_sim_room", "1");
    localStorage.setItem("dg_sim_state:1", JSON.stringify({ ...state, plant: { cropId: "mint", stageId: "sown" } }));
  }, legacy);
  await page.goto("/control");
  const summary = page.getByRole("region", { name: "수업 작물 정보" });
  await expect(summary).toContainText("딸기");
  await expect(page.getByText("4 / 4", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "작물·성장 상태 변경" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "어떤 식물을 키우고 있나요?" })).toHaveCount(0);
  await page.goto("/control/transfer");
  await expect(summary).toContainText("딸기");
  await expect(page.getByRole("button", { name: /딸기 익음/ }).first()).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("dg_sim_state:1")!).diagnoses)).toEqual(legacy.diagnoses);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "내 작물 정보" })).toContainText("바질");
});

test("새 수업 방과 초기화한 수업 방에 작물 선택을 표시하지 않는다", async ({ page }) => {
  await page.goto("/control");
  await page.getByRole("button", { name: "2번 방", exact: true }).click();
  await expect(page.getByRole("region", { name: "수업 작물 정보" })).toContainText("딸기");
  await expect(page.getByRole("heading", { name: "어떤 식물을 키우고 있나요?" })).toHaveCount(0);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "↺ 이 방 초기화 (처음부터 다시)", exact: true }).click();
  await page.getByRole("button", { name: "2번 방", exact: true }).click();
  await expect(page.getByRole("region", { name: "수업 작물 정보" })).toContainText("딸기");
  await expect(page.getByRole("radio")).toHaveCount(0);
});

test("개인 기존 기록과 초안을 보존하고 손상된 선택은 다시 받는다", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("smartfarm_personal_v1", JSON.stringify({ completed: ["kit-intro"], drafts: { sensors: "기존 관찰 초안입니다" }, plant: { cropId: "lettuce", stageId: "fruiting" } })));
  await page.goto("/learn/sensors");
  await choose(page, "상추", "잎과 줄기가 자랐어요");
  await expect(page.getByLabel("바꾼 조건과 관찰 결과")).toHaveValue("기존 관찰 초안입니다");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("smartfarm_personal_v1")!).completed)).toEqual(["kit-intro"]);
});

test("다른 개인 학습 탭에서 바꾼 작물·성장 상태를 동기화한다", async ({ page, context }) => {
  await page.goto("/");
  await choose(page, "강낭콩", "싹·어린 모종이에요");
  const other = await context.newPage();
  await blockWrites(other);
  await other.goto("/learn/kit");
  await other.getByRole("button", { name: "작물·성장 상태 변경" }).click();
  await choose(other, "강낭콩", "꽃이 피었어요", true);
  await expect(page.getByRole("region", { name: "내 작물 정보" })).toContainText("꽃이 피었어요");
  await other.close();
});

test("저장 제한 PC에서도 개인 작물을 선택하고 학습할 수 있다", async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException("blocked", "SecurityError"); }; });
  await page.goto("/");
  await choose(page, "민트", "아직 잘 모르겠어요");
  await expect(page.getByRole("region", { name: "내 작물 정보" })).toContainText("민트");
  await expect(page.getByText("임시 저장 · 새로고침 주의")).toBeVisible();
  await expect(page.getByRole("link", { name: "첫 미션 시작하기" })).toBeVisible();
});

for (const width of [375, 1440]) {
  test(`개인 작물 선택 ${width}px 키보드·접근성·화면 폭`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "어떤 식물을 키우고 있나요?" })).toBeVisible();
    for (const phase of ["crop", "stage"]) {
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      const audit = await new AxeBuilder({ page }).analyze();
      expect(audit.violations.filter(v => v.impact === "serious" || v.impact === "critical")).toEqual([]);
      await page.screenshot({ path: test.info().outputPath(`plant-${phase}-${width}.png`), fullPage: true });
      if (phase === "crop") {
        const radio = page.getByRole("radio", { name: "청경채", exact: true });
        await radio.focus();
        await page.keyboard.press("Space");
        await expect(radio).toBeChecked();
        await page.getByRole("button", { name: "성장 상태 선택", exact: true }).click();
      }
    }
    await page.getByRole("radio", { name: "씨앗을 심었어요", exact: true }).check();
    await page.getByRole("button", { name: "실습 시작하기", exact: true }).click();
    await expect(page.getByRole("region", { name: "내 작물 정보" })).toContainText("청경채");
  });
}
