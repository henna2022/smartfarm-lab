import { test, expect, type Page } from "@playwright/test";
import { blockWrites } from "./helpers";

// ━━━ 스마트팜 관리 /teacher/care (2026-10-20) ━━━
//   ▸ 수업 뒤에도 15대를 돌보는 화면. 측정값은 전부 목, GET·HEAD 아닌 요청은 모두 끊고 센다.
//   ▸ 물 주기(테스트 모드 기기, 켜진 방만)는 /api/device 를 목으로만 받는다. 실제 보드·DB 로는 나가지 않는다.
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

async function mockCare(page: Page, { testOn = false } = {}) {
  const asked: string[] = [];
  const nonGet: string[] = [];
  await page.route("**/*", (r) => {
    if (["GET", "HEAD"].includes(r.request().method())) return r.fallback();
    nonGet.push(`${r.request().method()} ${r.request().url()}`);
    return r.abort();
  });
  await blockWrites(page);
  await page.route("**/api/test-mode", (r) => (r.request().method() === "GET" ? r.fulfill({ json: { on: testOn } }) : r.abort()));
  await page.route("**/rest/v1/sensor_readings**", (r) => {
    const url = decodeURIComponent(r.request().url());
    const dev = url.match(/device_id=eq\.(esp32-\d+)/)?.[1] ?? "";
    asked.push(dev);
    if (url.includes("or=(")) return r.fulfill({ json: trendRows(dev, url) });
    const L = LATEST[dev];
    return r.fulfill({
      // 요청 때마다 「지금으로부터 age 초 전」. 물 주기는 확인창 직전에 다시 읽으므로 첫 컴파일이 느려도 켜짐이 유지된다
      json: L ? [latestRow(dev, L)] : [],
    });
  });
  return { asked, nonGet };
}

function latestRow(dev: string, L: { soil: number; temp: number; hum: number; age: number }) {
  return { id: 1, device_id: dev, temp: L.temp, hum: L.hum, soil: L.soil, created_at: new Date(Date.now() - L.age * 1000).toISOString() };
}

const rooms = (page: Page) => page.locator("article h2").allTextContents();
// 물 주기 버튼 이름은 방마다 펌프 시간이 다르다(1·6·9·14번 10초, 나머지 4초, lib/automation pumpRunMs)
const WATER = /^물 주기 \((4|10)초\)$/;
const WAITING = "기다리는 중";

/** /api/device 목. 방마다 정한 응답을 주고 받은 본문을 모은다(등록 순서상 위 차단보다 먼저 걸린다) */
async function mockDevice(page: Page, reply: (deviceId: string) => { status: number; json: unknown } | "abort") {
  const sent: unknown[] = [];
  await page.route("**/api/device", (r) => {
    const body = r.request().postDataJSON() as { deviceId: string };
    sent.push(body);
    const out = reply(body.deviceId);
    return out === "abort" ? r.abort() : r.fulfill({ status: out.status, json: out.json });
  });
  return sent;
}

/** 확인창 문구를 모으고 accept 면 수락, 아니면 취소 */
function onDialogs(page: Page, accept: boolean) {
  const texts: string[] = [];
  page.on("dialog", (d) => {
    texts.push(d.message());
    return accept ? d.accept() : d.dismiss();
  });
  return texts;
}
const card = (page: Page, n: number) => page.locator("article", { has: page.getByRole("heading", { name: `${n}번 방`, exact: true }) });

