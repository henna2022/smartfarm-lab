import { test, expect, type Page, type Route } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";

// ━━━ 신버전 학생·선생님 화면(R1, /k·/t) — API 는 page.route 가짜, DB·Supabase 로 나가지 않는다 ━━━
//   ▸ 보는 것: 입장 흐름, 초대 수락, 선생님 관리·물 주기·테스트 모드가 맞는 요청을 보내는지, 세 폭에서 가로 넘침·axe(critical·serious) 0.
//   ▸ 로그인 폼은 NEXT_PUBLIC_SFL_SUPABASE_URL 이 dev 서버에 있어야 보여서, 없으면 그 시험만 건너뛴다.
//   ▸ SHOTS_DIR=<폴더> 를 주면 화면별·폭별 캡처를 남긴다.

const A = "00000000-0000-4000-8000-00000000000a";
const INST = { id: A, code: "hana", name: "하나중학교", crop_id: "strawberry", room_count: 25, tune_minutes: 7, role: "admin" };
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const SHOTS = process.env.SHOTS_DIR;

type Call = { method: string; path: string; body: unknown; query?: string };
type Reply = [number, unknown];
type Handler = (c: Call, url: URL) => Reply | undefined;

const members = () => ({
  members: [
    { user_id: "u1", email: "admin@hana.test", role: "admin", created_at: "2026-10-01T00:00:00Z" },
    { user_id: "u2", email: "kim@hana.test", role: "teacher", created_at: "2026-10-02T00:00:00Z" },
  ],
  invitations: [
    { id: "i1", email: "lee@hana.test", role: "teacher", expires_at: "2099-01-01T00:00:00Z", created_at: "2026-10-30T00:00:00Z" },
    { id: "i2", email: "old@hana.test", role: "teacher", expires_at: "2026-01-01T00:00:00Z", created_at: "2025-12-25T00:00:00Z" },
  ],
});

/** 수업 현황: 25방. 2번 키트 끊김, 4번 체험 모드, 6번 15분째 센서, 9번 키트 없음, 1·3·5번 대결 */
function overview(roomCount = 25) {
  const now = Date.now();
  const ago = (ms: number) => new Date(now - ms).toISOString();
  return {
    now: new Date(now).toISOString(),
    rooms: Array.from({ length: roomCount + 1 }, (_, room) => {
      const kit = room === 9 ? null : `hana-${String(room).padStart(2, "0")}`;
      const live = kit && room !== 2;
      return {
        room,
        kit,
        lastAt: kit ? ago(room === 2 ? 5 * 60_000 : 5_000) : null,
        latest: live ? { temp: 23.5, hum: 55, soil: room % 3 === 0 ? 30 : 55, light: 60 } : null,
        progress:
          room === 0 || room > 12
            ? null
            : {
                weather: true,
                ai: room % 2 === 1,
                sensor: room < 4,
                auto: room === 1,
                at: room === 6 ? "sensor" : "hub",
                atSince: ago(room === 6 ? 15 * 60_000 : 60_000),
                trial: room === 4 ? "kit" : null,
                updatedAt: ago(5_000),
                help: room === 9 ? { step: "sensor", at: ago(3 * 60_000) } : null,
              },
        valAcc: room && room <= 8 ? 0.6 + room / 40 : null,
        battle: [1, 3, 5].includes(room) ? { score: 100 - room * 7, leaf: 50, ripe: 50 - room * 7 } : null,
        assess: room === 0 ? null : { pre: room <= 12, post: room <= 5 },
      };
    }),
  };
}

/** R4 요약: 1회차 짝 5(평균이 보임) */
function assessSummary() {
  const concepts = ["인증키", "epoch", "오탐", "판단보류", "데이터 편향", "UPDATE", "GPIO", "기준값"];
  return {
    date: today(),
    minPairs: 5,
    runs: [{
      run: 1, pre: 12, post: 5, paired: 5, preOnly: 7, postOnly: 0, preAvg: 35, postAvg: 80, gainPp: 45, improved: 100, unknownPre: 20, unknownPost: 2.5,
      items: concepts.map((concept, i) => ({ concept, pre: 20 + i * 4, post: 60 + i * 4 })),
    }],
  };
}

