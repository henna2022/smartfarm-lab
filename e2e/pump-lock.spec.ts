import { test as base, expect } from "@playwright/test";

// Route modules capture environment values on import. Use a dedicated worker pool
// so earlier spec files cannot supply cached credentials or mocked API clients.
const test = base.extend<object, { routeModuleScope: string }>({
  routeModuleScope: ["pump-lock", { scope: "worker", option: true }],
});
import Module from "node:module";
import { join } from "node:path";
import { NextRequest } from "next/server";

// ━━━ 펌프 명령 서버 판정 (/api/device 잠금·꺼진 보드, /api/test-mode 시도 제한) 2026-10-20 ━━━
//   ▸ 브라우저도 서버도 띄우지 않는다. 라우트 함수를 Node 에서 직접 부르고, 상류 fetch 는 가짜 주소
//     (https://stub.invalid) 만 받는 목으로 바꾼다. 다른 주소로 나가려 하면 바로 던지므로 운영 DB·보드에 닿지 않는다.
//   ▸ 라우트 안쪽의 「@/」 별칭은 test-mode-fill.spec 과 같은 해석 훅으로 푼다.
//   ▸ 라우트의 메모리 제한·쿨다운이 사례 사이에 남으므로 사례마다 다른 보드·IP 를 쓴다.

type ResolveFilename = (this: unknown, request: string, ...rest: unknown[]) => string;
const moduleWithResolve = Module as unknown as { _resolveFilename: ResolveFilename };
const resolveFilename = moduleWithResolve._resolveFilename;
moduleWithResolve._resolveFilename = function (request, ...rest) {
  const mapped = request.startsWith("@/") ? join(process.cwd(), request.slice(2)) : request;
  return resolveFilename.call(this, mapped, ...rest);
};

const STUB = "https://stub.invalid";
const ENV: Record<string, string | undefined> = {
  NEXT_PUBLIC_EDU_SUPABASE_URL: STUB,
  NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY: "stub",
  EDU_SUPABASE_SERVICE_KEY: "stub",
  EDU_TEST_SECRET: "e2e-pump-lock-secret-0123456789abcdef",
  EDU_TEST_PIN: "12345678",
  EDU_RESET_PIN: "13579246",
  EDU_PUMP_LOCK: undefined,
};
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;

type Call = { method: string; url: string; body?: string };
let calls: Call[] = [];
let readings: () => Response = () => json([]);
let patchReply: () => Response = () => json([{ id: "esp32-xx", pump_on: true }]);
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
/** 마지막 측정값이 ageMs 전인 보드(null 이면 측정 기록 없음) */
const lastReading = (ageMs: number | null) => () => json(ageMs == null ? [] : [{ created_at: new Date(Date.now() - ageMs).toISOString() }]);

let device: typeof import("../app/api/device/route");
let testMode: typeof import("../app/api/test-mode/route");
let reset: typeof import("../app/api/reset/route");
let signTestCookie: (exp: string) => string;

test.describe.configure({ mode: "serial" });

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
    if (url.includes("/rest/v1/sensor_readings")) return readings();
    return patchReply();
  }) as typeof fetch;
  // 환경변수를 바꾼 뒤에 불러야 모듈 머리의 값(URL·키·서명 비밀·비밀번호)이 목을 가리킨다
  device = await import("../app/api/device/route");
  testMode = await import("../app/api/test-mode/route");
  reset = await import("../app/api/reset/route");
  ({ signTestCookie } = await import("../lib/testModeCookie"));
});

