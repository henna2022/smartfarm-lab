import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { lockRoom, STATE_KEY, seededState, blockWrites, fakeRoomToken, seedRoomToken } from "./helpers";
import { roomCode, roomCodeReady, signRoomToken } from "../lib/roomCode";

// ━━━ 캡스톤 ④·⑤ 자동 스마트팜 대결 (app/control/app/farmSim.ts · FarmBattle.tsx) ━━━
//   ▸ 같은 규칙이면 같은 점수(결정적), 병해 대응 규칙이 병해 손실을 줄이는지, 선생님 순위표.
//   ▸ 점수 쓰기(/api/farm-score)는 목으로 받는다 — 운영 DB 로 나가지 않는다.
//   ▸ 그래프 재생(6초)은 대부분 「동작 줄이기」로 건너뛴다. 재생 자체는 첫 테스트에서 한 번 본다.

const WATER = { id: 1, source: "sensor", condition: "토양수분이 40% 아래로 내려가면(마름)", action: "물을 준다" };
const FAN = { id: 2, source: "sensor", condition: "습도가 80%를 넘으면(과습)", action: "환기팬을 켠다" };
const NOTIFY = { id: 3, source: "yolo", condition: "병해가 의심되면", action: "농장주에게 알림을 보낸다" };
// STEP 2 홀드아웃 24장 — 병해 12장 중 11장 맞힘(1장은 판단보류), 건강 12장 중 1장 오경보
const TESTS = [
  ...Array.from({ length: 11 }, () => ({ truth: "병", pred: "병" })),
  { truth: "병", pred: "병", hold: true },
  ...Array.from({ length: 11 }, () => ({ truth: "건강", pred: "건강" })),
  { truth: "건강", pred: "병" },
];

async function openBattle(page: Page, rules: object[], posts: string[] = [], { token = true } = {}) {
  await blockWrites(page);
  if (token) await seedRoomToken(page);
  await page.route("**/api/farm-score", (route) => {
    posts.push(route.request().postData() ?? "");
    return route.fulfill({ json: { posted: true, score: 0 } });
  });
  await lockRoom(page);
  await page.addInitScript(
    ([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)),
    [STATE_KEY, { ...seededState(), yolo_tests: TESTS, automation_rules: rules }] as const
  );
  await page.goto("/control/app");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
}

/** 대결 한 판의 칸 (제목으로 이름 붙은 group) */
const panel = (page: Page, title: string) => page.getByRole("group", { name: title });
const DISEASE = "④ 병해 대결 · 가상 7일";
const GROWTH = "⑤ 생육 대결 · 가상 30일";

async function runDisease(page: Page) {
  const p = panel(page, DISEASE);
  await p.getByRole("button", { name: /병해 대결 시작|다시 돌리기/ }).click();
  const score = p.getByRole("status").getByText(/^\d+점$/);
  await expect(score).toBeVisible();
  const row = async (name: string) =>
    Number(
      (await p.locator("dt").filter({ hasText: new RegExp(`^${name}$`) }).locator("xpath=following-sibling::dd[1]").innerText())
        .replace(/\D/g, "")
    );
  return {
    score: await score.innerText(),
    healthy: await row("병 없이 지킨 포기"),
    sick: (await row("병든 포기")) + (await row("잃은 포기")),
  };
}

