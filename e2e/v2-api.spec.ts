import { test, expect } from "@playwright/test";
import { NextRequest } from "next/server";

// ━━━ 신버전 API(/api/v2, R3 기관 분리) — 서버 검사만, DB 는 가짜 ━━━
//   ▸ 라우트를 Node 에서 직접 부르고, DB(PostgREST·Auth) 요청은 fetch 를 바꿔 끼워 받는다. 어떤 운영 DB 로도 나가지 않는다.
//   ▸ 보는 것: 방 토큰·로그인이 없으면 거절, 다른 기관 행을 고를 길이 없음, 쓰기는 토큰의 기관·방으로만 나감.
//   ▸ 표·권한(RLS) 자체는 npm run test:db(PGlite)가 본다.
//   실행: E2E_BASE_URL=http://127.0.0.1:9 npx playwright test e2e/v2-api.spec.ts --project=chromium (웹 서버 필요 없음)

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const INST = {
  [A]: { id: A, code: "hana", name: "하나중", crop_id: "strawberry", room_count: 25, tune_minutes: 7 },
  [B]: { id: B, code: "dule", name: "두리초", crop_id: "strawberry", room_count: 3, tune_minutes: 5 },
};
const ORIGIN = "http://app.test";

process.env.SFL_SUPABASE_URL = "http://db.test";
process.env.SFL_SUPABASE_SERVICE_KEY = "service-key-for-tests";
process.env.SFL_ROOM_SECRET = "x".repeat(40);

type Call = { method: string; path: string; body: unknown };
type Handler = (c: Call, url: URL, headers: Headers) => unknown;

