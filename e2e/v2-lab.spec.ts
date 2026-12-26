import { test, expect, type Page } from "@playwright/test";

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const tokenFor = (room: number) => `v2.hana.${room}.${today()}.sig`;
type Call = { path: string; method: string; token?: string; body: unknown };
type Progress = { steps: { weather: boolean; ai: boolean; sensor: boolean; auto: boolean }; at: string; trial: string | null };
type Fake = {
  calls: Call[]; blocked: string[]; kit: boolean; offline: boolean; progressStatus: number; device: Record<string, unknown>;
  assess: { pre: boolean; post: boolean }; assessOffline: boolean; // R4: 이번 회차에 냈는지, 제출이 끊기는지
  hours: number; testMode: boolean; // 수업 판(institutions.class_hours), 이 PC 테스트 모드
};
const fixtures = new WeakMap<Page, Fake>();

async function fakeApi(page: Page): Promise<Fake> {
  const fake: Fake = {
    calls: [], blocked: [], kit: true, offline: false, progressStatus: 200, assess: { pre: true, post: true }, assessOffline: false, hours: 3, testMode: false,
    device: { id: "hana-27", led_on: false, fan_on: false, pump_on: false, window_open: false, lcd_name: null, probe_pin: null,
      auto_on: false, light_th: 40, hum_th: 70, soil_th: 40, updated_at: new Date().toISOString() },
  };
  // 로컬 페이지·정적 자산 외에는 허용하지 않는다. 운영 주소, 직접 DB, 구버전 API는 모두 실패.
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname.startsWith("/api/") || url.pathname.startsWith("/rest/")) {
      fake.blocked.push(url.origin + url.pathname);
      return route.abort("blockedbyclient");
    }
    return route.continue();
  });
  await page.route("**/api/v2/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      fake.blocked.push(url.origin + url.pathname);
      return route.abort("blockedbyclient");
    }
    const path = url.pathname;
    const call = { path, method: req.method(), token: req.headers()["x-room-token"], body: req.postDataJSON() };
    fake.calls.push(call);
    let status = 200;
    let body: unknown;
    switch (path) {
      case "/api/v2/institution": body = { code: "hana", name: "하나중학교", roomCount: 40 }; break;
      case "/api/v2/enter": body = { token: tokenFor((call.body as { room: number }).room) }; break;
      case "/api/v2/teacher/test-mode": body = { on: fake.testMode }; break;
      case "/api/v2/class-hours": body = { hours: fake.hours }; break;
      case "/api/v2/progress": status = fake.progressStatus; body = status === 200 ? { ok: true } : { error: "UPSTREAM_ERROR" }; break;
      case "/api/v2/readings": {
        if (fake.offline) return route.abort("internetdisconnected");
        body = fake.kit ? {
          device: fake.device,
          readings: Array.from({ length: 60 }, (_, i) => ({ id: 100 - i, temp: 24, hum: 60, soil: 55, light: 40, created_at: new Date(Date.now() - i * 2000).toISOString() })),
          live: true,
        } : { device: null, readings: [], live: false };
        break;
      }
      case "/api/v2/device": Object.assign(fake.device, (call.body as { patch: object }).patch); body = [fake.device]; break;
      case "/api/v2/assessment": {
        if (call.method === "GET") { body = { set: "r4-v1", ...fake.assess }; break; }
        if (fake.assessOffline) return route.abort("internetdisconnected");
        fake.assess[(call.body as { phase: "pre" | "post" }).phase] = true;
        status = 201; body = { saved: true };
        break;
      }
      case "/api/v2/report": body = { pre: null, post: null, reviews: [] }; break; // 기록 없음이면 리포트 없이 골든벨
      default: fake.blocked.push(`UNMOCKED ${path}`); status = 404; body = { error: "NOT_FAKED" };
    }
    await route.fulfill({ status, json: body });
  });
  return fake;
}

