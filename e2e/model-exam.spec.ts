import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lockRoom, STATE_KEY, seededState, blockWrites, passWebcamStep } from "./helpers";
import { scoreExam } from "../lib/examScore";

// ━━━ 캡스톤 ③ AI 공통 시험 (lib/examScore.ts · app/api/challenge · ModelExam · ChallengePanel) ━━━
//   ▸ 교육용 DB 의 시험 표(class_challenge·challenge_results)와 /api/challenge 는 전부 목으로 받는다.
//     운영 DB 로는 아무것도 나가지 않는다(blockWrites 가 /api/challenge 도 끊는다).
//   ▸ 학생 흐름은 STEP 2 에서 실제로 학습한 모델로 시험을 치른다(진짜 tfjs 판정).

const sample = (p: string) =>
  `data:image/jpeg;base64,${readFileSync(join(__dirname, "..", "public", "train-samples", p)).toString("base64")}`;
const PHOTOS = [sample("healthy/healthy_01.jpg"), sample("healthy/healthy_02.jpg"), sample("diseased/blight_01.jpg"), sample("diseased/blight_02.jpg")];

/** 시험 표 목 — meta 를 바꾸면 다음 폴링부터 새 시험으로 보인다 */
async function mockExam(page: Page, exam: { id: number; mode: string } | null, results: object[] = []) {
  await page.route("**/rest/v1/class_challenge**", (route) => {
    const url = route.request().url();
    if (!exam) return route.fulfill({ json: [] });
    return route.fulfill({ json: url.includes("select=photos") ? [{ photos: PHOTOS }] : [{ ...exam, created_at: new Date().toISOString() }] });
  });
  await page.route("**/rest/v1/challenge_results**", (route) => route.fulfill({ json: results }));
}

const skipIfNoDb = async (page: Page) => {
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은", { exact: false }).or(page.getByText("교육용 데이터베이스가 연결된 수업에서", { exact: false })).first().isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
};

test("공통 시험 — 채점은 맞힘 10 · 판단보류 7 · 틀림 0", () => {
  const r = scoreExam(
    ["healthy", "healthy", "diseased", "diseased"],
    [{ cls: "healthy", hold: false }, { cls: "diseased", hold: false }, { cls: "diseased", hold: true }, { cls: "diseased", hold: false }]
  );
  expect(r).toEqual({ marks: ["ok", "wrong", "hold", "ok"], correct: 2, held: 1, wrong: 1, score: 27 });
});

test("공통 시험 — 선생님이 사진 4장·정답·비밀번호로 시험을 낸다 (224 정사각형 JPEG 로 줄여 보낸다)", async ({ page }) => {
  await blockWrites(page);
  await mockExam(page, null);
  let sent: Record<string, unknown> | null = null;
  await page.route("**/api/challenge", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "create") sent = body;
    return route.fulfill({ json: body.action === "create" ? { id: 7 } : { rooms: 0, photos: [] } });
  });
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);

  const dir = join(__dirname, "..", "public", "train-samples");
  await page.getByLabel(/사진 고르기/).setInputFiles([
    join(dir, "healthy/healthy_01.jpg"), join(dir, "healthy/healthy_02.jpg"),
    join(dir, "diseased/blight_01.jpg"), join(dir, "diseased/blight_02.jpg"),
  ]);
  await expect(page.getByRole("img", { name: /^시험 사진/ })).toHaveCount(4);
  const create = page.getByRole("button", { name: "시험 내기" });
  await expect(create).toBeDisabled(); // 정답·비밀번호 전에는 잠겨 있다
  for (const [i, a] of ["건강한 잎", "건강한 잎", "병해 잎", "병해 잎"].entries())
    await page.getByLabel(`정답 ${i + 1}`).selectOption({ label: a });
  const panel = page.locator("section", { has: page.getByRole("heading", { name: "AI 공통 시험" }) });
  await panel.getByLabel("비밀번호", { exact: true }).fill("1234");
  await create.click();
  await expect(page.getByText("시험을 냈어요", { exact: false })).toBeVisible();

  expect(sent).not.toBeNull();
  const body = sent as unknown as { mode: string; pin: string; answers: string[]; photos: string[] };
  expect(body.mode).toBe("leaf");
  expect(body.pin).toBe("1234");
  expect(body.answers).toEqual(["healthy", "healthy", "diseased", "diseased"]);
  expect(body.photos).toHaveLength(4);
  for (const p of body.photos) expect(p).toMatch(/^data:image\/jpeg;base64,/);
  // 모델 입력 크기(224×224)로 줄였는지 — 받은 사진을 그려 크기를 잰다
  const size = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, body.photos[0]);
  expect(size).toEqual([224, 224]);
});

