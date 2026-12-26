import { test, expect } from "@playwright/test";
import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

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

// 이 파일 안에서만 켠다. 같은 작업자에서 뒤에 도는 구버전 시험(auto·pump-lock)은 SFL_SUPABASE_URL 이 있으면
// 구버전 /api/device 가 꺼진 배포로 보여 410 을 받는다(H5)
const ENV = { SFL_SUPABASE_URL: "http://db.test", SFL_SUPABASE_SERVICE_KEY: "service-key-for-tests", SFL_ROOM_SECRET: "x".repeat(40) };
const savedEnv = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
test.beforeAll(() => Object.assign(process.env, ENV));
test.afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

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
      } else if (c.method !== "GET" && url.pathname.startsWith("/rest/v1/") && !url.pathname.includes("/rpc/") && !new Headers(init?.headers).get("prefer")?.includes("return=representation"))
        return new Response(null, { status: c.method === "POST" ? 201 : 204 }); // PostgREST 기본값(return=minimal)은 본문이 비어 있다
      else out = [];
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
  opsKits: await import("../app/api/v2/ops/kits/route"),
  battle: await import("../app/api/v2/battle/route"),
  invitations: await import("../app/api/v2/admin/invitations/route"),
  members: await import("../app/api/v2/admin/members/route"),
  accept: await import("../app/api/v2/invitations/accept/route"),
  testMode: await import("../app/api/v2/teacher/test-mode/route"),
  water: await import("../app/api/v2/teacher/water/route"),
  classHours: await import("../app/api/v2/teacher/class-hours/route"),
  tuneLimit: await import("../app/api/v2/teacher/tune-limit/route"),
  kit: await import("../app/api/v2/kit/route"),
  progress: await import("../app/api/v2/progress/route"),
  overview: await import("../app/api/v2/teacher/overview/route"),
  care: await import("../app/api/v2/teacher/care/route"),
  prep: await import("../app/api/v2/teacher/prep/route"),
  survey: await import("../app/api/v2/teacher/survey/route"),
  assessment: await import("../app/api/v2/assessment/route"),
  assessSum: await import("../app/api/v2/teacher/assessment/route"),
  assessCsv: await import("../app/api/v2/teacher/assessment/csv/route"),
  growth: await import("../app/api/v2/teacher/growth/route"),
  growthReport: await import("../app/api/v2/teacher/growth/report/route"),
  classRun: await import("../app/api/v2/teacher/class-run/route"),
  growthLib: await import("../lib/server/v2/growth"),
  review: await import("../app/api/v2/review/route"),
  myReport: await import("../app/api/v2/report/route"),
});

// 로그인 흉내: 토큰 → 사용자, 사용자 → 소속. 운영자는 UO
const UA = "10000000-0000-4000-8000-00000000000a"; // 하나중 선생님
const UAD = "10000000-0000-4000-8000-0000000000ad"; // 하나중 담당자
const UB = "10000000-0000-4000-8000-00000000000b"; // 두리초 담당자
const UO = "10000000-0000-4000-8000-0000000000ff"; // 운영자
const PEOPLE: Record<string, { id: string; email: string; m: { institution_id: string; role: string }[] }> = {
  "teacher-a-token-xxxxxxxxxxxx": { id: UA, email: "a@x.kr", m: [{ institution_id: A, role: "teacher" }] },
  "admin-a-token-xxxxxxxxxxxxxx": { id: UAD, email: "ad@x.kr", m: [{ institution_id: A, role: "admin" }] },
  "admin-b-token-xxxxxxxxxxxxxx": { id: UB, email: "b@x.kr", m: [{ institution_id: B, role: "admin" }] },
  "operator-token-xxxxxxxxxxxxx": { id: UO, email: "o@x.kr", m: [] },
};
const bearerOf = (t: string) => ({ authorization: `Bearer ${t}` });

/** 로그인·소속·운영자 요청에 답하고, 나머지는 next 에 넘긴다 */
const staffDb = (next: Handler = () => undefined): Handler => (c, url, headers) => {
  if (url.pathname === "/auth/v1/user") {
    const p = PEOPLE[(headers.get("authorization") ?? "").replace("Bearer ", "")];
    return p ? { id: p.id, email: p.email } : new Response("{}", { status: 401 });
  }
  const who = Object.values(PEOPLE).find((p) => p.id === url.searchParams.get("user_id")?.replace("eq.", ""));
  if (url.pathname === "/rest/v1/memberships" && c.method === "GET") {
    const inst = url.searchParams.get("institution_id")?.replace("eq.", "");
    return (who?.m ?? []).filter((m) => !inst || m.institution_id === inst);
  }
  if (url.pathname === "/rest/v1/operators") return who?.id === UO ? [{ user_id: UO }] : [];
  return next(c, url, headers);
};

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
    // 분당 8에 더해 시간당 40, 하루 200(4자리를 하루 안에 다 넣어 보지 못하게). 셋 다 코드를 보기 전에 센다
    expect(hits.map((c) => c.body)).toEqual([
      { p_key: `seat:${B}:2`, p_window_seconds: 60, p_max: 8 },
      { p_key: `seat:${B}:2:h`, p_window_seconds: 3600, p_max: 40 },
      { p_key: `seat:${B}:2:d`, p_window_seconds: 86400, p_max: 200 },
    ]);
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

test("v2 측정값: 한 방을 화면 둘이 2초마다 불러도(분당 60회) 막히지 않고, 한도를 넘으면 429", async () => {
  const { auth, readings } = await routes();
  // 요청 제한 함수(rate_limit)처럼 열쇠마다 센다. 같은 1분 창 안이라고 본다
  const count: Record<string, number> = {};
  const db = fakeDb((c) => {
    if (c.path === "/rest/v1/rpc/rate_limit") {
      const { p_key, p_max } = c.body as { p_key: string; p_max: number };
      return (count[p_key] = (count[p_key] ?? 0) + 1) > p_max;
    }
    if (c.path.startsWith("/rest/v1/devices")) return [{ id: "hana-03" }];
  });
  try {
    const get = () => readings.GET(req("/api/v2/readings", { headers: { "x-room-token": auth.signRoomToken(A, 3) } }));
    const status: number[] = [];
    for (let i = 0; i < 60; i++) status.push((await get()).status);
    expect(status.filter((s) => s !== 200)).toEqual([]);
    // 다른 방 몫은 따로 센다
    expect(Object.keys(count)).toEqual([`readings:${A}:3`]);
    // 화면이 「급수함」과 「명령이 지워짐」을 가르는 명령 시각(cmd_at)을 함께 읽는다
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/devices"))!.path).toMatch(/select=[^&]*\bcmd_at\b/);
    // 한도는 남아 있다: 훨씬 많이 부르면 429
    for (let i = 0; i < 200; i++) status.push((await get()).status);
    expect(status.at(-1)).toBe(429);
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
    expect(writes[0].method).toBe("PATCH"); // 키트 정지가 지우기보다 먼저
    for (const w of writes) expect(w.path).toContain(`institution_id=eq.${A}`);
    expect(writes.find((w) => w.method === "PATCH")!.body).toMatchObject({ auto_on: false, light_th: 40, hum_th: 70, soil_th: 40 });

    expect((await opsInst.POST(req("/api/v2/ops/institutions", { method: "POST", body: { code: "sete", name: "세종" }, headers: bearer }))).status).toBe(403);
  } finally {
    db.restore();
  }
});

test("A-01·FR-R3-04 초대: 담당자·운영자만, 해시만 저장, 계정 있으면 로그인 링크, 이미 소속이면 409, 취소는 우리 기관만", async () => {
  const { invitations } = await routes();
  let inviteStatus = 200;
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/rpc/institution_members") return [{ user_id: UA, email: "a@x.kr", role: "teacher" }];
    if (url.pathname === "/rest/v1/invitations" && c.method === "POST") return [{ id: "inv-1", email: "new@x.kr", role: "teacher", expires_at: "2026-11-08T00:00:00Z" }];
    if (url.pathname === "/rest/v1/invitations" && c.method === "DELETE" && url.searchParams.get("id")) return url.searchParams.get("institution_id") === `eq.${A}` ? [{ id: "inv-1" }] : [];
    if (url.pathname === "/auth/v1/invite") return new Response("{}", { status: inviteStatus });
    if (url.pathname === "/auth/v1/otp") return {};
  }));
  const post = (token: string, body: unknown) => invitations.POST(req("/api/v2/admin/invitations", { method: "POST", body, headers: bearerOf(token) }));
  try {
    expect((await invitations.POST(req("/api/v2/admin/invitations", { method: "POST", body: { institution: A, email: "n@x.kr", role: "teacher" } }))).status).toBe(401);
    expect((await post("teacher-a-token-xxxxxxxxxxxx", { institution: A, email: "n@x.kr", role: "teacher" })).status).toBe(403); // 선생님 ×
    expect((await post("admin-b-token-xxxxxxxxxxxxxx", { institution: A, email: "n@x.kr", role: "teacher" })).status).toBe(403); // 남의 기관
    expect((await post("admin-a-token-xxxxxxxxxxxxxx", { institution: A, email: "not-an-email", role: "teacher" })).status).toBe(400);
    expect((await post("admin-a-token-xxxxxxxxxxxxxx", { institution: A, email: "n@x.kr", role: "owner" })).status).toBe(400);
    expect((await (await post("admin-a-token-xxxxxxxxxxxxxx", { institution: A, email: "A@X.kr", role: "teacher" })).json()).error).toBe("ALREADY_MEMBER");

    const n = db.calls.length;
    const r = await post("admin-a-token-xxxxxxxxxxxxxx", { institution: A, email: " New@X.kr ", role: "teacher" });
    expect(r.status).toBe(201);
    const out = await r.json();
    expect(out.mailed).toBe(true);
    const token = new URL(out.link).searchParams.get("invite")!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const calls = db.calls.slice(n);
    const ins = calls.find((c) => c.method === "POST" && c.path.startsWith("/rest/v1/invitations"))!;
    expect(ins.body).toMatchObject({ institution_id: A, email: "new@x.kr", role: "teacher", created_by: UAD });
    expect((ins.body as { token_hash: string }).token_hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(JSON.stringify(calls.filter((c) => c.path.startsWith("/rest/")))).not.toContain(token); // 원문은 DB 로 안 감
    expect(calls.find((c) => c.method === "DELETE")!.path).toContain(`institution_id=eq.${A}&email=eq.new@x.kr&accepted_at=is.null`); // 다시 보내기
    expect(calls.find((c) => c.path.startsWith("/auth/v1/invite"))!.path).toBe(`/auth/v1/invite?redirect_to=${ORIGIN}/t?invite=${token}`);

    inviteStatus = 422; // 이미 계정이 있는 이메일 → 로그인 링크
    const m = db.calls.length;
    expect((await post("operator-token-xxxxxxxxxxxxx", { institution: A, email: "first-admin@x.kr", role: "admin" })).status).toBe(201); // 운영자 ○
    expect(db.calls.slice(m).find((c) => c.path.startsWith("/auth/v1/otp"))!.body).toEqual({ email: "first-admin@x.kr", create_user: false });

    const del = (token: string, inst: string) => invitations.DELETE(req("/api/v2/admin/invitations", { method: "DELETE", body: { institution: inst, id: "00000000-0000-4000-8000-000000000001" }, headers: bearerOf(token) }));
    expect((await del("admin-a-token-xxxxxxxxxxxxxx", A)).status).toBe(200);
    expect((await del("admin-b-token-xxxxxxxxxxxxxx", B)).status).toBe(404); // 우리 기관 초대가 아님
    expect((await del("teacher-a-token-xxxxxxxxxxxx", A)).status).toBe(403);
  } finally {
    db.restore();
  }
});

