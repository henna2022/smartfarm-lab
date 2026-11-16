import { test as base, expect, type Page } from "@playwright/test";

// Route modules capture environment values on import. Use a dedicated worker pool
// so earlier spec files cannot supply cached credentials or mocked API clients.
const test = base.extend<object, { routeModuleScope: string }>({
  routeModuleScope: ["automation", { scope: "worker", option: true }],
});
import Module from "node:module";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { eduBuildConfigured, lockRoom } from "./helpers";
import type { AutoActuators } from "../lib/automation";

// ━━━ STEP 4 미니 캡스톤 자동화 (/control/auto · /api/device 자동화 칸 · lib/automation decide) 2026-10-21 ━━━
//   ▸ 실제 보드·운영 DB 에 닿지 않는다.
//     · 서버 판정은 pump-lock.spec 처럼 라우트 함수를 Node 에서 직접 부르고 상류 fetch 는 가짜 주소(https://stub.invalid)만 받는 목.
//     · 브라우저 흐름은 GET·HEAD 가 아닌 요청을 모두 끊고, Supabase REST 읽기와 /api/device 는 page.route 목으로 받는다.
//   ▸ decide() 는 펌웨어 autoStep(firmware/src/main.cpp)과 같은 규칙이다. 한쪽을 바꾸면 이 시험이 다른 쪽도 고치라고 알려 준다.

type ResolveFilename = (this: unknown, request: string, ...rest: unknown[]) => string;
const moduleWithResolve = Module as unknown as { _resolveFilename: ResolveFilename };
const resolveFilename = moduleWithResolve._resolveFilename;
moduleWithResolve._resolveFilename = function (request, ...rest) {
  const mapped = request.startsWith("@/") ? join(process.cwd(), request.slice(2)) : request;
  return resolveFilename.call(this, mapped, ...rest);
};