async function seed(page: Page, room = 27, token: string | null = tokenFor(room), done = true) {
  await page.addInitScript(({ room, token, done }) => {
    localStorage.setItem("sfl:lab:code", "hana");
    if (token) localStorage.setItem("sfl:hana:room", JSON.stringify({ room, token }));
    localStorage.setItem("dg_sim_room", "2"); // 구버전 잠금·URL보다 방 토큰이 우선한다.
    localStorage.setItem(`dg_sim_state:${room}`, JSON.stringify({ stations: {
      weather: { active: done, payload: {} }, transfer: { active: done, payload: {} },
      sensor: { active: false, payload: {} }, auto: { active: false, payload: {} },
    } }));
  }, { room, token, done });
}

const reports = (fake: Fake) => fake.calls.filter((call) => call.path === "/api/v2/progress");

test.beforeEach(async ({ page }) => { fixtures.set(page, await fakeApi(page)); });
test.afterEach(async ({ page }) => { expect(fixtures.get(page)!.blocked, "구버전 DB·API·운영 주소 요청").toEqual([]); });

// 수업 판: 2시간판은 잎 모드 06~09 를 빼고, 4시간판은 09 뒤에 파이썬 단계를 더한다(lib/v2/classHours)
for (const [hours, chips] of [[2, 6], [3, 10], [4, 11]] as const) {
  test(`수업 판 ${hours}시간: STEP 2 잎 모드 단계 ${chips}개`, async ({ page }) => {
    fixtures.get(page)!.hours = hours;
    await seed(page);
    await page.goto("/control/transfer");
    await expect(page.locator("nav.lab-wizard-nav li")).toHaveCount(chips);
  });
}

test("수업 판 2시간: 테스트 모드 PC도 판을 따르고, 띠 「빠진 단계 보기」를 누른 PC만 06~09 가 다시 보인다", async ({ page }) => {
  Object.assign(fixtures.get(page)!, { hours: 2, testMode: true });
  await seed(page);
  await page.goto("/control/transfer");
  const chips = page.locator("nav.lab-wizard-nav li");
  await expect(chips).toHaveCount(6);
  await page.getByRole("button", { name: "빠진 단계 보기" }).click();
  await expect(chips).toHaveCount(10);
  await page.getByRole("button", { name: "학생 화면처럼 보기" }).click();
  await expect(chips).toHaveCount(6);
});

for (const room of [7, 40]) {
  test(`/k 입장 → 실습 시작 → ${room}번 방 허브`, async ({ page }) => {
    await page.goto("/k/hana");
    await page.getByRole("link", { name: "시작", exact: true }).click();
    await page.getByRole("button", { name: String(room), exact: true }).click();
    await page.getByRole("textbox", { name: "자리 코드" }).fill("1234");
    await page.getByRole("button", { name: "들어가기", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: `${room}번 방` })).toBeVisible();
    await page.getByRole("link", { name: "실습 시작", exact: true }).click();
    await expect(page).toHaveURL(/\/control$/);
    await expect(page.getByText(`${room}번방 • 보드 ESP32-${String(room).padStart(2, "0")}`).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "1번 방", exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => [localStorage.getItem("sfl:lab:code"), localStorage.getItem("dg_sim_room")])).toEqual(["hana", String(room)]);
    await page.goto("/control?room=1");
    await expect(page.getByText(`${room}번방 • 보드 ESP32-${String(room).padStart(2, "0")}`).first()).toBeVisible();
  });
}

test("STEP 3는 방 토큰으로 readings를 읽고 완료 변경을 보고한다", async ({ page }) => {
  const fake = fixtures.get(page)!;
  await seed(page);
  await page.goto("/control/sensor");
  await expect.poll(() => fake.calls.filter((call) => call.path === "/api/v2/readings").length).toBeGreaterThan(0);
  await expect.poll(() => reports(fake).some((call) => (call.body as Progress).steps.sensor)).toBe(true);
  for (const call of fake.calls.filter((c) => ["/api/v2/readings", "/api/v2/progress"].includes(c.path))) expect(call.token).toBe(tokenFor(27));
  expect(reports(fake).at(-1)?.body).toEqual({ steps: { weather: true, ai: true, sensor: true, auto: false }, at: "sensor", trial: null, help: null });
  // 진입 프로브 뒤 병렬 측정값·키트 읽기도 첫 응답을 공유한다.
  expect(fake.calls.filter((call) => call.path === "/api/v2/readings").length).toBe(1);
});