test("FR-R3-04 초대 수락: 로그인한 이메일·토큰 해시를 DB 함수 한 번으로, 틀리면 404", async () => {
  const { accept } = await routes();
  const good = "a".repeat(43);
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/rpc/accept_invitation")
      return (c.body as { p_token_hash: string }).p_token_hash === createHash("sha256").update(good).digest("hex") ? A : null;
  }));
  const post = (body: unknown, h: Record<string, string> = bearerOf("teacher-a-token-xxxxxxxxxxxx")) =>
    accept.POST(req("/api/v2/invitations/accept", { method: "POST", body, headers: h }));
  try {
    expect((await post({ token: good }, {})).status).toBe(401);
    expect((await post({ token: "short" })).status).toBe(404);
    expect((await post({ token: "b".repeat(43) })).status).toBe(404);
    const ok = await post({ token: good });
    expect(await ok.json()).toEqual({ institution: { id: A, code: "hana", name: "하나중" } });
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/rpc/accept_invitation"))!.body).toMatchObject({ p_user: UA, p_email: "a@x.kr" });
  } finally {
    db.restore();
  }
});

test("AD_01 목록·내보내기: 담당자·운영자만, 마지막 담당자는 409 LAST_ADMIN, 우리 기관 소속만 지움", async () => {
  const { members } = await routes();
  let lastAdmin = false;
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/rpc/institution_members") return [{ user_id: UAD, email: "ad@x.kr", role: "admin" }];
    if (url.pathname === "/rest/v1/memberships" && c.method === "DELETE")
      return lastAdmin ? new Response(JSON.stringify({ code: "P0001", message: "last admin" }), { status: 400 }) : [{ user_id: UA }];
  }));
  const del = (token: string, body: unknown) => members.DELETE(req("/api/v2/admin/members", { method: "DELETE", body, headers: bearerOf(token) }));
  try {
    expect((await members.GET(req(`/api/v2/admin/members?institution=${A}`, { headers: bearerOf("teacher-a-token-xxxxxxxxxxxx") }))).status).toBe(403);
    const list = await (await members.GET(req(`/api/v2/admin/members?institution=${A}`, { headers: bearerOf("admin-a-token-xxxxxxxxxxxxxx") }))).json();
    expect(list.members).toHaveLength(1);
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/invitations"))!.path).toContain(`institution_id=eq.${A}&accepted_at=is.null`);

    expect((await del("teacher-a-token-xxxxxxxxxxxx", { institution: A, userId: UA })).status).toBe(403);
    expect((await del("admin-b-token-xxxxxxxxxxxxxx", { institution: A, userId: UA })).status).toBe(403);
    const n = db.calls.length;
    expect((await del("admin-a-token-xxxxxxxxxxxxxx", { institution: A, userId: UA })).status).toBe(200);
    expect(db.calls.slice(n).find((c) => c.method === "DELETE")!.path).toContain(`user_id=eq.${UA}&institution_id=eq.${A}`);
    expect((await del("operator-token-xxxxxxxxxxxxx", { institution: A, userId: UA })).status).toBe(200); // 운영자 ○
    lastAdmin = true;
    const r = await del("admin-a-token-xxxxxxxxxxxxxx", { institution: A, userId: UAD }); // 자기 자신, 담당자 한 명
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe("LAST_ADMIN");
  } finally {
    db.restore();
  }
});

test("TC_08 테스트 모드: 로그인으로 켬, 쿠키 PC 의 점수·대결은 실습 DB 에 안 씀, 시연 키트는 소속 선생님만, 내보내면 꺼짐", async () => {
  const { auth, testMode, score, battle, readings, device } = await routes();
  let removed = false;
  const db = fakeDb((c, url, headers) => {
    if (removed && url.pathname === "/rest/v1/memberships") return [];
    if (url.pathname === "/rest/v1/devices" && c.method === "GET") return [{ id: "hana-00", pump_at: null }];
    if (url.pathname === "/rest/v1/devices" && c.method === "PATCH") return [{ id: "hana-00" }];
    if (url.pathname === "/rest/v1/sensor_readings") return [{ created_at: new Date().toISOString() }];
    return staffDb()(c, url, headers);
  });
  try {
    const on = (token?: string) => testMode.POST(req("/api/v2/teacher/test-mode", { method: "POST", body: { institution: A, on: true }, headers: token ? bearerOf(token) : {} }));
    expect((await on()).status).toBe(401);
    expect((await on("admin-b-token-xxxxxxxxxxxxxx")).status).toBe(403);
    const r = await on("teacher-a-token-xxxxxxxxxxxx");
    expect(r.status).toBe(200);
    const set = r.headers.get("set-cookie")!;
    expect(set).toMatch(/^sfl_tm=tm\./);
    expect(set).toContain("HttpOnly");
    expect(set).toContain("Path=/api/v2");
    expect(set).toContain(`Max-Age=${12 * 3600}`);
    const cookie = { cookie: set.split(";")[0] };
    expect(auth.readTestMode(cookie.cookie.slice("sfl_tm=".length))).toMatchObject({ institutionId: A, userId: UA });

    expect(await (await testMode.GET(req("/api/v2/teacher/test-mode", { headers: cookie }))).json()).toMatchObject({ on: true, code: "hana" });
    expect(await (await testMode.GET(req("/api/v2/teacher/test-mode"))).json()).toEqual({ on: false });

    // 방 토큰이 함께 와도 테스트 모드가 먼저 — 점수·대결은 검사만 하고 안 씀
    const both = { ...cookie, "x-room-token": auth.signRoomToken(A, 4) };
    const n = db.calls.length;
    expect(await (await score.POST(req("/api/v2/score", { method: "POST", body: { valAccPct: 99, samples: 10 }, headers: both }))).json()).toEqual({ posted: false, test: true });
    const preds = { leaf: Array(10).fill({ cls: "healthy", hold: true }), ripeness: Array(9).fill({ cls: "ripe", hold: true }) };
    const b = await (await battle.POST(req("/api/v2/battle", { method: "POST", body: preds, headers: both }))).json();
    expect(b).toMatchObject({ saved: false, best: false, test: true });
    expect(db.calls.slice(n).some((c) => /room_scores|battle_scores/.test(c.path))).toBe(false);
    expect((await score.POST(req("/api/v2/score", { method: "POST", body: { valAccPct: 101, samples: 10 }, headers: cookie }))).status).toBe(400);

    // 측정값·키트 명령은 시연 방(0번) 키트로, 소속 선생님은 펌프 잠금도 넘음(구버전 테스트 모드와 같은 예외)
    await readings.GET(req("/api/v2/readings", { headers: cookie }));
    expect(db.calls.filter((c) => c.path.startsWith("/rest/v1/devices")).at(-1)!.path).toContain(`institution_id=eq.${A}&room=eq.0`);
    process.env.EDU_PUMP_LOCK = "1";
    const dv = await device.POST(req("/api/v2/device", { method: "POST", body: { patch: { led_on: true } }, headers: cookie }));
    expect(dv.status).toBe(200);
    expect(db.calls.filter((c) => c.method === "PATCH").at(-1)!.path).toContain("room=eq.0");

    // 운영자가 켠 테스트 모드는 키트 명령 ×(부록 2-2)
    const opCookie = { cookie: `sfl_tm=${auth.signTestMode(A, UO)}` };
    expect((await device.POST(req("/api/v2/device", { method: "POST", body: { patch: { led_on: true } }, headers: opCookie }))).status).toBe(403);
    delete process.env.EDU_PUMP_LOCK;

    // 정답 채우기는 쿠키가 살아 있을 때만
    expect((await testMode.POST(req("/api/v2/teacher/test-mode", { method: "POST", body: { fill: true } }))).status).toBe(403);
    expect(Object.keys((await (await testMode.POST(req("/api/v2/teacher/test-mode", { method: "POST", body: { fill: true }, headers: cookie }))).json()).answers).length).toBeGreaterThan(0);

    // 내보낸 선생님의 쿠키는 남은 시간이 있어도 통하지 않는다(방 토큰이 없으면 401)
    removed = true;
    expect((await score.POST(req("/api/v2/score", { method: "POST", body: { valAccPct: 90, samples: 10 }, headers: cookie }))).status).toBe(401);
    // 위조·남의 비밀로 만든 쿠키도 ×
    expect(auth.readTestMode(auth.signTestMode(A, UA).replace(`.${A}.`, `.${B}.`))).toBeNull();
    // 끄기는 로그인 없이, 쿠키를 지운다
    const off = await testMode.POST(req("/api/v2/teacher/test-mode", { method: "POST", body: { on: false } }));
    expect(off.headers.get("set-cookie")).toMatch(/^sfl_tm=; Path=\/api\/v2; Max-Age=0/);
  } finally {
    delete process.env.EDU_PUMP_LOCK;
    db.restore();
  }
});

test("TC_07 선생님 물 주기: 우리 기관 선생님·담당자만, 펌프 잠금과 별개, 꺼진 키트·pump_at 쿨다운 거절", async () => {
  const { water } = await routes();
  let age = 5_000;
  let cooled = true;
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/devices" && c.method === "GET") return [{ id: "hana-03", pump_at: new Date(Date.now() - 20_000).toISOString() }];
    if (url.pathname === "/rest/v1/devices" && c.method === "PATCH") return cooled ? [{ id: "hana-03", pump_on: true }] : [];
    if (url.pathname === "/rest/v1/sensor_readings") return [{ created_at: new Date(Date.now() - age).toISOString() }];
  }));
  const post = (token: string, body: unknown) => water.POST(req("/api/v2/teacher/water", { method: "POST", body, headers: bearerOf(token) }));
  try {
    expect((await water.POST(req("/api/v2/teacher/water", { method: "POST", body: { institution: A, room: 3 } }))).status).toBe(401);
    expect((await post("admin-b-token-xxxxxxxxxxxxxx", { institution: A, room: 3 })).status).toBe(403);
    expect((await post("operator-token-xxxxxxxxxxxxx", { institution: A, room: 3 })).status).toBe(403); // 운영자 ×
    PEOPLE["operator-token-xxxxxxxxxxxxx"].m = [{ institution_id: A, role: "teacher" }];
    expect((await post("operator-token-xxxxxxxxxxxxx", { institution: A, room: 3 })).status).toBe(403); // 그 기관 소속 운영자도 ×
    PEOPLE["operator-token-xxxxxxxxxxxxx"].m = [];
    expect((await post("teacher-a-token-xxxxxxxxxxxx", { institution: A, room: 26 })).status).toBe(400);
    process.env.EDU_PUMP_LOCK = "1"; // 학생 잠금이 켜져 있어도 선생님 물 주기는 된다
    const n = db.calls.length;
    expect(await (await post("teacher-a-token-xxxxxxxxxxxx", { institution: A, room: 3 })).json()).toEqual({ ok: true, kit: "hana-03" });
    const patch = db.calls.slice(n).find((c) => c.method === "PATCH")!;
    expect(patch.body).toEqual({ pump_on: true });
    expect(patch.path).toContain(`institution_id=eq.${A}&room=eq.3`);
    expect(patch.path).toMatch(/or=\(pump_at\.is\.null,pump_at\.lt\."[^"]+"\)/);
    expect((await post("admin-a-token-xxxxxxxxxxxxxx", { institution: A, room: 0 })).status).toBe(200); // 시연 방도
    cooled = false;
    const cd = await post("teacher-a-token-xxxxxxxxxxxx", { institution: A, room: 3 });
    expect(cd.status).toBe(429);
    const wait = (await cd.json()).waitMs;
    expect(wait).toBeGreaterThan(30_000);
    expect(wait).toBeLessThanOrEqual(35_000);
    age = 180_000;
    const m = db.calls.length;
    expect((await (await post("teacher-a-token-xxxxxxxxxxxx", { institution: A, room: 3 })).json()).error).toBe("BOARD_OFF");
    expect(db.calls.slice(m).some((c) => c.method === "PATCH")).toBe(false);
  } finally {
    delete process.env.EDU_PUMP_LOCK;
    db.restore();
  }
});

