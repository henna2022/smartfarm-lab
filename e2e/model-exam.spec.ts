import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lockRoom, STATE_KEY, seededState, blockWrites, passWebcamStep, fakeRoomToken, seedRoomToken } from "./helpers";
import { scoreExam } from "../lib/examScore";

// ━━━ 캡스톤 ③ AI 공통 시험 (lib/examScore.ts · app/api/challenge · ModelExam · ChallengePanel) ━━━
//   ▸ 교육용 DB 의 시험 표(class_challenge·challenge_results)와 /api/challenge 는 전부 목으로 받는다.
//     운영 DB 로는 아무것도 나가지 않는다(blockWrites 가 /api/challenge 도 끊는다).
//   ▸ 학생 흐름은 STEP 2 에서 실제로 학습한 모델로 시험을 치른다(진짜 tfjs 판정).

const sample = (p: string) =>
  `data:image/jpeg;base64,${readFileSync(join(__dirname, "..", "public", "train-samples", p)).toString("base64")}`;
const PHOTOS = [sample("healthy/healthy_01.jpg"), sample("healthy/healthy_02.jpg"), sample("diseased/blight_01.jpg"), sample("diseased/blight_02.jpg")];

/** 시험 표 목 — closed 가 참이면 마감된 시험 */
async function mockExam(page: Page, exam: { id: number; mode: string; closed?: boolean } | null) {
  await page.route("**/rest/v1/class_challenge**", (route) => {
    const url = route.request().url();
    if (!exam) return route.fulfill({ json: [] });
    return route.fulfill({
      json: url.includes("select=photos")
        ? [{ photos: PHOTOS }]
        : [{ id: exam.id, mode: exam.mode, created_at: new Date().toISOString(), closed_at: exam.closed ? new Date().toISOString() : null }],
    });
  });
}

const skipIfNoDb = async (page: Page) => {
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은", { exact: false }).or(page.getByText("교육용 데이터베이스가 연결된 수업에서", { exact: false })).first().isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
};
const examPanel = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "AI 공통 시험" }) });

test("공통 시험 — 채점은 맞힘 10 · 판단보류 7 · 틀림 0", () => {
  const r = scoreExam(
    ["healthy", "healthy", "diseased", "diseased"],
    [{ cls: "healthy", hold: false }, { cls: "diseased", hold: false }, { cls: "diseased", hold: true }, { cls: "diseased", hold: false }]
  );
  expect(r).toEqual({ marks: ["ok", "wrong", "hold", "ok"], correct: 2, held: 1, wrong: 1, score: 27 });
});

test("공통 시험 — 선생님 도구에서 사진 4장·정답·비밀번호로 시험을 낸다 (224 정사각형 JPEG 로 줄여 보낸다)", async ({ page }) => {
  await blockWrites(page);
  await mockExam(page, null);
  let sent: Record<string, unknown> | null = null;
  await page.route("**/api/challenge", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "create") sent = body;
    return route.fulfill({ json: body.action === "create" ? { id: 7 } : { closed: false, rooms: [] } });
  });
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  const panel = examPanel(page);
  await panel.locator("summary", { hasText: "선생님 도구" }).click();

  const dir = join(__dirname, "..", "public", "train-samples");
  await panel.getByLabel(/사진 고르기/).setInputFiles([
    join(dir, "healthy/healthy_01.jpg"), join(dir, "healthy/healthy_02.jpg"),
    join(dir, "diseased/blight_01.jpg"), join(dir, "diseased/blight_02.jpg"),
  ]);
  await expect(panel.getByRole("img", { name: /^시험 사진/ })).toHaveCount(4);
  const create = panel.getByRole("button", { name: "시험 내기" });
  await expect(create).toBeDisabled(); // 정답·비밀번호 전에는 잠겨 있다
  for (const [i, a] of ["건강한 잎", "건강한 잎", "병해 잎", "병해 잎"].entries())
    await panel.getByLabel(`정답 ${i + 1}`).selectOption({ label: a });
  await panel.getByLabel("비밀번호", { exact: true }).fill("1234");
  await create.click();
  await expect(panel.getByText("시험을 냈어요", { exact: false })).toBeVisible();

  expect(sent).not.toBeNull();
  const body = sent as unknown as { mode: string; pin: string; answers: string[]; photos: string[] };
  expect(body.mode).toBe("leaf");
  expect(body.pin).toBe("1234");
  expect(body.answers).toEqual(["healthy", "healthy", "diseased", "diseased"]);
  expect(body.photos).toHaveLength(4);
  for (const p of body.photos) expect(p).toMatch(/^data:image\/jpeg;base64,/);
  const size = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, body.photos[0]);
  expect(size).toEqual([224, 224]);
});