test("대결 — 같은 규칙이면 몇 번을 돌려도, 새로 고쳐도 같은 점수 · 점수는 순위표로 올라간다", async ({ page }) => {
  const posts: string[] = [];
  await openBattle(page, [WATER, FAN, NOTIFY], posts);
  await expect(page.getByText("병해 탐지 92% · 오경보 8% (시험 24장, 판단보류 1장)", { exact: false })).toBeVisible();

  // 첫 판은 재생을 본다 — 가상 날짜가 넘어가다 끝나면 점수가 뜬다
  const p = panel(page, DISEASE);
  await p.getByRole("button", { name: "병해 대결 시작" }).click();
  await expect(p.getByText(/가상 \d일째 \/ 7일/)).toBeVisible();
  const firstScore = p.getByRole("status").getByText(/^\d+점$/);
  await expect(firstScore).toBeVisible({ timeout: 15_000 });
  const first = await firstScore.innerText();
  // 점수가 아니라 규칙·모델 성적·방 토큰을 보낸다 — 서버가 같은 시뮬레이션으로 다시 계산한다
  const post = JSON.parse(posts[0]);
  expect(post).toMatchObject({ room: 1, kind: "disease" });
  expect(post).not.toHaveProperty("score");
  expect(post.token).toBe(fakeRoomToken());
  expect(post.rules.map((r: { action: string }) => r.action)).toEqual(["물을 준다", "환기팬을 켠다", "농장주에게 알림을 보낸다"]);
  expect(post.skill).toMatchObject({ target: "disease", tests: 24, holds: 1 });

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect((await runDisease(page)).score).toBe(first);
  await page.reload();
  expect((await runDisease(page)).score).toBe(first);

  // 생육 대결도 같은 규칙이면 같은 순수익
  const g = panel(page, GROWTH);
  await g.getByRole("button", { name: "생육 대결 시작" }).click();
  const won = await g.getByRole("status").getByText(/^-?[\d,]+원$/).innerText();
  await g.getByRole("button", { name: "다시 돌리기" }).click();
  await expect(g.getByRole("status").getByText(/^-?[\d,]+원$/)).toHaveText(won);
  expect(posts.map((x) => JSON.parse(x).kind)).toContain("growth");
});

test("대결 — 병해 대응 규칙(if disease: notify())이 있으면 병해 손실이 줄고 점수가 오른다", async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBattle(page, [WATER]);
  const without = await runDisease(page);

  const page2 = await context.newPage();
  await page2.emulateMedia({ reducedMotion: "reduce" });
  await openBattle(page2, [WATER, NOTIFY]);
  const withNotify = await runDisease(page2);

  expect(withNotify.sick).toBeLessThan(without.sick);
  expect(withNotify.healthy).toBeGreaterThan(without.healthy);
  expect(parseInt(withNotify.score)).toBeGreaterThan(parseInt(without.score));
});

test("대결 — 규칙이 없으면 시작할 수 없고, 375px 에서 결과까지 가로로 넘치지 않으며 접근성 위반이 없다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBattle(page, []);
  await expect(page.getByText("먼저 ②에서 규칙을 써요.")).toBeVisible();
  await expect(page.getByRole("button", { name: "병해 대결 시작" })).toBeDisabled();

  await openBattle(page, [WATER, FAN, NOTIFY]);
  await panel(page, DISEASE).getByRole("button", { name: "병해 대결 시작" }).click();
  await panel(page, GROWTH).getByRole("button", { name: "생육 대결 시작" }).click();
  await expect(panel(page, GROWTH).getByRole("status").getByText(/^-?[\d,]+원$/)).toBeVisible();
  await page.waitForTimeout(400); // 차트 리사이즈가 끝난 정지 상태에서 잰다
  const m = await page.evaluate(() => ({
    vw: document.documentElement.clientWidth,
    sw: document.documentElement.scrollWidth,
  }));
  expect(m.sw).toBeLessThanOrEqual(m.vw);

  const axe = await new AxeBuilder({ page }).include("#cap-battle").analyze();
  const bad = axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect(bad.map((v) => `${v.id} ×${v.nodes.length}`)).toEqual([]);
});