test("공통 시험 — 선생님 순위표: 점수 순, 동점 같은 순위, 사진별 맞힘 수, 표가 없으면 마이그레이션 안내", async ({ page }) => {
  await blockWrites(page);
  const now = new Date().toISOString();
  await mockExam(page, { id: 7, mode: "leaf" }, [
    { challenge_id: 7, room: 2, score: 37, correct: 3, held: 1, wrong: 0, created_at: now },
    { challenge_id: 7, room: 5, score: 40, correct: 4, held: 0, wrong: 0, created_at: now },
    { challenge_id: 7, room: 9, score: 37, correct: 3, held: 1, wrong: 0, created_at: now },
  ]);
  await page.route("**/api/challenge", (route) =>
    route.fulfill({ json: { rooms: 3, photos: [{ ok: 3, hold: 0, wrong: 0 }, { ok: 2, hold: 1, wrong: 0 }, { ok: 3, hold: 0, wrong: 0 }, { ok: 2, hold: 1, wrong: 0 }] } })
  );
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  const rows = page.locator("table", { has: page.getByRole("columnheader", { name: "맞힘 · 보류 · 틀림" }) }).locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("1위");
  await expect(rows.nth(0)).toContainText("5번 방");
  await expect(rows.nth(0)).toContainText("40 / 40");
  await expect(rows.nth(1)).toContainText("2위");
  await expect(rows.nth(1)).toContainText("2번 방");
  await expect(rows.nth(2)).toContainText("2위");
  await expect(rows.nth(2)).toContainText("9번 방");
  await expect(page.getByText("15개 방 중 3개 방이 답안을 냈어요", { exact: false })).toBeVisible();
  await expect(page.getByText("맞힘 2 · 보류 1 · 틀림 0").first()).toBeVisible();

  // 표가 없는 DB(migration-009 미적용)
  const page2 = await page.context().newPage();
  await blockWrites(page2);
  await page2.route("**/rest/v1/class_challenge**", (route) => route.fulfill({ status: 404, json: { message: "relation does not exist" } }));
  await page2.goto("/teacher");
  await expect(page2.getByText("migration-009-challenge.sql", { exact: false }).first()).toBeVisible({ timeout: 30_000 });
});

test("공통 시험 — 모델이 없으면 응시할 수 없다 · 375px 가로 넘침 없음 · 접근성 위반 없음", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await blockWrites(page);
  await mockExam(page, { id: 7, mode: "leaf" });
  await lockRoom(page);
  await page.addInitScript(
    ([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)),
    [STATE_KEY, seededState()] as const
  );
  await page.goto("/control/app");
  await expect(page.getByRole("heading", { name: "③ AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  await expect(page.getByText("사진 4장 · 잎 모드", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.locator("#cap-exam").getByRole("alert")).toHaveText("STEP 2 모델이 없어요. STEP 2에서 학습과 평가를 마쳐요.");

  await page.waitForTimeout(400);
  const m = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(m[0]).toBeLessThanOrEqual(m[1]);
  const axe = await new AxeBuilder({ page }).include("#cap-exam").analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => v.id)).toEqual([]);
});