/** fetch 를 바꿔 끼운다. handler 가 undefined 를 돌려주면 기본 응답(기관 표·요청 제한 false·빈 배열) */
function fakeDb(handler: Handler = () => undefined) {
  const calls: Call[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const c: Call = { method: init?.method ?? "GET", path: decodeURIComponent(url.pathname + url.search), body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    let out = handler(c, url, new Headers(init?.headers));
    if (out === undefined) {
      if (url.pathname === "/rest/v1/rpc/rate_limit") out = false;
      else if (url.pathname === "/rest/v1/institutions") {
        const code = url.searchParams.get("code")?.replace("eq.", "");
        const id = url.searchParams.get("id")?.replace("eq.", "");
        out = Object.values(INST).filter((i) => i.code === code || i.id === id);
      } else out = [];
    }
    if (out instanceof Response) return out;
    return new Response(JSON.stringify(out), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

const req = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers: { origin: ORIGIN, "content-type": "application/json", ...(init.headers ?? {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

const routes = async () => ({
  auth: await import("../lib/server/v2/roomAuth"),
  enter: await import("../app/api/v2/enter/route"),
  device: await import("../app/api/v2/device/route"),
  score: await import("../app/api/v2/score/route"),
  readings: await import("../app/api/v2/readings/route"),
  codes: await import("../app/api/v2/teacher/codes/route"),
  reset: await import("../app/api/v2/teacher/reset/route"),
  opsInst: await import("../app/api/v2/ops/institutions/route"),
});

test.describe.configure({ mode: "serial" });

test("v2 방 토큰: 서명·날짜·기관이 맞아야 통과, 기관마다 자리 코드가 다름", async () => {
  const { auth } = await routes();
  const t = auth.signRoomToken(A, 3);
  expect(auth.readRoomToken(t)).toEqual({ institutionId: A, room: 3 });
  expect(auth.readRoomToken(t.replace(`.${A}.`, `.${B}.`))).toBeNull(); // 기관만 바꾸면 서명이 안 맞음
  expect(auth.readRoomToken(t.replace(".3.", ".4."))).toBeNull();
  expect(auth.readRoomToken(auth.signRoomToken(A, 3, "2026-01-01"))).toBeNull(); // 지난 날
  expect(auth.readRoomToken(t + ".x")).toBeNull();
  expect(auth.readRoomToken(auth.signRoomToken(A, 0))).toBeNull(); // 시연 방(0)은 학생 토큰이 아님
  const codesA = Array.from({ length: 25 }, (_, i) => auth.seatCode(A, i + 1));
  const codesB = Array.from({ length: 25 }, (_, i) => auth.seatCode(B, i + 1));
  expect(codesA.filter((c, i) => c === codesB[i]).length).toBeLessThan(3);
  const old = process.env.SFL_ROOM_SECRET;
  process.env.SFL_ROOM_SECRET = "short";
  expect(auth.readRoomToken(t)).toBeNull(); // 비밀값이 짧으면 아무것도 통과 못 함
  process.env.SFL_ROOM_SECRET = old;
});

test("v2 입장: 없는 기관·방 수 밖·틀린 코드·막힘, 맞으면 그 기관 그 방 토큰", async () => {
  const { auth, enter } = await routes();
  let blocked = false;
  const db = fakeDb((c) => (c.path.startsWith("/rest/v1/rpc/rate_limit") ? blocked : undefined));
  try {
    const post = (body: unknown) => enter.POST(req("/api/v2/enter", { method: "POST", body }));
    expect((await post({ code: "nope", room: 1, seat: "0000" })).status).toBe(404);
    expect((await post({ code: "dule", room: 4, seat: "0000" })).status).toBe(400); // 두리초는 3방
    const right = auth.seatCode(B, 2);
    const wrong = right === "0000" ? "0001" : "0000";
    const before = db.calls.length;
    const r1 = await post({ code: "dule", room: 2, seat: wrong });
    expect(r1.status).toBe(403);
    // 코드를 보기 전에 방 한 칸(분당 8, NFR-03)으로 센다. 세기와 판정이 한 번이라 동시 요청도 빠짐없이 센다
    const hits = db.calls.slice(before).filter((c) => c.path.endsWith("rate_limit"));
    expect(hits.map((c) => c.body)).toEqual([{ p_key: `seat:${B}:2`, p_window_seconds: 60, p_max: 8 }]);
    blocked = true;
    expect((await post({ code: "dule", room: 2, seat: right })).status).toBe(429); // 막힌 동안은 맞는 코드도 거절
    blocked = false;
    const ok = await post({ code: "dule", room: 2, seat: right });
    expect(ok.status).toBe(200);
    const { token } = await ok.json();
    expect(auth.readRoomToken(token)).toEqual({ institutionId: B, room: 2 });
    const cross = await enter.POST(new NextRequest(`${ORIGIN}/api/v2/enter`, { method: "POST", headers: { origin: "http://evil.test" }, body: "{}" }));
    expect(cross.status).toBe(403);
  } finally {
    db.restore();
  }
});

test("v2 키트 명령: 토큰 없으면 401, 키트는 토큰의 기관·방으로만 찾음, 꺼진 키트·쿨다운·옮겨진 키트·잠금", async () => {
  const { auth, device } = await routes();
  let lastReadingAge = 5_000;
  let patchRows: unknown[] = [{ id: "hana-03" }];
  let kitHere = true;
  const overKeys = new Set<string>();
  const db = fakeDb((c) => {
    if (c.path.endsWith("rate_limit")) return overKeys.has((c.body as { p_key: string }).p_key);
    if (c.path.startsWith("/rest/v1/devices") && c.method === "GET") return kitHere ? [{ id: "hana-03", pump_at: new Date(Date.now() - 10_000).toISOString() }] : [];
    if (c.path.startsWith("/rest/v1/sensor_readings")) return [{ created_at: new Date(Date.now() - lastReadingAge).toISOString() }];
    if (c.path.startsWith("/rest/v1/devices") && c.method === "PATCH") return patchRows;
  });
  try {
    const post = (body: unknown, token?: string) =>
      device.POST(req("/api/v2/device", { method: "POST", body, headers: token ? { "x-room-token": token } : {} }));
    expect((await post({ patch: { led_on: true } })).status).toBe(401);
    expect((await post({ patch: { led_on: true } }, auth.signRoomToken(B, 3).replace(/.$/, "A"))).status).toBe(401);
    const t = auth.signRoomToken(A, 3);
    expect((await post({ patch: { led_on: 1 } }, t)).status).toBe(400);
    // 학생이 deviceId 를 보내도 쓰지 않는다
    expect((await post({ deviceId: "dule-01", patch: { led_on: true } }, t)).status).toBe(200);
    const get = db.calls.find((c) => c.method === "GET" && c.path.startsWith("/rest/v1/devices"))!;
    expect(get.path).toContain(`institution_id=eq.${A}&room=eq.3`);
    const patch = db.calls.find((c) => c.method === "PATCH")!;
    expect(patch.path).toContain(`devices?id=eq.hana-03&institution_id=eq.${A}&room=eq.3`); // 쓸 때도 기관·방 조건
    expect(patch.path).not.toContain("pump_at"); // 펌프와 무관한 명령은 쿨다운 조건이 없다
    // 펌프: 조건부 PATCH(pump_at 55초), 0행이면 쿨다운
    patchRows = [];
    const cool = await post({ patch: { pump_on: true } }, t);
    expect(cool.status).toBe(429);
    expect((await cool.json()).error).toBe("PUMP_COOLDOWN");
    expect(db.calls.filter((c) => c.method === "PATCH").at(-1)!.path).toMatch(/or=\(pump_at\.is\.null,pump_at\.lt\."[^"]+"\)/);
    // 꺼진 키트(마지막 측정값 3분 전)에는 펌프·자동화 켜기를 보내지 않는다
    lastReadingAge = 180_000;
    patchRows = [{ id: "hana-03" }];
    const n = db.calls.length;
    expect((await post({ patch: { auto_on: true } }, t)).status).toBe(409);
    expect(db.calls.slice(n).some((c) => c.method === "PATCH")).toBe(false);
    // 조회 뒤 키트가 다른 방으로 옮겨져 PATCH 가 0행이면 쿨다운이 아니라 NO_KIT
    lastReadingAge = 5_000;
    patchRows = [];
    kitHere = false;
    expect((await (await post({ patch: { led_on: true } }, t)).json()).error).toBe("NO_KIT");
    kitHere = true;
    patchRows = [{ id: "hana-03" }];
    // 방 한도를 넘은 요청은 기관 한도에 세지 않는다
    overKeys.add(`device:${A}:3`);
    const m = db.calls.length;
    expect((await post({ patch: { led_on: true } }, t)).status).toBe(429);
    expect(db.calls.slice(m).some((c) => (c.body as { p_key?: string } | null)?.p_key === `device-inst:${A}`)).toBe(false);
    overKeys.clear();
    // 펌프 잠금은 구버전 테스트 모드 쿠키로 풀리지 않는다
    process.env.EDU_PUMP_LOCK = "1";
    const locked = await device.POST(req("/api/v2/device", { method: "POST", body: { patch: { led_on: true } }, headers: { "x-room-token": t, cookie: "dg_tm=9999999999999.abc" } }));
    expect((await locked.json()).error).toBe("PUMP_LOCKED");
    delete process.env.EDU_PUMP_LOCK;
  } finally {
    db.restore();
  }
});

test("v2 점수·측정값: 기관·방은 토큰에서, 몸통의 방 번호는 무시", async () => {
  const { auth, score, readings } = await routes();
  const db = fakeDb((c) => {
    if (c.path.startsWith("/rest/v1/room_scores")) return [{ val_acc: 0.9, samples: 10 }];
    if (c.path.startsWith("/rest/v1/devices")) return [{ id: "dule-01" }];
  });
  try {
    const t = auth.signRoomToken(B, 1);
    const r = await score.POST(req("/api/v2/score", { method: "POST", body: { room: 7, valAccPct: 90, samples: 10 }, headers: { "x-room-token": t } }));
    expect(await r.json()).toEqual({ posted: true });
    const write = db.calls.find((c) => c.method === "POST" && c.path.startsWith("/rest/v1/room_scores"))!;
    expect(write.body).toEqual([{ institution_id: B, room: 1, val_acc: 0.9, samples: 10 }]);
    expect((await score.POST(req("/api/v2/score", { method: "POST", body: { valAccPct: 90, samples: 10 } }))).status).toBe(401);
    const g = await readings.GET(req("/api/v2/readings", { headers: { "x-room-token": t } }));
    expect(g.status).toBe(200);
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/devices"))!.path).toContain(`institution_id=eq.${B}&room=eq.1`);
    // 기관 방 수가 3으로 줄어든 뒤 남은 5번 방 토큰은 거절
    expect((await readings.GET(req("/api/v2/readings", { headers: { "x-room-token": auth.signRoomToken(B, 5) } }))).status).toBe(401);
  } finally {
    db.restore();
  }
});

test("v2 선생님: 로그인 없으면 401, 다른 기관 자리 코드·초기화는 403, 초기화는 우리 기관만", async () => {
  const { auth, codes, reset, opsInst } = await routes();
  const USER = "10000000-0000-4000-8000-00000000000a";
  const db = fakeDb((c, url, headers) => {
    if (url.pathname === "/auth/v1/user")
      return headers.get("authorization") === "Bearer teacher-a-token-xxxxxxxxxxxx" ? { id: USER, email: "a@x.kr" } : new Response("{}", { status: 401 });
    if (url.pathname === "/rest/v1/memberships") return [{ institution_id: A, role: "teacher" }];
    if (url.pathname === "/rest/v1/operators") return [];
  });
  const bearer = { authorization: "Bearer teacher-a-token-xxxxxxxxxxxx" };
  try {
    expect((await codes.GET(req(`/api/v2/teacher/codes?institution=${A}`))).status).toBe(401);
    expect((await codes.GET(req(`/api/v2/teacher/codes?institution=${A}`, { headers: { authorization: "Bearer someone-else-token-xxxxxxxx" } }))).status).toBe(401);
    expect((await codes.GET(req(`/api/v2/teacher/codes?institution=${B}`, { headers: bearer }))).status).toBe(403);
    const ok = await codes.GET(req(`/api/v2/teacher/codes?institution=${A}`, { headers: bearer }));
    const sheet = await ok.json();
    expect(sheet.codes).toHaveLength(25);
    expect(sheet.codes[4]).toEqual({ room: 5, code: auth.seatCode(A, 5) });

    const post = (body: unknown) => reset.POST(req("/api/v2/teacher/reset", { method: "POST", body, headers: bearer }));
    expect((await post({ institution: B, confirm: "RESET" })).status).toBe(403);
    expect((await post({ institution: A })).status).toBe(400);
    const n = db.calls.length;
    expect((await post({ institution: A, confirm: "RESET" })).status).toBe(200);
    const writes = db.calls.slice(n).filter((c) => c.method === "DELETE" || c.method === "PATCH");
    expect(writes).toHaveLength(4);
    for (const w of writes) expect(w.path).toContain(`institution_id=eq.${A}`);
    expect(writes.find((w) => w.method === "PATCH")!.body).toMatchObject({ auto_on: false, light_th: 40, hum_th: 70, soil_th: 40 });

    expect((await opsInst.POST(req("/api/v2/ops/institutions", { method: "POST", body: { code: "sete", name: "세종" }, headers: bearer }))).status).toBe(403);
  } finally {
    db.restore();
  }
});