test("P1 키트 인증: 키트 이름+비밀 키, 해시만 저장, 측정값은 그 키트로만, 만료 명령은 꺼진 것으로, ACK 는 명령 ID 가 같을 때만", async () => {
  const { kit, opsKits } = await routes();
  const key = "k".repeat(43);
  const hash = createHash("sha256").update(key).digest("hex");
  let cmdAt: string | null = new Date(Date.now() - 10_000).toISOString();
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/kit_keys" && c.method === "GET") return url.searchParams.get("device_id") === "eq.hana-03" ? [{ device_id: "hana-03", key_hash: hash }] : [];
    if (url.pathname === "/rest/v1/devices" && c.method === "GET")
      return [{ id: "hana-03", institution_id: A, room: 3, pump_on: true, probe_pin: 23, led_on: false, cmd_at: cmdAt }];
    if (url.pathname === "/rest/v1/devices" && c.method === "PATCH" && url.searchParams.get("cmd_at")) return url.searchParams.get("cmd_at") === `eq.${cmdAt}` ? [{ id: "hana-03" }] : [];
  }));
  const kitReq = (method: string, body?: unknown, auth = `Kit hana-03.${key}`) =>
    new NextRequest(`${ORIGIN}/api/v2/kit`, { method, headers: { authorization: auth, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  try {
    expect((await kit.GET(kitReq("GET", undefined, ""))).status).toBe(401);
    expect((await kit.GET(kitReq("GET", undefined, `Kit hana-03.${"x".repeat(43)}`))).status).toBe(401);
    expect((await kit.GET(kitReq("GET", undefined, `Kit dule-01.${key}`))).status).toBe(401); // 다른 키트 이름에 같은 키
    const st = await (await kit.GET(kitReq("GET"))).json();
    expect(st).toMatchObject({ pump_on: true, probe_pin: 23, cmd: cmdAt });
    expect(Date.parse(st.cmdExpiresAt) - Date.parse(cmdAt!)).toBe(120_000);
    cmdAt = new Date(Date.now() - 180_000).toISOString(); // 2분 지난 명령
    expect(await (await kit.GET(kitReq("GET"))).json()).toMatchObject({ pump_on: false, probe_pin: null });

    // 측정값: 키트 이름은 머리글에서, 몸통의 device_id·institution_id 는 버린다. 브라우저가 아니라 출처 검사 없음
    const n = db.calls.length;
    expect((await kit.POST(kitReq("POST", { device_id: "dule-01", institution_id: B, temp: 21.5, soil: 40, pump_ran: false }))).status).toBe(201);
    expect(db.calls.slice(n).find((c) => c.method === "POST" && c.path.startsWith("/rest/v1/sensor_readings"))!.body).toEqual({ device_id: "hana-03", temp: 21.5, soil: 40, pump_ran: false });
    expect((await kit.POST(kitReq("POST", { soil: 40.5 }))).status).toBe(400);
    expect((await kit.POST(kitReq("POST", { temp: "hot" }))).status).toBe(400);

    // ACK: 지금 명령 ID 와 같을 때만, 끄는 값만
    expect(await (await kit.PATCH(kitReq("PATCH", { cmd: cmdAt, pump_on: false }))).json()).toEqual({ acked: true });
    expect(db.calls.filter((c) => c.method === "PATCH").at(-1)!.path).toContain(`devices?id=eq.hana-03&cmd_at=eq.${cmdAt}`);
    expect(await (await kit.PATCH(kitReq("PATCH", { cmd: "2026-01-01T00:00:00Z", pump_on: false }))).json()).toEqual({ acked: false });
    expect((await kit.PATCH(kitReq("PATCH", { cmd: cmdAt, pump_on: true }))).status).toBe(400);
    expect((await kit.PATCH(kitReq("PATCH", { cmd: cmdAt, pump_on: false, led_on: true }))).status).toBe(400);

    // O-02 키 발급: 운영자만, 원문은 응답에 한 번, DB 에는 해시만
    const issue = (token: string) => opsKits.PATCH(req("/api/v2/ops/kits", { method: "PATCH", body: { id: "hana-03", newKey: true }, headers: bearerOf(token) }));
    expect((await issue("admin-a-token-xxxxxxxxxxxxxx")).status).toBe(403);
    const m = db.calls.length;
    const issued = await (await issue("operator-token-xxxxxxxxxxxxx")).json();
    expect(issued.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const saved = db.calls.slice(m).find((c) => c.path.startsWith("/rest/v1/kit_keys"))!;
    expect(saved.body).toMatchObject({ device_id: "hana-03", key_hash: createHash("sha256").update(issued.key).digest("hex") });
    expect(JSON.stringify(saved.body)).not.toContain(issued.key);
  } finally {
    db.restore();
  }
});

test("H5 구버전 /api/device·/api/score: 신버전 DB 가 설정된 배포에서는 꺼짐, 구버전 배포는 EDU_LEGACY_WRITES=off 로 끔", async () => {
  const { legacyWritesOff } = await import("../lib/rateLimit");
  const keep = process.env.SFL_SUPABASE_URL;
  try {
    expect(legacyWritesOff()).toBe(true); // 이 시험은 SFL_SUPABASE_URL 을 넣고 돈다
    delete process.env.SFL_SUPABASE_URL;
    expect(legacyWritesOff()).toBe(false); // 구버전 배포(동결, 부록 8)는 그대로
    process.env.EDU_LEGACY_WRITES = "off";
    expect(legacyWritesOff()).toBe(true);
  } finally {
    process.env.SFL_SUPABASE_URL = keep;
    delete process.env.EDU_LEGACY_WRITES;
  }
  // 두 라우트가 맨 앞에서 이 판정으로 410 을 돌려주는지(라우트는 @/ 경로라 Node 에서 직접 못 부른다 — test-mode-fill 주석)
  for (const f of ["app/api/device/route.ts", "app/api/score/route.ts"]) {
    const src = readFileSync(f, "utf-8");
    const body = src.slice(src.indexOf("export async function POST"));
    expect(body.indexOf("legacyWritesOff()")).toBeGreaterThan(0);
    expect(body.indexOf("legacyWritesOff()")).toBeLessThan(body.indexOf("sameOrigin(req)"));
    expect(body).toContain('"MOVED_TO_V2" }, { status: 410 }');
  }
  // 구버전 DB 에 쓰는 나머지 셋(대결·초기화·검토 시간)도 POST 첫 줄에서 꺼진다. 신버전 배포에 EDU_* 가 잘못 들어가도 기본 비밀번호(4300)로 열리지 않게
  for (const f of ["app/api/battle/route.ts", "app/api/reset/route.ts", "app/api/tune-limit/route.ts"]) {
    const post = readFileSync(f, "utf-8").split("export async function POST")[1];
    expect(post.split("\n")[1]).toContain("if (legacyWritesOff()) return");
  }
});

const PROGRESS = { steps: { weather: true, ai: false, sensor: false, auto: false }, at: "weather", trial: null };
const TEACHER = bearerOf("teacher-a-token-xxxxxxxxxxxx");

test("progress: 토큰 없으면 BAD_TOKEN 401", async () => {
  const { progress } = await routes();
  const db = fakeDb();
  try {
    const r = await progress.POST(req("/api/v2/progress", { method: "POST", body: PROGRESS }));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "BAD_TOKEN" });
  } finally { db.restore(); }
});

test("progress: 잘못된 steps·at·trial 은 BAD_PROGRESS 400", async () => {
  const { progress, auth } = await routes();
  const db = fakeDb();
  try {
    for (const body of [null, { ...PROGRESS, steps: [] }, { ...PROGRESS, steps: { ...PROGRESS.steps, ai: 1 } }, { ...PROGRESS, at: "other" }, { ...PROGRESS, trial: undefined }, { ...PROGRESS, trial: "other" }]) {
      const r = await progress.POST(req("/api/v2/progress", { method: "POST", body, headers: { "x-room-token": auth.signRoomToken(A, 3) } }));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "BAD_PROGRESS" });
    }
    expect(db.calls.some((c) => c.path.startsWith("/rest/v1/room_progress"))).toBe(false);
  } finally { db.restore(); }
});

test("progress: 토큰의 기관·방·KST 오늘로만 upsert, 방마다 분당 30회", async () => {
  const { progress, auth } = await routes();
  let prefer: string | null = null;
  const db = fakeDb((c, url, headers) => {
    if (url.pathname === "/rest/v1/room_progress") prefer = headers.get("prefer");
  });
  try {
    const r = await progress.POST(req("/api/v2/progress", {
      method: "POST", headers: { "x-room-token": auth.signRoomToken(A, 3) },
      body: { ...PROGRESS, institution: B, institution_id: B, room: 9, session_date: "2000-01-01", at_since: "2000-01-01" },
    }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, run: 1 });
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/room_progress"))?.body).toEqual({
      institution_id: A, room: 3, session_date: auth.today(), run: 1, ...PROGRESS.steps, at: "weather", trial: null,
    });
    expect(prefer).toBe("resolution=merge-duplicates");
    expect(db.calls.find((c) => c.path.endsWith("rate_limit"))?.body).toEqual({ p_key: `progress:${A}:3`, p_window_seconds: 60, p_max: 30 });
  } finally { db.restore(); }
});

test("progress: 테스트 모드는 검사만 하고 시연 방에 저장하지 않음", async () => {
  const { progress, auth } = await routes();
  const db = fakeDb(staffDb());
  try {
    const headers = { cookie: `sfl_tm=${auth.signTestMode(A, UA)}`, "x-room-token": auth.signRoomToken(A, 3) };
    expect(await (await progress.POST(req("/api/v2/progress", { method: "POST", body: PROGRESS, headers }))).json()).toEqual({ ok: true, test: true });
    expect((await progress.POST(req("/api/v2/progress", { method: "POST", body: { ...PROGRESS, at: "other" }, headers }))).status).toBe(400);
    expect(db.calls.some((c) => c.path.startsWith("/rest/v1/room_progress"))).toBe(false);
  } finally { db.restore(); }
});