/** 학습 성장 카드(예시 데이터): 6자리, 기초 3·보통 2·심화 1, 막힘·미완료·키트 점검 표시 */
function growth() {
  const step = (o = {}) => ({ tries: 0, fails: {}, sec: 600, kitSent: 0, kitOk: 0, done: true, ...o });
  const seat = (room: number, pre: number, post: number, level: string, change: string, flags: unknown[] = [], steps = {}) =>
    ({ room, pre, post, level, change, reported: true, flags, steps: { weather: step({ tries: 2 }), sensor: step({ tries: 3 }), ...steps } });
  return {
    date: today(), run: 2, current: 2, runs: [1, 2], classRun: { grade: 2, classNo: 3, hours: 3 },
    seats: [
      { ...seat(1, 3, 7, "basic", "big_up", [{ kind: "stuck", step: "weather", code: "env_spacing", n: 3 }], { weather: step({ tries: 5, fails: { env_spacing: 3 } }), sensor: step({ tries: 6, hints: 3, hintOk: 1 }) }),
        reviews: { weather: { correct: 2, total: 3 }, sensor: { correct: 3, total: 3 } } },
      seat(2, 2, 3, "basic", "up"),
      seat(3, 1, 1, "basic", "same", [{ kind: "unfinished", steps: ["auto"] }]),
      seat(4, 5, 5, "mid", "same", [{ kind: "slow", step: "ai", sec: 1860, median: 1080 }], { ai: step({ sec: 1860 }) }),
      seat(5, 4, 6, "mid", "up", [{ kind: "kit", sent: 2, ok: 0 }], { auto: step({ kitSent: 2 }) }),
      seat(6, 7, 8, "deep", "up"),
    ],
    summary: {
      levels: { basic: 3, mid: 2, deep: 1 }, withPre: 6, advice: ["기초 수준이 40% 이상: STEP 1·3 칠판 예시를 먼저 보여 주세요"],
      reported: 6, done: { weather: 6, ai: 6, sensor: 5, auto: 5 },
      stuck: [{ step: "weather", code: "env_spacing", rooms: 4 }, { step: "sensor", code: "sql_comma", rooms: 3 }],
      help: { rooms: 2, solved: 1 },
      review: { weather: { rooms: 6, rate: 72.2 }, ai: { rooms: 0, rate: null }, sensor: { rooms: 0, rate: null }, auto: { rooms: 0, rate: null } },
    },
  };
}

function growthReport() {
  const concepts = ["인증키", "epoch", "오탐", "판단보류", "데이터 편향", "UPDATE", "GPIO", "기준값"];
  const run = (date: string, run: number, grade: number | null, classNo: number | null, paired: number | null) => ({
    date, run, grade, classNo, hours: 3, paired,
    preAvg: paired ? 41 : null, postAvg: paired ? 68 : null, gainPp: paired ? 27 : null, improved: paired ? 75 : null,
    items: concepts.map((concept, i) => ({ concept, pre: paired ? 30 + i * 3 : null, post: paired ? 60 + i * 3 : null })),
    levels: paired ? { basic: { rooms: 13, gain: 3.1 }, mid: { rooms: 8, gain: 1.9 }, deep: { rooms: null, gain: null } }
      : { basic: { rooms: null, gain: null }, mid: { rooms: null, gain: null }, deep: { rooms: null, gain: null } },
    reported: paired ? 24 : null, done: { weather: paired ? 100 : null, ai: paired ? 92 : null, sensor: paired ? 88 : null, auto: paired ? 75 : null },
    stuck: paired ? [{ key: "weather:env_spacing", rooms: 11 }, { key: "sensor:sql_where", rooms: 9 }] : [],
  });
  return { institution: INST.name, from: "2026-03-01", to: today(), minRooms: 5, runs: [run(today(), 1, 2, 3, 24), run(today(), 2, null, null, null)] };
}

function care(range: string) {
  const start = Date.now() - 24 * 3600_000;
  return {
    range,
    bucketMinutes: range === "7d" ? 180 : 30,
    rooms: Array.from({ length: 26 }, (_, room) => ({
      room,
      kit: room === 9 ? null : `hana-${String(room).padStart(2, "0")}`,
      series:
        room === 9
          ? []
          : Array.from({ length: 12 }, (_, i) => ({ t: new Date(start + i * 7200_000).toISOString(), soil: 40 + ((i * 7 + room) % 25), temp: 23, hum: 55 })),
      watered: room === 3 ? [new Date(start + 6 * 7200_000).toISOString()] : [],
    })),
  };
}