test("공통 시험 — 전자칠판 현황: 진행 중에는 답안 낸 방만 보이고 정답은 숨긴다, 마감하면 순위·정답", async ({ page }) => {
  await blockWrites(page);
  const now = new Date().toISOString();
  let closed = false;
  const calls: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/class_challenge**", (route) =>
    route.fulfill({
      json: route.request().url().includes("select=photos")
        ? [{ photos: PHOTOS }]
        : [{ id: 7, mode: "leaf", created_at: now, closed_at: closed ? now : null }],
    })
  );
  await page.route("**/api/challenge", (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    if (body.action === "close") {
      closed = true;
      return route.fulfill({ json: { closed: true } });
    }
    if (!closed) return route.fulfill({ json: { closed: false, rooms: [2, 5, 9] } });
    return route.fulfill({
      json: {
        closed: true,
        rooms: [2, 5, 9],
        answers: ["healthy", "healthy", "diseased", "diseased"],
        results: [
          { room: 2, score: 37, correct: 3, held: 1, wrong: 0, created_at: now },
          { room: 5, score: 40, correct: 4, held: 0, wrong: 0, created_at: now },
          { room: 9, score: 37, correct: 3, held: 1, wrong: 0, created_at: now },
        ],
        photos: [{ ok: 3, hold: 0, wrong: 0 }, { ok: 2, hold: 1, wrong: 0 }, { ok: 3, hold: 0, wrong: 0 }, { ok: 2, hold: 1, wrong: 0 }],
      },
    });
  });
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  const panel = examPanel(page);

  // 진행 중 — 칠판에는 답안 낸 방과 사진만, 정답·점수는 없다
  await expect(panel.getByText("답안 낸 방 3 / 15")).toBeVisible();
  await expect(panel.getByText("5번 ✓")).toBeVisible();
  await expect(panel.getByText(/^정답 /)).toHaveCount(0);
  await expect(panel.locator("table")).toHaveCount(0);

  // 선생님 도구에서 마감
  await panel.locator("summary", { hasText: "선생님 도구" }).click();
  await panel.getByLabel("비밀번호", { exact: true }).fill("1234");
  page.once("dialog", (d) => d.accept());
  await panel.getByRole("button", { name: "시험 마감하고 정답 공개" }).click();
  await expect(panel.getByText("마감했어요", { exact: false })).toBeVisible();
  expect(calls.find((x) => x.action === "close")).toMatchObject({ challengeId: 7, pin: "1234" });

  const rows = panel.locator("table tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("1위");
  await expect(rows.nth(0)).toContainText("5번 방");
  await expect(rows.nth(0)).toContainText("40 / 40");
  await expect(rows.nth(1)).toContainText("2위");
  await expect(rows.nth(2)).toContainText("2위");
  await expect(panel.getByText("정답 건강한 잎")).toHaveCount(2);
  await expect(panel.getByText("맞힘 2 · 보류 1 · 틀림 0").first()).toBeVisible();

  // 표가 없는 DB(migration-009 미적용)
  const page2 = await page.context().newPage();
  await blockWrites(page2);
  await page2.route("**/rest/v1/class_challenge**", (route) => route.fulfill({ status: 404, json: { message: "relation does not exist" } }));
  await page2.goto("/teacher");
  await expect(page2.getByText("migration-009-challenge.sql", { exact: false }).first()).toBeVisible({ timeout: 30_000 });
});