test("키트 없음 → 체험 사유 보고, 60초 반복, 주소 변경, 보고 실패 무시", async ({ page }) => {
  const fake = fixtures.get(page)!;
  fake.kit = false;
  fake.progressStatus = 503;
  await seed(page);
  await page.clock.install();
  await page.goto("/control/sensor");
  await expect.poll(() => reports(fake).some((call) => (call.body as Progress).trial === "kit")).toBe(true);
  const before = reports(fake).length;
  await page.clock.fastForward(60_001);
  await expect.poll(() => reports(fake).length).toBeGreaterThan(before);
  const { proc, ...rest } = reports(fake).at(-1)?.body as Progress & { proc?: { batch: string; run: null; steps: unknown } };
  expect(rest).toEqual({ steps: { weather: true, ai: true, sensor: false, auto: false }, at: "sensor", trial: "kit", help: null });
  // 화면이 보이던 60초가 과정 묶음으로 실림. 보고가 실패(503)했으니 다음 보고도 같은 묶음 번호로 다시 보낸다
  expect(proc).toMatchObject({ run: null, steps: { sensor: { sec: 60 } } });
  await page.clock.fastForward(60_001);
  await expect.poll(() => (reports(fake).at(-1)?.body as { proc?: { batch: string } }).proc?.batch === proc!.batch && reports(fake).length > before + 1).toBe(true);
  await page.goto("/control");
  await expect.poll(() => (reports(fake).at(-1)?.body as Progress)?.at).toBe("hub");
  expect((reports(fake).at(-1)?.body as Progress).trial).toBeNull();
});

test("STEP 3 인터넷 실패·직접 선택은 현재 체험 사유로 보고한다", async ({ page }) => {
  const fake = fixtures.get(page)!;
  fake.offline = true;
  await seed(page);
  await page.goto("/control/sensor");
  await expect.poll(() => (reports(fake).at(-1)?.body as Progress)?.trial).toBe("internet");
  await page.evaluate(() => localStorage.setItem("dg_sensormode:27", "virtual"));
  await page.reload();
  await expect.poll(() => (reports(fake).at(-1)?.body as Progress)?.trial).toBe("choice");
});

for (const stale of [false, true]) {
  test(`신버전 토큰 ${stale ? "날짜 만료" : "없음"} → 기관 입장, 방 잠금 해제`, async ({ page }) => {
    await seed(page, 27, stale ? "v2.hana.27.2000-01-01.sig" : null);
    await page.goto("/control/sensor");
    await expect(page).toHaveURL(/\/k\/hana$/);
    await expect(page.getByRole("link", { name: "시작", exact: true })).toBeVisible();
    expect(await page.evaluate(() => [localStorage.getItem("sfl:lab:code"), localStorage.getItem("dg_sim_room")])).toEqual([null, null]);
    expect(fixtures.get(page)!.calls.some((c) => c.path === "/api/v2/readings" || c.path === "/api/v2/progress")).toBe(false);
  });
}

test("다른 방 고르기는 실습 기관 표시와 방 잠금을 모두 해제한다", async ({ page }) => {
  await seed(page, 7);
  await page.goto("/k/hana");
  await page.getByRole("button", { name: "다른 방 고르기" }).click();
  await expect(page).toHaveURL(/\/k\/hana\/room$/);
  expect(await page.evaluate(() => [localStorage.getItem("sfl:lab:code"), localStorage.getItem("dg_sim_room"), localStorage.getItem("sfl:hana:room")])).toEqual([null, null, "null"]);
});

// ━━━ R4 사전·사후 문항 ━━━
const assessPosts = (fake: Fake) => fake.calls.filter((c) => c.path === "/api/v2/assessment" && c.method === "POST");
/** 보기를 마우스로 골라 8문항을 끝까지(마지막은 제출) */
async function answerAll(page: Page, pick = 0) {
  for (let i = 1; i <= 8; i++) {
    await expect(page.getByText(`${i} / 8`)).toBeVisible();
    await page.getByRole("radio").nth(pick).click();
  }
  await page.getByRole("button", { name: "제출", exact: true }).click();
}