test("overview: 로그인 없으면 401, 남의 기관이면 403, 기관 ID 오류는 400", async () => {
  const { overview } = await routes();
  const db = fakeDb(staffDb());
  try {
    const r = await overview.GET(req(`/api/v2/teacher/overview?institution=${A}`));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "NOT_SIGNED_IN" });
    expect((await overview.GET(req(`/api/v2/teacher/overview?institution=${B}`, { headers: TEACHER }))).status).toBe(403);
    expect(await (await overview.GET(req("/api/v2/teacher/overview?institution=bad", { headers: TEACHER }))).json()).toEqual({ error: "BAD_INSTITUTION" });
  } finally { db.restore(); }
});

test("overview: 0~방 수가 빠짐없이 나오고 오늘 진행·최신값·점수를 합침, 운영자도 조회", async () => {
  const { overview, auth } = await routes();
  const stamp = new Date().toISOString();
  const p = { session_date: auth.today(), ...PROGRESS.steps, at: "weather", at_since: stamp, trial: "kit", updated_at: stamp };
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/devices") return [{ id: "hana-00", room: 0 }, { id: "hana-03", room: 3 }, { id: "hana-26", room: 26 }];
    if (url.pathname === "/rest/v1/rpc/latest_readings") return [{ device_id: "hana-03", temp: 21.5, hum: 50, soil: null, light: 40, created_at: stamp }];
    if (url.pathname === "/rest/v1/room_progress") return [{ room: 0, ...p }, { room: 3, ...p }, { room: 4, ...p, session_date: "2000-01-01" }, { room: 26, ...p }];
    if (url.pathname === "/rest/v1/room_scores") return [{ room: 0, val_acc: 1 }, { room: 3, val_acc: 0.85 }, { room: 26, val_acc: 1 }];
    if (url.pathname === "/rest/v1/battle_scores") return [0, 3, 26].map((room) => ({ room, score: 50, leaf_score: 20, ripe_score: 30 }));
    if (url.pathname === "/rest/v1/assessments") return [{ room: 3, phase: "pre" }];
  }));
  try {
    const r = await overview.GET(req(`/api/v2/teacher/overview?institution=${A}`, { headers: bearerOf("operator-token-xxxxxxxxxxxxx") }));
    expect(r.status).toBe(200);
    const out = await r.json();
    expect(Number.isFinite(Date.parse(out.now))).toBe(true);
    expect(out.rooms.map((r: { room: number }) => r.room)).toEqual(Array.from({ length: 26 }, (_, i) => i));
    expect(out.rooms[0]).toEqual({ room: 0, kit: "hana-00", lastAt: null, latest: null, progress: null, valAcc: null, battle: null, assess: null });
    expect(out.rooms[3]).toEqual({
      room: 3, kit: "hana-03", lastAt: stamp, latest: { temp: 21.5, hum: 50, soil: null, light: 40 },
      progress: { ...PROGRESS.steps, at: "weather", atSince: stamp, trial: "kit", updatedAt: stamp, help: null },
      valAcc: 0.85, battle: { score: 50, leaf: 20, ripe: 30 }, assess: { pre: true, post: false },
    });
    expect(out.rooms[4]).toEqual({ room: 4, kit: null, lastAt: null, latest: null, progress: null, valAcc: null, battle: null, assess: { pre: false, post: false } });
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/assessments"))?.path).toContain(`session_date=eq.${auth.today()}&run=eq.1`);
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/room_progress"))?.path).toContain(`session_date=eq.${auth.today()}&run=eq.1`);
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/room_progress"))?.path).toContain(`session_date=eq.${auth.today()}`);
    expect(db.calls.find((c) => c.path.endsWith("latest_readings"))?.body).toEqual({ p_institution: A });
    expect(db.calls.find((c) => c.path.endsWith("rate_limit"))?.body).toEqual({ p_key: `overview:${A}`, p_window_seconds: 60, p_max: 60 });
  } finally { db.restore(); }
});

test("care: 잘못되거나 빠진 range 는 BAD_RANGE 400", async () => {
  const { care } = await routes();
  const db = fakeDb(staffDb());
  try {
    for (const range of ["", "&range=1d"]) {
      const r = await care.GET(req(`/api/v2/teacher/care?institution=${A}${range}`, { headers: TEACHER }));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "BAD_RANGE" });
    }
  } finally { db.restore(); }
});

for (const [range, bucketMinutes, days] of [["24h", 30, 1], ["7d", 180, 7]] as const) {
  test(`care: ${range} 는 ${bucketMinutes}분 집계, 방 연결·급수 시각·오래된 순서`, async () => {
    const { care } = await routes();
    const early = "2026-11-02T00:00:00Z", late = "2026-11-02T03:00:00Z";
    const db = fakeDb(staffDb((c, url) => {
      if (url.pathname === "/rest/v1/devices") return [{ id: "hana-00", room: 0 }, { id: "hana-03", room: 3 }, { id: "hana-26", room: 26 }];
      if (url.pathname === "/rest/v1/rpc/reading_series") return [
        { device_id: "hana-03", bucket: late, soil: 40, temp: null, hum: 50, pump_ran: true },
        { device_id: "hana-03", bucket: early, soil: 30, temp: 20, hum: null, pump_ran: false },
        { device_id: "hana-00", bucket: early, soil: 10, temp: 20, hum: 30, pump_ran: true },
        { device_id: "hana-26", bucket: early, soil: 90, temp: 20, hum: 30, pump_ran: true },
      ];
    }));
    try {
      const before = Date.now();
      const r = await care.GET(req(`/api/v2/teacher/care?institution=${A}&range=${range}`, { headers: bearerOf("operator-token-xxxxxxxxxxxxx") }));
      expect(r.status).toBe(200);
      const out = await r.json();
      expect(out.range).toBe(range);
      expect(out.bucketMinutes).toBe(bucketMinutes);
      expect(out.rooms.map((r: { room: number }) => r.room)).toEqual(Array.from({ length: 26 }, (_, i) => i));
      expect(out.rooms[3]).toEqual({ room: 3, kit: "hana-03", series: [{ t: early, soil: 30, temp: 20, hum: null }, { t: late, soil: 40, temp: null, hum: 50 }], watered: [late] });
      expect(out.rooms[0].watered).toEqual([early]);
      expect(out.rooms[1]).toEqual({ room: 1, kit: null, series: [], watered: [] });
      const args = db.calls.find((c) => c.path.endsWith("reading_series"))!.body as { p_since: string };
      expect(args).toMatchObject({ p_institution: A, p_bucket_seconds: bucketMinutes * 60 });
      expect(Date.parse(args.p_since)).toBeGreaterThanOrEqual(before - days * 86_400_000);
      expect(Date.parse(args.p_since)).toBeLessThanOrEqual(Date.now() - days * 86_400_000);
      expect(db.calls.find((c) => c.path.endsWith("rate_limit"))?.body).toEqual({ p_key: `care:${A}`, p_window_seconds: 60, p_max: 20 });
    } finally { db.restore(); }
  });
}

for (const name of ["prep", "survey"] as const) {
  test(`${name}: 운영자는 기관 소속이 있어도 GET·POST 403`, async () => {
    const route = (await routes())[name];
    const db = fakeDb(staffDb());
    const person = PEOPLE["operator-token-xxxxxxxxxxxxx"];
    const keep = person.m;
    try {
      for (const memberships of [[], [{ institution_id: A, role: "teacher" }]]) {
        person.m = memberships;
        const headers = bearerOf("operator-token-xxxxxxxxxxxxx");
        expect((await route.GET(req(`/api/v2/teacher/${name}?institution=${A}`, { headers }))).status).toBe(403);
        expect((await route.POST(req(`/api/v2/teacher/${name}`, { method: "POST", headers, body: { institution: A, minutes: 30, intent: 1 } }))).status).toBe(403);
      }
      expect(db.calls.some((c) => /prep_logs|renewal_surveys/.test(c.path))).toBe(false);
    } finally { person.m = keep; db.restore(); }
  });
}

test("prep: 기록이 있으면 내 가장 최근 날짜를 그대로 PATCH", async () => {
  const { prep } = await routes();
  const log = { log_date: "2026-09-03", minutes: 40, note: "준비" };
  const db = fakeDb(staffDb((c, url) => url.pathname === "/rest/v1/prep_logs" ? [{ ...log, ...(c.body as object ?? {}) }] : undefined));
  try {
    expect(await (await prep.GET(req(`/api/v2/teacher/prep?institution=${A}`, { headers: TEACHER }))).json()).toEqual({ log: { logDate: log.log_date, minutes: 40, note: "준비", parts: null } });
    const r = await prep.POST(req("/api/v2/teacher/prep", { method: "POST", headers: TEACHER, body: { institution: A, minutes: 25, note: "수정", user_id: UB, log_date: "2000-01-01" } }));
    expect(await r.json()).toEqual({ log: { logDate: log.log_date, minutes: 25, note: "수정", parts: null } });
    const patch = db.calls.find((c) => c.method === "PATCH")!;
    expect(patch.path).toContain(`institution_id=eq.${A}&user_id=eq.${UA}`);
    expect(patch.path).toContain("log_date=eq.2026-09-03");
    expect(patch.body).toEqual({ minutes: 25, note: "수정", parts: null, updated_at: expect.any(String) });
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/prep_logs"))?.path).toContain("order=log_date.desc&limit=1");
  } finally { db.restore(); }
});

test("prep: 내 기록이 없으면 null, 첫 기록은 KST 오늘 날짜", async () => {
  const { prep, auth } = await routes();
  const db = fakeDb(staffDb((c, url) => url.pathname === "/rest/v1/prep_logs" ? (c.method === "GET" ? [] : [c.body]) : undefined));
  try {
    expect(await (await prep.GET(req(`/api/v2/teacher/prep?institution=${A}`, { headers: TEACHER }))).json()).toEqual({ log: null });
    expect(await (await prep.POST(req("/api/v2/teacher/prep", { method: "POST", headers: TEACHER, body: { institution: A, minutes: 0 } }))).json()).toEqual({ log: { logDate: auth.today(), minutes: 0, note: null, parts: null } });
    expect(db.calls.find((c) => c.method === "POST" && c.path.startsWith("/rest/v1/prep_logs"))?.body).toMatchObject({ institution_id: A, user_id: UA, log_date: auth.today() });
  } finally { db.restore(); }
});

test("prep: 분은 0~600 정수, 메모는 선택 문자열 500자까지", async () => {
  const { prep } = await routes();
  const db = fakeDb(staffDb());
  try {
    for (const minutes of [-1, 601, 1.5, "30"]) {
      const r = await prep.POST(req("/api/v2/teacher/prep", { method: "POST", headers: TEACHER, body: { institution: A, minutes } }));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "BAD_MINUTES" });
    }
    for (const note of [null, 3, "가".repeat(501)]) {
      expect(await (await prep.POST(req("/api/v2/teacher/prep", { method: "POST", headers: TEACHER, body: { institution: A, minutes: 30, note } }))).json()).toEqual({ error: "BAD_NOTE" });
    }
  } finally { db.restore(); }
});