async function open(page: Page) {
  await page.goto("/teacher/care");
  await expect(page.getByRole("heading", { name: "스마트팜 관리" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은", { exact: false }).isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");
  await expect(card(page, 1)).toContainText("22%");
}

test("스마트팜 관리: 급한 방부터 줄 세우고(꺼진 방 묶음은 맨 아래) 상태를 글자로, 교탁 보드는 읽지 않고 쓰기 요청도 없다", async ({ page }) => {
  const { asked, nonGet } = await mockCare(page);
  await open(page);
  await expect(card(page, 3)).toContainText("물 준 흔적");

  expect(await rooms(page)).toEqual(
    ["1", "5", "2", "3", "6", "7", "4", "8", "9", "10", "11", "12", "13", "14", "15"].map((n) => `${n}번 방`)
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

  // 테스트 모드가 아니면 물 주기 버튼은 어디에도 없고, 켜는 곳 안내만 있다
  await expect(page.getByRole("button", { name: WATER })).toHaveCount(0);
  await expect(page.getByText("물 주기 버튼은 테스트 모드를 켠 기기에서만 나타납니다.")).toBeVisible();
  await expect(page.getByRole("link", { name: "테스트 모드 켜기" })).toHaveAttribute("href", "/teacher/test");
  expect(nonGet).toEqual([]);
});

test("스마트팜 관리 물 주기: 테스트 모드면 켜진 방에만 버튼, 취소하면 보내지 않고 수락하면 그 보드에 pump_on 하나만", async ({ page }) => {
  const { nonGet } = await mockCare(page, { testOn: true });
  const sent = await mockDevice(page, () => ({ status: 200, json: [{ id: "esp32-01", pump_on: true }] }));
  await open(page);
  await expect(card(page, 1).getByRole("button", { name: WATER })).toBeVisible();
  await expect(card(page, 1).getByRole("button", { name: WATER })).toHaveText("물 주기 (10초)");
  await expect(card(page, 2).getByRole("button", { name: WATER })).toHaveText("물 주기 (4초)");
  for (const n of [1, 2, 3, 5, 7]) await expect(card(page, n).getByRole("button", { name: WATER })).toHaveCount(1);
  for (const n of [4, 6, 8]) await expect(card(page, n).getByRole("button", { name: WATER })).toHaveCount(0);
  await expect(page.getByRole("button", { name: WATER })).toHaveCount(5);
  await expect(page.getByText("물 주기 버튼은 테스트 모드를 켠 기기에서만 나타납니다.")).toHaveCount(0);

  const dismissed = onDialogs(page, false);
  await card(page, 1).getByRole("button", { name: WATER }).click();
  await expect.poll(() => dismissed.length).toBe(1);
  expect(sent).toEqual([]);
  page.removeAllListeners("dialog");

  const texts = onDialogs(page, true);
  await card(page, 1).getByRole("button", { name: WATER }).click();
  await expect(card(page, 1).getByRole("status")).toContainText("급수 명령을 보냈습니다.");
  expect(texts[0]).toContain("1번 방에 10초 동안 물을 줍니다.");
  expect(texts[0]).toContain("22%");
  expect(sent).toEqual([{ deviceId: "esp32-01", patch: { pump_on: true } }]);
  // 2분 잠금: 버튼 이름이 바뀌고, 풀리는 시각을 글로 알린다
  await expect(card(page, 1).getByRole("button", { name: WAITING })).toBeDisabled();
  await expect(card(page, 1).getByRole("status")).toContainText("부터 다시 누를 수 있습니다.");
  await expect(card(page, 5).getByRole("button", { name: WATER })).toBeEnabled();
  // 조용함(50~120초) 방은 버튼 대신 감춘 이유를 한 줄로 알린다
  await expect(card(page, 6).getByRole("status")).toContainText("보드 응답이 늦어 물 주기를 잠시 감췄습니다.");

  await card(page, 3).getByRole("button", { name: WATER }).click();
  await expect.poll(() => texts.length).toBe(2);
  expect(texts[1]).toContain("20%p 이상 높습니다");
  await card(page, 2).getByRole("button", { name: WATER }).click();
  await expect.poll(() => texts.length).toBe(3);
  expect(texts[2]).toContain("알 수 없습니다");
  expect(nonGet).toEqual([]);
});

test("스마트팜 관리 물 주기: 서버가 거절한 이유를 방마다 글로 알리고, 전달 여부를 모르면 2분 잠근다", async ({ page }) => {
  await mockCare(page, { testOn: true });
  let room1 = 0;
  await mockDevice(page, (id) =>
    id === "esp32-01"
      ? room1++ === 0
        ? { status: 409, json: { error: "BOARD_OFF" } }
        : { status: 502, json: { error: "CHECK_FAILED" } }
      : id === "esp32-05"
        ? { status: 403, json: { error: "PUMP_LOCKED" } }
        : id === "esp32-07"
          ? { status: 429, json: { error: "PUMP_COOLDOWN", waitMs: 30_000 } }
          : id === "esp32-02"
            ? { status: 200, json: [] }
            : "abort"
  );
  onDialogs(page, true);
  await open(page);

  await card(page, 1).getByRole("button", { name: WATER }).click();
  await expect(card(page, 1).getByRole("status")).toContainText("2분 넘게 측정값을 보내지 않아");
  await expect(card(page, 1).getByRole("button", { name: WATER })).toBeEnabled();
  // 서버가 PATCH 전 측정값 확인에 실패(CHECK_FAILED): 확실히 안 나갔으니 잠그지 않는다
  await card(page, 1).getByRole("button", { name: WATER }).click();
  await expect(card(page, 1).getByRole("status")).toContainText("보드 상태를 확인하지 못해 보내지 않았습니다.");
  await expect(card(page, 1).getByRole("button", { name: WATER })).toBeEnabled();

  await card(page, 5).getByRole("button", { name: WATER }).click();
  await expect(card(page, 5).getByRole("status")).toContainText("테스트 모드가 꺼져 있어 보내지 않았습니다.");
  await expect(card(page, 5).getByRole("link", { name: "테스트 모드 켜기" })).toHaveAttribute("href", "/teacher/test");

  await card(page, 7).getByRole("button", { name: WATER }).click();
  await expect(card(page, 7).getByRole("status")).toContainText("30초 뒤에 다시 눌러 주세요.");

  // 200 인데 바뀐 행이 없음(devices 에 그 보드가 없음): 성공으로 보지 않고 잠그지도 않는다
  await card(page, 2).getByRole("button", { name: WATER }).click();
  await expect(card(page, 2).getByRole("status")).toContainText("보드 정보를 찾지 못했습니다.");
  await expect(card(page, 2).getByRole("button", { name: WATER })).toBeEnabled();

  await card(page, 3).getByRole("button", { name: WATER }).click();
  await expect(card(page, 3).getByRole("status")).toContainText("명령이 전달됐는지 확인하지 못했습니다.");
  await expect(card(page, 3).getByRole("button", { name: WAITING })).toBeDisabled();
});

test("스마트팜 관리 물 주기: 확인창 직전에 그 방 값을 다시 읽어, 카드의 옛 값이 아니라 지금 값으로 묻는다", async ({ page }) => {
  await mockCare(page, { testOn: true });
  const sent = await mockDevice(page, () => ({ status: 200, json: [{ id: "esp32-01", pump_on: true }] }));
  const texts = onDialogs(page, false);
  await open(page);
  // 카드는 22%(물 필요)인데 그사이 손으로 물을 줘 지금은 70%. 나중에 건 경로가 먼저 받는다
  let now1: (() => unknown) | "abort" = () => [latestRow("esp32-01", { ...LATEST["esp32-01"], soil: 70 })];
  await page.route("**/rest/v1/sensor_readings**", (r) => {
    const url = decodeURIComponent(r.request().url());
    if (!url.includes("device_id=eq.esp32-01") || url.includes("or=(")) return r.fallback();
    return now1 === "abort" ? r.abort() : r.fulfill({ json: now1() });
  });

  await card(page, 1).getByRole("button", { name: WATER }).click();
  await expect.poll(() => texts.length).toBe(1);
  expect(texts[0]).toContain("지금 흙 수분 70%");
  expect(texts[0]).toContain("20%p 이상 높습니다");
  await expect(card(page, 1)).toContainText("괜찮음");

  // 다시 읽기에 실패하면 묻지도 보내지도 않는다
  now1 = "abort";
  await card(page, 1).getByRole("button", { name: WATER }).click();
  await expect(card(page, 1).getByRole("status")).toContainText("지금 값을 다시 읽지 못해 보내지 않았습니다.");

  // 그새 응답이 늦어졌으면(조용함) 묻지 않고 버튼을 감춘다
  now1 = () => [latestRow("esp32-01", { ...LATEST["esp32-01"], age: 90 })];
  await card(page, 1).getByRole("button", { name: WATER }).click();
  await expect(card(page, 1)).toContainText("조용함");
  await expect(card(page, 1).getByRole("button", { name: WATER })).toHaveCount(0);
  expect(texts).toHaveLength(1);
  expect(sent).toEqual([]);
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

for (const testOn of [false, true]) {
  test(`스마트팜 관리: 390px 에서 가로 넘침이 없고 1440px 에서 칸이 본문 폭을 채운다${testOn ? " (테스트 모드, 물 주기 버튼)" : ""}`, async ({ page }) => {
    await mockCare(page, { testOn });
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    if (testOn) await expect(page.getByRole("button", { name: WATER })).toHaveCount(5);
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
}

test("선생님 화면 보드 현황에서 스마트팜 관리로 간다", async ({ page }) => {
  await mockCare(page);
  await page.goto("/teacher");
  const care = page.getByRole("link", { name: /스마트팜 관리/ });
  const unconfigured = page.getByText("교육용 데이터베이스가 설정되지 않은", { exact: false });
  await expect(care.or(unconfigured).first()).toBeVisible();
  test.skip(await unconfigured.isVisible(), "교육용 Supabase 환경변수 미설정 빌드: 보드 현황 칸이 없다");
  await care.click();
  await expect(page).toHaveURL(/\/teacher\/care$/);
  await expect(page.getByRole("heading", { name: "스마트팜 관리" })).toBeVisible();
});