test("선생님 화면 — 대결 순위표: 생육 순, 동점 같은 순위, 병해 순위는 칸 안에", async ({ page }) => {
  const now = new Date().toISOString();
  await page.route("**/rest/v1/room_scores**", (route) => route.fulfill({ json: [] }));
  await page.route("**/rest/v1/room_farm_scores**", (route) =>
    route.fulfill({
      json: [
        { room: 2, disease_score: 90, growth_score: 41000, updated_at: now },
        { room: 5, disease_score: 97, growth_score: 61251, updated_at: now },
        { room: 9, disease_score: 52, growth_score: 41000, updated_at: now },
        { room: 11, disease_score: 88, growth_score: null, updated_at: now },
      ],
    })
  );
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은").isVisible()) {
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
  }
  await expect(page.getByRole("link", { name: "자리 코드표 ↗" }).first()).toHaveAttribute("href", "/teacher/codes");
  const table = page.locator("table", { has: page.getByRole("columnheader", { name: "생육 대결 (가상 순수익)" }) });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("1위");
  await expect(rows.nth(0)).toContainText("5번 방");
  await expect(rows.nth(0)).toContainText("61,251원");
  await expect(rows.nth(0)).toContainText("97점 (1위)");
  // 41,000원 동점 둘은 둘 다 2위, 병해 순위가 높은 방이 먼저
  await expect(rows.nth(1)).toContainText("2위");
  await expect(rows.nth(1)).toContainText("2번 방");
  await expect(rows.nth(2)).toContainText("2위");
  await expect(rows.nth(2)).toContainText("9번 방");
  // 생육 대결을 아직 안 돌린 방은 맨 아래, 순위 없음
  await expect(rows.nth(3)).toContainText("11번 방");
  await expect(rows.nth(3)).toContainText("88점 (3위)");
});

test("선생님 화면 — 대결 순위표가 없는 DB 는 실행할 마이그레이션을 알려 준다", async ({ page }) => {
  await page.route("**/rest/v1/room_scores**", (route) => route.fulfill({ json: [] }));
  await page.route("**/rest/v1/room_farm_scores**", (route) =>
    route.fulfill({ status: 404, json: { message: 'relation "public.room_farm_scores" does not exist' } })
  );
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은").isVisible()) {
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
  }
  await expect(page.getByText("migration-008-farm-scores.sql", { exact: false })).toBeVisible();
});

test("대결 — STEP 2 시험 기록이 없으면 연습 점수라 순위표로 보내지 않는다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const posts: string[] = [];
  await openBattle(page, [WATER, NOTIFY], posts);
  await page.evaluate(([key]) => {
    const s = JSON.parse(localStorage.getItem(key as string)!);
    localStorage.setItem(key as string, JSON.stringify({ ...s, yolo_tests: [] }));
  }, [STATE_KEY]);
  await page.addInitScript(([key]) => {
    const s = JSON.parse(localStorage.getItem(key as string)!);
    localStorage.setItem(key as string, JSON.stringify({ ...s, yolo_tests: [] }));
  }, [STATE_KEY]);
  await page.reload();
  await expect(page.getByText("STEP 2 시험 기록이 없어 기본값", { exact: false })).toBeVisible();
  await runDisease(page);
  await expect(panel(page, DISEASE).getByText("연습 점수예요", { exact: false })).toBeVisible();
  expect(posts).toHaveLength(0);
});

test("규칙 코드 셀: 상속 키(constructor·toString)는 조건·행동이 아니고, 예전에 저장된 깨진 규칙은 새로고침으로 풀린다", async ({ page }) => {
  const { parseRuleCell } = await import("../app/control/app/parseRuleCell");
  expect(parseRuleCell("if constructor: notify()", "ko").ok).toBe(false);
  expect(parseRuleCell("if soil < 40: toString()", "ko").ok).toBe(false);
  // 고치기 전 파서가 「if constructor: notify()」로 저장하던 꼴(조건이 표에 없고 source 도 없음): 이 규칙 하나로 화면이 오류에 머물렀다
  const broken = { id: 9, condition: "constructor", action: "농장주에게 알림을 보낸다" };
  await blockWrites(page);
  await lockRoom(page, "12");
  await page.addInitScript(
    ([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)),
    ["dg_sim_state:12", { ...seededState(), automation_rules: [WATER, broken] }] as const
  );
  await page.goto("/control/app");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  await expect(page.getByText("give_water()", { exact: false }).first()).toBeVisible();
});