test("survey: intent 는 1~4 정수, reason 은 선택 문자열 1000자까지", async () => {
  const { survey } = await routes();
  const db = fakeDb(staffDb());
  try {
    for (const intent of [0, 5, 1.5, "1", null]) {
      const r = await survey.POST(req("/api/v2/teacher/survey", { method: "POST", headers: TEACHER, body: { institution: A, intent } }));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "BAD_INTENT" });
    }
    for (const reason of [null, 3, "가".repeat(1001)]) {
      expect(await (await survey.POST(req("/api/v2/teacher/survey", { method: "POST", headers: TEACHER, body: { institution: A, intent: 1, reason } }))).json()).toEqual({ error: "BAD_REASON" });
    }
  } finally { db.restore(); }
});

test("survey: 같은 학기 내 응답은 PATCH, role 은 요청 대신 소속에서, createdAt 유지", async () => {
  const { survey } = await routes();
  const { schoolTerm } = await import("../lib/server/v2/term");
  const term = schoolTerm();
  const existing = { id: 7, intent: 2, reason: null, created_at: term.since };
  const db = fakeDb(staffDb((c, url) => url.pathname === "/rest/v1/renewal_surveys" ? [{ ...existing, ...(c.body as object ?? {}) }] : undefined));
  try {
    expect(await (await survey.GET(req(`/api/v2/teacher/survey?institution=${A}`, { headers: TEACHER }))).json()).toEqual({ term: term.term, survey: { intent: 2, reason: null, createdAt: term.since } });
    const r = await survey.POST(req("/api/v2/teacher/survey", { method: "POST", headers: TEACHER, body: { institution: A, intent: 1, reason: "계속", role: "admin", user_id: UB } }));
    expect(await r.json()).toEqual({ term: term.term, survey: { intent: 1, reason: "계속", createdAt: term.since } });
    const patch = db.calls.find((c) => c.method === "PATCH")!;
    expect(patch.path).toContain(`institution_id=eq.${A}&user_id=eq.${UA}`);
    expect(patch.path).toContain(`created_at=gte.${term.since}&created_at=lt.${term.until}`);
    expect(patch.path).toContain("id=eq.7");
    expect(patch.body).toEqual({ role: "teacher", intent: 1, reason: "계속" });
  } finally { db.restore(); }
});

test("survey: 이번 학기 응답 없으면 null, 새 응답에 기관·사용자·소속 역할 저장", async () => {
  const { survey } = await routes();
  const { schoolTerm } = await import("../lib/server/v2/term");
  const stamp = new Date().toISOString();
  const db = fakeDb(staffDb((c, url) => url.pathname === "/rest/v1/renewal_surveys" ? (c.method === "GET" ? [] : [{ id: 8, ...(c.body as object), created_at: stamp }]) : undefined));
  try {
    const headers = bearerOf("admin-a-token-xxxxxxxxxxxxxx");
    expect(await (await survey.GET(req(`/api/v2/teacher/survey?institution=${A}`, { headers }))).json()).toEqual({ term: schoolTerm().term, survey: null });
    expect(await (await survey.POST(req("/api/v2/teacher/survey", { method: "POST", headers, body: { institution: A, intent: 4 } }))).json()).toEqual({ term: schoolTerm().term, survey: { intent: 4, reason: null, createdAt: stamp } });
    expect(db.calls.find((c) => c.method === "POST" && c.path.startsWith("/rest/v1/renewal_surveys"))?.body).toEqual({ institution_id: A, user_id: UAD, role: "admin", intent: 4, reason: null });
  } finally { db.restore(); }
});

test("survey: KST 학기 계산, 1·2월은 전년도 2학기, 3·9월 경계", async () => {
  const { schoolTerm } = await import("../lib/server/v2/term");
  const { auth } = await routes();
  expect(auth.today(new Date("2026-11-02T15:00:00Z"))).toBe("2026-11-03");
  for (const stamp of ["2026-01-15T00:00:00Z", "2026-02-28T14:59:59Z"]) {
    expect(schoolTerm(new Date(stamp))).toEqual({ term: "2025-2", since: "2025-08-31T15:00:00.000Z", until: "2026-02-28T15:00:00.000Z" });
  }
  expect(schoolTerm(new Date("2026-02-28T15:00:00Z"))).toEqual({ term: "2026-1", since: "2026-02-28T15:00:00.000Z", until: "2026-08-31T15:00:00.000Z" });
  expect(schoolTerm(new Date("2026-08-31T14:59:59Z"))).toMatchObject({ term: "2026-1" });
  expect(schoolTerm(new Date("2026-08-31T15:00:00Z"))).toEqual({ term: "2026-2", since: "2026-08-31T15:00:00.000Z", until: "2027-02-28T15:00:00.000Z" });
});

/** 새 API 공통 오류 시험에도 실제 라우트와 같은 요청을 보낸다 */
async function screenRequests() {
  const { auth, progress, overview, care, prep, survey, assessment, assessSum, assessCsv, growth, growthReport } = await routes();
  return [
    () => assessment.GET(req("/api/v2/assessment", { headers: { "x-room-token": auth.signRoomToken(A, 3) } })),
    () => assessment.POST(req("/api/v2/assessment", { method: "POST", headers: { "x-room-token": auth.signRoomToken(A, 3) }, body: { phase: "pre", set: "r4-v1", answers: ANSWERS } })),
    () => assessSum.GET(req(`/api/v2/teacher/assessment?institution=${A}`, { headers: TEACHER })),
    () => assessCsv.GET(req(`/api/v2/teacher/assessment/csv?institution=${A}`, { headers: TEACHER })),
    () => growth.GET(req(`/api/v2/teacher/growth?institution=${A}`, { headers: TEACHER })),
    () => growthReport.GET(req(`/api/v2/teacher/growth/report?institution=${A}`, { headers: TEACHER })),
    () => progress.POST(req("/api/v2/progress", { method: "POST", headers: { "x-room-token": auth.signRoomToken(A, 3) }, body: PROGRESS })),
    () => overview.GET(req(`/api/v2/teacher/overview?institution=${A}`, { headers: TEACHER })),
    () => care.GET(req(`/api/v2/teacher/care?institution=${A}&range=24h`, { headers: TEACHER })),
    () => prep.GET(req(`/api/v2/teacher/prep?institution=${A}`, { headers: TEACHER })),
    () => prep.POST(req("/api/v2/teacher/prep", { method: "POST", headers: TEACHER, body: { institution: A, minutes: 30 } })),
    () => survey.GET(req(`/api/v2/teacher/survey?institution=${A}`, { headers: TEACHER })),
    () => survey.POST(req("/api/v2/teacher/survey", { method: "POST", headers: TEACHER, body: { institution: A, intent: 1 } })),
  ];
}

test("새 API: 요청 제한 초과는 RATE_LIMITED 429, 데이터 쓰기 없음", async () => {
  const requests = await screenRequests();
  const db = fakeDb(staffDb((c, url) => url.pathname === "/rest/v1/rpc/rate_limit" ? true : undefined));
  try {
    for (const send of requests) {
      const r = await send();
      expect(r.status).toBe(429);
      expect(await r.json()).toEqual({ error: "RATE_LIMITED" });
    }
    expect(db.calls.some((c) => /room_progress|room_process|prep_logs|renewal_surveys|assessments/.test(c.path))).toBe(false);
  } finally { db.restore(); }
});

test("기관 조회: 공인 IP 하나를 쓰는 교실 40자리가 1분 안에 세 화면씩 지나가도 막지 않는다", async () => {
  const { GET } = await import("../app/api/v2/institution/route");
  let max = 0;
  const db = fakeDb((c) => { if (c.path === "/rest/v1/rpc/rate_limit") max = (c.body as { p_max: number }).p_max; });
  try {
    expect((await GET(req("/api/v2/institution?code=hana"))).status).toBe(200);
    expect(max).toBeGreaterThanOrEqual(40 * 3);
  } finally { db.restore(); }
});

test("새 API: DB 설정 없음은 NOT_CONFIGURED 503", async () => {
  const requests = await screenRequests();
  const keep = process.env.SFL_SUPABASE_URL;
  const db = fakeDb();
  try {
    delete process.env.SFL_SUPABASE_URL;
    for (const send of requests) {
      const r = await send();
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: "NOT_CONFIGURED" });
    }
    expect(db.calls).toHaveLength(0);
  } finally { process.env.SFL_SUPABASE_URL = keep; db.restore(); }
});

test("progress: 방 토큰 비밀 설정 없음도 NOT_CONFIGURED 503", async () => {
  const { progress } = await routes();
  const keep = process.env.SFL_ROOM_SECRET;
  const db = fakeDb();
  try {
    delete process.env.SFL_ROOM_SECRET;
    const r = await progress.POST(req("/api/v2/progress", { method: "POST", body: PROGRESS }));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "NOT_CONFIGURED" });
    expect(db.calls).toHaveLength(0);
  } finally { process.env.SFL_ROOM_SECRET = keep; db.restore(); }
});

for (const network of [false, true]) {
  test(`새 API: ${network ? "네트워크 연결 실패" : "DB 응답 실패"}는 UPSTREAM_ERROR 502`, async () => {
    const requests = await screenRequests();
    const db = fakeDb(staffDb((c, url) => {
      if (url.pathname === "/rest/v1/rpc/rate_limit") {
        if (network) throw new TypeError("fetch failed");
        return new Response("{}", { status: 500 });
      }
    }));
    try {
      for (const send of requests) {
        const r = await send();
        expect(r.status).toBe(502);
        expect(await r.json()).toEqual({ error: "UPSTREAM_ERROR" });
      }
    } finally { db.restore(); }
  });
}

test("새 API 쓰기: 다른 출처는 BAD_ORIGIN 403", async () => {
  const { progress, prep, survey, assessment } = await routes();
  const db = fakeDb();
  try {
    for (const [route, path] of [[progress, "progress"], [prep, "teacher/prep"], [survey, "teacher/survey"], [assessment, "assessment"]] as const) {
      const r = await route.POST(req(`/api/v2/${path}`, { method: "POST", headers: { origin: "http://evil.test" }, body: {} }));
      expect(r.status).toBe(403);
      expect(await r.json()).toEqual({ error: "BAD_ORIGIN" });
    }
    expect(db.calls).toHaveLength(0);
  } finally { db.restore(); }
});

// ━━━ R4 사전·사후 문항 ━━━
const ANSWERS = [2, 0, 1, 3, 2, 1, 3, 0]; // 모두 정답(서버 KEY 와 같음)
const assessDb = (opts: { run?: number; done?: { phase: string }[]; insert?: unknown[] } = {}) =>
  (c: Call, url: URL) => {
    if (url.pathname === "/rest/v1/institutions" && url.searchParams.get("select") === "assess_run") return [{ assess_run: opts.run ?? 1 }];
    if (url.pathname === "/rest/v1/assessments") return c.method === "GET" ? opts.done ?? [] : opts.insert ?? [{ id: 1 }];
  };