test("사전 문항: 처음 들어오면 허브 대신 사전, 제출하면 허브, 다시 들어와도 안 뜸", async ({ page }) => {
  const fake = fixtures.get(page)!;
  fake.assess = { pre: false, post: false };
  await seed(page, 27, tokenFor(27), false);
  await page.goto("/control");
  await expect(page).toHaveURL(/\/control\/pre$/);
  await expect(page.getByRole("heading", { name: "사전 문항" })).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(5); // 4지선다 + 모르겠어요
  await expect(page.getByText("모르겠어요")).toBeVisible();
  await page.getByRole("radio").nth(1).click();
  await page.reload(); // 고른 답은 이 PC 에 남아 다음 문항부터
  await expect(page.getByText("2 / 8")).toBeVisible();
  for (let i = 2; i <= 8; i++) {
    await expect(page.getByText(`${i} / 8`)).toBeVisible();
    await page.getByRole("radio").nth(4).click();
  }
  await page.getByRole("button", { name: "제출", exact: true }).click();
  await expect(page).toHaveURL(/\/control$/);
  expect(assessPosts(fake).map((c) => [c.token, c.body])).toEqual([[tokenFor(27), { phase: "pre", set: "r4-v1", answers: [1, 4, 4, 4, 4, 4, 4, 4] }]]);
  await page.goto("/control");
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/control$/);
});

test("사전 문항: 이 PC 에서 STEP 을 마쳤으면 서버가 안 냈다고 해도 묻지 않음", async ({ page }) => {
  const fake = fixtures.get(page)!;
  fake.assess = { pre: false, post: false };
  await seed(page);
  await page.goto("/control");
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/control$/);
});

test("사전 문항: 앞 반이 쓴 PC 에서 「데이터 초기화」를 누르면 다음 반 학생에게 다시 묻고, 이미 낸 반이면 묻지 않음", async ({ page }) => {
  const fake = fixtures.get(page)!;
  page.on("dialog", (d) => void d.accept());
  fake.assess = { pre: false, post: false }; // 선생님 초기화로 회차가 넘어가 이 방은 아직 안 냈다
  await seed(page); // 앞 반이 STEP 1·2 를 마친 PC
  await page.goto("/control");
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/control$/);
  await page.getByRole("button", { name: "데이터 초기화" }).click();
  await expect(page).toHaveURL(/\/control\/pre$/);
  await answerAll(page);
  await expect(page).toHaveURL(/\/control$/);
  // 같은 반 학생이 수업 중에 다시 초기화해도(이미 냄) 사전 문항은 뜨지 않는다
  await page.reload(); // seed 가 마친 STEP 을 다시 넣는다
  await page.getByRole("button", { name: "데이터 초기화" }).click();
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/control$/);
  expect(assessPosts(fake).length).toBe(1);
  // 앞 반이 골든벨 화면을 띄워 둔 채 간 PC: 거기서 초기화해도 허브로 나오면 묻는다
  fake.assess = { pre: false, post: true };
  await page.goto("/control/quiz");
  await page.getByRole("button", { name: "데이터 초기화" }).click();
  await expect(page).toHaveURL(/\/control\/pre$/);
});

test("사후 문항: 마무리 퀴즈 앞에 먼저, 네 STEP 전이면 확인창, 제출하면 골든벨", async ({ page }) => {
  const fake = fixtures.get(page)!;
  fake.assess = { pre: true, post: false };
  await seed(page);
  const dialogs: string[] = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.accept(); });
  await page.goto("/control/quiz");
  await expect(page.getByRole("heading", { name: "사후 문항" })).toBeVisible();
  expect(dialogs).toEqual(["아직 끝나지 않은 STEP이 있어요. 마무리할까요?"]);
  await answerAll(page);
  await expect(page.getByRole("heading", { name: "마무리 골든벨" })).toBeVisible();
  expect(assessPosts(fake).map((c) => (c.body as { phase: string }).phase)).toEqual(["post"]);
});

test("사후 문항: 이미 냈으면 바로 골든벨, 확인창도 없음", async ({ page }) => {
  await seed(page);
  const dialogs: string[] = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await page.goto("/control/quiz");
  await expect(page.getByRole("heading", { name: "마무리 골든벨" })).toBeVisible();
  expect(dialogs).toEqual([]);
});