/** /api/v2/** 를 가짜로 받는다. handler 가 undefined 면 기본 응답 */
async function fakeApi(page: Page, handler: Handler = () => undefined) {
  const calls: Call[] = [];
  await page.route("**/api/v2/**", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c = {
      method: req.method(),
      path: url.pathname,
      body: req.postData() ? JSON.parse(req.postData()!) : null,
      query: url.searchParams.get("range") ?? undefined,
    };
    calls.push(c);
    const [status, body] = handler(c, url) ?? defaults(c);
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return calls;
}

function defaults(c: Call): Reply {
  switch (`${c.method} ${c.path}`) {
    case "GET /api/v2/institution":
      return [200, { code: "hana", name: INST.name, roomCount: 25 }];
    case "GET /api/v2/teacher/test-mode":
      return [200, { on: false }];
    case "GET /api/v2/me":
      return [200, { email: "admin@hana.test", operator: false, institutions: [INST] }];
    case "GET /api/v2/teacher/codes":
      return [
        200,
        { day: today(), code: "hana", name: INST.name, codes: Array.from({ length: 25 }, (_, i) => ({ room: i + 1, code: String(1000 + i * 37) })) },
      ];
    case "GET /api/v2/admin/members":
      return [200, members()];
    case "GET /api/v2/teacher/overview":
      return [200, overview()];
    case "GET /api/v2/teacher/care":
      return [200, care(c.query ?? "24h")];
    case "GET /api/v2/teacher/prep":
      return [200, { log: null }];
    case "GET /api/v2/teacher/assessment":
      return [200, assessSummary()];
    case "GET /api/v2/teacher/growth":
      return [200, growth()];
    case "GET /api/v2/teacher/growth/report":
      return [200, growthReport()];
    case "POST /api/v2/teacher/class-run":
      return [200, { ok: true, run: 2 }];
    case "GET /api/v2/teacher/survey":
      return [200, { term: "2026-2", survey: null }];
    default:
      return [404, { error: "NOT_FAKED" }];
  }
}

async function signIn(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("sfl_staff_session", JSON.stringify({ access_token: "at", refresh_token: "rt", expires_at: 4102444800 })),
  );
}

async function checkLayout(page: Page, name: string) {
  for (const [w, h] of [
    [375, 812],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, `${name} ${w}px 가로 넘침`).toBeLessThanOrEqual(0);
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${name}-${w}.png`), fullPage: true });
    }
  }
  const bad = (await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect(
    bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`),
    `${name} axe`,
  ).toEqual([]);
}

test("S-01·S-02 학생 입장: 방 고르고 코드 넣으면 토큰을 저장하고 내 방을 보여 준다", async ({ page }) => {
  const calls = await fakeApi(page, (c) => {
    if (c.method === "POST" && c.path === "/api/v2/enter")
      return (c.body as { seat: string }).seat === "1234" ? [200, { token: `x.hana.7.${today()}.sig` }] : [403, { error: "BAD_CODE" }];
  });
  await page.goto("/k/hana");
  await expect(page.getByText(INST.name)).toBeVisible();
  await checkLayout(page, "S-01-기관입장");
  await page
    .getByRole("button", { name: "시작" })
    .or(page.getByRole("link", { name: "시작" }))
    .click();
  await expect(page).toHaveURL(/\/k\/hana\/room$/, { timeout: 60_000 }); // dev 서버는 첫 이동에 화면을 컴파일한다

  const enter = page.getByRole("button", { name: "들어가기" });
  await expect(enter).toBeDisabled();
  await page.getByRole("button", { name: "7", exact: true }).click();
  await page.getByRole("textbox").fill("9999");
  await checkLayout(page, "S-02-방고르기");
  await enter.click();
  await expect(page.getByRole("alert").filter({ hasText: "코드가 맞지 않습니다." })).toBeVisible();

  await page.getByRole("textbox").fill("1234");
  await enter.click();
  await expect(page).toHaveURL(/\/k\/hana$/);
  await expect(page.getByText("7번 방")).toBeVisible();
  expect(calls.filter((c) => c.path === "/api/v2/enter").at(-1)?.body).toEqual({ code: "hana", room: 7, seat: "1234" });
  await checkLayout(page, "S-01-입장완료");
});