// ━━━ 1) 서버: /api/device 자동화 칸 ━━━
test.describe("서버 /api/device 자동화 칸", () => {
  test.describe.configure({ mode: "serial" });
  const STUB = "https://stub.invalid";
  const ENV: Record<string, string | undefined> = {
    NEXT_PUBLIC_EDU_SUPABASE_URL: STUB,
    NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY: "stub",
    EDU_SUPABASE_SERVICE_KEY: "stub",
    EDU_TEST_SECRET: "e2e-pump-lock-secret-0123456789abcdef",
    EDU_PUMP_LOCK: undefined,
  };
  const saved: Record<string, string | undefined> = {};
  const realFetch = globalThis.fetch;
  type Call = { method: string; url: string; body?: string };
  let calls: Call[] = [];
  let readingAgeMs: number | null = 10_000;
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
  let device: typeof import("../app/api/device/route");

  test.beforeAll(async () => {
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith(`${STUB}/`)) throw new Error(`목 밖 주소로 나가려 함: ${url}`);
      calls.push({ method: init?.method ?? "GET", url, body: typeof init?.body === "string" ? init.body : undefined });
      if (url.includes("/rest/v1/sensor_readings"))
        return json(readingAgeMs == null ? [] : [{ created_at: new Date(Date.now() - readingAgeMs).toISOString() }]);
      return json([{ id: "esp32-xx", auto_on: true }]);
    }) as typeof fetch;
    device = await import("../app/api/device/route");
  });

  test.afterAll(() => {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  // 라우트의 메모리 요청 제한이 사례 사이에 남으므로 사례마다 다른 IP 를 쓴다
  let ipN = 0;
  async function send(deviceId: string, patch: unknown) {
    calls = [];
    const headers = { origin: "http://localhost", "content-type": "application/json", "x-real-ip": `10.9.0.${++ipN}` };
    const res = await device.POST(new NextRequest("http://localhost/api/device", { method: "POST", headers, body: JSON.stringify({ deviceId, patch }) }));
    const body = (await res.json()) as { error?: string };
    return { status: res.status, error: body.error, methods: calls.map((c) => c.method), patchBody: calls.find((c) => c.method === "PATCH")?.body };
  }

  test("기준값은 0~100 정수만, auto_on 은 true/false 만 받는다", async () => {
    for (const patch of [{ soil_th: 101 }, { light_th: -1 }, { hum_th: 50.5 }, { soil_th: "40" }, { light_th: null }, { auto_on: 1 }, { auto_on: "true" }]) {
      const r = await send("esp32-03", patch);
      expect([patch, r.status, r.error, r.methods]).toEqual([patch, 400, "BAD_PATCH", []]);
    }
    const ok = await send("esp32-03", { light_th: 0, hum_th: 100, soil_th: 55 });
    expect([ok.status, ok.methods]).toEqual([200, ["PATCH"]]); // 기준값만 바꾸면 보드 확인 없이 바로
    expect(JSON.parse(ok.patchBody!)).toEqual({ light_th: 0, hum_th: 100, soil_th: 55 });
  });

  test("자동화 켜기는 펌프 명령처럼 꺼진 보드를 거르고, 쿨다운은 보지 않는다", async () => {
    readingAgeMs = 10_000;
    const on1 = await send("esp32-04", { auto_on: true, soil_th: 50 });
    expect([on1.status, on1.methods]).toEqual([200, ["GET", "PATCH"]]);
    const on2 = await send("esp32-04", { auto_on: true, soil_th: 60 }); // 바로 다시 저장해도 55초 쿨다운에 안 걸린다
    expect([on2.status, on2.methods]).toEqual([200, ["GET", "PATCH"]]);

    readingAgeMs = 300_000;
    const stale = await send("esp32-05", { auto_on: true });
    expect([stale.status, stale.error, stale.methods]).toEqual([409, "BOARD_OFF", ["GET"]]);
    readingAgeMs = null;
    const never = await send("esp32-05", { auto_on: true });
    expect([never.status, never.error]).toEqual([409, "BOARD_OFF"]);
    // 끄기는 보드가 꺼져 있어도 보낸다
    const off = await send("esp32-05", { auto_on: false });
    expect([off.status, off.methods]).toEqual([200, ["PATCH"]]);
    readingAgeMs = 10_000;
  });

  test("수업 밖 잠금(EDU_PUMP_LOCK)은 자동화 켜기·기준값을 막고 끄기만 연다", async () => {
    process.env.EDU_PUMP_LOCK = "1";
    try {
      for (const patch of [{ auto_on: true }, { soil_th: 90 }, { auto_on: false, hum_th: 10 }]) {
        const r = await send("esp32-06", patch);
        expect([patch, r.status, r.error, r.methods]).toEqual([patch, 403, "PUMP_LOCKED", []]);
      }
      const off = await send("esp32-06", { auto_on: false });
      expect([off.status, off.methods]).toEqual([200, ["PATCH"]]);
    } finally {
      delete process.env.EDU_PUMP_LOCK;
    }
  });

  test("esp32-00 은 테스트 모드 PC 가 아니면 자동화 칸도 거절한다", async () => {
    const r = await send("esp32-00", { auto_on: false });
    expect([r.status, r.error, r.methods]).toEqual([403, "TEACHER_ONLY", []]);
  });
});

// 펌프 시간은 방(보드)마다 다르다. firmware/include/config_edu.h PUMP_RUN_MS 와 같은 목록
test("pumpRunMs: 1·6·9·14번 방은 10초, 나머지는 4초", async () => {
  const { pumpRunMs } = await import("../lib/automation");
  expect([1, 6, 9, 14, "1", "06", 2, 7, 15, "0"].map(pumpRunMs)).toEqual([10000, 10000, 10000, 10000, 10000, 10000, 4000, 4000, 4000, 4000]);
});