test("assessment: 토큰 없으면 401, 단계·세트·답이 틀리면 400 이고 쓰기 없음", async () => {
  const { assessment, auth } = await routes();
  const db = fakeDb(assessDb());
  try {
    expect((await assessment.GET(req("/api/v2/assessment"))).status).toBe(401);
    const headers = { "x-room-token": auth.signRoomToken(A, 3) };
    const post = (body: unknown) => assessment.POST(req("/api/v2/assessment", { method: "POST", headers, body }));
    expect(await (await post({ phase: "mid", set: "r4-v1", answers: ANSWERS })).json()).toEqual({ error: "BAD_PHASE" });
    expect(await (await post({ phase: "pre", set: "r4-v0", answers: ANSWERS })).json()).toEqual({ error: "BAD_SET" });
    for (const answers of [ANSWERS.slice(1), [...ANSWERS.slice(1), 5], [...ANSWERS.slice(1), 1.5], [...ANSWERS.slice(1), "1"], null]) {
      expect(await (await post({ phase: "pre", set: "r4-v1", answers })).json()).toEqual({ error: "BAD_ANSWERS" });
    }
    expect(db.calls.some((c) => c.method === "POST" && c.path.startsWith("/rest/v1/assessments"))).toBe(false);
  } finally { db.restore(); }
});

test("assessment: 토큰의 기관·방·오늘·기관의 지금 회차로 저장, 채점은 서버가, 같은 회차 두 번째는 409", async () => {
  const { assessment, auth } = await routes();
  let insert: unknown[] = [{ id: 1 }];
  const db = fakeDb((c, url) => assessDb({ run: 3, insert, done: [{ phase: "pre" }] })(c, url));
  try {
    const headers = { "x-room-token": auth.signRoomToken(A, 3) };
    expect(await (await assessment.GET(req("/api/v2/assessment", { headers }))).json()).toEqual({ set: "r4-v1", run: 3, pre: true, post: false });
    expect(db.calls.find((c) => c.method === "GET" && c.path.startsWith("/rest/v1/assessments"))?.path)
      .toContain(`institution_id=eq.${A}&room=eq.3&session_date=eq.${auth.today()}&run=eq.3`);
    const answers = [...ANSWERS.slice(0, 6), 4, 1]; // 6개 맞고 모르겠어요 하나, 틀림 하나
    const r = await assessment.POST(req("/api/v2/assessment", { method: "POST", headers, body: { phase: "post", set: "r4-v1", answers, room: 9, institution_id: B, correct: 8 } }));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ saved: true });
    const w = db.calls.find((c) => c.method === "POST" && c.path.startsWith("/rest/v1/assessments"))!;
    expect(w.path).toContain("on_conflict=institution_id,room,session_date,run,phase");
    expect(w.body).toEqual({ institution_id: A, room: 3, session_date: auth.today(), run: 3, phase: "post", item_set: "r4-v1", answers, correct: 6, total: 8 });
    insert = [];
    const again = await assessment.POST(req("/api/v2/assessment", { method: "POST", headers, body: { phase: "post", set: "r4-v1", answers } }));
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "ALREADY_SUBMITTED" });
    // 초기화 전 반이 회차 2 로 낸 답을 다시 보내면 저장하지 않는다
    const writes = db.calls.filter((c) => c.method === "POST").length;
    const stale = await assessment.POST(req("/api/v2/assessment", { method: "POST", headers, body: { phase: "pre", set: "r4-v1", answers, run: 2 } }));
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: "STALE_RUN" });
    expect(db.calls.filter((c) => c.method === "POST" && c.path.startsWith("/rest/v1/assessments")).length).toBe(2);
    expect(db.calls.filter((c) => c.method === "POST").length).toBe(writes + 1); // 요청 제한 한 번만
  } finally { db.restore(); }
});

test("assessment: 테스트 모드 PC 는 검사만 하고 저장하지 않음", async () => {
  const { assessment, auth } = await routes();
  const db = fakeDb(staffDb(assessDb()));
  try {
    const headers = { cookie: `${auth.TEST_COOKIE}=${auth.signTestMode(A, UA)}` };
    expect(await (await assessment.GET(req("/api/v2/assessment", { headers }))).json()).toEqual({ set: "r4-v1", pre: false, post: false, test: true });
    expect(await (await assessment.POST(req("/api/v2/assessment", { method: "POST", headers, body: { phase: "pre", set: "r4-v1", answers: ANSWERS } }))).json()).toEqual({ saved: false, test: true });
    expect(db.calls.some((c) => c.path.startsWith("/rest/v1/assessments"))).toBe(false);
  } finally { db.restore(); }
});

// ━━━ 챕터 끝 복습(설계안 14-4) ━━━
const reviewDb = (opts: { run?: number; hours?: number; done?: unknown[]; insert?: unknown[] } = {}) =>
  (c: Call, url: URL) => {
    if (url.pathname === "/rest/v1/institutions" && url.searchParams.get("select") === "assess_run") return [{ assess_run: opts.run ?? 1 }];
    if (url.pathname === "/rest/v1/institutions" && url.searchParams.get("select") === "class_hours") return [{ class_hours: opts.hours ?? 3 }];
    if (url.pathname === "/rest/v1/room_reviews") return c.method === "GET" ? opts.done ?? [] : opts.insert ?? [];
  };

test("review: 단계·세트·답 수가 틀리면 400, 2시간판은 2문항, 서버가 채점해 첫 응답만 저장하고 정답 번호를 돌려줌", async () => {
  const { review, auth } = await routes();
  let insert: unknown[] = [{ answers: [1, 0, 0], correct: 2, total: 3 }]; // 저장된 줄(return=representation)
  let hours = 3;
  const db = fakeDb((c, url) => reviewDb({ run: 4, hours, insert, done: insert.length ? [] : [{ answers: [1, 2, 0], correct: 3, total: 3 }] })(c, url));
  try {
    const headers = { "x-room-token": auth.signRoomToken(A, 3) };
    const post = (body: unknown) => review.POST(req("/api/v2/review", { method: "POST", headers, body }));
    expect(await (await post({ step: "battle", set: "rv-v1", answers: [1, 2, 0] })).json()).toEqual({ error: "BAD_STEP" });
    expect(await (await post({ step: "weather", set: "rv-v0", answers: [1, 2, 0] })).json()).toEqual({ error: "BAD_SET" });
    for (const answers of [[1, 2], [1, 2, 4], [1, 2, "0"], null]) expect(await (await post({ step: "weather", set: "rv-v1", answers })).json()).toEqual({ error: "BAD_ANSWERS" });
    expect(db.calls.some((c) => c.method === "POST" && c.path.startsWith("/rest/v1/room_reviews"))).toBe(false);
    expect(await (await review.GET(req("/api/v2/review?step=weather", { headers }))).json()).toEqual({ set: "rv-v1", run: 4, count: 3, done: null });
    const r = await post({ step: "weather", set: "rv-v1", answers: [1, 0, 0], run: 4, room: 9, correct: 3 });
    expect(r.status).toBe(201);
    const out = await r.json();
    expect(out).toMatchObject({ saved: true, answers: [1, 0, 0], correct: 2, total: 3, key: [1, 2, 0] });
    expect(out.explain).toHaveLength(3); // 해설은 낸 뒤에만
    expect(db.calls.find((c) => c.method === "POST" && c.path.startsWith("/rest/v1/room_reviews"))!.body).toEqual({
      institution_id: A, room: 3, session_date: auth.today(), run: 4, step: "weather", item_set: "rv-v1", answers: [1, 0, 0], correct: 2, total: 3,
    });
    insert = []; // 이미 냈으면 첫 응답 그대로
    expect(await (await post({ step: "weather", set: "rv-v1", answers: [0, 0, 0] })).json()).toMatchObject({ saved: false, already: true, answers: [1, 2, 0], correct: 3, total: 3, key: [1, 2, 0] });
    expect((await post({ step: "weather", set: "rv-v1", answers: [0, 0, 0], run: 3 })).status).toBe(409);
    hours = 2;
    expect((await (await review.GET(req("/api/v2/review?step=ai", { headers }))).json()).count).toBe(2);
    expect(await (await post({ step: "ai", set: "rv-v1", answers: [1, 2, 0] })).json()).toEqual({ error: "BAD_ANSWERS" });
  } finally { db.restore(); }
});

test("review: 테스트 모드는 채점만, 저장 없음", async () => {
  const { review, auth } = await routes();
  const db = fakeDb(staffDb(reviewDb()));
  try {
    const headers = { cookie: `${auth.TEST_COOKIE}=${auth.signTestMode(A, UA)}` };
    expect(await (await review.POST(req("/api/v2/review", { method: "POST", headers, body: { step: "auto", set: "rv-v1", answers: [0, 1, 2] } }))).json())
      .toMatchObject({ saved: false, test: true, answers: [0, 1, 2], correct: 3, total: 3, key: [0, 1, 2] });
    expect(db.calls.some((c) => c.path.startsWith("/rest/v1/room_reviews"))).toBe(false);
  } finally { db.restore(); }
});

test("report(학생): 사후를 낸 뒤에만, 그 자리·오늘·지금 회차 것만, 문항별 맞음·틀림·모르겠어요와 복습, 테스트 모드는 빈 리포트", async () => {
  const { myReport, auth } = await routes();
  let posted = true;
  const db = fakeDb((c, url) => {
    if (url.pathname === "/rest/v1/institutions" && url.searchParams.get("select") === "assess_run") return [{ assess_run: 2 }];
    if (url.pathname === "/rest/v1/assessments") return [
      { phase: "pre", answers: [2, 0, 4, 0, 0, 0, 0, 0], correct: 2, total: 8 },
      ...(posted ? [{ phase: "post", answers: ANSWERS, correct: 8, total: 8 }] : []),
    ];
    if (url.pathname === "/rest/v1/room_reviews") return [{ step: "weather", correct: 2, total: 3 }];
  });
  try {
    expect((await myReport.GET(req("/api/v2/report"))).status).toBe(401);
    const out = await (await myReport.GET(req("/api/v2/report", { headers: { "x-room-token": auth.signRoomToken(A, 3) } }))).json();
    expect(out).toEqual({
      pre: { correct: 2, total: 8, marks: ["1", "1", "?", "0", "0", "0", "0", "1"] },
      post: { correct: 8, total: 8, marks: Array(8).fill("1") },
      reviews: [{ step: "weather", correct: 2, total: 3 }],
    });
    for (const t of ["assessments", "room_reviews"])
      expect(db.calls.find((c) => c.path.startsWith(`/rest/v1/${t}`))?.path).toContain(`institution_id=eq.${A}&room=eq.3&session_date=eq.${auth.today()}&run=eq.2`);
    posted = false; // 사후 전에는 사전 정오표도 주지 않음(같은 문항이라 사후 답을 고칠 수 있으므로)
    expect(await (await myReport.GET(req("/api/v2/report", { headers: { "x-room-token": auth.signRoomToken(A, 3) } }))).json()).toEqual({ pre: null, post: null, reviews: [] });
  } finally { db.restore(); }
  const db2 = fakeDb(staffDb(() => undefined));
  try {
    const headers = { cookie: `${auth.TEST_COOKIE}=${auth.signTestMode(A, UA)}` };
    expect(await (await myReport.GET(req("/api/v2/report", { headers }))).json()).toEqual({ test: true, pre: null, post: null, reviews: [] });
  } finally { db2.restore(); }
});