test("S-01 요청이 몰려 막히면 주소 탓으로 돌리지 않고 스스로 다시 연결한다. 없는 코드만 주소를 확인하게 한다", async ({ page }) => {
  let n = 0;
  await fakeApi(page, (c) => (c.path === "/api/v2/institution" && ++n <= 2 ? [429, { error: "RATE_LIMITED" }] : undefined));
  await page.goto("/k/hana");
  await expect(page.getByText("이 화면을 그대로 두면 다시 연결합니다.", { exact: false })).toBeVisible();
  await expect(page.getByText("기관 주소를 다시 확인해 주세요.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "시작", exact: true })).toBeVisible({ timeout: 20_000 });

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await fakeApi(page, (c) => (c.path === "/api/v2/institution" ? [404, { error: "NOT_FOUND" }] : undefined));
  await page.goto("/k/nowhere");
  await expect(page.getByText("기관 주소를 다시 확인해 주세요.")).toBeVisible();
});

test("파이썬 단계 워커: 학습·시험에 쓰는 런타임은 우리 서버에서만 받는다(학교망이 CDN 을 막아도 됨)", async ({ request }) => {
  const res = await request.get("/api/personal/python-worker");
  const outside = (await res.text()).match(/https?:[^'"\s]+/g) ?? [];
  expect([...new Set(outside)]).toEqual([expect.stringContaining("/cloudpickle-")]); // 개인 학습의 모델 저장·불러오기에만 쓴다
  for (const f of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json", "numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl"]) expect((await request.get(`/pyodide/${f}`)).status(), f).toBe(200);
});

test("S-01 테스트 모드인 PC 면 띠를 보여 준다", async ({ page }) => {
  await fakeApi(page, (c) => (c.path === "/api/v2/teacher/test-mode" ? [200, { on: true, until: "2099-01-01T00:00:00Z", code: "hana" }] : undefined));
  await page.goto("/k/hana");
  await expect(page.getByText("테스트 모드", { exact: true })).toBeVisible();
});

test("T-01 로그인 폼", async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SFL_SUPABASE_URL, "dev 서버에 로그인 설정이 있어야 폼이 보인다");
  await fakeApi(page, (c) => (c.path === "/api/v2/me" ? [401, { error: "NOT_SIGNED_IN" }] : undefined));
  await page.goto("/t");
  await expect(page.getByRole("button", { name: "로그인 링크 받기" })).toBeVisible();
  await checkLayout(page, "T-01-로그인");
});

test("T-01 초대 링크로 돌아오면 수락하고 주소에서 invite 를 지운다", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page, (c) =>
    c.path === "/api/v2/invitations/accept" ? [200, { institution: { id: A, code: "hana", name: INST.name } }] : undefined,
  );
  await page.goto("/t?invite=" + "a".repeat(43));
  await expect(page.getByRole("status").filter({ hasText: `${INST.name}에 들어왔습니다.` })).toBeVisible();
  expect(calls.find((c) => c.path === "/api/v2/invitations/accept")?.body).toEqual({ token: "a".repeat(43) });
  await expect(page).not.toHaveURL(/invite=/);
  await checkLayout(page, "T-01-우리기관");
});

test("T-04 자리 코드표", async ({ page }) => {
  await signIn(page);
  await fakeApi(page);
  await page.goto(`/t/codes?institution=${A}`);
  await expect(page.getByText("1037")).toBeVisible();
  await checkLayout(page, "T-04-자리코드표");
});

test("A-01 선생님 관리: 마지막 담당자는 못 내보내고, 메일이 안 가면 링크를 보여 준다", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page, (c) => {
    if (c.method === "POST" && c.path === "/api/v2/admin/invitations")
      return [
        201,
        { id: "i9", email: "new@hana.test", role: "teacher", expires_at: "2099-01-01T00:00:00Z", mailed: false, link: "http://app.test/t?invite=zzz" },
      ];
    if (c.method === "DELETE") return [200, { ok: true }];
  });
  await page.goto(`/t/members?institution=${A}`);
  const adminRow = page.getByRole("row").filter({ hasText: "admin@hana.test" });
  await expect(adminRow.getByRole("button", { name: "내보내기" })).toBeDisabled();
  await expect(page.getByRole("row").filter({ hasText: "old@hana.test" })).toContainText("만료");
  await checkLayout(page, "A-01-선생님관리");

  await page.getByRole("row").filter({ hasText: "kim@hana.test" }).getByRole("button", { name: "내보내기" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /확인|내보내기/ })
    .click();
  await expect.poll(() => calls.find((c) => c.method === "DELETE" && c.path === "/api/v2/admin/members")?.body).toEqual({ institution: A, userId: "u2" });

  await page.getByLabel("이메일").fill("new@hana.test");
  await page.getByRole("button", { name: "초대", exact: true }).click();
  await expect(page.getByText("메일이 가지 않았습니다. 이 링크를 직접 전해 주세요.")).toBeVisible();
  await expect(page.locator('input[value="http://app.test/t?invite=zzz"]')).toBeVisible();
  expect(calls.find((c) => c.method === "POST" && c.path === "/api/v2/admin/invitations")?.body).toEqual({
    institution: A,
    email: "new@hana.test",
    role: "teacher",
  });
});

