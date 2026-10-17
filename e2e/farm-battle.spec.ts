import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { lockRoom, STATE_KEY, seededState, blockWrites } from "./helpers";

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

async function openBattle(page: Page, rules: object[], posts: string[] = []) {
  await blockWrites(page);
  await page.route("**/api/farm-score", (route) => {
    posts.push(route.request().postData() ?? "");
    return route.fulfill({ json: { posted: true } });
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
  expect(JSON.parse(posts[0])).toEqual({ room: 1, kind: "disease", score: parseInt(first) });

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