// ━━━ 2) 판단 규칙: decide() = 펌웨어 autoStep ━━━
test("decide: 켜는 쪽은 기준값 그대로, 끄는 쪽은 3%p 더, 펌프는 180초 쉬고 연속 3회까지", async () => {
  const { decide, AUTO_PUMP_COOLDOWN_MS } = await import("../lib/automation");
  const th = { light_th: 40, hum_th: 70, soil_th: 40 };
  const off: AutoActuators = { led: false, fan: false, lastPumpAt: null, runs: 0 };
  const d = (s: { light: number | null; hum: number; soil: number }, prev = off, now = 0) => decide(prev, s, th, now);

  // LED: 39 에 켜지고, 41·42 는 그대로 켜짐, 43 에 꺼진다. 센서가 없으면(null) 그대로
  expect(d({ light: 39, hum: 50, soil: 60 }).next.led).toBe(true);
  expect(d({ light: 40, hum: 50, soil: 60 }).next.led).toBe(false);
  const ledOn = { ...off, led: true };
  expect(d({ light: 42, hum: 50, soil: 60 }, ledOn).next.led).toBe(true);
  expect(d({ light: 43, hum: 50, soil: 60 }, ledOn).next.led).toBe(false);
  expect(d({ light: null, hum: 50, soil: 60 }, ledOn).next.led).toBe(true);
  // 팬: 71 에 켜지고 68 은 그대로, 67 에 꺼진다
  expect(d({ light: 80, hum: 71, soil: 60 }).next.fan).toBe(true);
  const fanOn = { ...off, fan: true };
  expect(d({ light: 80, hum: 68, soil: 60 }, fanOn).next.fan).toBe(true);
  expect(d({ light: 80, hum: 67, soil: 60 }, fanOn).next.fan).toBe(false);

  // 펌프: 마르면 한 번, 180초 안에는 쉰다, 연속 3회에서 멈춘다, 충분히 젖으면 다시 센다
  const dry = { light: 80, hum: 50, soil: 30 };
  let s = d(dry, off, 1000);
  expect([s.pumped, s.next.runs]).toEqual([true, 1]);
  expect(d(dry, s.next, 1000 + AUTO_PUMP_COOLDOWN_MS - 1).pumped).toBe(false);
  s = d(dry, s.next, 1000 + AUTO_PUMP_COOLDOWN_MS);
  s = d(dry, s.next, 1000 + 2 * AUTO_PUMP_COOLDOWN_MS);
  expect([s.pumped, s.next.runs]).toEqual([true, 3]);
  expect(d(dry, s.next, 1000 + 9 * AUTO_PUMP_COOLDOWN_MS).pumped).toBe(false);
  const wet = d({ ...dry, soil: 43 }, s.next, 1000 + 9 * AUTO_PUMP_COOLDOWN_MS);
  expect(wet.next.runs).toBe(0);
  expect(d(dry, wet.next, 1000 + 10 * AUTO_PUMP_COOLDOWN_MS).pumped).toBe(true);

  // 끄는 값은 0~100 안으로 자른다(C4): 밝기 기준 98 은 100 에서, 습도 기준 2 는 0 에서 끄고, 흙 기준 99 는 100 에서 다시 센다
  const edge = { light_th: 98, hum_th: 2, soil_th: 99 };
  const e = decide({ led: true, fan: true, lastPumpAt: 0, runs: 3 }, { light: 100, hum: 0, soil: 100 }, edge, 0).next;
  expect([e.led, e.fan, e.runs]).toEqual([false, false, 0]);
});

// ━━━ 3) 화면 /control/auto ━━━
type Dev = { auto_on: boolean; light_th: number; hum_th: number; soil_th: number; led_on: boolean; fan_on: boolean };

/** GET·HEAD 가 아닌 요청은 모두 끊는다. 이 위에 얹는 목(나중에 등록한 것이 이긴다)만 받는다 */
async function blockNonGet(page: Page) {
  await page.route("**/*", (r) => (["GET", "HEAD"].includes(r.request().method()) ? r.fallback() : r.abort()));
}

/** 실물 보드가 살아 있는 것처럼: devices 행과 최근 측정값(ageMs 전) 목. 앱이 쓰는 Supabase 주소가 무엇이든 받는다 */
async function mockBoard(page: Page, dev: Dev, reading: Record<string, unknown>, ageMs = 2000) {
  await page.route("**/rest/v1/**", (r) => {
    if (r.request().method() !== "GET") return r.abort();
    const url = r.request().url();
    const body = url.includes("/rest/v1/devices")
      ? [dev]
      : url.includes("/rest/v1/sensor_readings")
        ? [{ hum: 62, soil: 47, light: 85, led_on: false, fan_on: false, pump_ran: false, ...reading, created_at: new Date(Date.now() - ageMs).toISOString() }]
        : [];
    return r.fulfill({ status: 200, contentType: "application/json", headers: { date: new Date().toUTCString() }, body: JSON.stringify(body) });
  });
}

// 지운 할 일 목록(2026-10-22 운영자) — 실물·체험 모두 화면에 없어야 한다
const OLD_TASKS = ["기준값을 정하고 자동화를 켠 뒤 저장해요", "교실 불을 꺼 보세요", "습도 센서에 입김을 불어 보세요", "흙 수분 기준을 지금 값보다 높여 저장해 보세요"];