test("T-05 흙 수분 관리: 물 필요한 방 먼저, 쿨다운이면 남은 초 동안 버튼을 막는다", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page, (c) => {
    if (c.path !== "/api/v2/teacher/water") return;
    return (c.body as { room: number }).room === 3 ? [429, { error: "PUMP_COOLDOWN", waitMs: 30_000 }] : [200, { ok: true, kit: "hana-05" }];
  });
  await page.goto(`/t/care?institution=${A}`);
  await expect(page.getByRole("button", { name: /물 주기$/ })).toHaveCount(26); // 시연 키트 + 25방
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(/^(시연 키트 \(0번\)|3번 방)$/); // 흙 수분 30% < 기준 40
  await checkLayout(page, "T-05-흙수분관리");
  const water3 = page.getByRole("button", { name: "3번 방 물 주기", exact: true });
  await water3.click();
  await expect(page.getByText(/\d+초 뒤 다시/)).toBeVisible();
  await expect(water3).toBeDisabled();
  await page.getByRole("button", { name: "5번 방 물 주기", exact: true }).click();
  await expect(page.getByText(/물을 줬습니다/)).toBeVisible();
  expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
    { institution: A, room: 3 },
    { institution: A, room: 5 },
  ]);
  await page.getByRole("button", { name: "7일" }).click();
  await expect.poll(() => calls.some((c) => c.path === "/api/v2/teacher/care" && c.query === "7d")).toBe(true);
});

test("기관 보고: 회차별 집계, 5 미만 칸은 숨김, 집계 CSV 는 같은 기간", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page);
  await page.goto(`/t/report?institution=${A}`);
  await expect(page.getByRole("heading", { name: `${INST.name} 학습 성장 보고` })).toBeVisible();
  await expect(page.getByRole("table").first()).toContainText("2학년 3반");
  await expect(page.getByText("5 미만").first()).toBeVisible();
  await expect(page.getByText("STEP 1 .env 줄에 띄어쓰기")).toBeVisible();
  await checkLayout(page, "T-기관보고");
  await page.getByRole("button", { name: "집계 CSV" }).click();
  await expect.poll(() => calls.some((c) => c.path === "/api/v2/teacher/assessment/csv")).toBe(true);
});

