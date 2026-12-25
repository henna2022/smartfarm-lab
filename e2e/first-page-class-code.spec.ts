import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// ━━━ 입장 화면: 개인은 키트 연결코드 → 개인 화면, 학생은 student 주소 첫 화면(/k)의 수업 코드 → /k/코드 ━━━
//   (reference/FIRST_PAGE.md, 2026-11-15 주소별 갈래로 나눔) 입장 화면은 학교 API 를 부르지 않는다. 이동한 뒤 /k 화면이 부르는 기관 조회만 목으로 받는다.
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const KIT = "AB2C-DE34"; // 카드에 적힌 그대로(4-4). 서버로는 하이픈 없이 간다

async function watchSchoolApi(page: Page) {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/v2/")) calls.push(new URL(r.url()).pathname);
  });
  await page.route("**/api/v2/institution**", (route) => route.fulfill({ json: { name: "하나고등학교", code: "hana1" } }));
  return calls;
}

/** 키트 세션 목: POST 가 맞으면 그 뒤 GET 이 키트를 돌려준다 */
async function kitSession(page: Page, device: boolean) {
  const state = { device: device ? { id: "sf-test-kit", name: "시험용 키트", lastSeen: null, telemetry: null } : null };
  const posts: string[] = [];
  await page.route("**/api/personal/session", async (route) => {
    const method = route.request().method();
    if (method === "POST") { posts.push(route.request().postData()!); state.device = { id: "sf-test-kit", name: "시험용 키트", lastSeen: null, telemetry: null }; }
    await route.fulfill({ json: method === "GET" ? { configured: true, ...state } : { ok: true } });
  });
  return posts;
}

test("키트 연결코드가 맞아야 개인 화면이 열린다", async ({ page }) => {
  const calls = await watchSchoolApi(page);
  const posts = await kitSession(page, false);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "스마트팜 실습실에 들어가기" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "어떤 식물을 키우고 있나요?" })).toHaveCount(0);
  await expect(page.getByText("학교·기관 수업인가요?")).toHaveCount(0); // 수업 코드·선생님은 각자 주소로 나눴다
  await expect(page.getByRole("link", { name: /선생님 로그인/ })).toHaveCount(0);

  await page.getByLabel("키트 연결코드", { exact: true }).fill("잘못된 코드");
  await page.getByRole("button", { name: "내 키트 확인" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("전체를 입력");
  expect(posts).toEqual([]);

  await page.getByLabel("키트 연결코드", { exact: true }).fill(KIT);
  await page.getByRole("button", { name: "내 키트 확인" }).click();
  await expect(page.getByRole("heading", { name: "어떤 식물을 키우고 있나요?" })).toBeVisible();
  expect(JSON.parse(posts[0])).toEqual({ code: "AB2CDE34" });
  expect(calls).toEqual([]); // 입장 화면·개인 화면은 학교 API 를 부르지 않는다
});