test.afterAll(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

async function send(deviceId: string, patch: object, opts: { cookie?: string; ip?: string } = {}) {
  calls = [];
  const headers: Record<string, string> = { origin: "http://localhost", "content-type": "application/json", "x-real-ip": opts.ip ?? "10.0.0.1" };
  if (opts.cookie) headers.cookie = `dg_tm=${opts.cookie}`;
  const res = await device.POST(new NextRequest("http://localhost/api/device", { method: "POST", headers, body: JSON.stringify({ deviceId, patch }) }));
  const body = (await res.json()) as { error?: string; waitMs?: number };
  return { status: res.status, error: body.error, waitMs: body.waitMs, methods: calls.map((c) => c.method), calls: [...calls] };
}

const lock = (on: boolean | string) => {
  if (on === false) delete process.env.EDU_PUMP_LOCK;
  else process.env.EDU_PUMP_LOCK = on === true ? "1" : on;
};

test("펌프 잠금: EDU_PUMP_LOCK=1 이면 쿠키 없는 펌프 명령은 상류에 묻지도 않고 403, 테스트 모드 쿠키면 보낸다", async () => {
  lock(true);
  readings = lastReading(10_000);
  const locked = await send("esp32-01", { pump_on: true });
  expect([locked.status, locked.error, locked.calls.length]).toEqual([403, "PUMP_LOCKED", 0]);
  const probe = await send("esp32-01", { probe_pin: 23 });
  expect([probe.status, probe.error, probe.calls.length]).toEqual([403, "PUMP_LOCKED", 0]);

  const ok = await send("esp32-02", { pump_on: true }, { cookie: signTestCookie(String(Date.now() + 60_000)) });
  expect(ok.status).toBe(200);
  expect(ok.methods).toEqual(["GET", "PATCH"]);

  // 잠금은 켜는 쪽 명령 전부(LED·팬·LCD 글자·다른 탐구 핀)에 걸린다. 끄는 명령은 측정값도 묻지 않고 그대로 보낸다
  for (const patch of [{ led_on: true }, { fan_on: true }, { window_open: true }, { lcd_name: "HI" }, { probe_pin: 18 }]) {
    const on = await send("esp32-08", patch);
    expect([patch, on.status, on.error, on.calls.length]).toEqual([patch, 403, "PUMP_LOCKED", 0]);
  }
  for (const patch of [{ led_on: false }, { fan_on: false }, { window_open: false }, { lcd_name: null }, { pump_on: false }]) {
    const off = await send("esp32-08", patch);
    expect([patch, off.status, off.methods]).toEqual([patch, 200, ["PATCH"]]);
  }

  // 값 읽기는 fail-closed: 비었거나 끄는 낱말일 때만 열린다
  for (const v of ["true", "TRUE", "yes", "on", "01", " 1 "]) {
    lock(v);
    const r = await send("esp32-08", { led_on: true });
    expect([v, r.status, r.error]).toEqual([v, 403, "PUMP_LOCKED"]);
  }
  for (const v of ["0", "false", "OFF", "no", " "]) {
    lock(v);
    const r = await send("esp32-08", { led_on: true });
    expect([v, r.status]).toEqual([v, 200]);
  }
  lock(false);
});

test("꺼진 보드: 마지막 측정값이 120초보다 오래됐거나 없거나 미래 시각이면 409, 확인이 실패하면 502 CHECK_FAILED, 어느 쪽도 PATCH 없음", async () => {
  lock(false);
  for (const [dev, age] of [["esp32-03", 10 * 60_000], ["esp32-04", null], ["esp32-09", -10 * 60_000]] as const) {
    readings = lastReading(age);
    const r = await send(dev, { pump_on: true });
    expect([dev, r.status, r.error, r.methods]).toEqual([dev, 409, "BOARD_OFF", ["GET"]]);
  }
  // 측정값 확인 실패는 PATCH 실패(UPSTREAM_ERROR·FETCH_FAILED, 나갔는지 모름)와 다른 코드라 화면이 급수 기록을 되돌린다
  readings = () => json({ message: "boom" }, 500);
  const down = await send("esp32-05", { pump_on: true });
  expect([down.status, down.error, down.methods]).toEqual([502, "CHECK_FAILED", ["GET"]]);
  readings = () => {
    throw new Error("시간 초과");
  };
  const slow = await send("esp32-05", { pump_on: true });
  expect([slow.status, slow.error, slow.methods]).toEqual([502, "CHECK_FAILED", ["GET"]]);

  // 거절된 요청은 쿨다운 자리를 돌려준다. 보드가 켜진 뒤(확인이 되살아난 뒤) 곧바로 다시 누르면 보낸다
  readings = lastReading(5_000);
  for (const dev of ["esp32-03", "esp32-05"]) {
    const retry = await send(dev, { pump_on: true });
    expect([dev, retry.status, retry.methods]).toEqual([dev, 200, ["GET", "PATCH"]]);
  }
});

test("켜진 보드: 30초 전 측정값이면 pump_on 만 한 번 PATCH 하고, 바로 다시 보내면 상류 없이 쿨다운 429", async () => {
  lock(false);
  readings = lastReading(30_000);
  const r = await send("esp32-06", { pump_on: true });
  expect(r.status).toBe(200);
  const patches = r.calls.filter((c) => c.method === "PATCH");
  expect(patches).toHaveLength(1);
  expect(patches[0].url).toContain("devices?id=eq.esp32-06");
  expect(JSON.parse(patches[0].body ?? "{}")).toEqual({ pump_on: true });

  const again = await send("esp32-06", { pump_on: true });
  expect([again.status, again.error, again.calls.length]).toEqual([429, "PUMP_COOLDOWN", 0]);
  expect(again.waitMs).toBeGreaterThan(50_000);
});

test("23번 탐구는 펌프 명령으로 보고 꺼진 보드면 409, 다른 핀은 측정값을 묻지 않고 보낸다. 예비 보드 16번은 받지 않는다", async () => {
  lock(false);
  readings = lastReading(10 * 60_000);
  const pin23 = await send("esp32-07", { probe_pin: 23 });
  expect([pin23.status, pin23.error, pin23.methods]).toEqual([409, "BOARD_OFF", ["GET"]]);
  const pin18 = await send("esp32-07", { probe_pin: 18 });
  expect([pin18.status, pin18.methods]).toEqual([200, ["PATCH"]]);

  const spare = await send("esp32-16", { pump_on: true });
  expect([spare.status, spare.error, spare.calls.length]).toEqual([400, "BAD_DEVICE_ID", 0]);
});

test("23번 탐구도 펌프 쿨다운을 잡고 본다(보드는 탐구 펄스도 급수로 센다). PATCH 도중 끊기면 쿨다운을 남긴다", async () => {
  lock(false);
  readings = lastReading(5_000);
  const probe = await send("esp32-11", { probe_pin: 23 });
  expect([probe.status, probe.methods]).toEqual([200, ["GET", "PATCH"]]);
  const water = await send("esp32-11", { pump_on: true });
  expect([water.status, water.error, water.calls.length]).toEqual([429, "PUMP_COOLDOWN", 0]);

  // PATCH 를 보낸 뒤 끊김(전달 여부 모름): 502 지만 쿨다운은 남아 곧바로 다시 보내면 상류 없이 429
  patchReply = () => {
    throw new Error("시간 초과");
  };
  const cut = await send("esp32-12", { pump_on: true });
  expect([cut.status, cut.error, cut.methods]).toEqual([502, "FETCH_FAILED", ["GET", "PATCH"]]);
  patchReply = () => json([{ id: "esp32-12", pump_on: true }]);
  const again = await send("esp32-12", { pump_on: true });
  expect([again.status, again.error, again.calls.length]).toEqual([429, "PUMP_COOLDOWN", 0]);
});

test("보드별 상한은 보드와 IP 를 함께 센다: 다른 IP 가 한도를 다 써도 이 IP 의 조작은 막히지 않는다", async () => {
  lock(false);
  for (let i = 0; i < 41; i++) await send("esp32-10", { led_on: false }, { ip: "10.9.9.9" });
  const burned = await send("esp32-10", { led_on: false }, { ip: "10.9.9.9" });
  expect(burned.status).toBe(429);
  const mine = await send("esp32-10", { led_on: true }, { ip: "10.0.0.2" });
  expect(mine.status).toBe(200);
});

const pin = (p: string, ip: string, origin?: string, body: object = { pin: p }) =>
  testMode.POST(
    new NextRequest("http://localhost/api/test-mode", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip, ...(origin ? { origin } : {}) },
      body: JSON.stringify(body),
    })
  );