test("T-02 수업 현황: 급한 일을 맨 위에, 수업 뒤 카드와 초기화는 이 쪽에 없다", async ({ page }) => {
  await signIn(page);
  await fakeApi(page);
  await page.goto(`/t/class?institution=${A}`);
  const urgent = page.locator("section[aria-labelledby=urgent-title]");
  await expect(urgent).toContainText("2번 방");
  await expect(urgent).toContainText("4번 방");
  await expect(urgent).toContainText("6번 방");
  await expect(urgent).not.toContainText("5번 방");
  await expect(urgent).toContainText("도움 요청 · 센서 · 3분째"); // 힌트를 다 보고 「선생님 부르기」(9번 방)
  await expect(page.getByRole("img", { name: "사전 냄, 사후 안 냄" }).first()).toBeVisible(); // 6~12번 방
  await expect(page.locator("section[aria-labelledby=assess-title]")).toHaveCount(0);
  await expect(page.locator("section[aria-labelledby=growth-title]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /초기화/ })).toHaveCount(0);
  const nav = page.getByRole("navigation", { name: "기관 메뉴" });
  await expect(nav.getByRole("link", { name: "수업 현황" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByLabel("적을 것 있음")).toBeVisible(); // 준비시간 기록이 없으면 「기록」에 점
  await nav.getByText("기록").click();
  await expect(nav.getByRole("link", { name: /준비시간/ })).toContainText("적어 주세요");
  await checkLayout(page, "T-02-수업현황");
});

test("T-02 수업 준비: 할 일 차례, 초기화는 확인 두 번 뒤 RESET 을 보낸다", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page, (c) => (c.path === "/api/v2/teacher/reset" ? [200, { ok: true }] : undefined));
  await page.goto(`/t/ready?institution=${A}`);
  await expect(page.getByRole("link", { name: "테스트 모드 열기" })).toHaveAttribute("href", `/t/test?institution=${A}`);
  await expect(page.getByRole("link", { name: "자리 코드표 열기" })).toHaveAttribute("href", `/t/codes?institution=${A}`);
  await checkLayout(page, "T-02-수업준비");
  await page.getByRole("button", { name: /초기화/ }).first().click();
  await expect(page.getByRole("dialog")).toContainText("사전·사후 문항 응답은 지우지 않고 다음 회차로 넘어갑니다.");
  await page.getByRole("dialog").getByRole("button", { name: /계속|확인|다음/ }).click();
  const final = page.getByRole("dialog");
  const confirm = final.getByRole("button", { name: /초기화|확인/ }).last();
  await expect(confirm).toBeDisabled();
  await final.getByRole("textbox").fill("RESET");
  await confirm.click();
  await expect.poll(() => calls.find((c) => c.path === "/api/v2/teacher/reset")?.body).toEqual({ institution: A, confirm: "RESET" });
});

test("T-02 수업 결과: 고르는 칸 한 줄, 손볼 자리 먼저, 문제 없는 자리는 접는다", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page);
  await page.goto(`/t/result?institution=${A}`);
  const assess = page.locator("section[aria-labelledby=assess-title]");
  const runs = page.getByRole("group", { name: "회차" });
  await expect(runs.getByRole("button", { name: "2회차" })).toHaveAttribute("aria-pressed", "true"); // 지금 회차
  await expect(assess).toContainText("이 회차 응답이 없습니다."); // 사전·사후도 자리별 변화와 같은 회차를 본다
  await runs.getByRole("button", { name: "1회차" }).click();
  await expect(assess).toContainText("35% → 80%");
  await expect(assess).toContainText("+45%p");
  await expect(assess).toContainText("사전·사후 둘 다 낸 학생");
  await expect(assess).toContainText("사전만 7");
  const growthCard = page.locator("section[aria-labelledby=growth-title]");
  await expect(growthCard).toContainText("자리별 변화 (2학년 3반, 2회차)");
  await expect(growthCard).toContainText("막힘: .env 줄에 띄어쓰기 3번");
  await expect(growthCard).toContainText("키트가 명령 2번 중 0번 따름. 전원·와이파이 확인");
  await expect(growthCard).toContainText("권하는 말: 기초 수준이 40% 이상");
  await expect(growthCard).toContainText("도움 3번 · 뒤 해결 1");
  await expect(growthCard).toContainText("복습 STEP 1 2/3 · STEP 3 3/3");
  await expect(growthCard).toContainText("도움 받기 뒤 해결1 / 2자리");
  await expect(growthCard).toContainText("복습 정답 72.2%");
  await expect(growthCard).toContainText("SQL 쉼표 틀림");
  await expect(growthCard).toContainText("손볼 자리 4개");
  const calm = growthCard.locator("details");
  await expect(calm).toContainText("문제 없는 자리 2개");
  await expect(calm.getByText("6번 자리")).toBeHidden();
  await expect(page.getByRole("link", { name: "기관 보고" })).toHaveAttribute("href", `/t/report?institution=${A}`);
  await checkLayout(page, "T-02-수업결과");
  await page.getByRole("button", { name: "집계 CSV" }).click();
  await expect.poll(() => calls.some((c) => c.path === "/api/v2/teacher/assessment/csv")).toBe(true);
  await growthCard.getByLabel("반").selectOption("4");
  await expect.poll(() => calls.find((c) => c.path === "/api/v2/teacher/class-run")?.body).toEqual({ institution: A, grade: 2, classNo: 4 });
});

/** 학생 PC: 하나중 7번 방 토큰(오늘 날짜)을 저장해 기관 수업으로 들어온 상태 */
async function asStudent(page: Page) {
  const token = `x.hana.7.${today()}.sig`;
  await page.addInitScript((t) => {
    localStorage.setItem("sfl:lab:code", "hana");
    localStorage.setItem("sfl:hana:room", JSON.stringify({ room: 7, token: t }));
  }, token);
}

test("S-복습: STEP 을 마치면 그 STEP 복습, 틀린 문항은 해설, 다음 STEP 으로", async ({ page }) => {
  await asStudent(page);
  const calls = await fakeApi(page, (c) => {
    if (c.path === "/api/v2/assessment") return [200, { set: "r4-v1", run: 2, pre: true, post: false }]; // 사전은 이미 냄
    if (c.path === "/api/v2/review" && c.method === "GET") return [200, { set: "rv-v1", run: 2, count: 3, done: null }];
    if (c.path === "/api/v2/review" && c.method === "POST") return [201, { saved: true, answers: [1, 2, 3], correct: 2, total: 3, key: [1, 2, 0], explain: [["a", "a"], ["b", "b"], ["물음표부터는 쿼리스트링이에요.", "x"]] }];
  });
  await page.goto(`/control/review?step=weather&next=${encodeURIComponent("/control/transfer")}`);
  await expect(page.getByRole("heading", { name: "STEP 1 복습" })).toBeVisible();
  const check = page.getByRole("button", { name: "확인하기" });
  await expect(check).toBeDisabled();
  const items = page.getByTestId("review-item");
  await expect(items).toHaveCount(3);
  await items.nth(0).getByRole("radio").nth(1).check();
  await items.nth(1).getByRole("radio").nth(2).check();
  await items.nth(2).getByRole("radio").nth(3).check(); // 틀림
  await checkLayout(page, "S-복습-풀기");
  await check.click();
  await expect.poll(() => calls.find((c) => c.path === "/api/v2/review" && c.method === "POST")?.body).toEqual({ step: "weather", set: "rv-v1", answers: [1, 2, 3], run: 2 });
  await expect(page.getByTestId("review-score")).toHaveText("3문항 중 2문항을 맞혔어요.");
  await expect(items.nth(2)).toContainText("다시 보기: 물음표부터는 쿼리스트링이에요.");
  await expect(items.nth(0)).toContainText("맞았어요.");
  await checkLayout(page, "S-복습-결과");
  await expect(page.getByRole("link", { name: "다음 STEP 시작하기" })).toHaveAttribute("href", "/control/transfer");
});