test("전자칠판 보기 — 공통 시험: 진행 중에는 답안 낸 방만, 마감하면 15방 순위와 정답이 한 화면에", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const now = new Date().toISOString();
  let closed = false;
  await page.route("**/rest/v1/class_challenge**", (route) =>
    route.fulfill({
      json: route.request().url().includes("select=photos")
        ? [{ photos: PHOTOS }]
        : [{ id: 7, mode: "leaf", created_at: now, closed_at: closed ? now : null }],
    })
  );
  await page.route("**/api/challenge", (route) =>
    route.fulfill({
      json: closed
        ? {
            closed: true, rooms: [2, 5], answers: ["healthy", "healthy", "diseased", "diseased"],
            results: [
              { room: 2, score: 37, correct: 3, held: 1, wrong: 0, created_at: now },
              { room: 5, score: 40, correct: 4, held: 0, wrong: 0, created_at: now },
            ],
            photos: [{ ok: 2, hold: 0, wrong: 0 }, { ok: 1, hold: 1, wrong: 0 }, { ok: 2, hold: 0, wrong: 0 }, { ok: 2, hold: 0, wrong: 0 }],
          }
        : { closed: false, rooms: [2, 5] },
    })
  );
  await page.goto("/teacher/board?view=exam");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은").isVisible()) test.skip(true, "교육용 DB 미설정 빌드");
  await expect(page.getByText("답안 낸 방 2 / 15").first()).toBeVisible();
  await expect(page.getByText(/^정답 /)).toHaveCount(0);

  closed = true;
  await page.reload();
  const rows = page.getByRole("row");
  await expect(rows).toHaveCount(16);
  await expect(rows.nth(1)).toContainText("1위");
  await expect(rows.nth(1)).toContainText("5번");
  await expect(rows.nth(1)).toContainText("40 / 40");
  await expect(page.getByText("정답 건강한 잎")).toHaveCount(2);
  const fit = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight);
  expect(fit).toBe(true);
});

test("공통 시험 — 6장이면 선생님 화면(1440)에서 3장씩 두 줄로 선다", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const six = [...PHOTOS, PHOTOS[0], PHOTOS[1]];
  await page.route("**/rest/v1/class_challenge**", (route) =>
    route.fulfill({
      json: route.request().url().includes("select=photos")
        ? [{ photos: six }]
        : [{ id: 7, mode: "leaf", created_at: new Date().toISOString(), closed_at: null }],
    })
  );
  await page.route("**/api/challenge", (route) => route.fulfill({ json: { closed: false, rooms: [] } }));
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  const imgs = examPanel(page).getByRole("img", { name: /^시험 사진/ });
  await expect(imgs).toHaveCount(6);
  const tops = await imgs.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(2);
  expect(tops.filter((t) => t === tops[0])).toHaveLength(3);
});

