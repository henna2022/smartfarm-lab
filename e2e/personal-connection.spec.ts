import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const deviceId = "348e09bd-528b-4651-895a-b78d4c008bb0";
const code = "AB2CDE34";
const forbidden = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("smartfarm_personal_v1", JSON.stringify({ plant: { cropId: "strawberry", stageId: "unknown" } }));
  });
  const requests: string[] = [];
  forbidden.set(page, requests);
  await page.route(/\/api\/(?:device|score|battle|reset|tune-limit|room-code|test-mode)(?:\?|$)|\/rest\/v1\//, async route => {
    requests.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    await route.abort();
  });
});
test.afterEach(async ({ page }) => {
  expect(forbidden.get(page), "개인 키트가 학교 API·DB를 호출하면 안 된다").toEqual([]);
});

test("개인 세션 API는 다른 출처와 잘못된 입력을 DB 호출 전에 거절한다", async ({ request, baseURL }) => {
  const headers = { origin: new URL(baseURL!).origin };
  for (const method of ["POST", "DELETE"]) {
    const response = await request.fetch("/api/personal/session", { method, headers: { origin: "https://other.example" }, data: { code } });
    expect(response.status()).toBe(403);
  }
  for (const bad of ["AB2C", "AB0CDE1O", `SF${"A".repeat(32)}`]) { // 짧음, 카드에 없는 글자, 옛 SF 형식
    const malformed = await request.post("/api/personal/session", { headers, data: { code: bad } });
    expect(malformed.status()).toBe(400);
  }
  const array = await request.post("/api/personal/session", { headers, data: [] });
  expect(array.status()).toBe(400);
  const invalidJSON = await request.post("/api/personal/session", { headers: { ...headers, "content-type": "application/json" }, data: "{" });
  expect(invalidJSON.status()).toBe(400);
  const oversized = await request.post("/api/personal/session", { headers, data: { code: "A".repeat(2100) } });
  expect(oversized.status()).toBe(413);
});

test("개인 기기 API는 인증과 센서 범위를 DB 호출 전에 확인한다", async ({ request }) => {
  const telemetry = { firmware: "personal-1", temperature: 24, humidity: 55, soil: 50, light: 70 };
  const missing = await request.post("/api/personal/device/heartbeat", { data: telemetry });
  expect(missing.status()).toBe(401);
  const headers = { authorization: `Bearer ${"a".repeat(64)}`, "x-device-id": deviceId };
  for (const bad of [{ firmware: "school-1" }, { temperature: 86 }, { humidity: -1 }, { soil: "50" }, { light: 101 }, { temperature: undefined }]) {
    const response = await request.post("/api/personal/device/heartbeat", { headers, data: { ...telemetry, ...bad } });
    expect(response.status()).toBe(400);
  }
});

test("개인 서비스 미설정은 연결 성공으로 표시되지 않는다", async ({ request, baseURL }) => {
  const session = await request.get("/api/personal/session");
  expect(session.status()).toBe(200);
  expect(session.headers()["cache-control"]).toContain("no-store");
  const body = await session.json();
  test.skip(body.configured, "개인 DB가 설정된 환경에서 유효 코드 로그인 시도는 하지 않는다");
  expect(body).toEqual({ configured: false, device: null });
  const response = await request.post("/api/personal/session", { headers: { origin: new URL(baseURL!).origin }, data: { code } });
  expect(response.status()).toBe(503);
  expect(response.headers()["set-cookie"]).toBeUndefined();
});

async function mockSession(page: Page, state: { configured: boolean; device: null | { id: string; name: string; lastSeen: string | null; telemetry: Record<string, unknown> | null } }) {
  const writes: string[] = [];
  await page.route("**/api/personal/session", async route => {
    const method = route.request().method();
    if (method !== "GET") writes.push(route.request().postData() || method);
    if (method === "DELETE") state.device = null;
    await route.fulfill({ json: method === "GET" ? state : { ok: true } });
  });
  return writes;
}