test("S-복습: 바깥 주소로는 보내지 않고, 서버가 답하지 않으면 건너뛸 수 있다", async ({ page }) => {
  await asStudent(page);
  await fakeApi(page, (c) =>
    c.path === "/api/v2/review" ? [503, { error: "DOWN" }] : c.path === "/api/v2/assessment" ? [200, { set: "r4-v1", run: 2, pre: true, post: false }] : undefined,
  );
  await page.goto(`/control/review?step=ai&next=${encodeURIComponent("https://evil.test/")}`);
  await expect(page.getByText("건너뛰고 수업을 이어가도 돼요")).toBeVisible();
  await expect(page.getByRole("link", { name: "건너뛰기" })).toHaveAttribute("href", "/control");
});

test("S-리포트: 사후를 내면 그 자리 리포트(맞힌 수 변화·문항별·복습), 순위·평균 없이 골든벨로", async ({ page }) => {
  await asStudent(page);
  await fakeApi(page, (c) => {
    if (c.path === "/api/v2/assessment" && c.method === "GET") return [200, { set: "r4-v1", run: 2, pre: true, post: false }];
    if (c.path === "/api/v2/assessment" && c.method === "POST") return [201, { saved: true }];
    if (c.path === "/api/v2/report")
      return [200, {
        pre: { correct: 3, total: 8, marks: ["1", "1", "1", "0", "?", "0", "0", "0"] },
        post: { correct: 7, total: 8, marks: ["1", "1", "1", "1", "1", "1", "1", "0"] },
        reviews: [{ step: "weather", correct: 2, total: 3 }, { step: "ai", correct: 3, total: 3 }],
      }];
  });
  await page.goto("/control/quiz");
  page.on("dialog", (d) => d.accept());
  for (let i = 0; i < 8; i++) {
    await page.getByRole("radio").first().check();
    if (i < 7) await page.getByRole("button", { name: "다음" }).click();
  }
  await page.getByRole("button", { name: "제출" }).click();
  const report = page.getByTestId("my-report");
  await expect(report.getByTestId("report-change")).toHaveText("맞힌 문항이 3개에서 7개로 늘었어요.");
  await expect(report).toContainText("한두 문항 차이는 우연일 수도 있어요");
  await expect(report).toContainText("STEP 1 2/3");
  await expect(report).toContainText("STEP 3 안 풂");
  await expect(report).not.toContainText(/평균|순위/);
  await checkLayout(page, "S-리포트");
  await report.getByRole("button", { name: "골든벨로" }).click();
  await expect(page.getByTestId("my-report")).toHaveCount(0);
});

test("T-03 전자칠판: 도전한 방 수와 순위를 스크롤 없이 보여 준다", async ({ page }) => {
  await signIn(page);
  await fakeApi(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/t/board?institution=${A}`);
  await expect(page.getByText("3개 방이 도전했어요.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "T-03-전자칠판-1280.png") });
  await checkLayout(page, "T-03-전자칠판");
});

test("T-03 전자칠판: 방 40개도 1280×720 에서 두 열로 스크롤 없이", async ({ page }) => {
  await signIn(page);
  await fakeApi(page, (c) => (c.path === "/api/v2/teacher/overview" ? [200, overview(40)] : undefined));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/t/board?institution=${A}`);
  await expect(page.getByRole("rowheader", { name: "40번" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "T-03-전자칠판-40방-1280.png") });
});