test("키트 연결코드는 소문자·하이픈 없음·공백도 4-4로 맞추고, 0·O·1·I·L이 든 코드는 보내지 않는다", async ({ page }) => {
  const posts = await kitSession(page, false);
  await page.goto("/");
  const input = page.getByLabel("키트 연결코드", { exact: true });
  await input.fill(" ab2c de34 ");
  await expect(input).toHaveValue("AB2C-DE34");
  await input.fill("ab2cde34xyz"); // 8자 넘게 붙여 넣어도 8자에서 자른다
  await expect(input).toHaveValue("AB2C-DE34");

  await input.fill("AB0C-DE1O"); // 카드에 없는 글자(0·1·O)
  await page.getByRole("button", { name: "내 키트 확인" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("8자리 전체를 입력");
  expect(posts).toEqual([]);

  await input.fill("ab2cde34");
  await page.getByRole("button", { name: "내 키트 확인" }).click();
  await expect(page.getByRole("heading", { name: "어떤 식물을 키우고 있나요?" })).toBeVisible();
  expect(posts.map((p) => JSON.parse(p))).toEqual([{ code: "AB2CDE34" }]);
});

test("학생 첫 화면(/k)은 수업 코드로 /k/코드에 가고, 키트 코드·잘못된 형식은 그 자리에서 안내한다", async ({ page }) => {
  const calls = await watchSchoolApi(page);
  await page.route("**/api/v2/teacher/test-mode", (route) => route.fulfill({ json: { on: false } })); // StudentFrame 의 테스트 모드 띠
  await page.goto("/k");
  const code = page.getByLabel("수업 코드");

  await code.fill(KIT);
  await page.getByRole("button", { name: "입장하기" }).click();
  await expect(page.locator(".class-entry-error")).toContainText("키트 코드예요.");

  await code.fill("우리 학교!");
  await page.getByRole("button", { name: "입장하기" }).click();
  await expect(page.locator(".class-entry-error")).toHaveText("수업 코드를 다시 확인해 주세요. 선생님이 알려 준 코드예요.");
  await expect(code).toHaveAttribute("aria-invalid", "true");
  expect(calls.filter((c) => c !== "/api/v2/teacher/test-mode")).toEqual([]); // 수업 코드 칸은 기관 API 를 부르지 않는다

  await code.fill("  HANA1 ");
  await page.getByRole("button", { name: "입장하기" }).click();
  await expect(page).toHaveURL(/\/k\/hana1$/, { timeout: 60_000 }); // 개발 서버는 /k 를 처음 열 때 컴파일한다
});

test("한 번 들어온 브라우저는 입장 화면 없이 개인 화면을 연다", async ({ page }) => {
  await kitSession(page, true);
  await page.addInitScript(() => localStorage.setItem("smartfarm_personal_v1", JSON.stringify({ plant: { cropId: "strawberry", stageId: "unknown" } })));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "오늘은 어떤 발견을 해볼까요?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "스마트팜 실습실에 들어가기" })).toHaveCount(0);
  await page.goto("/learn/journal");
  await expect(page.getByRole("heading", { name: "스마트팜 실습실에 들어가기" })).toHaveCount(0);
});

test("오늘 들어간 학교 방이 있으면 그 기관 입장으로 바로 간다", async ({ page }) => {
  await watchSchoolApi(page);
  await kitSession(page, false);
  await page.addInitScript((t) => {
    localStorage.setItem("sfl:lab:code", "hana1");
    localStorage.setItem("sfl:hana1:room", JSON.stringify({ room: 7, token: `v2.hana1.7.${t}.sig` }));
  }, today());
  await page.goto("/");
  await expect(page).toHaveURL(/\/k\/hana1$/, { timeout: 60_000 }); // 개발 서버는 /k 를 처음 열 때 컴파일한다
});

test("입장 화면(개인 /, 학생 /k)은 375·1440에서 넘치지 않고 심각한 접근성 위반이 없다", async ({ page }) => {
  await kitSession(page, false);
  await page.route("**/api/v2/teacher/test-mode", (route) => route.fulfill({ json: { on: false } }));
  for (const [path, label] of [["/", "키트 연결코드"], ["/k", "수업 코드"]] as const)
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  }
});

test("첫 화면(/start): English 단추를 누르면 네 갈래와 탭 이름이 영어로 바뀌고 새로고침 뒤에도 남는다", async ({ page }) => {
  await page.goto("/start");
  await expect(page.getByRole("heading", { level: 1, name: "스마트팜 실습실" })).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Smart Farm Lab" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Sign in" }).getByRole("link")).toHaveCount(4);
    await expect(page.locator("main")).not.toContainText(/[가-힣]{3,}(?<!한국어)/);
    await expect(page).toHaveTitle("Smart Farm Lab");
  }
  await page.getByRole("button", { name: "한국어" }).click();
  await expect(page).toHaveTitle("스마트팜 실습실");
});

test("첫 화면(/start)에서 고른 영어는 학생 주소로 넘어가도 남는다", async ({ page }) => {
  await page.goto("/start");
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("navigation", { name: "Sign in" }).getByRole("link", { name: /Student/ }).click();
  await page.waitForURL((url) => url.hostname.startsWith("student.") && !url.search); // ?lang= 은 반영한 뒤 주소에서 지운다
  expect(await page.evaluate(() => localStorage.getItem("dg_lang"))).toBe("en");
  await page.goto(new URL("/control", page.url()).href);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