async function mockSerial(page: Page, firmware = "personal-1", boardId = deviceId, wifi = "connected") {
  await page.addInitScript(({ deviceId, firmware, wifi }) => {
    const requests: Record<string, unknown>[] = [];
    const signals: Record<string, boolean>[] = [];
    Object.assign(window, { __serialRequests: requests, __serialSignals: signals });
    let controller: ReadableStreamDefaultController<Uint8Array>;
    let buffer = "";
    const port = {
      readable: new ReadableStream<Uint8Array>({ start(value) { controller = value; } }),
      writable: new WritableStream<Uint8Array>({ write(chunk) {
        buffer += new TextDecoder().decode(chunk);
        const lines = buffer.split("\n"); buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const req = JSON.parse(line); requests.push(req);
          const payload = req.op === "hello" ? { deviceId, firmware, wifi: "disconnected", provisioned: true }
            : req.op === "wifi.set" ? { accepted: true } : { wifi, cloud: wifi === "connected" ? "online" : "offline" };
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ v: 1, id: req.id, ok: true, ...payload })}\n`));
        }
      } }),
      async open() {}, async close() {},
      async setSignals(value: Record<string, boolean>) { signals.push(value); },
      getInfo() { return { usbVendorId: 0x303a, usbProductId: 0x1001 }; },
    };
    Object.defineProperty(navigator, "serial", { configurable: true, value: {
      async requestPort() { return port; }, async getPorts() { return []; }, addEventListener() {}, removeEventListener() {},
    } });
  }, { deviceId: boardId, firmware, wifi });
}

const kit = (lastSeen: string | null = null) => ({ id: deviceId, name: "창가 실험 키트", lastSeen, telemetry: { firmware: "personal-1", temperature: 24.5, humidity: 55, soil: 50, light: 70 } });

test("코드만 입력해 개인 키트를 확인하고 브라우저 연결을 해제한다", async ({ page }) => {
  const state = { configured: true, device: null as ReturnType<typeof kit> | null };
  const writes: string[] = [];
  await page.route("**/api/personal/session", async route => {
    if (route.request().method() === "POST") { writes.push(route.request().postData()!); state.device = kit(); }
    if (route.request().method() === "DELETE") state.device = null;
    await route.fulfill({ json: route.request().method() === "GET" ? state : { ok: true } });
  });
  await page.goto("/learn/kit");
  await page.getByLabel("키트 연결코드", { exact: true }).fill("잘못된 코드");
  await page.getByRole("button", { name: "내 키트 확인" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("전체를 입력");
  expect(writes).toEqual([]);
  await page.getByLabel("키트 연결코드", { exact: true }).fill(code);
  await page.getByRole("button", { name: "내 키트 확인" }).click();
  await expect(page.getByRole("heading", { name: "창가 실험 키트" })).toBeVisible();
  expect(JSON.parse(writes[0])).toEqual({ code });
  await expect(page.getByText("키트 신호를 기다리고 있어요", { exact: true })).toBeVisible();
  await expect(page.locator('input[type="email"]')).toHaveCount(0);
  await page.getByRole("button", { name: "이 브라우저에서 연결 해제" }).click();
  await expect(page.getByLabel("키트 연결코드", { exact: true })).toBeVisible();
});

test("시험용 키트 코드(PERSONAL_TEST_KIT_CODE)는 개인 DB 없이 개인 화면을 열고 해제한다", async ({ page }) => {
  const kitCode = process.env.PERSONAL_TEST_KIT_CODE;
  test.skip(!kitCode, "dev 서버에 PERSONAL_TEST_KIT_CODE 가 있어야 한다");
  await page.goto("/");
  await page.getByLabel("키트 연결코드", { exact: true }).fill(kitCode!.toLowerCase().replace("-", ""));
  await page.getByRole("button", { name: "내 키트 확인" }).click();
  await expect(page.getByRole("heading", { name: "오늘은 어떤 발견을 해볼까요?" })).toBeVisible();
  await page.goto("/learn/kit");
  await expect(page.getByRole("heading", { name: "시험용 키트" })).toBeVisible();
  await page.getByRole("button", { name: "이 브라우저에서 연결 해제" }).click();
  await expect(page.getByLabel("키트 연결코드", { exact: true })).toBeVisible();
});

test("학교용 펌웨어 보드에는 Wi-Fi 비밀번호 입력을 열지 않는다", async ({ page }) => {
  await mockSession(page, { configured: true, device: kit() });
  await mockSerial(page, "school-1");
  await page.goto("/learn/kit");
  await page.getByRole("button", { name: "USB로 Wi-Fi 설정" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("개인용 펌웨어");
  await expect(page.getByLabel("Wi-Fi 비밀번호", { exact: true })).toHaveCount(0);
});

test("USB Wi-Fi 설정은 비밀번호를 보드에만 보내고 새 심박 뒤에 연결을 완료한다", async ({ page }) => {
  const state = { configured: true, device: kit() };
  await mockSession(page, state);
  await mockSerial(page);
  const networkPayloads: string[] = [];
  page.on("request", request => networkPayloads.push(`${request.url()} ${request.postData() || ""}`));
  await page.goto("/learn/kit");
  await page.getByRole("button", { name: "USB로 Wi-Fi 설정" }).click();
  const password = page.getByLabel("Wi-Fi 비밀번호", { exact: true });
  await expect(password).toBeVisible();
  await page.getByLabel("Wi-Fi 이름", { exact: true }).fill("My 2.4GHz Farm");
  await password.fill("farm-secret-unique-123");
  await page.getByRole("button", { name: "Wi-Fi 저장하고 연결" }).click();
  await expect(password).toHaveValue("");
  state.device = kit(new Date(Date.now() + 1000).toISOString());
  await expect(page.getByText("실제 키트 연결됨", { exact: true })).toBeVisible();
  await expect(page.getByText("연결을 마쳤어요!", { exact: false })).toBeVisible();
  const serialRequests = await page.evaluate(() => (window as unknown as { __serialRequests: Record<string, unknown>[] }).__serialRequests);
  expect(serialRequests.find(request => request.op === "wifi.set")).toMatchObject({ v: 1, ssid: "My 2.4GHz Farm", password: "farm-secret-unique-123" });
  // 포트를 연 뒤 DTR → RTS 순서로 내려 보드를 리셋에서 풀어 준다(순서가 바뀌면 다운로드 모드로 뜰 수 있다)
  expect(await page.evaluate(() => (window as unknown as { __serialSignals: unknown[] }).__serialSignals)).toEqual([{ dataTerminalReady: false }, { requestToSend: false }]);
  expect(networkPayloads.join("\n")).not.toContain("farm-secret-unique-123");
  const stored = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
  expect(stored).not.toContain("farm-secret-unique-123");
});

test("USB 미지원 브라우저에서도 이미 연결된 키트를 확인한다", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "serial", { configurable: true, value: undefined }));
  await mockSession(page, { configured: true, device: kit(new Date().toISOString()) });
  await page.goto("/learn/kit");
  await expect(page.getByText("실제 키트 연결됨", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "USB로 Wi-Fi 설정" })).toBeDisabled();
  await expect(page.getByText("USB 설정은 PC의 Chrome 또는 Edge", { exact: false })).toBeVisible();
});

test("오래된 심박의 센서값은 실제 연결값으로 표시하지 않는다", async ({ page }) => {
  await mockSession(page, { configured: true, device: kit(new Date(Date.now() - 60000).toISOString()) });
  await page.goto("/learn/kit");
  await expect(page.getByText("키트 신호를 기다리고 있어요", { exact: true })).toBeVisible();
  await expect(page.getByText("실제 키트 연결됨", { exact: true })).toHaveCount(0);
  await expect(page.getByText("24.5°C", { exact: true })).toHaveCount(0);
});

for (const width of [375, 1440]) {
  test(`개인 키트 연결 ${width}px에서 가로 넘침과 심각한 접근성 위반이 없다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    // 키트 세션이 없으면 입장 화면이 먼저 뜬다(입장 화면은 first-page-class-code.spec.ts 가 본다)
    await mockSession(page, { configured: true, device: kit() });
    await page.goto("/learn/kit");
    await expect(page.getByRole("heading", { name: "내 키트 연결하기" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter(v => v.impact === "critical" || v.impact === "serious")).toEqual([]);
  });
}


test("코드와 다른 개인 보드에는 Wi-Fi 설정을 보내지 않는다", async ({ page }) => {
  await mockSession(page, { configured: true, device: kit() });
  await mockSerial(page, "personal-1", "448e09bd-528b-4651-895a-b78d4c008bb0");
  await page.goto("/learn/kit");
  await page.getByRole("button", { name: "USB로 Wi-Fi 설정" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("다른 보드");
  await expect(page.getByLabel("Wi-Fi 비밀번호", { exact: true })).toHaveCount(0);
});


test("Wi-Fi 실패는 실제 연결로 표시되지 않고 다시 입력할 수 있다", async ({ page }) => {
  await mockSession(page, { configured: true, device: kit() });
  await mockSerial(page, "personal-1", deviceId, "failed");
  await page.goto("/learn/kit");
  await page.getByRole("button", { name: "USB로 Wi-Fi 설정" }).click();
  await page.getByLabel("Wi-Fi 이름", { exact: true }).fill("Farm WiFi");
  const password = page.getByLabel("Wi-Fi 비밀번호", { exact: true });
  await password.fill("incorrect-password");
  await page.getByRole("button", { name: "Wi-Fi 저장하고 연결" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Wi-Fi에 연결하지 못했어요");
  await expect(page.getByText("실제 키트 연결됨", { exact: true })).toHaveCount(0);
  await expect(password).toBeEnabled();
  await expect(password).toHaveValue("");
  await password.fill("retry-password-123");
  await expect(page.getByRole("button", { name: "Wi-Fi 저장하고 연결" })).toBeEnabled();
});