test("문항 제출이 끊기면 수업은 이어지고, 다음에 화면을 열 때 다시 보냄", async ({ page }) => {
  const fake = fixtures.get(page)!;
  fake.assess = { pre: false, post: false };
  fake.assessOffline = true;
  await seed(page, 27, tokenFor(27), false);
  await page.goto("/control/pre");
  await answerAll(page, 2);
  await expect(page).toHaveURL(/\/control$/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(":pre:pending")).length)).toBe(1);
  fake.assessOffline = false;
  await page.reload();
  await expect.poll(() => fake.assess.pre).toBe(true);
  await expect(page).toHaveURL(/\/control$/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(":pre:pending")).length)).toBe(0);
});

// ━━━ 모의 운영(2026-12-24)에서 나온 것: 모두가 같은 때 눌러 응답이 늦을 때 ━━━
for (const [path, name] of [["/control/sensor", "STEP 3"], ["/control/auto", "STEP 4"]] as const) {
  test(`${name}: 첫 확인이 끊겨도 다시 물어, 켜진 키트가 있는 자리는 체험 모드로 보내지 않는다`, async ({ page }) => {
    let n = 0;
    await seed(page);
    await page.route("**/api/v2/readings", (route) => (++n <= 2 ? route.abort("timedout") : route.fallback()));
    await page.goto(path);
    await expect.poll(() => n, { timeout: 30_000 }).toBeGreaterThan(2);
    await expect(page.getByText(path.endsWith("sensor") ? "실물 모드" : "보드: 자동화 꺼짐").first()).toBeVisible();
    await expect(page.getByText(/^체험 모드(로 진행 중)?$/)).toHaveCount(0);
  });
}

test("STEP 4: 저장 응답을 못 받았어도 보드에 저장됐으면 완료로 친다", async ({ page }) => {
  const fake = fixtures.get(page)!;
  await seed(page);
  await page.route("**/api/v2/device", (route) => {
    Object.assign(fake.device, (route.request().postDataJSON() as { patch: object }).patch);
    return route.abort("timedout");
  });
  await page.goto("/control/auto");
  await page.getByRole("switch", { name: "자동화" }).click();
  await page.getByLabel("흙 수분 기준값").fill("52");
  await page.getByRole("button", { name: "보드에 저장", exact: true }).click();
  await expect(page.getByText("자동화를 켜고 기준값을 바꿔 저장했어요.").first()).toBeVisible();
  await expect(page.getByText("저장하지 못했어요.", { exact: false })).toHaveCount(0);
});

test("STEP 4: 서버가 거절한 저장은 보드 값이 같아져도 완료로 치지 않는다", async ({ page }) => {
  const fake = fixtures.get(page)!;
  await seed(page);
  await page.route("**/api/v2/device", (route) => {
    Object.assign(fake.device, (route.request().postDataJSON() as { patch: object }).patch); // 다른 화면이 같은 값을 저장했다
    return route.fulfill({ status: 429, json: { error: "RATE_LIMITED" } });
  });
  await page.goto("/control/auto");
  await page.getByRole("switch", { name: "자동화" }).click();
  await page.getByLabel("흙 수분 기준값").fill("52");
  await page.getByRole("button", { name: "보드에 저장", exact: true }).click();
  await expect(page.getByText("잠시 뒤 다시 저장해 주세요.")).toBeVisible();
  await page.waitForTimeout(4500); // 2초 조회가 두 번 지나도
  await expect(page.getByText("자동화를 켜고 기준값을 바꿔 저장했어요.")).toHaveCount(0);
});

test("사후 문항: 제출이 끊기면 화면을 새로 열지 않아도 다시 보낸다", async ({ page }) => {
  const fake = fixtures.get(page)!;
  fake.assess = { pre: true, post: false };
  fake.assessOffline = true;
  await seed(page);
  page.on("dialog", (d) => d.accept());
  await page.goto("/control/quiz");
  await answerAll(page, 2);
  await expect(page.getByRole("heading", { name: "마무리 골든벨" })).toBeVisible();
  fake.assessOffline = false;
  await expect.poll(() => fake.assess.post, { timeout: 12_000 }).toBe(true);
});