// 대결 점수 검사는 Node 에서 함수로 시험한다: HTTP 로 시험하면 검사가 무너진 날 그 요청이 운영 DB 에 써진다(G4-3)
test("대결 점수 검사: 잘못된 방·토큰·규칙·성적은 DB 에 닿기 전에 거절한다 (서버에 보내지 않음)", async () => {
  const { checkFarmScore } = await import("../app/api/farm-score/check");
  const skill = { target: "disease", pos: 12, posHit: 11, neg: 12, negFalse: 1, holds: 1 };
  const rule = [{ condition: WATER.condition, action: WATER.action }];
  expect(checkFarmScore({})).toMatchObject({ ok: false, error: "BAD_ROOM", status: 400 });
  expect(checkFarmScore({ room: 1, kind: "score" })).toMatchObject({ ok: false, error: "BAD_KIND" });
  // 자리 코드로 받은 방 확인 표시가 없거나 남의 방 것이면 받지 않는다
  expect(checkFarmScore({ room: 1, kind: "growth", token: "t".repeat(32), rules: rule, skill })).toMatchObject({ ok: false, error: "BAD_TOKEN", status: 401 });
  test.skip(!roomCodeReady(), "테스트 쪽에 서버와 같은 비밀값(.env.local)이 없음");
  const token = signRoomToken(1);
  expect(checkFarmScore({ room: 2, kind: "growth", token, rules: rule, skill })).toMatchObject({ ok: false, error: "BAD_TOKEN" });
  expect(checkFarmScore({ room: 1, kind: "disease", token, rules: [{ condition: "없는 조건", action: "물을 준다" }], skill, score: 100 })).toMatchObject({ ok: false, error: "BAD_RULES" });
  // 상속 키(constructor 등)는 조건 목록에 「있는」 것처럼 보여도 조건이 아니다
  for (const condition of ["constructor", "__proto__"])
    expect(checkFarmScore({ room: 1, kind: "growth", token, rules: [{ condition, action: "물을 준다" }], skill })).toMatchObject({ ok: false, error: "BAD_RULES" });
  expect(checkFarmScore({ room: 1, kind: "growth", token, rules: rule, skill: { ...skill, posHit: 99 } })).toMatchObject({ ok: false, error: "BAD_SKILL" });
  // 병해 잎 2장만 시험해 「탐지 100%」를 주장하는 성적은 받지 않는다(종류마다 4장 이상)
  expect(checkFarmScore({ room: 1, kind: "growth", token, rules: rule, skill: { ...skill, pos: 2, posHit: 2 } })).toMatchObject({ ok: false, error: "BAD_SKILL" });
  expect(checkFarmScore({ room: 1, kind: "growth", token, rules: rule, skill })).toMatchObject({ ok: true, room: 1, kind: "growth" });
});