test("공통 시험 — STEP 2 에서 학습한 내 모델로 판정해 답안을 내면 점수와 정답이 보이고, 다시 응시할 수 없다", async ({ page }) => {
  test.setTimeout(300_000);
  await blockWrites(page);
  await lockRoom(page);

  // ── STEP 2: 잎 모드로 실제 학습·홀드아웃 평가 (모델이 이 PC 에 저장된다) ──
  await page.route(/\/api\/score|\/rest\/v1\/room_scores/, (route) => route.fulfill({ json: { posted: false } }));
  await page.goto("/control/yolo");
  await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 90_000 });
  for (const name of ["건강한 잎", "병해 잎"]) {
    const load = page.getByRole("button", { name: `${name} 견본 불러오기`, exact: true });
    await load.click();
    await expect(load).toContainText("견본 불러오기 완료", { timeout: 120_000 });
  }
  const next = page.getByRole("button", { name: "다음 ›" });
  await next.click();
  await passWebcamStep(page);
  await next.click();
  await next.click();
  await page.locator("#yolo-config-cell").fill("const config = { epochs: 5, learningRate: 0.001 };");
  await page.getByRole("button", { name: "실행", exact: true }).click();
  await expect(page.getByRole("button", { name: "다시 실행", exact: true })).toBeVisible({ timeout: 120_000 });
  await next.click();
  await page.getByRole("button", { name: "홀드아웃 테스트 시작" }).click();
  await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({ timeout: 60_000 });

  // 캡스톤 문을 연다(나머지 STEP 완료 표시만 더한다 — 학습한 모델과 기록은 그대로)
  await page.evaluate(([key, seed]) => {
    const s = JSON.parse(localStorage.getItem(key as string)!);
    localStorage.setItem(key as string, JSON.stringify({ ...s, stations: (seed as { stations: object }).stations }));
  }, [STATE_KEY, seededState()] as const);

  // ── 캡스톤 ③: 시험 목 + 채점 목 ──
  await mockExam(page, { id: 7, mode: "leaf" });
  const submits: { preds: { cls: string; hold: boolean }[]; room: number; challengeId: number }[] = [];
  await page.route("**/api/challenge", (route) => {
    const body = route.request().postDataJSON();
    if (body.action !== "submit") return route.fulfill({ json: { rooms: 0, photos: [] } });
    submits.push(body);
    const r = scoreExam(["healthy", "healthy", "diseased", "diseased"], body.preds);
    return route.fulfill({ json: { ...r, answers: ["healthy", "healthy", "diseased", "diseased"], already: false } });
  });
  await page.goto("/control/app");
  await skipIfNoDb(page);
  await page.getByRole("button", { name: "시험 시작" }).click();
  const status = page.locator("#cap-exam").getByRole("status");
  await expect(status).toContainText(/\d+점 \/ 40점/, { timeout: 60_000 });

  expect(submits).toHaveLength(1);
  expect(submits[0].room).toBe(1);
  expect(submits[0].challengeId).toBe(7);
  expect(submits[0].preds).toHaveLength(4);
  for (const p of submits[0].preds) {
    expect(["healthy", "diseased"]).toContain(p.cls);
    expect(typeof p.hold).toBe("boolean");
  }
  const expected = scoreExam(["healthy", "healthy", "diseased", "diseased"], submits[0].preds);
  await expect(status).toContainText(`${expected.score}점 / 40점`);
  await expect(page.locator("#cap-exam").getByText("정답 건강한 잎")).toHaveCount(2);
  await expect(page.locator("#cap-exam").getByText("정답 병해 잎")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "시험 시작" })).toHaveCount(0);

  // 새로 고쳐도 낸 결과가 그대로이고, 답안을 다시 보내지 않는다
  await page.reload();
  await expect(page.locator("#cap-exam").getByRole("status")).toContainText(`${expected.score}점 / 40점`);
  await expect(page.getByRole("button", { name: "시험 시작" })).toHaveCount(0);
  expect(submits).toHaveLength(1);

  // 익음 모드 시험에는 잎 모델로 응시할 수 없다
  await page.unroute("**/rest/v1/class_challenge**");
  await mockExam(page, { id: 8, mode: "ripeness" });
  await page.reload();
  await page.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.locator("#cap-exam").getByRole("alert")).toContainText("이 시험은 딸기 익음 모드 모델용이에요");
  expect(submits).toHaveLength(1);
});