test("공통 시험 — 선생님이 「방 기록 비우기」로 서버 답안을 지우면 같은 PC에서 다시 낼 수 있다", async ({ page }) => {
  await blockWrites(page);
  await mockExam(page, { id: 7, mode: "leaf" });
  await lockRoom(page);
  await seedRoomToken(page);
  await page.addInitScript(
    ([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)),
    [STATE_KEY, seededState()] as const
  );
  let rooms = [1];
  const actions: string[] = [];
  await page.route("**/api/challenge", (route) => {
    const body = route.request().postDataJSON();
    actions.push(body.action);
    return route.fulfill({ json: { closed: false, rooms } });
  });
  await page.goto("/control/app");
  await expect(page.getByRole("heading", { name: "③ AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  const judged = Array.from({ length: 4 }, () => ({ cls: "healthy", hold: false, conf: 0.9, outOfScope: false }));
  await page.evaluate((j) => localStorage.setItem("dg_exam:1", JSON.stringify({ id: 7, judged: j, submitted: true, result: null })), judged);

  // 서버에 이 방 답안이 있으면 그대로 「냈어요」
  await page.reload();
  const exam = page.locator("#cap-exam");
  await expect(exam.getByRole("status")).toContainText("답안을 냈어요");
  await expect.poll(() => actions.filter((a) => a === "status").length).toBeGreaterThan(0);
  await expect(exam.getByRole("status")).toContainText("답안을 냈어요");
  await expect(page.getByRole("button", { name: "시험 시작" })).toHaveCount(0);

  // 선생님이 이 방 기록을 비웠다 → 이 PC 기록도 풀려 다시 시작할 수 있다
  rooms = [];
  await page.reload();
  await expect(page.getByRole("button", { name: "시험 시작" })).toBeEnabled();
  await expect(exam.getByText("답안을 냈어요")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("dg_exam:1"))).toBeNull();
  expect(actions.filter((a) => a !== "status")).toEqual([]); // 점수·정답 요청(mine)은 없다
});

test("공통 시험 — 자리 코드 전·모델이 없으면 응시할 수 없다 · 375px 가로 넘침 없음 · 접근성 위반 없음", async ({ page }) => {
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
  // 자리 코드를 넣기 전에는 시작하지 못한다
  await expect(page.getByRole("button", { name: "시험 시작" })).toBeDisabled();
  await expect(page.getByText("위 「자리 코드」를 넣으면 시작할 수 있어요.")).toBeVisible();
  await seedRoomToken(page);
  await page.reload();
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
  await seedRoomToken(page);

  // ── STEP 2: 잎 모드로 실제 학습·홀드아웃 평가 (모델이 이 PC 에 저장된다) ──
  await page.route(/\/api\/score|\/rest\/v1\/room_scores/, (route) => route.fulfill({ json: { posted: false } }));
  await page.goto("/control/yolo");
  await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 90_000 });
  for (const name of ["건강한 잎", "병해 잎"]) {
    const load = page.getByRole("button", { name: `${name} 견본 불러오기`, exact: true });
    await load.click();
    await expect(load).toHaveAccessibleDescription("견본 불러오기 완료", { timeout: 120_000 });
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

  // ── 캡스톤 ③: 시험 목 + 답안·결과 목 ──
  const exam = { id: 7, mode: "leaf", closed: false };
  await mockExam(page, exam);
  const ANS = ["healthy", "healthy", "diseased", "diseased"];
  const submits: { preds: { cls: string; hold: boolean }[]; room: number; challengeId: number; token: string }[] = [];
  const mines: { token: string }[] = [];
  await page.route("**/api/challenge", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "submit") {
      submits.push(body);
      return route.fulfill({ json: { submitted: true, already: false } });
    }
    if (body.action === "mine") {
      mines.push(body);
      return route.fulfill({ json: { ...scoreExam(ANS, submits[0].preds), answers: ANS } });
    }
    return route.fulfill({ json: { closed: exam.closed, rooms: submits.map((x) => x.room) } });
  });
  await page.goto("/control/app");
  await skipIfNoDb(page);
  await page.getByRole("button", { name: "시험 시작" }).click();
  // 마감 전 — 점수·정답 없이 「냈어요」만
  await expect(page.locator("#cap-exam").getByRole("status")).toContainText("답안을 냈어요", { timeout: 60_000 });
  await expect(page.locator("#cap-exam").getByText(/^정답 /)).toHaveCount(0);

  expect(submits).toHaveLength(1);
  expect(submits[0]).toMatchObject({ room: 1, challengeId: 7 });
  expect(submits[0].token).toBe(fakeRoomToken());
  expect(submits[0].preds).toHaveLength(4);
  for (const p of submits[0].preds) {
    expect(["healthy", "diseased"]).toContain(p.cls);
    expect(typeof p.hold).toBe("boolean");
  }

  // 선생님이 마감 → 새로 고치면(또는 다음 폴링) 내 점수와 정답이 나온다
  exam.closed = true;
  await page.reload();
  const expected = scoreExam(ANS, submits[0].preds);
  const status = page.locator("#cap-exam").getByRole("status");
  await expect(status).toContainText(`${expected.score}점 / 40점`);
  expect(mines[0].token).toBe(submits[0].token); // 같은 PC의 같은 방 토큰
  await expect(page.locator("#cap-exam").getByText("정답 건강한 잎")).toHaveCount(2);
  await expect(page.locator("#cap-exam").getByText("정답 병해 잎")).toHaveCount(2);
  // 판정은 ⑧·STEP 4 와 같은 이름·상한(「병해 의심」, 99.9%)이고, 점수가 나온 뒤에는 「마감하면 나와요」가 없다
  await expect(page.locator("#cap-exam").getByText(/^병해 잎 |100%$/)).toHaveCount(0);
  await expect(page.locator("#cap-exam").getByText("점수는 선생님이 마감하면", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "시험 시작" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "답안 다시 보내기" })).toHaveCount(0);
  expect(submits).toHaveLength(1);

  // 익음 모드 시험에는 잎 모델로 응시할 수 없다
  await page.unroute("**/rest/v1/class_challenge**");
  await mockExam(page, { id: 8, mode: "ripeness" });
  await page.reload();
  await page.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.locator("#cap-exam").getByRole("alert")).toContainText("이 시험은 딸기 익음 모드 모델용이에요");
  expect(submits).toHaveLength(1);
});