/** 시도 제한은 Date.now 로 창을 잰다. 1분 창을 기다리지 않고 넘기려고 시계만 앞으로 민다 */
async function withClock(run: (advance: (ms: number) => void) => Promise<void>) {
  const realNow = Date.now;
  let skew = 0;
  Date.now = () => realNow() + skew;
  try {
    await run((ms) => (skew += ms));
  } finally {
    Date.now = realNow;
  }
}

const errorOf = async (r: Response) => ((await r.json()) as { error?: string }).error;

test("테스트 모드 비밀번호: 1분 한도에 걸린 동안은 맞는 값도 기록 없이 429, 1시간 한도는 서로 다른 틀린 값 40개부터 LOCKED_HOUR", async () => {
  await withClock(async (advance) => {
    for (let i = 0; i < 8; i++) expect((await pin(`wrong-${i}`, "10.7.7.7")).status).toBe(403);
    const burst = await pin("wrong-8", "10.7.7.7");
    expect([burst.status, await errorOf(burst)]).toEqual([429, "RATE_LIMITED"]);
    // 걸린 동안은 맞는 비밀번호도 429 다(맞는 값만 200 이면 대입 오라클이 된다). 학생이 1분에 8번 틀리면 선생님도 1분 기다린다
    const blocked = await pin("12345678", "10.7.7.7");
    expect([blocked.status, await errorOf(blocked), blocked.headers.get("set-cookie")]).toEqual([429, "RATE_LIMITED", null]);

    // 걸린 동안 보낸 것은 어느 한도에도 세지 않는다: 서로 다른 값 40개를 몰아 보내도 1분 뒤에 풀린다
    for (let i = 0; i < 40; i++) expect((await pin(`burst-${i}`, "10.7.7.7")).status).toBe(429);
    advance(61_000);
    const ok = await pin("12345678", "10.7.7.7");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie") ?? "").toContain("dg_tm=");

    // 같은 값을 되풀이하면 1분 한도에는 세지만 1시간 한도에는 한 번이다
    for (let i = 0; i < 8; i++) expect((await pin("wrong-0", "10.7.7.7")).status).toBe(403);
    // 1분마다 8개씩 서로 다른 값: 지금까지 센 것은 wrong-0~7 의 8개라 31개 더 넣어도 39개, 맞는 비밀번호는 통과한다
    for (let n = 9; n < 40; n++) {
      if ((n - 9) % 8 === 0) advance(61_000);
      expect((await pin(`wrong-${n}`, "10.7.7.7")).status).toBe(403);
    }
    expect((await pin("12345678", "10.7.7.7")).status).toBe(200);
    expect((await pin("wrong-40", "10.7.7.7")).status).toBe(403);
    const locked = await pin("12345678", "10.7.7.7");
    expect([locked.status, await errorOf(locked)]).toEqual([429, "LOCKED_HOUR"]);
    // 1분 한도가 풀려도 1시간 한도는 남는다
    advance(61_000);
    const still = await pin("12345678", "10.7.7.7");
    expect([still.status, await errorOf(still)]).toEqual([429, "LOCKED_HOUR"]);
    // 같은 비밀번호가 다른 IP 에서는 통과한다(위 429 가 비밀번호 탓이 아님을 확인)
    expect((await pin("12345678", "10.7.7.8")).status).toBe(200);
  });
});

