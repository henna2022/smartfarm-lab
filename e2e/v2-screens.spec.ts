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

type Call = { method: string; path: string; body: unknown };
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

/** /api/v2/** 를 가짜로 받는다. handler 가 undefined 면 기본 응답 */
async function fakeApi(page: Page, handler: Handler = () => undefined) {
  const calls: Call[] = [];
  await page.route("**/api/v2/**", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c = { method: req.method(), path: url.pathname, body: req.postData() ? JSON.parse(req.postData()!) : null };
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

test("T-05 물 주기: 쿨다운이면 남은 초 동안 버튼을 막는다", async ({ page }) => {
  await signIn(page);
  const calls = await fakeApi(page, (c) => {
    if (c.path !== "/api/v2/teacher/water") return;
    return (c.body as { room: number }).room === 3 ? [429, { error: "PUMP_COOLDOWN", waitMs: 30_000 }] : [200, { ok: true, kit: "hana-05" }];
  });
  await page.goto(`/t/care?institution=${A}`);
  await checkLayout(page, "T-05-물주기");
  const water = page.getByRole("button", { name: "물 주기" });
  await expect(water).toHaveCount(26); // 시연 키트 + 25방
  await water.nth(3).click();
  await expect(page.getByText(/\d+초 뒤 다시/)).toBeVisible();
  await expect(water.nth(3)).toBeDisabled();
  await water.nth(5).click();
  await expect(page.getByText(/물을 줬습니다/)).toBeVisible();
  expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
    { institution: A, room: 3 },
    { institution: A, room: 5 },
  ]);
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
