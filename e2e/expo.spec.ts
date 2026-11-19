import { test, expect, type Page } from "@playwright/test";

// 전시 화면(/video): 영상 시각에 맞춰 이 방 키트로 명령이 나가는지 본다. 서버·키트는 가짜다(바깥으로 아무것도 안 나간다).
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const RESET = { led_on: false, fan_on: false, auto_on: false, lcd_name: null };
const CUES = {
  cues: [
    { t: 0, label: "처음 상태", patch: RESET },
    { t: 6, label: "LED 켜기", patch: { led_on: true } },
    { t: 8, label: "물 주기", patch: { pump_on: true }, pump: true },
    { t: 11, label: "환기팬 켜기", patch: { fan_on: true } },
  ],
};

async function open(page: Page, { lab }: { lab: boolean }) {
  const posts: { token?: string; patch: unknown }[] = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname.startsWith("/api/")) return route.abort("blockedbyclient");
    return route.continue();
  });
  await page.route("**/expo/cues.json", (route) => route.fulfill({ json: CUES }));
  // 영상은 저장소에 있는 짧은 둘러보기 영상(약 14초)으로 대신한다. 서버가 직접 내줘야 건너뛰기(Range 요청)가 된다
  await page.route("**/expo/smartfarm-lab-expo.mp4", (route) => route.continue({ url: new URL("/tour/3.mp4", route.request().url()).href }));
  await page.route("**/api/v2/device", (route) => {
    const req = route.request();
    posts.push({ token: req.headers()["x-room-token"], patch: (req.postDataJSON() as { patch: unknown }).patch });
    return route.fulfill({ json: [{}] });
  });
  await page.addInitScript(({ day, lab }) => {
    localStorage.setItem("sfl:expo:lead", "1");
    if (!lab) return;
    localStorage.setItem("sfl:lab:code", "hana");
    localStorage.setItem("sfl:hana:room", JSON.stringify({ room: 27, token: `v2.hana.27.${day}.sig` }));
  }, { day: today(), lab });
  await page.goto("/video");
  const video = page.locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0);
  await video.evaluate((v: HTMLVideoElement) => v.pause());
  await page.waitForTimeout(400);
  posts.length = 0; // 자동 재생이 시작하며 보낸 처음 상태는 세지 않는다
  const seek = async (t: number) => {
    await video.evaluate((v: HTMLVideoElement, t) => new Promise<void>((done) => { v.addEventListener("seeked", () => done(), { once: true }); v.currentTime = t; }), t);
    await page.waitForTimeout(250);
  };
  return { posts, seek };
}

test("전시 화면: 영상 시각에 맞춰 이 방 키트로 명령을 보낸다", async ({ page }) => {
  const { posts, seek } = await open(page, { lab: true });
  await expect(page.getByText("27번 방 키트와 연동 중")).toBeAttached();

  await seek(6); // 건너뜀 → 그 시각까지의 상태를 한 번에(처음 상태 + LED)
  expect(posts.map((p) => p.patch)).toEqual([{ ...RESET, led_on: true }]);
  expect(posts[0].token).toBe(`v2.hana.27.${today()}.sig`);

  await seek(7.5); // 물 주기 시각이지만 「펌프 포함」이 꺼져 있어 보내지 않는다
  await seek(9);
  expect(posts).toHaveLength(1);

  await seek(10.5); // 미리 보내기 1초 → 11초 명령이 10초에 나간다
  expect(posts.map((p) => p.patch).at(-1)).toEqual({ fan_on: true });
  expect(posts).toHaveLength(2);

  await seek(0.2); // 처음으로 돌아가면 키트도 처음 상태로
  expect(posts.map((p) => p.patch).at(-1)).toEqual(RESET);
  expect(posts).toHaveLength(3);
});

test("전시 화면: 수업 코드로 들어오지 않은 PC 는 영상만 나오고 명령을 보내지 않는다", async ({ page }) => {
  const { posts, seek } = await open(page, { lab: false });
  await expect(page.getByText("영상만 재생 중")).toBeAttached();
  await seek(6);
  await seek(10.5);
  expect(posts).toHaveLength(0);
});

test("전시 화면: 아래쪽에 마우스를 대면 재생바가 뜨고, 놓는 순간 한 번만 옮긴다", async ({ page }) => {
  const { posts } = await open(page, { lab: true });
  const bar = page.getByRole("slider", { name: "재생 위치" });
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, 50);
  await expect(bar.locator("..")).toHaveCSS("opacity", "0");
  await page.mouse.move(width / 2, height - 10);
  await expect(bar.locator("..")).toHaveCSS("opacity", "1");

  const time = () => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime);
  const before = await time();
  await bar.evaluate((el: HTMLInputElement) => { el.value = "6"; el.dispatchEvent(new Event("input", { bubbles: true })); }); // 끄는 중
  await page.waitForTimeout(300);
  expect(await time()).toBeCloseTo(before, 1);
  expect(posts).toHaveLength(0);

  await bar.evaluate((el: HTMLInputElement) => el.dispatchEvent(new Event("change", { bubbles: true }))); // 놓음
  await expect.poll(time).toBeCloseTo(6, 0);
  await expect.poll(() => posts.length).toBe(1);
});