test("테스트 모드 비밀번호: 0000부터 빠르게 연달아 넣어도 맞는 값 200 이 나오지 않는다", async () => {
  // 수업 기간 비밀번호는 네 자리다(점검표 환경변수 표). 라우트는 상류를 부르지 않지만, 혹시 부르면 바로 던지게 막는다
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    throw new Error(`네트워크 금지: ${input instanceof Request ? input.url : String(input)}`);
  }) as typeof fetch;
  process.env.EDU_TEST_PIN = "4821";
  try {
    const counts: Record<number, number> = {};
    let found: string | null = null;
    for (let i = 0; i < 10_000 && !found; i++) {
      const p = String(i).padStart(4, "0");
      const r = await pin(p, "203.0.113.9");
      counts[r.status] = (counts[r.status] ?? 0) + 1;
      if (r.status === 200) found = p;
    }
    expect(found).toBeNull();
    expect(counts).toEqual({ 403: 8, 429: 9992 });
  } finally {
    globalThis.fetch = before;
    process.env.EDU_TEST_PIN = ENV.EDU_TEST_PIN;
  }
});

test("테스트 모드 POST 는 다른 출처를 받지 않는다: 시도 한도를 태우지도, 켜진 기기를 끄지도 못한다", async () => {
  for (let i = 0; i < 40; i++) {
    const r = await pin(`evil-${i}`, "10.5.5.5", "https://evil.example");
    expect([r.status, ((await r.json()) as { error?: string }).error]).toEqual([403, "BAD_ORIGIN"]);
  }
  const off = await pin("", "10.5.5.5", "https://evil.example", { off: true });
  expect([off.status, off.headers.get("set-cookie")]).toEqual([403, null]);
  expect((await pin("12345678", "10.5.5.5", "http://localhost")).status).toBe(200);
});

