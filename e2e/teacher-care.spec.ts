import { test, expect, type Page } from "@playwright/test";
import { blockWrites } from "./helpers";

// ━━━ 스마트팜 관리 /teacher/care (2026-10-20) ━━━
//   ▸ 수업 뒤에도 15대를 돌보는 보기 전용 화면. 측정값은 전부 목, GET·HEAD 아닌 요청은 모두 끊고 센다.
//   ▸ 목: 1번 22%·5번 35%(물 필요), 2번 흙 0%(센서 확인), 4번 사흘 전(꺼짐), 3·6·7번 괜찮음, 나머지 기록 없음.

const LATEST: Record<string, { soil: number; temp: number; hum: number; age: number }> = {
  "esp32-01": { soil: 22, temp: 23.4, hum: 41, age: 4 },
  "esp32-02": { soil: 0, temp: 22.9, hum: 44, age: 6 },
  "esp32-03": { soil: 66, temp: 23.1, hum: 39, age: 3 },
  "esp32-04": { soil: 51, temp: 25, hum: 50, age: 3 * 86400 },
  "esp32-05": { soil: 35, temp: 24, hum: 40, age: 9 },
  "esp32-06": { soil: 58, temp: 22, hum: 45, age: 80 },
  "esp32-07": { soil: 47, temp: 22.6, hum: 37, age: 2 },
};

/** 흐름 표본: 3번 방만 70% 지점에서 34%p 오른다(물 준 흔적), 나머지는 천천히 마른다 */
function trendRows(dev: string, url: string) {
  const L = LATEST[dev];
  if (!L || L.age > 3600) return [];
  const ts = [...url.matchAll(/created_at\.gte\.([0-9T:\-Z]+)/g)].map((m) => Date.parse(m[1]));
  return ts.map((t, i) => {
    const f = i / ts.length;
    const soil = dev === "esp32-03" ? (f < 0.7 ? 34 : 68) : L.soil + Math.round(4 * (1 - f));
    return { soil, created_at: new Date(t + 5000).toISOString() };
  });
}

async function mockCare(page: Page) {
  const asked: string[] = [];
  const nonGet: string[] = [];
  await page.route("**/*", (r) => {
    if (["GET", "HEAD"].includes(r.request().method())) return r.fallback();
    nonGet.push(`${r.request().method()} ${r.request().url()}`);
    return r.abort();
  });
  await blockWrites(page);
  const now = Date.now();
  await page.route("**/rest/v1/sensor_readings**", (r) => {
    const url = decodeURIComponent(r.request().url());
    const dev = url.match(/device_id=eq\.(esp32-\d+)/)?.[1] ?? "";
    asked.push(dev);
    if (url.includes("or=(")) return r.fulfill({ json: trendRows(dev, url) });
    const L = LATEST[dev];
    return r.fulfill({
      json: L ? [{ id: 1, device_id: dev, temp: L.temp, hum: L.hum, soil: L.soil, created_at: new Date(now - L.age * 1000).toISOString() }] : [],
    });
  });
  return { asked, nonGet };
}

const rooms = (page: Page) => page.locator("article h2").allTextContents();
const card = (page: Page, n: number) => page.locator("article", { has: page.getByRole("heading", { name: `${n}번 방`, exact: true }) });

async function open(page: Page) {
  await page.goto("/teacher/care");
  await expect(page.getByRole("heading", { name: "스마트팜 관리" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은", { exact: false }).isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");
  await expect(card(page, 1)).toContainText("22%");
}

test("스마트팜 관리: 급한 방부터 줄 세우고 상태를 글자로, 교탁 보드는 읽지 않고 쓰기 요청도 없다", async ({ page }) => {
  const { asked, nonGet } = await mockCare(page);
  await open(page);
  await expect(card(page, 3)).toContainText("물 준 흔적");

  expect(await rooms(page)).toEqual(
    ["1", "5", "2", "4", "8", "9", "10", "11", "12", "13", "14", "15", "3", "6", "7"].map((n) => `${n}번 방`)
  );
  await expect(card(page, 1)).toContainText("물 필요");
  await expect(card(page, 2)).toContainText("센서 확인");
  await expect(card(page, 2)).toContainText("흙 0%");
  await expect(card(page, 4)).toContainText("보드 꺼짐");
  await expect(card(page, 4)).toContainText("3일 전");
  await expect(card(page, 6)).toContainText("조용함");
  await expect(card(page, 7)).toContainText("괜찮음");

  expect(asked).not.toContain("esp32-00");
  expect(asked).not.toContain("esp32-16");
  expect(new Set(asked).size).toBe(15);
  expect(nonGet).toEqual([]);
});

test("스마트팜 관리: 물 필요 기준을 바꾸면 판정과 순서가 바뀌고, 다시 열어도 남는다", async ({ page }) => {
  await mockCare(page);
  await open(page);
  const slider = page.getByLabel("물 필요 기준");

  await slider.fill("20");
  await expect(card(page, 1)).toContainText("괜찮음");
  await expect(card(page, 5)).toContainText("괜찮음");

  await slider.fill("60");
  await expect(card(page, 6)).toContainText("물 필요");
  expect((await rooms(page)).slice(0, 4)).toEqual(["1번 방", "5번 방", "7번 방", "6번 방"]);

  await page.reload();
  await expect(card(page, 1)).toContainText("22%");
  await expect(page.getByLabel("물 필요 기준")).toHaveValue("60");
});

test("스마트팜 관리: 390px 에서 가로 넘침이 없고 1440px 에서 칸이 본문 폭을 채운다", async ({ page }) => {
  await mockCare(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.setViewportSize({ width: 1440, height: 900 });
  const fill = await page.evaluate(() => {
    const main = document.querySelector("main")!;
    const cs = getComputedStyle(main);
    const inner = main.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const boxes = [...document.querySelectorAll("article")].map((a) => a.getBoundingClientRect());
    return (Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left))) / inner;
  });
  expect(fill).toBeGreaterThan(0.95);
});

test("선생님 화면 보드 현황에서 스마트팜 관리로 간다", async ({ page }) => {
  await mockCare(page);
  await page.goto("/teacher");
  await page.getByRole("link", { name: /스마트팜 관리/ }).click();
  await expect(page).toHaveURL(/\/teacher\/care$/);
  await expect(page.getByRole("heading", { name: "스마트팜 관리" })).toBeVisible();
});