// 서버 배선만 확인한다. 요청마다 잘못된 칸을 둘 이상 넣어, 검사 하나가 무너져도 다음 검사에서 막혀 쓰기가 나가지 않는다
test("대결·시험 API: 서버가 DB 에 닿기 전에 거절한다 (요청마다 잘못된 칸 둘 이상)", async ({ page }) => {
  await page.goto("/control");
  const call = (path: string, body: string) =>
    page.evaluate(
      async ([p, b]) => {
        const r = await fetch(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: b });
        return { status: r.status, body: await r.json().catch(() => null) };
      },
      [path, body] as const
    );
  const probe = await call("/api/farm-score", "null");
  if (probe.status === 503) test.skip(true, "교육용 DB·서비스 키 미설정 빌드");
  expect(probe).toEqual({ status: 400, body: { error: "BAD_ROOM" } });
  expect((await call("/api/farm-score", "[1,2]")).status).toBe(400);
  // 토큰이 틀리고 규칙·성적도 없다: 토큰 검사가 무너져도 규칙 검사에서 막힌다
  const noToken = await call("/api/farm-score", JSON.stringify({ room: 1, kind: "growth", token: "t".repeat(32), rules: [{ condition: "constructor", action: "물을 준다" }] }));
  expect(noToken).toEqual({ status: 401, body: { error: "BAD_TOKEN" } });
  expect((await call("/api/challenge", "null")).body).toEqual({ error: "BAD_ACTION" });
  // 답안 preds 가 비어 있어 토큰 검사가 무너져도 BAD_PREDS(시험은 4장 이상)에서 막힌다
  expect(await call("/api/challenge", JSON.stringify({ action: "submit", room: 3, challengeId: 1, preds: [] }))).toEqual({ status: 401, body: { error: "BAD_TOKEN" } });
  expect(await call("/api/challenge", JSON.stringify({ action: "mine", room: 3, challengeId: 1, token: "t".repeat(32) }))).toEqual({ status: 401, body: { error: "BAD_TOKEN" } });

  // 자리 코드는 DB 를 쓰지 않는다: 틀리면 403, 맞히면 그 방·오늘의 서명 토큰 (여분 방 15번만 쓴다)
  test.skip(!roomCodeReady(), "테스트 쪽에 서버와 같은 비밀값(.env.local)이 없음");
  const wrong = String((Number(roomCode(15)) + 1) % 10000).padStart(4, "0");
  expect(await call("/api/room-code", JSON.stringify({ action: "verify", room: 15, code: wrong }))).toEqual({ status: 403, body: { error: "BAD_CODE" } });
  expect(await call("/api/room-code", JSON.stringify({ action: "verify", room: 15, code: roomCode(15) }))).toEqual({ status: 200, body: { token: signRoomToken(15) } });
  expect((await call("/api/room-code", JSON.stringify({ action: "sheet", pin: "" }))).status).toBeGreaterThanOrEqual(403);
});

test("자리 코드 — 넣기 전에는 대결 점수를 보내지 않고, 맞히면 그 방 표시를 붙여 보낸다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const posts: string[] = [];
  const tries: unknown[] = [];
  await page.route("**/api/room-code", (route) => {
    const b = route.request().postDataJSON();
    tries.push(b);
    return b.code === "4821"
      ? route.fulfill({ json: { token: fakeRoomToken() } })
      : route.fulfill({ status: 403, json: { error: "BAD_CODE" } });
  });
  await openBattle(page, [WATER, NOTIFY], posts, { token: false });
  await runDisease(page);
  await expect(panel(page, DISEASE).getByText("자리 코드」를 넣고 다시 돌리면 순위표에 올라가요", { exact: false })).toBeVisible();
  expect(posts).toHaveLength(0);

  const gate = page.locator("section", { has: page.getByRole("heading", { name: "자리 코드" }) });
  const axe = await new AxeBuilder({ page }).include("#cap-code").analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => v.id)).toEqual([]);
  const input = gate.getByLabel("1번 방 코드");
  await input.fill("12ab345");
  await expect(input).toHaveValue("1234"); // 숫자 4자리만
  await gate.getByRole("button", { name: "코드 확인" }).click();
  await expect(gate.getByRole("alert")).toHaveText("코드가 맞지 않아요.");
  await input.fill("4821");
  await gate.getByRole("button", { name: "코드 확인" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1번 방으로 확인됐어요." })).toBeVisible();
  expect(tries).toEqual([
    { action: "verify", room: 1, code: "1234" },
    { action: "verify", room: 1, code: "4821" },
  ]);

  await runDisease(page);
  await expect.poll(() => posts.length).toBe(1);
  expect(JSON.parse(posts[0]).token).toBe(fakeRoomToken());
  // 새로 고쳐도 이 PC는 그 방으로 남는다
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "1번 방으로 확인됐어요." })).toBeVisible();
});