/** 방 n 개의 사전·사후 응답(사전은 앞 k 문항만 맞힘, 사후는 모두 맞힘) */
const assessRows = (rooms: number[], run = 1) => rooms.flatMap((room) => [
  { room, run, phase: "pre", answers: ANSWERS.map((a, i) => (i < 2 ? a : i === 7 ? 4 : (a + 1) % 4)), correct: 2, total: 8, item_set: "r4-v1" },
  { room, run, phase: "post", answers: ANSWERS, correct: 8, total: 8, item_set: "r4-v1" },
]);

test("teacher/assessment: 남의 기관 403, 짝 5 미만이면 평균·문항별을 비우고, 5 이상이면 짝만 모아 계산, 방 번호는 안 돌려줌", async () => {
  const { assessSum, auth } = await routes();
  let list: unknown[] = [];
  const db = fakeDb(staffDb((c, url) => (url.pathname === "/rest/v1/assessments" ? list : undefined)));
  try {
    expect((await assessSum.GET(req(`/api/v2/teacher/assessment?institution=${B}`, { headers: TEACHER }))).status).toBe(403);
    expect(await (await assessSum.GET(req(`/api/v2/teacher/assessment?institution=${A}&date=11-10`, { headers: TEACHER }))).json()).toEqual({ error: "BAD_DATE" });

    list = [...assessRows([1, 2, 3, 4]), { room: 9, run: 1, phase: "post", answers: ANSWERS, correct: 8, total: 8 }];
    let out = await (await assessSum.GET(req(`/api/v2/teacher/assessment?institution=${A}`, { headers: TEACHER }))).json();
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/assessments"))?.path).toContain(`session_date=eq.${auth.today()}`);
    expect(out.runs[0]).toMatchObject({ run: 1, pre: 4, post: 5, paired: 4, preOnly: 0, postOnly: 1, preAvg: null, postAvg: null, gainPp: null, improved: null });
    expect(out.runs[0].items[0]).toEqual({ concept: "인증키", pre: null, post: null });

    list = [...assessRows([1, 2, 3, 4, 5]), ...assessRows([1], 2).slice(0, 1)];
    out = await (await assessSum.GET(req(`/api/v2/teacher/assessment?institution=${A}&date=2027-04-10`, { headers: bearerOf("operator-token-xxxxxxxxxxxxx") }))).json();
    expect(out.date).toBe("2027-04-10");
    expect(out.runs.map((r: { run: number }) => r.run)).toEqual([1, 2]);
    expect(out.runs[0]).toMatchObject({ pre: 5, post: 5, paired: 5, preAvg: 25, postAvg: 100, gainPp: 75, improved: 100, unknownPre: 12.5, unknownPost: 0 });
    expect(out.runs[0].items.map((i: { pre: number }) => i.pre)).toEqual([100, 100, 0, 0, 0, 0, 0, 0]);
    expect(out.runs[1]).toMatchObject({ pre: 1, post: 0, paired: 0, preOnly: 1 });
    expect(JSON.stringify(out)).not.toContain('"room"');
  } finally { db.restore(); }
});

test("teacher/assessment/csv: 회차 한 줄 집계, 자리·짝 번호·답 원본 없음, 자리 5 미만 칸은 비움, 1000행 넘으면 나눠 읽음, 기간 검사", async () => {
  const { assessCsv } = await routes();
  const day = "2027-04-10";
  const many = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ ...assessRows([(Math.floor((from + i) / 2) % 40) + 1])[(from + i) % 2], session_date: day, run: 1 }));
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/assessments") return url.searchParams.get("offset") === "0" ? many(1000, 0) : many(2, 1000);
    if (url.pathname === "/rest/v1/room_progress") return url.searchParams.get("offset") === "0"
      ? [1, 2, 3, 4, 5, 6].map((room) => ({ room, run: 1, session_date: day, weather: true, ai: room < 4, sensor: false, auto: false })) : [];
    if (url.pathname === "/rest/v1/room_process") return url.searchParams.get("offset") === "0"
      ? [1, 2, 3, 4, 5].map((room) => ({ room, run: 1, session_date: day, step: "sensor", tries: 3, fails: { sql_quote: 1, ...(room === 1 ? { sql_where: 3 } : {}) }, hints: 0, active_sec: 60, kit_sent: 0, kit_ok: 0, done_at: null })) : [];
    if (url.pathname === "/rest/v1/class_runs") return [{ run: 1, session_date: day, class_hours: 3, grade: 2, class_no: 4 }];
  }));
  try {
    const get = (q: string) => assessCsv.GET(req(`/api/v2/teacher/assessment/csv?institution=${A}${q}`, { headers: TEACHER }));
    expect(await (await get("&from=2027-04-10&to=2027-03-01")).json()).toEqual({ error: "BAD_RANGE" });
    expect(await (await get("&from=2025-01-01&to=2027-04-10")).json()).toEqual({ error: "BAD_RANGE" });
    const r = await get(`&from=${day}&to=${day}`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain(`report-hana-${day}-${day}.csv`);
    const bytes = Buffer.from(await r.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const [head, row, ...rest] = bytes.toString("utf8").replace("\uFEFF", "").trim().split("\r\n");
    expect(rest).toEqual([]);
    expect(head.split(",").slice(0, 10)).toEqual(["날짜", "회차", "학년", "반", "수업판", "둘다낸학생수", "사전평균%", "사후평균%", "변화%p", "사후에더맞힌학생%"]);
    expect(head).not.toMatch(/짝번호|방|자리번호/);
    const col = (name: string) => row.split(",")[head.split(",").indexOf(name)];
    expect([col("날짜"), col("회차"), col("학년"), col("반"), col("수업판"), col("둘다낸학생수")]).toEqual([day, "1", "2", "4", "3", "40"]);
    expect([col("사전평균%"), col("사후평균%")]).toEqual(["25", "100"]);
    expect([col("기초_자리수"), col("기초_평균변화"), col("보통_자리수"), col("심화_자리수")]).toEqual(["40", "6", "비공개", "비공개"]);
    expect([col("진행보고자리"), col("STEP1_완료%"), col("STEP2_완료%")]).toEqual(["6", "100", "50"]);
    expect(col("막힘상위(코드:자리수)")).toBe("STEP3 sql_quote:5"); // sql_where 는 1자리라 빠짐
    const reads = db.calls.filter((c) => c.path.startsWith("/rest/v1/assessments"));
    expect(reads.map((c) => new URL(`http://x${c.path}`).searchParams.get("offset"))).toEqual(["0", "1000"]);
    expect(reads[0].path).toContain(`session_date=gte.${day}&session_date=lte.${day}`);
  } finally { db.restore(); }
});

test("학습 성장 규칙: 수준·변화 경계, 작은 묶음 숨기기(한 칸만 숨으면 다음 작은 칸도)", async () => {
  const { growthLib: g } = await routes();
  const ans = (k: number, unknown = 0) => ANSWERS.map((a, i) => (i < k ? a : i < k + unknown ? 4 : (a + 1) % 4));
  expect([0, 3, 4, 5, 6, 8].map((k) => g.level(ans(k), k))).toEqual(["basic", "basic", "mid", "mid", "deep", "deep"]);
  expect(g.level(ans(4, 4), 4)).toBe("basic"); // 모르겠어요 4개
  expect([[2, 5], [2, 4], [2, 3], [7, 7], [6, 6], [5, 4], [3, null], [null, 3]].map(([a, b]) => g.change(a, b)))
    .toEqual(["big_up", "up", "up", "kept_high", "same", "down", "none", "none"]);
  expect(g.hideSmall([10, 7, 3])).toEqual([false, true, true]);
  expect(g.hideSmall([10, 7, 6])).toEqual([false, false, false]);
  expect(g.hideSmall([2, 3, 9])).toEqual([true, true, false]);
  expect(g.hideSmall([5, 0, 1])).toEqual([true, true, true]); // 숨긴 합 1 이면 평균에서 그 한 자리를 셀 수 있음
  expect(g.hideSmall([40, 0, 0])).toEqual([false, true, true]);
  // 복습: 자리 카드에는 그 자리 것, 기관 보고 정답률은 자리 5 미만이면 비움
  const rv = [1, 2, 3, 4, 5].map((room) => ({ room, step: "weather", correct: room === 1 ? 1 : 3, total: 3 }));
  expect(g.seats([], [], [], rv)[0].reviews).toEqual({ weather: { correct: 1, total: 3 } });
  expect(g.reviewRates(rv, 5).weather).toEqual({ rooms: 5, rate: 86.7 });
  expect(g.reviewRates(rv.slice(1), 5).weather).toEqual({ rooms: 4, rate: null });
});

test("학습 성장 표시: 같은 코드 3번 막힘, 중앙값 1.5배 머묾(자리 5 이상일 때만), 미완료, 키트 반영 절반 미만", async () => {
  const { growthLib: g } = await routes();
  const proc = (room: number, sec: number, extra = {}) => ({ room, step: "sensor", tries: 4, fails: {}, hints: 0, active_sec: sec, kit_sent: 0, kit_ok: 0, done_at: null, ...extra });
  const list = g.seats([], [proc(1, 100, { fails: { sql_quote: 3, sql_where: 2 } }), proc(2, 100), proc(3, 100), proc(4, 100), proc(5, 150, { kit_sent: 3, kit_ok: 1 })],
    [{ room: 1, weather: true, ai: true, sensor: false, auto: false }]);
  expect(list[0].flags).toEqual([{ kind: "stuck", step: "sensor", code: "sql_quote", n: 3 }, { kind: "unfinished", steps: ["sensor", "auto"] }]);
  expect(list[4].flags).toEqual([{ kind: "slow", step: "sensor", sec: 150, median: 100 }, { kind: "kit", sent: 3, ok: 1 }]);
  expect(g.seats([], [proc(1, 100), proc(2, 900)], [])[1].flags).toEqual([]); // 자리 2개뿐이면 머묾 표시 없음
});