test("수업 밖 잠금 중에는 짧은 비밀번호로 테스트 모드를 켜지 않고(409 WEAK_PIN), GET 이 잠금 상태를 알린다", async () => {
  const get = async () => (await (await testMode.GET(new NextRequest("http://localhost/api/test-mode"))).json()) as { pumpLocked?: boolean };
  expect((await get()).pumpLocked).toBe(false);
  lock(true);
  expect((await get()).pumpLocked).toBe(true);
  process.env.EDU_TEST_PIN = "4821";
  try {
    const weak = await pin("4821", "10.6.6.6");
    expect([weak.status, ((await weak.json()) as { error?: string }).error, weak.headers.get("set-cookie")]).toEqual([409, "WEAK_PIN", null]);
    lock(false);
    expect((await pin("4821", "10.6.6.6")).status).toBe(200);
  } finally {
    process.env.EDU_TEST_PIN = ENV.EDU_TEST_PIN;
    lock(false);
  }
});

test("선생님 초기화는 서비스 키면 보드 명령 시각(cmd_at)·자동화(auto_on)도 끄고 STEP 4 기준값을 40·70·40 으로 되돌리며 대결 순위를 지우고, 그 칸이 없는 DB(400)면 빼고 다시 보낸다", async () => {
  const run = async () => {
    calls = [];
    const res = await reset.POST(
      new NextRequest("http://localhost/api/reset", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "10.7.7.7" },
        body: JSON.stringify({ pin: "13579246" }),
      })
    );
    const { results } = (await res.json()) as { results: { target: string; ok: boolean }[] };
    const patches = calls.filter((c) => c.method === "PATCH" && c.url.includes("/rest/v1/devices")).map((c) => JSON.parse(c.body ?? "{}"));
    return { results, devices: results.find((r) => r.target === "devices"), patches, deletes: calls.filter((c) => c.method === "DELETE").map((c) => c.url.replace(`${STUB}/rest/v1/`, "")) };
  };
  const savedReply = patchReply;
  try {
    patchReply = () => json([]);
    const ok = await run();
    expect(ok.devices).toMatchObject({ ok: true });
    expect(ok.patches).toEqual([expect.objectContaining({ pump_on: false, probe_pin: null, cmd_at: null, auto_on: false, light_th: 40, hum_th: 70, soil_th: 40 })]);
    expect(ok.deletes).toContain("battle_scores?room=gte.1");
    expect(ok.deletes.some((d) => d.startsWith("room_farm_scores") || d.startsWith("class_challenge"))).toBe(false);
    expect(ok.results.map((r) => r.target)).toEqual(["leaderboard", "battle", "readings", "devices"]);
    // migration-011 전 DB: auto_on 칸이 없으면 PostgREST 가 400(PGRST204) → auto_on 만 빼고 cmd_at 은 그대로
    patchReply = () => (calls.at(-1)?.body?.includes("auto_on") ? json({ code: "PGRST204" }, 400) : json([]));
    const no11 = await run();
    expect(no11.devices).toMatchObject({ ok: true });
    expect(no11.patches).toHaveLength(2);
    expect(no11.patches[1]).toHaveProperty("cmd_at", null);
    expect(no11.patches[1]).not.toHaveProperty("auto_on");
    expect(no11.patches[1]).not.toHaveProperty("soil_th"); // 기준값 칸도 011 이라 함께 뺀다
    // migration-010 전 DB: cmd_at 도 없다
    patchReply = () => (calls.at(-1)?.body?.includes("cmd_at") ? json({ code: "PGRST204" }, 400) : json([]));
    const old = await run();
    expect(old.devices).toMatchObject({ ok: true });
    expect(old.patches).toHaveLength(3);
    expect(old.patches[2]).not.toHaveProperty("cmd_at");
    expect(old.patches[2]).not.toHaveProperty("auto_on");
    expect(old.patches[2]).toMatchObject({ pump_on: false, probe_pin: null });
    // 대결 표가 없는 DB(404)는 지울 것이 없는 것과 같다
    patchReply = () => (calls.at(-1)?.url.includes("battle_scores") ? json({ code: "PGRST205" }, 404) : json([]));
    const noBattle = await run();
    expect(noBattle.results.find((r) => r.target === "battle")).toMatchObject({ ok: true, code: "NOTHING_TO_CLEAR" });
  } finally {
    patchReply = savedReply;
  }
});