test("자리 코드표 — 비밀번호를 넣으면 15개 방 코드가 인쇄용으로 뜬다", async ({ page }) => {
  await blockWrites(page);
  await page.route("**/api/room-code", (route) =>
    route.request().postDataJSON().pin === "1111"
      ? route.fulfill({ json: { day: "2026-10-18", codes: Array.from({ length: 15 }, (_, i) => ({ room: i + 1, code: String(1000 + i) })) } })
      : route.fulfill({ status: 403, json: { error: "BAD_PIN" } })
  );
  await page.goto("/teacher/codes");
  const pin = page.getByLabel("비밀번호");
  await pin.fill("0000");
  await page.getByRole("button", { name: "코드표 보기" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("비밀번호가 맞지 않아요.");
  await pin.fill("1111");
  await page.getByRole("button", { name: "코드표 보기" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(15);
  await expect(page.getByRole("listitem").nth(14)).toContainText("15번 방");
  await expect(page.getByRole("listitem").nth(14)).toContainText("1014");
  await expect(page.getByText("2026-10-18 수업용")).toBeVisible();
  await expect(page.getByRole("button", { name: "인쇄" })).toBeVisible();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => v.id)).toEqual([]);
  // 인쇄하면 비밀번호 칸·단추는 빠지고 코드 15칸만 남는다
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "코드표 보기" })).toBeHidden();
  await expect(page.getByRole("listitem")).toHaveCount(15);
});

test("실물 연동 — 켤 때의 규칙만 쓰고, 규칙이 바뀌면 스스로 멈춘다(대결용 규칙이 펌프를 움직이지 않게)", async ({ page }) => {
  test.setTimeout(120_000);
  await lockRoom(page);
  await page.addInitScript(
    ([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)),
    [STATE_KEY, { ...seededState(), automation_rules: [WATER] }] as const
  );
  const patches: unknown[] = [];
  await page.route("**/api/device", (route) => {
    patches.push(route.request().postDataJSON());
    return route.fulfill({ json: [{ id: "esp32-01", pump_on: true }] });
  });
  await page.route("**/rest/v1/sensor_readings**", (route) =>
    route.fulfill({ json: [{ id: 3, device_id: "esp32-01", temp: 31, hum: 40, soil: 12, created_at: new Date(Date.now() - 3000).toISOString() }] })
  );
  await page.goto("/control/app");
  const bridge = page.getByRole("heading", { name: "실물 연동: 내 규칙이 진짜 기계를 움직여요" });
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  if (!(await bridge.isVisible())) test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");
  const linkOn = page.getByRole("button", { name: /실물 연동 켜기/ });
  await expect(linkOn).toBeVisible({ timeout: 30_000 });
  await linkOn.click();
  await expect(page.getByText("발동 → 급수 1회")).toBeVisible({ timeout: 30_000 });

  // 대결용으로 규칙을 하나 더 만든다(버튼 빌더) → 연동이 멈추고, 보드로 더는 명령이 나가지 않는다
  await page.getByText("코드가 어려우면 버튼으로 만들기").click();
  await page.getByLabel("만약 (조건)").selectOption({ label: "습도가 80%를 넘으면(과습)" });
  await page.getByLabel("그러면 (행동)").selectOption("환기팬을 켠다");
  await page.getByRole("button", { name: "＋ 규칙 추가" }).click();
  await expect(page.getByText("규칙이 바뀌어 실물 연동을 멈췄어요", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /실물 연동 켜기/ })).toBeVisible();
  const n = patches.length;
  await page.waitForTimeout(12_000); // 10초 주기가 한 번 지나도
  expect(patches.length).toBe(n);
});