test("progress: 과정 묶음은 지금 회차일 때만 DB 함수로 더하고, 마친 STEP 은 완료 시각으로, 지난 회차 묶음은 받기만 함", async () => {
  const { progress, auth } = await routes();
  const db = fakeDb((c, url) => (url.pathname === "/rest/v1/institutions" && url.searchParams.get("select") === "assess_run" ? [{ assess_run: 4 }] : undefined));
  try {
    const headers = { "x-room-token": auth.signRoomToken(A, 3) };
    const send = (proc: unknown) => progress.POST(req("/api/v2/progress", { method: "POST", headers, body: { ...PROGRESS, proc } }));
    const steps = { weather: { tries: 2, fails: { env_quote: 1 }, sec: 60 } };
    expect(await (await send({ batch: "abcdefgh12", run: 4, steps })).json()).toEqual({ ok: true, run: 4, batch: "abcdefgh12" });
    expect(db.calls.find((c) => c.path.endsWith("add_room_process"))?.body).toEqual({
      p_institution: A, p_room: 3, p_day: auth.today(), p_run: 4, p_batch: "abcdefgh12", p_steps: steps, p_done: ["weather"],
    });
    db.calls.length = 0;
    expect(await (await send({ batch: "abcdefgh13", run: 3, steps })).json()).toEqual({ ok: true, run: 4, batch: "abcdefgh13" });
    expect(db.calls.find((c) => c.path.endsWith("add_room_process"))?.body).toMatchObject({ p_batch: null, p_steps: null, p_done: ["weather"] });
    db.calls.length = 0;
    // 초기화 전 반의 화면(회차 3 을 실어 옴): 진행·완료·과정 어디에도 안 씀
    const stale = await progress.POST(req("/api/v2/progress", { method: "POST", headers, body: { ...PROGRESS, run: 3, proc: { batch: "abcdefgh14", run: 3, steps } } }));
    expect(await stale.json()).toEqual({ ok: true, run: 4, stale: true, batch: "abcdefgh14" });
    expect(db.calls.some((c) => /room_progress|add_room_process/.test(c.path))).toBe(false);
    // 「선생님 부르기」: help 는 STEP 이름만, 진행 줄 help_step 으로 간다(부른 시각은 DB)
    db.calls.length = 0;
    await progress.POST(req("/api/v2/progress", { method: "POST", headers, body: { ...PROGRESS, help: "sensor" } }));
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/room_progress"))!.body).toMatchObject({ help_step: "sensor" });
    expect((await progress.POST(req("/api/v2/progress", { method: "POST", headers, body: { ...PROGRESS, help: "quiz" } }))).status).toBe(400);
    db.calls.length = 0;
    await send({ batch: "bad batch!", steps });
    expect(db.calls.find((c) => c.path.endsWith("add_room_process"))?.body).toMatchObject({ p_batch: null, p_steps: null });
  } finally { db.restore(); }
});

test("teacher/growth: 남의 기관 403, 지금 회차 자리 카드·학급 요약, 다른 회차는 섞지 않음", async () => {
  const { growth, auth } = await routes();
  const day = auth.today();
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/institutions" && url.searchParams.get("select") === "assess_run") return [{ assess_run: 2 }];
    const run = Number(url.searchParams.get("run")?.replace("eq.", "") || 0);
    if (url.pathname === "/rest/v1/assessments") return [...assessRows([1, 2, 3, 4, 5], 2), ...assessRows([7], 1)].filter((r) => !run || r.run === run);
    if (url.pathname === "/rest/v1/room_progress") return [{ room: 1, run: 2, weather: true, ai: false, sensor: false, auto: false }];
    if (url.pathname === "/rest/v1/class_runs") return run ? [{ grade: 1, class_no: 2, class_hours: 4 }] : [{ run: 2 }];
  }));
  try {
    expect((await growth.GET(req(`/api/v2/teacher/growth?institution=${B}`, { headers: TEACHER }))).status).toBe(403);
    expect(await (await growth.GET(req(`/api/v2/teacher/growth?institution=${A}&run=x`, { headers: TEACHER }))).json()).toEqual({ error: "BAD_RUN" });
    const out = await (await growth.GET(req(`/api/v2/teacher/growth?institution=${A}`, { headers: TEACHER }))).json();
    expect(out).toMatchObject({ date: day, run: 2, current: 2, runs: [1, 2], classRun: { grade: 1, classNo: 2, hours: 4 } });
    expect(out.seats.map((s: { room: number }) => s.room)).toEqual([1, 2, 3, 4, 5]);
    expect(out.seats[0]).toMatchObject({ pre: 2, post: 8, level: "basic", change: "big_up", flags: [{ kind: "unfinished", steps: ["ai", "sensor", "auto"] }] });
    expect(out.summary).toMatchObject({ levels: { basic: 5, mid: 0, deep: 0 }, withPre: 5, reported: 1 });
    expect(out.summary.advice).toEqual(["기초 수준이 40% 이상: STEP 1·3 칠판 예시를 먼저 보여 주세요"]);
    expect(db.calls.find((c) => c.path.startsWith("/rest/v1/class_runs") && c.path.includes("grade"))?.path).toContain(`institution_id=eq.${A}&run=eq.2`);
    for (const t of ["room_process", "room_progress"]) expect(db.calls.find((c) => c.path.startsWith(`/rest/v1/${t}`))?.path).toContain(`run=eq.2`);
  } finally { db.restore(); }
});

test("teacher/class-run: 학년 1~3·반 1~20 숫자만, 우리 기관 지금 회차에 upsert", async () => {
  const { classRun } = await routes();
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/institutions") return [{ assess_run: 5, class_hours: 2 }];
  }));
  try {
    const post = (body: object, headers = TEACHER) => classRun.POST(req("/api/v2/teacher/class-run", { method: "POST", headers, body }));
    expect((await post({ institution: B, grade: 1, classNo: 1 })).status).toBe(403);
    for (const bad of [{ grade: 4, classNo: 1 }, { grade: 1, classNo: 21 }, { grade: "1", classNo: 1 }, { grade: 1.5, classNo: 1 }]) {
      expect(await (await post({ institution: A, ...bad })).json()).toEqual({ error: "BAD_CLASS" });
    }
    expect(await (await post({ institution: A, grade: 2, classNo: null })).json()).toEqual({ ok: true, run: 5 });
    const w = db.calls.find((c) => c.method === "POST" && c.path.startsWith("/rest/v1/class_runs"))!;
    expect(w.path).toContain("on_conflict=institution_id,run");
    expect(w.body).toEqual({ institution_id: A, run: 5, grade: 2, class_no: null, class_hours: 2 });
  } finally { db.restore(); }
});

test("teacher/growth/report: 회차별 집계만, 자리 번호 없음, 오늘 진행 중 회차는 뺌", async () => {
  const { growthReport, auth } = await routes();
  const day = new Date(Date.now() - 30 * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  const db = fakeDb(staffDb((c, url) => {
    if (url.pathname === "/rest/v1/institutions" && url.searchParams.get("select") === "assess_run") return [{ assess_run: 2 }];
    if (url.pathname === "/rest/v1/assessments") return [
      ...assessRows([1, 2, 3]).map((r) => ({ ...r, session_date: day })),
      ...assessRows([1, 2, 3, 4, 5, 6], 2).map((r) => ({ ...r, session_date: auth.today() })),
    ];
  }));
  try {
    const out = await (await growthReport.GET(req(`/api/v2/teacher/growth/report?institution=${A}&from=${day}&to=${auth.today()}`, { headers: TEACHER }))).json();
    expect(out).toMatchObject({ institution: "하나중", from: day, minRooms: 5, openRun: 2 });
    expect(out.runs).toHaveLength(1);
    expect(out.runs[0]).toMatchObject({ date: day, run: 1, paired: null, preAvg: null, levels: { basic: { rooms: null, gain: null } } });
    expect(JSON.stringify(out)).not.toContain('"room"');
  } finally { db.restore(); }
});

test("초기화: 지운 뒤 문항 회차만 넘기고 사전·사후 응답은 지우지 않음", async () => {
  const { reset } = await routes();
  const db = fakeDb(staffDb());
  try {
    expect((await reset.POST(req("/api/v2/teacher/reset", { method: "POST", headers: TEACHER, body: { institution: A, confirm: "RESET" } }))).status).toBe(200);
    const i = db.calls.findIndex((c) => c.path === "/rest/v1/rpc/bump_assess_run");
    expect(db.calls[i].body).toEqual({ p_institution: A });
    expect(db.calls.map((c) => c.method).lastIndexOf("DELETE")).toBeLessThan(i);
    expect(db.calls.some((c) => c.path.startsWith("/rest/v1/assessments"))).toBe(false);
  } finally { db.restore(); }
});

test("prep 항목: parts 를 보내면 minutes 는 그 합, 모르는 항목·범위 밖·합 600 초과는 BAD_PARTS", async () => {
  const { prep } = await routes();
  const db = fakeDb(staffDb((c, url) => url.pathname === "/rest/v1/prep_logs" ? (c.method === "GET" ? [] : [c.body]) : undefined));
  try {
    const post = (body: object) => prep.POST(req("/api/v2/teacher/prep", { method: "POST", headers: TEACHER, body: { institution: A, ...body } }));
    const out = await (await post({ minutes: 999, parts: { read: 40, training: 60, kit: 30, rehearsal: 20 } })).json();
    expect(out.log).toMatchObject({ minutes: 150, parts: { read: 40, training: 60, kit: 30, rehearsal: 20, other: 0 } });
    for (const parts of [{ lunch: 10 }, { read: -1 }, { read: 1.5 }, { read: "30" }, [30], { read: 600, kit: 1 }, null]) {
      expect(await (await post({ parts })).json()).toEqual({ error: "BAD_PARTS" });
    }
  } finally { db.restore(); }
});

// 수업 판·검토 제한 시간: 로그인·그 기관 선생님/담당자·값 범위, PATCH 는 그 기관 행 하나로만 나감
for (const [name, key, bad, good, errName, col] of [
  ["class-hours", "classHours", [1, 5, "3", 3.5, null], 4, "BAD_HOURS", "class_hours"],
  ["tune-limit", "tuneLimit", [2, 16, "5", 5.5, null], 15, "BAD_MINUTES", "tune_minutes"],
] as const) {
  test(`${name} 쓰기 권한: 로그인 없음 401, 다른 기관·운영자 403, 허용 밖 값 400, 정상은 그 기관 PATCH 만`, async () => {
    const route = (await routes())[key];
    const field = name === "class-hours" ? "hours" : "minutes";
    const db = fakeDb(staffDb());
    const post = (body: unknown, token?: string) =>
      route.POST(req(`/api/v2/teacher/${name}`, { method: "POST", body, headers: token ? bearerOf(token) : {} }));
    const patches = () => db.calls.filter((c) => c.method === "PATCH");
    try {
      expect((await post({ institution: A, [field]: good })).status).toBe(401);
      expect((await post({ institution: A, [field]: good }, "someone-else-token-xxxxxxxx")).status).toBe(401);
      expect((await post({ institution: A, [field]: good }, "admin-b-token-xxxxxxxxxxxxxx")).status).toBe(403);
      expect((await post({ institution: A, [field]: good }, "operator-token-xxxxxxxxxxxxx")).status).toBe(403); // 운영자 ×
      expect((await post({ institution: "bad", [field]: good }, "teacher-a-token-xxxxxxxxxxxx")).status).toBe(403);
      expect((await post({ [field]: good }, "teacher-a-token-xxxxxxxxxxxx")).status).toBe(403);
      for (const v of bad) {
        const r = await post({ institution: A, [field]: v }, "teacher-a-token-xxxxxxxxxxxx");
        expect(r.status).toBe(400);
        expect(await r.json()).toEqual({ error: errName });
      }
      expect(patches()).toHaveLength(0); // 거절된 요청은 DB 쓰기 없음
      const ok = await post({ institution: A, [field]: good, class_hours: 9, tune_minutes: 99, id: B }, "admin-a-token-xxxxxxxxxxxxxx");
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ ok: true, [field]: good });
      expect(patches()).toHaveLength(1);
      expect(patches()[0].path).toBe(`/rest/v1/institutions?id=eq.${A}`);
      expect(patches()[0].body).toEqual({ [col]: good });
    } finally { db.restore(); }
  });
}
