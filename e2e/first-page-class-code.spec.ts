import { test, expect, type Page } from "@playwright/test";

// ━━━ 첫 화면 「학교·기관 수업인가요?」 → 수업 코드 → /k/코드 (reference/FIRST_PAGE.md) ━━━
//   개인 화면은 학교 API 를 부르지 않는다. 이동한 뒤 /k 화면이 부르는 기관 조회만 목으로 받는다.
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

async function watchSchoolApi(page: Page) {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/v2/")) calls.push(new URL(r.url()).pathname);
  });
  await page.route("**/api/v2/institution**", (route) => route.fulfill({ json: { name: "하나고등학교", code: "hana1" } }));
  return calls;
}

const seedPlant = (page: Page) =>
  page.addInitScript(() => localStorage.setItem("smartfarm_personal_v1", JSON.stringify({ plant: { cropId: "strawberry", stageId: "unknown" } })));

test("작물 고르기 화면에서도 수업 코드 줄이 보이고, 코드를 넣으면 /k/코드로 간다", async ({ page }) => {
  const calls = await watchSchoolApi(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "어떤 식물을 키우고 있나요?" })).toBeVisible();
  const line = page.getByRole("button", { name: /학교·기관 수업인가요\?/ });
  await expect(line).toHaveAttribute("aria-expanded", "false");
  await line.click();
  await expect(line).toHaveAttribute("aria-expanded", "true");
  expect(calls).toEqual([]); // 개인 화면에서는 학교 API 를 부르지 않는다
  await page.getByLabel("수업 코드").fill("  HANA1 ");
  await page.getByRole("button", { name: "입장하기" }).click();
  await expect(page).toHaveURL(/\/k\/hana1$/);
});

test("키트 코드·잘못된 형식은 그 자리에서 안내하고, 다시 누르면 접힌다", async ({ page }) => {
  await watchSchoolApi(page);
  await seedPlant(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "오늘은 어떤 발견을 해볼까요?" })).toBeVisible();
  const line = page.getByRole("button", { name: /학교·기관 수업인가요\?/ });
  await line.click();
  const code = page.getByLabel("수업 코드");

  await code.fill("SF0123456789ABCDEF0123456789ABCDEF");
  await page.getByRole("button", { name: "입장하기" }).click();
  await expect(page.locator(".class-entry-error")).toContainText("키트 코드예요.");
  await expect(page.getByRole("link", { name: "내 키트 연결로 갈까요?" })).toHaveAttribute("href", "/learn/kit");

  await code.fill("우리 학교!");
  await page.getByRole("button", { name: "입장하기" }).click();
  await expect(page.locator(".class-entry-error")).toHaveText("수업 코드를 다시 확인해 주세요. 선생님이 알려 준 코드예요.");
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/$/);

  await line.click();
  await expect(line).toHaveAttribute("aria-expanded", "false");
  await expect(code).toBeHidden();
});

test("오늘 들어간 방이 있으면 맨 위 줄이 돌아가기로 바뀐다", async ({ page }) => {
  await watchSchoolApi(page);
  await seedPlant(page);
  await page.addInitScript((t) => {
    localStorage.setItem("sfl:lab:code", "hana1");
    localStorage.setItem("sfl:hana1:room", JSON.stringify({ room: 7, token: `v2.hana1.7.${t}.sig` }));
  }, today());
  await page.goto("/");
  const back = page.getByRole("link", { name: /hana1 실습실 · 7번 방으로 돌아가기/ });
  await expect(back).toHaveAttribute("href", "/k/hana1");
  await expect(page.getByRole("button", { name: /학교·기관 수업인가요\?/ })).toHaveCount(0);
});