test("전자칠판 보기 — 15개 방이 스크롤 없이 한 화면, 모드(잎·익음)가 다르면 따로 순위", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const now = new Date().toISOString();
  await page.route("**/rest/v1/room_farm_scores**", (route) =>
    route.fulfill({
      json: [
        { room: 2, disease_score: 90, growth_score: 41000, mode: "disease", updated_at: now },
        { room: 5, disease_score: 97, growth_score: 61251, mode: "disease", updated_at: now },
        { room: 9, disease_score: 80, growth_score: 50000, mode: "ripe", updated_at: now },
      ],
    })
  );
  await page.goto("/teacher/board?view=farm");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은").isVisible()) test.skip(true, "교육용 DB 미설정 빌드");
  await expect(page.getByText("15개 방 중 3개 방이 점수를 올렸어요", { exact: false })).toBeVisible();
  const rows = page.getByRole("row");
  await expect(rows).toHaveCount(16); // 머리 1 + 15개 방
  // 잎 모드 1위 5번, 익음 모드 1위 9번 — 모드가 섞이면 방 옆에 모드를 적는다
  await expect(rows.nth(1)).toContainText("1위");
  await expect(rows.nth(1)).toContainText("5번");
  await expect(rows.nth(1)).toContainText("61,251원");
  await expect(rows.nth(3)).toContainText("1위");
  await expect(rows.nth(3)).toContainText("9번");
  await expect(rows.nth(3)).toContainText("익음");
  await expect(rows.nth(15)).toContainText("15번");
  const fit = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight);
  expect(fit).toBe(true);
});

test("시험 API — 틀린 PIN 이 한도에 닿으면 그 동안은 맞는 PIN 도 거절한다(무차별 대입 차단)", async ({ page }) => {
  const pin = process.env.EDU_RESET_PIN?.trim();
  test.skip(!pin, "EDU_RESET_PIN 미설정 환경");
  await page.goto("/control");
  // 맞는 PIN 이 통과해도 모드·사진·정답 검사가 모두 틀린 요청이라(400) 검사 하나가 무너져도 DB 에는 닿지 않는다
  const create = (p: string) =>
    page.evaluate(async (pp) => {
      const r = await fetch("/api/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", pin: pp, mode: "e2e-none", photos: [], answers: ["e2e"] }),
      });
      return r.status;
    }, p);
  const first = await create(pin!);
  if (first === 503) test.skip(true, "교육용 DB·서비스 키 미설정 빌드");
  if (first === 429) test.skip(true, "다른 실행이 이미 한도를 채움 — 1분 뒤 다시");
  expect(first).toBe(400); // 맞는 PIN → 모드 검사에서 거절
  for (let i = 0; i < 8; i++) expect(await create(`wrong-${i}`)).toBe(403);
  expect(await create(pin!)).toBe(429); // 한도 동안은 맞는 PIN 도 거절
});

test("실물 연동 — 센서 응답을 기다리는 사이 연동을 끄면 그 평가는 명령을 보내지 않는다", async ({ page }) => {
  test.setTimeout(120_000);
  await lockRoom(page);
  await page.addInitScript(
    ([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)),
    [STATE_KEY, { ...seededState(), automation_rules: [WATER] }] as const
  );
  const patches: unknown[] = [];
  await page.route("**/api/device", (route) => {
    patches.push(route.request().postDataJSON());
    return route.fulfill({ json: [{ id: "esp32-01", pump_on: true }] });
  });
  let slow = false;
  await page.route("**/rest/v1/sensor_readings**", async (route) => {
    if (slow) await new Promise((r) => setTimeout(r, 4000)); // 평가 중 센서 조회가 느린 순간
    return route.fulfill({ json: [{ id: 3, device_id: "esp32-01", temp: 31, hum: 40, soil: 12, created_at: new Date(Date.now() - 3000).toISOString() }] });
  });
  await page.goto("/control/app");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  if (!(await page.getByRole("heading", { name: "실물 연동: 내 규칙이 진짜 기계를 움직여요" }).isVisible()))
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");
  const linkOn = page.getByRole("button", { name: /실물 연동 켜기/ });
  await expect(linkOn).toBeVisible({ timeout: 30_000 });
  slow = true;
  await linkOn.click(); // 첫 평가가 시작되고 센서 조회에서 4초 기다린다
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "실물 연동 끄기" }).click(); // 기다리는 사이 끈다
  await page.waitForTimeout(6000);
  expect(patches).toHaveLength(0);
});