test("T-07 준비시간: 항목별로 적으면 합계가 보이고, 저장하면 수업 현황으로 간다", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page, (c) =>
    c.method === "POST" && c.path === "/api/v2/teacher/prep" ? [200, { log: { logDate: today(), minutes: 110, note: "키트 점검", parts: null } }] : undefined,
  );
  await page.goto(`/t/prep?institution=${A}`);
  await page.getByLabel("교안·설명서 읽기").fill("40");
  await page.getByLabel("연수").fill("60");
  await page.getByLabel("키트 설치·점검").fill("10");
  await expect(page.getByText("110분")).toBeVisible();
  await page.getByLabel(/메모/).fill("키트 점검");
  await checkLayout(page, "T-07-준비시간");
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page).toHaveURL(/\/t\/class\?institution=/, { timeout: 60_000 });
  expect(calls.find((c) => c.method === "POST" && c.path === "/api/v2/teacher/prep")?.body).toEqual({
    institution: A, parts: { read: 40, training: 60, kit: 10, rehearsal: 0, other: 0 }, note: "키트 점검",
  });
});

test("A-02 학기 말 설문: 의향을 골라야 제출된다", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page, (c) =>
    c.method === "POST" && c.path === "/api/v2/teacher/survey"
      ? [200, { term: "2026-2", survey: { intent: 2, reason: null, createdAt: new Date().toISOString() } }]
      : undefined,
  );
  await page.goto(`/t/survey?institution=${A}`);
  const submit = page.getByRole("button", { name: "제출" });
  await expect(submit).toBeDisabled();
  await checkLayout(page, "A-02-학기말설문");
  await page.getByRole("radio", { name: "아마 쓰겠음" }).check();
  await submit.click();
  await expect(page.getByRole("status").filter({ hasText: "저장했습니다." })).toBeVisible();
  expect((calls.find((c) => c.method === "POST" && c.path === "/api/v2/teacher/survey")?.body as { intent: number }).intent).toBe(2);
});

test("T-06 테스트 모드 켜고 끄기", async ({ page }) => {
  await signIn(page);
  let on = false;
  const calls = await fakeApi(page, (c) => {
    if (c.path !== "/api/v2/teacher/test-mode") return;
    if (c.method === "POST") on = (c.body as { on: boolean }).on;
    return [200, on ? { on: true, until: "2099-01-01T03:00:00Z", code: "hana" } : { on: false }];
  });
  await page.goto(`/t/test?institution=${A}`);
  await expect(page.getByText("이 PC는 테스트 모드가 꺼져 있습니다.")).toBeVisible();
  await checkLayout(page, "T-06-테스트모드");
  await page.getByRole("button", { name: "켜기" }).click();
  await expect(page.getByText("이 PC는 테스트 모드입니다.")).toBeVisible();
  await page.getByRole("button", { name: "끄기" }).click();
  await expect(page.getByText("이 PC는 테스트 모드가 꺼져 있습니다.")).toBeVisible();
  expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([{ institution: A, on: true }, { on: false }]);
});

test("T-06 켜면 실습실로 바로 이동하고, 꺼지면 실습 화면에 남지 않는다", async ({ page }) => {
  await signIn(page);
  let on = false;
  await fakeApi(page, (c) => {
    if (c.path === "/api/v2/teacher/test-mode") {
      if (c.method === "POST") on = (c.body as { on: boolean }).on;
      return [200, on ? { on: true, until: "2099-01-01T03:00:00Z" } : { on: false }];
    }
    if (!["/api/v2/assessment", "/api/v2/class-hours", "/api/v2/progress"].includes(c.path)) return;
    if (!on) return [401, { error: "BAD_TOKEN" }]; // 자리표시 토큰은 테스트 모드 쿠키 없이는 통과하지 못한다
    if (c.path === "/api/v2/assessment") return [200, { pre: false, post: false, test: true }];
    return [200, c.path === "/api/v2/class-hours" ? { hours: 3 } : { ok: true, test: true }];
  });
  await page.goto(`/t/test?institution=${A}`);
  const go = page.getByRole("button", { name: "실습실로 이동" });
  await expect(page.getByText("이 PC는 테스트 모드가 꺼져 있습니다.")).toBeVisible();
  await expect(go).toHaveCount(0);
  await page.getByRole("button", { name: "켜기" }).click();
  await go.click();
  await expect(page.getByRole("heading", { name: "실습 현황" })).toBeVisible({ timeout: 60_000 }); // 사전 문항이 아니라 허브
  await expect(page).toHaveURL(/\/control$/);
  await expect(page.getByText("이 PC는 테스트 모드예요")).toBeVisible();

  on = false;
  await page.reload();
  await expect(page).toHaveURL(/\/k\/hana$/, { timeout: 60_000 });
});