test.describe("화면 /control/auto", () => {
  test("실물: 보드가 보낸 실제 상태를 보이고, 바꾼 칸만 저장하며, 자동화를 켜고 기준값을 바꿔 저장하면 완료 · AI 성능 대결 입구는 그때 생긴다", async ({ page }) => {
    test.skip(!(await eduBuildConfigured(page)), "교육용 Supabase 환경변수 미설정 빌드: 실물 화면은 env 설정 시 검증");
    await lockRoom(page);
    await blockNonGet(page);
    const dev: Dev = { auto_on: false, light_th: 40, hum_th: 70, soil_th: 40, led_on: false, fan_on: false };
    await mockBoard(page, dev, { light: 12, led_on: true, fan_on: true, hum: 74, soil: 37, pump_ran: true });
    const posts: unknown[] = [];
    await page.route("**/api/device", async (r) => {
      const req = r.request();
      if (req.method() !== "POST") return r.abort();
      const body = req.postDataJSON() as { deviceId: string; patch: Partial<Dev> };
      posts.push(body);
      Object.assign(dev, body.patch);
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([dev]) });
    });

    await page.goto("/control/auto");
    await expect(page.getByTestId("now-light")).toHaveText("12%");
    await expect(page.getByTestId("act-light")).toHaveText("켜짐"); // devices.led_on 은 false 지만 보드가 보낸 실제 상태
    await expect(page.getByTestId("act-hum")).toHaveText("켜짐");
    await expect(page.getByTestId("act-soil")).toHaveText("방금 물을 줬어요");
    await expect(page.getByText("체험 모드", { exact: true })).toHaveCount(0);
    for (const t of OLD_TASKS) await expect(page.getByText(t)).toHaveCount(0);
    const battle = page.getByRole("link", { name: "AI 성능 대결 →" });
    await expect(battle).toHaveCount(0); // 저장 전에는 대결 입구가 없다

    const save = page.getByRole("button", { name: "보드에 저장" });
    await expect(save).toBeDisabled(); // 바뀐 것이 없으면 못 누른다

    // 자동화만 켜서 저장 — 아직 완료 아님(기준값을 바꾸지 않았다), 대결 입구도 아직 없다
    await page.getByRole("switch", { name: "자동화" }).click();
    await save.click();
    await expect(page.getByText("저장했어요. 몇 초 안에 보드가 반응해요.")).toBeVisible();
    expect(posts).toEqual([{ deviceId: "esp32-01", patch: { auto_on: true } }]);
    await expect(page.getByText("자동화를 켜고 기준값을 바꿔 저장했어요.")).toHaveCount(0);
    await expect(battle).toHaveCount(0);

    await page.getByLabel("흙 수분 기준값").fill("55");
    await expect(page.getByText("흙 수분이 55%보다 낮으면 물을 10초 줘요")).toBeVisible(); // 1번 방은 펌프가 약해 10초
    await save.click();
    await expect(page.getByText("자동화를 켜고 기준값을 바꿔 저장했어요.")).toBeVisible();
    expect(posts[1]).toEqual({ deviceId: "esp32-01", patch: { soil_th: 55 } });
    // STEP 4 를 마치면 대결 입구가 생긴다(LED·팬 같은 실물 반응은 조건이 아니다)
    await expect(battle).toBeVisible();
    // 완료는 STEP 4 스테이션 상태(허브 4/4 → AI 성능 대결)
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem("dg_sim_state:1") ?? "{}").stations?.auto);
    expect(st).toEqual({ active: true, payload: { auto_on: true, light_th: 40, hum_th: 70, soil_th: 55 } });
  });

  test("실물: 밝기 칸이 빈 측정값(예전 펌웨어)이면 자동화가 돌지 않는다고 알리고 「자동화 켜짐」을 보이지 않는다", async ({ page }) => {
    test.skip(!(await eduBuildConfigured(page)), "교육용 Supabase 환경변수 미설정 빌드: 실물 화면은 env 설정 시 검증");
    await lockRoom(page);
    await blockNonGet(page);
    await mockBoard(page, { auto_on: true, light_th: 40, hum_th: 70, soil_th: 40, led_on: false, fan_on: false }, { light: null, led_on: null, fan_on: null, pump_ran: null });
    await page.goto("/control/auto");
    await expect(page.getByTestId("now-soil")).toHaveText("47%");
    await expect(page.getByText("이 보드는 예전 펌웨어라 자동화가 돌지 않아요. 선생님께 알려요.")).toBeVisible();
    await expect(page.getByText("보드: 예전 펌웨어")).toBeVisible();
    await expect(page.getByText("보드: 자동화 켜짐")).toHaveCount(0);
  });

  test("실물: 서버가 꺼진 보드로 거절하면 이유를 보인다", async ({ page }) => {
    test.skip(!(await eduBuildConfigured(page)), "교육용 Supabase 환경변수 미설정 빌드: 실물 화면은 env 설정 시 검증");
    await lockRoom(page);
    await blockNonGet(page);
    await mockBoard(page, { auto_on: false, light_th: 40, hum_th: 70, soil_th: 40, led_on: false, fan_on: false }, {});
    await page.route("**/api/device", (r) =>
      r.request().method() === "POST" ? r.fulfill({ status: 409, contentType: "application/json", body: '{"error":"BOARD_OFF"}' }) : r.abort()
    );
    await page.goto("/control/auto");
    await expect(page.getByTestId("now-soil")).toHaveText("47%");
    await page.getByRole("switch", { name: "자동화" }).click();
    await page.getByRole("button", { name: "보드에 저장" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "자동화를 켜지 않았어요" })).toBeVisible();
  });

  test("체험: 측정값이 오래됐으면 체험 모드로 열리고, 교실 불·입김 버튼과 할 일 목록 없이 같은 규칙으로 LED가 움직이며, STEP 4 를 마치면 AI 성능 대결 입구가 생겨 새로고침해도 남는다(서버에는 아무것도 보내지 않는다)", async ({ page }) => {
    await lockRoom(page);
    await blockNonGet(page);
    await mockBoard(page, { auto_on: false, light_th: 40, hum_th: 70, soil_th: 40, led_on: false, fan_on: false }, {}, 600_000);
    let posted = 0;
    await page.route("**/api/device", (r) => {
      posted++;
      return r.abort();
    });
    await page.goto("/control/auto");
    await expect(page.getByText("체험 모드", { exact: true })).toBeVisible();
    await expect(page.getByTestId("now-light")).toHaveText("86%");
    await expect(page.getByTestId("now-hum")).toHaveText("58%");
    // 교실 불·입김은 사람이 직접 하는 일이라 버튼이 없다(2026-10-22 운영자)
    await expect(page.getByRole("button", { name: /교실 불|입김/ })).toHaveCount(0);
    for (const t of OLD_TASKS) await expect(page.getByText(t)).toHaveCount(0);
    const battle = page.getByRole("link", { name: "AI 성능 대결 →" });
    await expect(battle).toHaveCount(0);

    // 자동화를 켜고 흙 수분 기준을 지금 값(45% 안팎)보다 높여, 밝기 기준은 가짜 밝기(86%)보다 높여 저장
    await page.getByRole("switch", { name: "자동화" }).click();
    await page.getByLabel("흙 수분 기준값").fill("70");
    await page.getByLabel("밝기 기준값").fill("90");
    await page.getByRole("button", { name: "보드에 저장" }).click();
    await expect(page.getByText("자동화를 켜고 기준값을 바꿔 저장했어요.")).toBeVisible();
    await expect(page.getByTestId("act-light")).toHaveText("켜짐"); // 같은 규칙으로 LED 가 켜진다
    await expect(battle).toBeVisible();
    await expect(battle).toHaveAttribute("href", "/control/battle/intro"); // 대결 설명 → 내 AI 성능 검토하기 · 대결 시작하기

    // STEP 4 완료는 방마다 남는다 — 새로고침해도 입구가 그대로
    await page.reload();
    await expect(page.getByText("체험 모드", { exact: true })).toBeVisible();
    await expect(battle).toBeVisible();
    // 대결 화면 잠금(STEP 1~4 4/4)은 그대로 — 여기서는 STEP 4 만 마쳤다
    await battle.click();
    await expect(page.getByRole("heading", { name: "AI 성능 대결은 아직 잠겨 있어요" })).toBeVisible();
    expect(posted).toBe(0);
  });

  test("체험: 자동화를 끈 채 저장하면 꺼져 있다고 알리고 완료가 아니다, 켠 뒤 끄고 저장하면 완료 배너를 숨긴다", async ({ page }) => {
    await lockRoom(page);
    await blockNonGet(page);
    await mockBoard(page, { auto_on: false, light_th: 40, hum_th: 70, soil_th: 40, led_on: false, fan_on: false }, {}, 600_000);
    await page.goto("/control/auto");
    await expect(page.getByText("체험 모드", { exact: true })).toBeVisible();
    const save = page.getByRole("button", { name: "보드에 저장" });
    const banner = page.getByText("자동화를 켜고 기준값을 바꿔 저장했어요.");
    const stAuto = () => page.evaluate(() => JSON.parse(localStorage.getItem("dg_sim_state:1") ?? "{}").stations?.auto?.active ?? false);

    await page.getByLabel("습도 기준값").fill("65");
    await save.click();
    await expect(page.getByText("저장했어요. 자동화는 꺼져 있어요.")).toBeVisible();
    await expect(banner).toHaveCount(0);
    expect(await stAuto()).toBe(false);

    await page.getByRole("switch", { name: "자동화" }).click();
    await save.click();
    await expect(page.getByText("저장했어요.", { exact: true })).toBeVisible();
    await expect(banner).toBeVisible();
    expect(await stAuto()).toBe(true);

    await page.getByRole("switch", { name: "자동화" }).click();
    await save.click();
    await expect(page.getByText("저장했어요. 자동화는 꺼져 있어요.")).toBeVisible();
    await expect(banner).toHaveCount(0);
  });

  test("체험: 연속 급수 3번에서 멈춘 뒤 자동화를 껐다 켜 저장하면 다시 센다(펌웨어와 같게)", async ({ page }) => {
    await page.clock.install();
    await lockRoom(page);
    await blockNonGet(page);
    await mockBoard(page, { auto_on: false, light_th: 40, hum_th: 70, soil_th: 40, led_on: false, fan_on: false }, {}, 600_000);
    await page.goto("/control/auto");
    await expect(page.getByText("체험 모드", { exact: true })).toBeVisible();
    const save = page.getByRole("button", { name: "보드에 저장" });
    const autoSwitch = page.getByRole("switch", { name: "자동화" });
    const pump = page.getByTestId("act-soil");

    await page.getByLabel("흙 수분 기준값").fill("95"); // 가짜 흙은 80 까지만 젖어 기준+3 에 못 닿는다
    await autoSwitch.click();
    await save.click();
    await page.clock.runFor(2000);
    await expect(pump).toHaveText("방금 물을 줬어요");
    await page.clock.runFor(10 * 60_000); // 3분마다 한 번씩 세 번 주고 멈춘다
    await expect(pump).toHaveText("대기");

    await autoSwitch.click();
    await save.click();
    await expect(page.getByText("저장했어요. 자동화는 꺼져 있어요.")).toBeVisible();
    await autoSwitch.click();
    await save.click();
    await page.clock.runFor(2000);
    await expect(pump).toHaveText("방금 물을 줬어요");
  });

  test("실물: 펌프가 쉬는 중이면 3분 쉼을 알리고, 쉬는 중에도 기준값을 저장할 수 있다", async ({ page }) => {
    test.skip(!(await eduBuildConfigured(page)), "교육용 Supabase 환경변수 미설정 빌드: 실물 화면은 env 설정 시 검증");
    await lockRoom(page);
    await blockNonGet(page);
    const dev: Dev = { auto_on: true, light_th: 40, hum_th: 70, soil_th: 40, led_on: false, fan_on: false };
    await mockBoard(page, dev, { soil: 47, pump_ran: true }, 30_000); // 30초 전에 물을 줬다
    await page.route("**/api/device", async (r) => {
      if (r.request().method() !== "POST") return r.abort();
      Object.assign(dev, (r.request().postDataJSON() as { patch: Partial<Dev> }).patch);
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([dev]) });
    });
    await page.goto("/control/auto");
    await expect(page.getByTestId("act-soil")).toHaveText(/^쉬는 중 \d+초$/);
    await expect(page.getByText("물을 준 뒤 3분은 쉬어요(물 넘침 방지).")).toBeVisible();

    await page.getByLabel("흙 수분 기준값").fill("60");
    await page.getByRole("button", { name: "보드에 저장" }).click();
    await expect(page.getByText("저장했어요. 몇 초 안에 보드가 반응해요.")).toBeVisible();
  });
});