// ━━━ 학생 화면의 마감·교체 갈래(모델 없이 저장분만 심는다, 방 12) ━━━
const ROOM12 = "12";
const JUDGED = Array.from({ length: 4 }, () => ({ cls: "healthy", hold: false, conf: 90, outOfScope: false }));
async function openExam12(page: Page, saved: object | null) {
  await lockRoom(page, ROOM12);
  await seedRoomToken(page, ROOM12);
  await page.addInitScript(
    ([key, state, exam]) => {
      localStorage.setItem(key as string, JSON.stringify(state));
      if (exam) localStorage.setItem("dg_exam:12", JSON.stringify(exam));
    },
    ["dg_sim_state:12", seededState(), saved] as const
  );
  await page.goto("/control/app");
  await expect(page.getByRole("heading", { name: "③ AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
}
const infoLine = (page: Page) => page.locator("#cap-exam").getByText(/^사진 4장 · 잎 모드/);

test("공통 시험: 마감 뒤 이 방 답안이 지워졌으면(mine none) 이 PC 기록도 지우고 다시 묻지 않는다", async ({ page }) => {
  await blockWrites(page);
  await mockExam(page, { id: 7, mode: "leaf", closed: true });
  const actions: string[] = [];
  await page.route("**/api/challenge", (route) => {
    const body = route.request().postDataJSON();
    actions.push(body.action);
    return route.fulfill({ json: body.action === "mine" ? { answers: ["healthy", "healthy", "diseased", "diseased"], none: true } : { closed: true, rooms: [] } });
  });
  await openExam12(page, { id: 7, judged: JUDGED, submitted: true, result: null });
  await expect.poll(() => page.evaluate(() => localStorage.getItem("dg_exam:12"))).toBeNull();
  await expect(page.getByText("시험이 마감됐어요.")).toBeVisible();
  await expect(infoLine(page)).not.toContainText("마감하면");
  await page.waitForTimeout(11_000); // 다음 폴링에서도 다시 묻지 않는다
  expect(actions.filter((a) => a === "mine")).toHaveLength(1);
});

test("공통 시험: 판정하는 사이 새 시험이 나와 CLOSED 를 받으면 새 시험으로 갈아타고 「다시 보내기」를 남기지 않는다", async ({ page }) => {
  await blockWrites(page);
  let id = 7;
  await page.route("**/rest/v1/class_challenge**", (route) =>
    route.fulfill({
      json: route.request().url().includes("select=photos")
        ? [{ photos: PHOTOS }]
        : [{ id, mode: "leaf", created_at: new Date().toISOString(), closed_at: null }],
    })
  );
  await page.route("**/api/challenge", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "submit") {
      id = 8; // 교사가 그 사이 새 시험을 냈다
      return route.fulfill({ status: 409, json: { error: "CLOSED" } });
    }
    return route.fulfill({ json: { closed: false, rooms: [] } });
  });
  await openExam12(page, { id: 7, judged: JUDGED, submitted: false, result: null });
  await page.getByRole("button", { name: "답안 다시 보내기" }).click();
  await expect(page.locator("#cap-exam").getByRole("alert")).toHaveText("새 시험이 나왔어요. 「시험 시작」을 다시 눌러요.");
  await expect(page.getByRole("button", { name: "답안 다시 보내기" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "시험 시작" })).toBeVisible();
});

test("공통 시험: 답안을 냈으면 안내 줄에 「마감하면」을 되풀이하지 않는다 · 사진 7장은 모두 같은 폭(1440)", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const seven = [...PHOTOS, PHOTOS[0], PHOTOS[1], PHOTOS[2]];
  await page.route("**/rest/v1/class_challenge**", (route) =>
    route.fulfill({
      json: route.request().url().includes("select=photos")
        ? [{ photos: seven }]
        : [{ id: 7, mode: "leaf", created_at: new Date().toISOString(), closed_at: null }],
    })
  );
  await page.route("**/api/challenge", (route) => route.fulfill({ json: { closed: false, rooms: [12] } }));
  await openExam12(page, { id: 7, judged: [...JUDGED, ...JUDGED.slice(0, 3)], submitted: true, result: null });
  const exam = page.locator("#cap-exam");
  await expect(exam.getByRole("status")).toContainText("답안을 냈어요");
  await expect(exam.getByText(/^사진 7장 · 잎 모드/)).not.toContainText("마감하면");
  const widths = await exam.locator("li").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(widths).toHaveLength(7);
  expect(new Set(widths).size).toBe(1);
});
