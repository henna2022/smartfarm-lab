import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { lockRoom, STATE_KEY, seededState, blockWrites, fakeRoomToken, seedRoomToken, seedModels, watchTfjsFallback } from "./helpers";
import { roomCodeReady, signRoomToken } from "../lib/roomCode";
import { EXAM_CLASSES, score100, scoreExam, type ExamMode } from "../lib/examScore";
import { BATTLE_ANSWERS } from "../app/api/battle/answers";
import { BATTLE_PHOTOS } from "../app/control/battle/battleApi";
/** 서버(app/api/battle/check.ts)와 같은 만점: 정답표 장수 × 10 — 시험지마다 학습 범위 밖 사진 1장이 있어 받을 수 있는 최고점은 이보다 작다 */
const MAX = { leaf: BATTLE_ANSWERS.leaf.length * 10, ripeness: BATTLE_ANSWERS.ripeness.length * 10 };

// ━━━ AI 성능 대결 (/control/battle · app/api/battle · /teacher/board?view=battle) ━━━
//   ▸ /api/battle 은 전부 목으로 받는다: 운영 DB 로는 아무것도 나가지 않는다(blockWrites 로 다른 쓰기도 끊는다).
//   ▸ 학생 모델은 STEP 2 를 돌리지 않고 이 PC 저장소에 바로 넣는다(lib/trainer 의 모드별 자리와 같은 이름). 마지막 층
//     치우침만 준 모델이라 잎은 늘 「건강한 잎」, 딸기는 늘 「다 익음」을 99.9% 로 답한다.
//   ▸ 서버 검사·채점은 Node 에서 check.ts 를 직접 부른다(HTTP 로 시험하면 검사가 무너진 날 운영 DB 에 써진다).

const PUBLIC = join(__dirname, "..", "public");
const MODES: ExamMode[] = ["leaf", "ripeness"];
const flat = (s: string) => s.replace(/\s/g, "");

test("AI 성능 대결: 시험지 사진 장 수 = 정답 수, 잎 건강 5·병해 5, 딸기 단계마다 3", () => {
  for (const m of MODES) {
    expect(BATTLE_PHOTOS[m]).toHaveLength(BATTLE_ANSWERS[m].length);
    for (const src of BATTLE_PHOTOS[m]) expect(existsSync(join(PUBLIC, src))).toBe(true);
  }
  const count = (m: ExamMode, k: string) => BATTLE_ANSWERS[m].filter((a) => a === k).length;
  expect([count("leaf", "healthy"), count("leaf", "diseased")]).toEqual([5, 5]);
  expect([count("ripeness", "unripe"), count("ripeness", "half"), count("ripeness", "ripe")]).toEqual([3, 3, 3]);
});

test("AI 성능 대결: 서버 검사·채점(DB 전), 방·토큰·판정 모양, 맞힘 10 · 판단보류 7 · 틀림 0, 모델 하나면 다른 쪽 0점", async () => {
  const { checkBattle } = await import("../app/api/battle/check");
  // 가장 잘 푼 판정: 잎·딸기 사진은 정답 클래스, 학습 범위 밖 키트 사진(정답 none)은 판단보류
  const right = (m: ExamMode) => BATTLE_ANSWERS[m].map((cls) => (cls === "none" ? { cls: EXAM_CLASSES[m][0], hold: true } : { cls, hold: false }));
  expect(checkBattle({})).toMatchObject({ ok: false, error: "BAD_ROOM", status: 400 });
  // 교사용 방(0번): 자리 코드 대신 테스트 모드 쿠키(route.ts 가 확인해 넘긴다). 쿠키가 학생 방 자리 코드를 대신하지는 않는다
  expect(checkBattle({ room: 0, leaf: right("leaf") })).toMatchObject({ ok: false, error: "TEACHER_ONLY", status: 403 });
  expect(checkBattle({ room: 0, leaf: right("leaf") }, true)).toMatchObject({ ok: true, room: 0, row: { score: 107, leaf_score: 107, ripe_score: null } });
  expect(checkBattle({ room: 1, leaf: right("leaf") }, true)).toMatchObject({ ok: false, error: "BAD_TOKEN", status: 401 });
  expect(checkBattle({ room: -1, leaf: right("leaf") }, true)).toMatchObject({ ok: false, error: "BAD_ROOM" });
  expect(checkBattle({ room: 1, token: fakeRoomToken(), leaf: right("leaf") })).toMatchObject({ ok: false, error: "BAD_TOKEN", status: 401 });
  test.skip(!roomCodeReady(), "테스트 쪽에 서버와 같은 비밀값(.env.local)이 없음");
  const token = signRoomToken(1);
  expect(checkBattle({ room: 2, token, leaf: right("leaf") })).toMatchObject({ ok: false, error: "BAD_TOKEN" });
  expect(checkBattle({ room: 1, token })).toMatchObject({ ok: false, error: "BAD_PREDS" });
  expect(checkBattle({ room: 1, token, leaf: right("leaf").slice(1) })).toMatchObject({ ok: false, error: "BAD_PREDS" });
  expect(checkBattle({ room: 1, token, leaf: right("ripeness").concat(right("ripeness").slice(0, 1)) })).toMatchObject({ ok: false, error: "BAD_PREDS" });
  expect(checkBattle({ room: 1, token, ripeness: right("ripeness").map((p) => ({ ...p, hold: "no" })) })).toMatchObject({ ok: false, error: "BAD_PREDS" });

  // 다 잘 풀어도 키트 사진은 판단보류 7점이라 204 / 210 — 100점(만점)은 나올 수 없다
  const best = checkBattle({ room: 1, token, leaf: right("leaf"), ripeness: right("ripeness") });
  expect(best).toMatchObject({ ok: true, room: 1, row: { score: 204, leaf_score: 107, ripe_score: 97, correct: 19, held: 2, wrong: 0 } });
  if (best.ok) expect(score100(best.row.score, MAX.leaf + MAX.ripeness)).toBe("97.14");
  const held = checkBattle({ room: 1, token, leaf: null, ripeness: BATTLE_ANSWERS.ripeness.map(() => ({ cls: "half", hold: true })) });
  expect(held).toMatchObject({ ok: true, row: { score: 70, leaf_score: null, ripe_score: 70, held: 10 } });
  const allHealthy = BATTLE_ANSWERS.leaf.map(() => ({ cls: "healthy", hold: false }));
  const r = checkBattle({ room: 1, token, leaf: allHealthy });
  expect(r).toMatchObject({ ok: true, row: { score: 50, correct: 5, wrong: 6 } }); // 키트 사진도 「건강한 잎」으로 판정하면 틀림
  if (r.ok) expect(r.parts.leaf!.marks).toEqual(scoreExam(BATTLE_ANSWERS.leaf, allHealthy).marks);
});

test("AI 성능 대결 화면 점수: 정수 점수를 100점 만점으로 환산해 소수 둘째 자리까지(채점·순위는 그대로)", () => {
  expect(score100(184, 190)).toBe("96.84");
  expect(score100(190, 190)).toBe("100.00");
  expect(score100(0, 190)).toBe("0.00");
  expect(score100(97, 100)).toBe("97.00");
  expect(score100(87, 90)).toBe("96.67");
});

test("AI 성능 대결 서버: 교사용 방(0번)은 테스트 모드 쿠키가 있을 때만 채점하고 순위표(DB)에는 쓰지 않는다", async () => {
  const { testSecretReady, signTestCookie, TEST_COOKIE } = await import("../lib/testModeCookie");
  test.skip(!testSecretReady(), "테스트 쪽에 서버와 같은 EDU_TEST_SECRET(.env.local)이 없음");
  const { POST } = await import("../app/api/battle/route");
  const leaf = BATTLE_ANSWERS.leaf.map((cls) => ({ cls, hold: false }));
  const post = async (cookie?: string) => {
    const res = await POST(
      new NextRequest("http://localhost/api/battle", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json", "x-real-ip": "10.0.0.30", ...(cookie && { cookie }) },
        body: JSON.stringify({ room: 0, token: null, leaf, ripeness: null }),
      })
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  // DB(교육용 Supabase)로 나가는 요청은 하나도 없어야 한다 — 나가면 세고 빈 표로 답한다
  const realFetch = globalThis.fetch;
  let dbCalls = 0;
  globalThis.fetch = (async () => {
    dbCalls++;
    return new Response("[]", { status: 201, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const off = await post();
    test.skip(off.status === 503, "서버 env(교육용 DB 주소·서비스 키) 없음");
    expect(off).toEqual({ status: 403, body: { error: "TEACHER_ONLY" } });
    const on = await post(`${TEST_COOKIE}=${signTestCookie(String(Date.now() + 60_000))}`);
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ score: 100, saved: false, best: false, leaf: { score: 100, correct: 10 }, ripeness: null });
    expect(dbCalls).toBe(0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("AI 성능 대결: 시험지 사진은 학습 견본(⑨ 편향 사진 포함)과 같은 사진이 아니다(픽셀 지문)", async ({ page }) => {
  await page.goto("/teacher/board?view=battle"); // 같은 출처면 어느 화면이든 된다(사진만 읽는다)
  const manifest = JSON.parse(readFileSync(join(PUBLIC, "train-samples", "manifest.json"), "utf8")) as Record<string, string[]>;
  const train = Object.entries(manifest).flatMap(([cls, files]) => files.map((f) => `/train-samples/${cls}/${f}`));
  const sheet = [...BATTLE_PHOTOS.leaf, ...BATTLE_PHOTOS.ripeness];
  // 16×16 흑백 차이 지문(dHash 256비트): 다시 자르거나 다시 압축한 같은 사진은 몇 비트만 다르다
  const nearest = await page.evaluate(async ({ train, sheet }) => {
    const hash = async (src: string) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = 17;
      c.height = 16;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0, 17, 16);
      const d = ctx.getImageData(0, 0, 17, 16).data;
      const g = (x: number, y: number) => d[(y * 17 + x) * 4] * 0.3 + d[(y * 17 + x) * 4 + 1] * 0.59 + d[(y * 17 + x) * 4 + 2] * 0.11;
      const bits: number[] = [];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bits.push(g(x, y) > g(x + 1, y) ? 1 : 0);
      return bits;
    };
    const T = await Promise.all(train.map(hash));
    const out: number[] = [];
    for (const s of sheet) {
      const h = await hash(s);
      out.push(Math.min(...T.map((t) => t.reduce((n, b, i) => n + (b !== h[i] ? 1 : 0), 0))));
    }
    return out;
  }, { train, sheet });
  expect(train.length).toBeGreaterThanOrEqual(190);
  expect(nearest).toHaveLength(21);
  for (const d of nearest) expect(d).toBeGreaterThan(40);
});

async function openBattlePage(page: Page, { token = true, state = seededState() as object } = {}) {
  await blockWrites(page);
  await lockRoom(page);
  if (token) await seedRoomToken(page);
  await page.addInitScript(([key, s]) => localStorage.setItem(key as string, JSON.stringify(s)), [STATE_KEY, state] as const);
}

const skipIfNoDb = async (page: Page) => {
  if (await page.getByText("교육용 데이터베이스가 연결된 수업에서", { exact: false }).isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드: env 설정 시 검증");
};

test("AI 성능 대결: 내 두 모델이 시험지를 한 장씩 풀고, 판정만 보내 받은 점수·사진별 표시·방별 순위가 뜬다", async ({ page }) => {
  test.setTimeout(180_000);
  await openBattlePage(page);
  const posts: Record<string, unknown>[] = [];
  let rows: object[] = [{ room: 5, score: 120, leaf_score: 70, ripe_score: 50, correct: 12, held: 0, wrong: 7, updated_at: "2026-10-24T01:00:00Z" }];
  const max = MAX; // 서버와 같이 정답표 장수 × 10(잎 110 · 딸기 100)
  await page.route("**/api/battle", (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.fulfill({ json: { rows, max } });
    const body = req.postDataJSON();
    posts.push(body);
    const leaf = scoreExam(BATTLE_ANSWERS.leaf, body.leaf);
    const ripeness = scoreExam(BATTLE_ANSWERS.ripeness, body.ripeness);
    const score = leaf.score + ripeness.score;
    rows = [...rows, { room: 1, score, leaf_score: leaf.score, ripe_score: ripeness.score, correct: 8, held: 0, wrong: 13, updated_at: "2026-10-24T01:05:00Z" }];
    return route.fulfill({ json: { score, max, leaf, ripeness, saved: true, best: true } });
  });
  await seedModels(page, { leaf: [10, 0], ripeness: [0, 0, 10] });
  await page.goto("/control/battle");
  await expect(page.getByRole("heading", { name: "AI 성능 대결" })).toBeVisible();
  await skipIfNoDb(page);
  await expect(page.getByText("잎 모델 · 준비됨")).toBeVisible();
  await expect(page.getByText("딸기 모델 · 준비됨")).toBeVisible();
  await expect(page.getByRole("img", { name: /시험 사진/ })).toHaveCount(21);
  await expect(page.getByText("57.14점 / 100점")).toBeVisible(); // 다른 방 순위가 먼저 보인다

  await page.getByRole("button", { name: "대결 시작" }).click();
  await expect(page.getByText(/^판정 중 \d+ \/ 21$/)).toBeVisible({ timeout: 60_000 });
  const status = page.getByRole("status").filter({ hasText: "점 / 100점" });
  // 범위 검사가 꺼진 가짜 모델이라 키트 사진(정답 none)도 판정해 틀림: 잎 50/110 · 딸기 30/100 → 80/210
  await expect(status).toContainText("38.10점 / 100점", { timeout: 90_000 });
  await expect(status).toContainText("잎 45.45 / 100 · 딸기 30.00 / 100");
  await expect(status).toContainText("최고 점수 갱신");
  await expect(status).toContainText("우리 방 최고 38.10점 · 2위");

  // 판정만 보낸다: 자리 코드 토큰, 잎 11장 모두 건강한 잎, 딸기 10장 모두 다 익음
  expect(posts).toHaveLength(1);
  expect(posts[0]).toEqual({
    room: 1, token: fakeRoomToken(),
    leaf: BATTLE_ANSWERS.leaf.map(() => ({ cls: "healthy", hold: false })),
    ripeness: BATTLE_ANSWERS.ripeness.map(() => ({ cls: "ripe", hold: false })),
  });
  // 사진마다 판정 이름(⑧ 진단과 같은 이름·상한)과 맞힘·틀림 표시, 정답 낱말은 없다
  await expect(page.getByText("건강한 잎 99.9%")).toHaveCount(11);
  await expect(page.getByText("다 익음 99.9%")).toHaveCount(10);
  await expect(page.getByText("맞힘", { exact: true })).toHaveCount(8);
  await expect(page.getByText("틀림", { exact: true })).toHaveCount(13);
  await expect(page.getByText(/^정답 /)).toHaveCount(0);
  // 순위: 5번 방 1위, 우리 방 2위
  const ranking = page.locator("section", { has: page.getByRole("heading", { name: "방별 순위" }) }).getByRole("listitem");
  await expect(ranking).toHaveCount(2);
  await expect(ranking.nth(0)).toContainText("1위5번 방57.14점 / 100점");
  await expect(ranking.nth(1)).toContainText("2위1번 방38.10점 / 100점");
  await expect(page.getByRole("button", { name: "다시 도전" })).toBeEnabled();
});

test("AI 성능 대결: 딸기 모델만 있으면 잎은 보내지 않는다(null) · 표가 없으면 점수만 보인다", async ({ page }) => {
  test.setTimeout(180_000);
  await openBattlePage(page);
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/battle", (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: { tableMissing: true, rows: [], max: { leaf: 100, ripeness: 90 } } });
    const body = route.request().postDataJSON();
    posts.push(body);
    const ripeness = scoreExam(BATTLE_ANSWERS.ripeness, body.ripeness);
    return route.fulfill({ json: { score: ripeness.score, max: MAX, leaf: null, ripeness, saved: false, tableMissing: true } });
  });
  await seedModels(page, { ripeness: [10, 0, 0] });
  await page.goto("/control/battle");
  await skipIfNoDb(page);
  await expect(page.getByText("잎 모델 · 없음")).toBeVisible();
  await page.getByRole("button", { name: "대결 시작" }).click();
  const status = page.getByRole("status").filter({ hasText: "점 / 100점" });
  await expect(status).toContainText("14.29점 / 100점", { timeout: 90_000 }); // 30 / 210
  await expect(status).toContainText("잎 - / 100 · 딸기 30.00 / 100");
  await expect(status).toContainText("순위표가 아직 없어 점수만 보여요.");
  expect(posts[0]).toMatchObject({ leaf: null });
  expect((posts[0].ripeness as object[]).length).toBe(10);
});

// 채점 요청이 서버 문제(502)로 실패하면 인터넷 탓을 하지 않고 선생님께 알리게 하고, 그 문구는 언어를 바꾸면 따라 바뀐다(태윤 L7).
// 순위를 못 읽으면 「아직 점수를 올린 방이 없어요」 대신 그렇게 말한다. 부제의 배점은 「채점:」으로 밝히고, 학습 범위 밖 판정엔 뜻을 붙인다(M3·M8)
test("AI 성능 대결: 채점 서버 502·순위 못 읽음 문구 · 「채점:」 부제 · 학습 범위 밖 설명", async ({ page }) => {
  test.setTimeout(180_000);
  await openBattlePage(page);
  // 실제 서버가 DB 실패 때 보내는 모양 그대로(app/api/battle/route.ts: {"error":"FETCH_FAILED"}, 502)
  await page.route("**/api/battle", (route) =>
    route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "FETCH_FAILED" }) }),
  );
  await seedModels(page, { leaf: [10, 0] });
  // 학습 범위 하한을 닿을 수 없는 값으로 바꿔 모든 판정을 학습 범위 밖으로 만든다
  await page.evaluate(() => {
    const meta = JSON.parse(localStorage.getItem("dg_model_meta_leaf:1")!);
    localStorage.setItem("dg_model_meta_leaf:1", JSON.stringify({ ...meta, scope: { ...meta.scope, threshold: 2 } }));
  });
  await page.goto("/control/battle");
  await skipIfNoDb(page);
  await expect(page.getByText("채점: 맞힘 10점 · 판단보류 7점 · 틀림 0점 · 100점 만점으로 환산", { exact: false })).toBeVisible();
  await expect(page.getByText("순위를 불러오지 못했어요.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("아직 점수를 올린 방이 없어요.")).toHaveCount(0);
  await page.getByRole("button", { name: "대결 시작" }).click();
  await expect(page.getByText("채점 서버에 닿지 못했어요. 선생님께 알려요.")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("인터넷을 확인", { exact: false })).toHaveCount(0);
  await expect(page.getByText("판단보류 · 학습 범위 밖", { exact: true })).toHaveCount(11);
  await expect(page.getByText("학습한 사진들과 많이 달라 판단하지 않았어요.")).toHaveCount(11);
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.getByText("Couldn't reach the scoring server. Tell your teacher.")).toBeVisible();
  await expect(page.getByText("Scoring: correct 10 · hold 7 · wrong 0", { exact: false })).toBeVisible();
  await expect(page.getByText("Couldn't load the ranking.")).toBeVisible();
  await expect(page.getByText("Too different from the training photos, so the model didn't judge.")).toHaveCount(11);
});

test("AI 성능 대결: STEP 4 전에는 잠김 · 자리 코드 전·모델이 없으면 시작 못 함 · 375px 가로 넘침 없음 · 접근성 · 정답이 화면 스크립트에 없다", async ({ page }) => {
  const s = seededState();
  await openBattlePage(page, { token: false, state: { ...s, stations: { ...s.stations, auto: { active: false, payload: {} } } } });
  await page.route("**/api/battle", (route) => route.fulfill({ json: { rows: [], max: { leaf: 100, ripeness: 90 } } }));
  await page.goto("/control/battle");
  await expect(page.getByRole("heading", { name: "AI 성능 대결은 아직 잠겨 있어요" })).toBeVisible();
  await expect(page.getByText("지금 3/4")).toBeVisible();

  const page2 = await page.context().newPage();
  await page2.setViewportSize({ width: 375, height: 812 });
  await openBattlePage(page2, { token: false });
  await page2.route("**/api/battle", (route) => route.fulfill({ json: { rows: [], max: { leaf: 100, ripeness: 90 } } }));
  const scripts: string[] = [];
  page2.on("response", async (res) => {
    if (res.request().resourceType() === "script") scripts.push(await res.text().catch(() => ""));
  });
  await page2.goto("/control/battle");
  await expect(page2.getByRole("heading", { name: "AI 성능 대결" })).toBeVisible();
  await skipIfNoDb(page2);
  await expect(page2.getByText("딸기 모델 · 없음")).toBeVisible();
  await expect(page2.getByRole("button", { name: "대결 시작" })).toBeDisabled();
  await expect(page2.getByText("위 「자리 코드」를 넣으면 시작할 수 있어요.")).toBeVisible();
  await expect(page2.getByText("STEP 2에서 잎 모델이나 딸기 모델을 학습해요.")).toBeVisible();
  await expect(page2.getByText("아직 점수를 올린 방이 없어요.")).toBeVisible();

  await page2.waitForTimeout(400);
  const m = await page2.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(m[0]).toBeLessThanOrEqual(m[1]);
  const axe = await new AxeBuilder({ page: page2 }).include("main").analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => v.id)).toEqual([]);

  expect(scripts.length).toBeGreaterThan(0);
  for (const m of MODES) {
    const seq = flat(JSON.stringify(BATTLE_ANSWERS[m]).slice(1, -1));
    for (const js of scripts) expect(flat(js).replaceAll("'", '"')).not.toContain(seq);
  }
});

test("전자칠판 보기 AI 성능 대결: 15방 순위가 한 화면에, 같은 점수는 같은 순위 · 표가 없으면 안내", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const row = (room: number, score: number, leaf: number | null, ripe: number | null, t: string) => ({
    room, score, leaf_score: leaf, ripe_score: ripe, correct: 0, held: 0, wrong: 0, updated_at: `2026-10-24T01:${t}:00Z`,
  });
  await page.route("**/api/battle", (route) =>
    route.fulfill({ json: { rows: [row(3, 150, 80, 70, "10"), row(7, 172, 92, 80, "20"), row(11, 150, 90, 60, "05"), row(2, 70, null, 70, "30")], max: { leaf: 100, ripeness: 90 } } })
  );
  await page.goto("/teacher/board?view=battle");
  await expect(page.getByRole("heading", { name: "AI 성능 대결" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은").isVisible()) test.skip(true, "교육용 DB 미설정 빌드");
  await expect(page.getByText("15개 방 중 4개 방이 도전했어요", { exact: false })).toBeVisible();
  const rows = page.getByRole("row");
  await expect(rows).toHaveCount(16);
  await expect(rows.nth(1)).toContainText("1위7번90.53 / 10092.0088.89");
  await expect(rows.nth(2)).toContainText("2위11번78.95 / 100"); // 같은 점수는 먼저 낸 방이 위, 순위는 같다
  await expect(rows.nth(3)).toContainText("2위3번78.95 / 100");
  await expect(rows.nth(4)).toContainText("4위2번36.84 / 100-77.78");
  await expect(rows.nth(5)).toContainText("-1번-");
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
  // 예전 보기(farm·exam)로 가는 단추는 없다
  await expect(page.getByRole("link")).toHaveCount(0);

  // ?view 가 없어도(예전 farm·exam 주소도) 대결 순위판이다
  const page2 = await page.context().newPage();
  await blockWrites(page2);
  await page2.route("**/api/battle", (route) => route.fulfill({ json: { tableMissing: true, rows: [], max: { leaf: 100, ripeness: 90 } } }));
  await page2.goto("/teacher/board?view=farm");
  await expect(page2.getByRole("heading", { name: "AI 성능 대결" })).toBeVisible();
  await expect(page2.getByText("migration-012-battle.sql", { exact: false })).toBeVisible({ timeout: 30_000 });
});

test("자리 코드 — 틀리면 알리고, 맞히면 그 방 표시가 남아 새로 고쳐도 대결을 시작할 수 있다", async ({ page }) => {
  await openBattlePage(page, { token: false });
  await page.route("**/api/battle", (route) => route.fulfill({ json: { rows: [], max: { leaf: 100, ripeness: 90 } } }));
  const tries: unknown[] = [];
  await page.route("**/api/room-code", (route) => {
    const b = route.request().postDataJSON();
    tries.push(b);
    return b.code === "4821" ? route.fulfill({ json: { token: fakeRoomToken() } }) : route.fulfill({ status: 403, json: { error: "BAD_CODE" } });
  });
  await seedModels(page, { leaf: [10, 0] });
  await page.goto("/control/battle");
  await skipIfNoDb(page);
  await expect(page.getByRole("button", { name: "대결 시작" })).toBeDisabled();
  const gate = page.locator("section", { has: page.getByRole("heading", { name: "자리 코드" }) });
  const input = gate.getByLabel("1번 방 코드");
  await input.fill("12ab345");
  await expect(input).toHaveValue("1234"); // 숫자 4자리만
  await gate.getByRole("button", { name: "코드 확인" }).click();
  await expect(gate.getByRole("alert")).toHaveText("코드가 맞지 않아요. 자리에 놓인 4자리를 다시 넣어요.");
  await input.fill("4821");
  await gate.getByRole("button", { name: "코드 확인" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1번 방으로 확인됐어요." })).toBeVisible();
  // 틀린 시도는 서버가 이 브라우저 id 단위로 센다 — 두 번 다 같은 id
  const client = (tries[0] as { client?: unknown }).client;
  expect(client).toMatch(/^[0-9a-f]{24}$/);
  expect(tries).toEqual([
    { action: "verify", room: 1, code: "1234", client },
    { action: "verify", room: 1, code: "4821", client },
  ]);
  await expect(page.getByRole("button", { name: "대결 시작" })).toBeEnabled();
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "1번 방으로 확인됐어요." })).toBeVisible();
});

test("자리 코드 서버 — 틀린 시도는 브라우저마다 1분 8번, 방 전체 40번에서 막는다", async () => {
  test.skip(!roomCodeReady(), "테스트 쪽에 서버와 같은 비밀값(.env.local)이 없음");
  const { POST } = await import("../app/api/room-code/route");
  const { roomCode } = await import("../lib/roomCode");
  const verify = async (room: number, code: string, client?: string, ip = "10.0.0.9") =>
    (
      await POST(
        new NextRequest("http://localhost/api/room-code", {
          method: "POST",
          headers: { origin: "http://localhost", "content-type": "application/json", "x-real-ip": ip },
          body: JSON.stringify({ action: "verify", room, code, client }),
        })
      )
    ).status;
  const right = roomCode(3);
  const wrong = right === "0000" ? "0001" : "0000";
  const id = (c: string) => c.repeat(24);
  for (let i = 0; i < 8; i++) expect(await verify(3, wrong, id("a"))).toBe(403);
  expect(await verify(3, right, id("a"))).toBe(429); // 그 브라우저는 걸린 동안 맞는 코드도 거절
  expect(await verify(3, right, id("b"))).toBe(200); // 같은 방 다른 브라우저는 그대로
  // id 가 없거나 형식이 이상하면 IP+방으로 센다
  for (let i = 0; i < 8; i++) expect(await verify(3, wrong, "x!", "10.0.0.7")).toBe(403);
  expect(await verify(3, right, undefined, "10.0.0.7")).toBe(429);
  expect(await verify(3, right, undefined, "10.0.0.8")).toBe(200);
  // 방 전체 40번 — id 를 바꿔 가며 틀려도 막힌다(지금까지 16번)
  for (let i = 0; i < 24; i++) expect(await verify(3, wrong, `c${String(i).padStart(20, "0")}`)).toBe(403);
  expect(await verify(3, right, id("d"))).toBe(429);
  expect(await verify(4, roomCode(4), id("d"))).toBe(200); // 다른 방은 그대로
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

// ━━━ 대결 설명(/control/battle/intro) · 내 AI 성능 검토하기(/control/battle/tune) · /api/tune-limit ━━━
const TUNE = JSON.parse(readFileSync(join(PUBLIC, "tune", "manifest.json"), "utf8")) as {
  reserve: Record<string, string[]>;
  eval: Record<ExamMode, { file: string; cls: string }[]>;
};
const kstToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

test("AI 성능 대결 설명: 규칙·판단보류 기준이 점수에 주는 영향, 아래에 「내 AI 성능 검토하기」「대결 시작하기」 · 375px·접근성", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openBattlePage(page);
  await page.route("**/api/tune-limit", (route) => route.fulfill({ json: { minutes: 10 } }));
  await page.goto("/control/battle/intro");
  await expect(page.getByRole("heading", { name: "AI 성능 대결" })).toBeVisible();
  await expect(page.getByText("잎 시험지 11장과 딸기 시험지 10장이에요. 학습 견본에 없는 사진이고, 시험지마다 잎·딸기가 아닌 사진(학습 범위 밖)이 1장 섞여 있어요.")).toBeVisible();
  await expect(page.getByText("판정하면 틀림이라 100점은 나오지 않아요. 210점을 100점 만점으로 환산해 소수 둘째 자리까지 보여요.", { exact: false })).toBeVisible();
  await expect(page.getByText("틀릴 사진이 보류되면 0점 대신 7점, 맞힐 사진이 보류되면 10점 대신 7점이에요.", { exact: false })).toBeVisible();
  await expect(page.getByText("10분 동안 판단보류 기준", { exact: false })).toBeVisible(); // 선생님이 고른 시간
  await expect(page.getByRole("link", { name: "내 AI 성능 검토하기" })).toHaveAttribute("href", "/control/battle/tune");
  await expect(page.getByRole("link", { name: "대결 시작하기" })).toHaveAttribute("href", "/control/battle");
  const m = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(m[0]).toBeLessThanOrEqual(m[1]);
  const axe = await new AxeBuilder({ page }).include("main").analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => v.id)).toEqual([]);
});

test("내 AI 성능 검토하기: 저장된 모델부터 채점 → 기준만 바꿔 더 높으면 같은 자리에 기준까지 저장 → 대결이 그 기준으로 판정한다", async ({ page }) => {
  test.setTimeout(240_000);
  await openBattlePage(page);
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/battle", (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: { rows: [], max: { leaf: 100, ripeness: 90 } } });
    const body = route.request().postDataJSON();
    posts.push(body);
    const leaf = scoreExam(BATTLE_ANSWERS.leaf, body.leaf);
    return route.fulfill({ json: { score: leaf.score, max: { leaf: 100, ripeness: 90 }, leaf, ripeness: null, saved: true, best: true } });
  });
  // 잎 모델: 늘 「건강한 잎」 88% (기준 75%면 판정, 90%면 보류)
  await seedModels(page, { leaf: [2, 0] });
  await page.goto("/control/battle/tune");
  await expect(page.getByRole("heading", { name: "내 AI 성능 검토하기" })).toBeVisible();
  await expect(page.getByText("평가 사진(잎 21장 · 딸기 16장, 잎·딸기가 아닌 사진 1장씩 포함)을 대결과 같은 규칙으로 채점해요.", { exact: false })).toBeVisible();
  await expect(page.getByRole("timer")).toContainText(/남은 시간 [45]:\d\d/);
  // 평가 묶음 잎 10·10 + 키트 1 → 모두 건강한 잎으로 판정(가짜 모델은 범위 검사 꺼짐): 맞힘 10 · 틀림 11 = 100 / 210 → 47.62
  await expect(page.getByText("47.62점 / 100점").first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("cell", { name: "STEP 2 모델" }).first()).toBeVisible();

  // 기준 90% → 모두 판단보류: 7 × 21 = 147 / 210 → 70.00. 더 높아 대결에 쓰는 모델로 저장된다
  await page.getByLabel("판단보류 기준 신뢰도 (50~95%)").first().fill("90");
  await expect(page.getByText("90.0%").first()).toBeVisible();
  await page.getByRole("button", { name: "기준만 바꿔 다시 평가하기" }).first().click();
  await expect(page.getByText("최고 점수를 넘어 대결에 쓰는 모델로 저장했어요.").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("70.00점 / 100점").first()).toBeVisible();
  const meta = await page.evaluate(() => JSON.parse(localStorage.getItem("dg_model_meta_leaf:1")!));
  expect(meta).toMatchObject({ holdThreshold: 90, reviewScore: "70.00", classNames: ["건강한 잎", "병해 잎"] });
  expect(meta.scope).toBeTruthy();

  // 기준 60% → 다시 47.62: 최고 점수(70.00)를 못 넘어 저장된 기준은 90 그대로
  await page.getByLabel("판단보류 기준 신뢰도 (50~95%)").first().fill("60");
  await page.getByRole("button", { name: "기준만 바꿔 다시 평가하기" }).first().click();
  await expect(page.getByText("최고 점수를 넘지 못해 대결에 쓰는 모델은 그대로예요.").first()).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("dg_model_meta_leaf:1")!).holdThreshold)).toBe(90);
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem("dg_tune_log:1")!).leaf);
  expect(log.map((r: { kind: string; threshold: number; score: number; best: boolean }) => [r.kind, r.threshold, r.score, r.best])).toEqual([
    ["step2", 75, 100, true],
    ["threshold", 90, 147, true],
    ["threshold", 60, 100, false],
  ]);

  // 새로고침해도 저장된 모델(기준 90)부터 다시 재고, 기록은 남는다
  await page.reload();
  await expect(page.getByText("70.00점 / 100점").first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("90.0%").first()).toBeVisible();

  // STEP 2 모드 버튼은 검토에서 저장한 모델을 ⑤ 시험 정확도(「모델 n%」)와 섞지 않고 검토 점수로 보인다
  await page.goto("/control/yolo");
  await expect(page.locator("#model-status-leaf")).toHaveText("검토 모델 70.00점 · 마침", { timeout: 60_000 }); // 방 상태에 잎 카메라 판정이 있어 「· 마침」

  // 대결 화면은 그대로인데, 저장된 기준(90%)으로 판정해 잎 11장 모두 보류로 보낸다
  await page.goto("/control/battle");
  await skipIfNoDb(page);
  await page.getByRole("button", { name: "대결 시작" }).click();
  await expect.poll(() => posts.length, { timeout: 90_000 }).toBe(1);
  expect(posts[0]).toMatchObject({ leaf: BATTLE_ANSWERS.leaf.map(() => ({ cls: "healthy", hold: true })), ripeness: null });
});

test("내 AI 성능 검토하기: 견본 + 예비 사진 N장으로 실제로 다시 학습해 평가하고, 기록에 설정이 남는다", async ({ page }) => {
  test.setTimeout(300_000);
  const tfjsFallback = watchTfjsFallback(page);
  await openBattlePage(page);
  await seedModels(page, { ripeness: [0, 0, 2] }); // 딸기: 늘 「다 익음」 → 평가 16장(키트 1 포함) 중 5장만 맞힘 = 50 / 160 → 31.25
  await page.goto("/control/battle/tune");
  await page.getByRole("tab", { name: "딸기 모델" }).click();
  await expect(page.getByText("31.25점 / 100점").first()).toBeVisible({ timeout: 90_000 });
  await page.getByLabel("예비 사진 더하기 (0~150)").last().fill("4");
  await expect(page.getByText("클래스마다 4장").first()).toBeVisible();
  await page.getByLabel("반복 횟수 (epoch) (5~30)").last().fill("10");
  await page.getByRole("button", { name: "다시 학습하고 평가하기" }).last().click();
  await expect(page.getByText(/학습 중 epoch \d+ \/ 10/).first()).toBeVisible({ timeout: 150_000 });
  await expect(page.getByText("최고 점수를 넘어 대결에 쓰는 모델로 저장했어요.").first()).toBeVisible({ timeout: 120_000 });
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem("dg_tune_log:1")!).ripeness);
  expect(log[1]).toMatchObject({ kind: "train", threshold: 75, epochs: 10, lr: 0.001, reserve: 4, cam: 0, best: true });
  expect(log[1].score).toBeGreaterThan(50);
  expect(tfjsFallback, "검토 화면 다시 학습도 Python(train.py)으로 돈다(검증 묶음 없음)").toEqual([]);
  await expect(page.getByText("epoch 10 · 학습률 0.001 · 예비 +4 · 카메라 +0").first()).toBeVisible();
  const meta = await page.evaluate(() => JSON.parse(localStorage.getItem("dg_model_meta_ripeness:1")!));
  // 견본 단계마다(manifest) + 예비 4장씩
  const samples = JSON.parse(readFileSync(join(PUBLIC, "train-samples", "manifest.json"), "utf8")) as Record<string, string[]>;
  expect(meta).toMatchObject({ holdThreshold: 75, epochs: 10, samples: samples.unripe.length + samples.half.length + samples.ripe.length + 12 });
});

test("내 AI 성능 검토하기 제한 시간: 지나면 학습·기준·사진 더하기가 막히고 「대결 시작하기」만 남는다 · 선생님이 10분으로 바꾸면 다시 열린다", async ({ page }) => {
  await openBattlePage(page);
  let minutes = 5;
  await page.route("**/api/tune-limit", (route) => route.fulfill({ json: { minutes } }));
  await page.goto("/control/battle/tune");
  await expect(page.getByRole("timer")).toHaveText(/남은 시간 [45]:\d\d/); // 처음 들어온 때부터
  await page.evaluate((day) => localStorage.setItem("dg_tune_start:1", JSON.stringify({ day, at: Date.now() - 6 * 60_000 })), kstToday());
  await page.reload();
  await expect(page.getByText("제한 시간이 지났어요. 대결을 시작해요.")).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText(/남은 시간 0:00/);
  for (const name of ["다시 학습하고 평가하기", "기준만 바꿔 다시 평가하기", "카메라 켜기", "기준 0.1% 올리기"])
    await expect(page.getByRole("button", { name }).first()).toBeDisabled();
  await expect(page.getByLabel("예비 사진 더하기 (0~150)").first()).toBeDisabled();
  await expect(page.getByRole("link", { name: "대결 시작하기" })).toHaveAttribute("href", "/control/battle");
  await expect(page.getByRole("button", { name: "타이머 다시 시작" })).toHaveCount(0); // 학생 방에는 없다

  // 날짜가 지난 기록은 새 시작으로 본다 · 10분이면 6분 전에 시작한 PC 도 4분 남는다
  minutes = 10;
  await page.reload();
  await expect(page.getByRole("timer")).toHaveText(/남은 시간 [34]:\d\d/);
  await expect(page.getByText("제한 시간이 지났어요.", { exact: false })).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("dg_tune_start:1", JSON.stringify({ day: "2000-01-01", at: 0 })));
  minutes = 5;
  await page.reload();
  await expect(page.getByRole("timer")).toHaveText(/남은 시간 [45]:\d\d/);
});

test("/api/tune-limit: 표가 없으면 5분, 비밀번호 확인 뒤에만 3~15분 정수를 쓴다(DB 는 목)", async () => {
  const { GET, POST } = await import("../app/api/tune-limit/route");
  const realFetch = globalThis.fetch;
  const calls: { url: string; method: string; body?: string }[] = [];
  let reply = () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body as string | undefined });
    return reply();
  }) as typeof fetch;
  const req = (method: string, body?: object, ip = "10.0.0.41") =>
    new NextRequest("http://localhost/api/tune-limit", {
      method,
      headers: { origin: "http://localhost", "content-type": "application/json", "x-real-ip": ip },
      ...(body && { body: JSON.stringify(body) }),
    });
  try {
    const get = await (await GET(req("GET"))).json();
    test.skip(!!get.unavailable && calls.length === 0, "서버 env(교육용 DB 주소·서비스 키) 없음");
    expect(get).toEqual({ minutes: 5 }); // 행이 없으면 기본
    reply = () => new Response(JSON.stringify([{ tune_minutes: 10 }]), { status: 200 });
    expect(await (await GET(req("GET"))).json()).toEqual({ minutes: 10 });
    reply = () => new Response("{}", { status: 404 });
    expect(await (await GET(req("GET"))).json()).toEqual({ minutes: 5, tableMissing: true });

    const pin = process.env.EDU_RESET_PIN?.trim() || "4300";
    calls.length = 0;
    const bad = await POST(req("POST", { pin: "0000-wrong", minutes: 10 }));
    expect([bad.status, await bad.json()]).toEqual([403, { error: "BAD_PIN" }]);
    for (const minutes of [2, 16, 7.5]) {
      const odd = await POST(req("POST", { pin, minutes }));
      expect([odd.status, await odd.json()]).toEqual([400, { error: "BAD_MINUTES" }]);
    }
    expect(calls).toHaveLength(0); // 비밀번호·값이 틀리면 DB 에 닿지 않는다
    reply = () => new Response(null, { status: 201 });
    const ok = await POST(req("POST", { pin, minutes: 7 }));
    expect(await ok.json()).toEqual({ ok: true, minutes: 7 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/rest/v1/class_settings");
    expect(JSON.parse(calls[0].body!)).toMatchObject([{ id: 1, tune_minutes: 7 }]);
    reply = () => new Response("{}", { status: 404 });
    const missing = await POST(req("POST", { pin, minutes: 5 }));
    expect([missing.status, await missing.json()]).toEqual([503, { error: "TABLE_MISSING" }]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("예비 사진·평가 묶음: 장 수, 견본·대결 시험지와 같은 사진이 아니다(픽셀 지문)", async ({ page }) => {
  test.setTimeout(180_000);
  for (const cls of ["healthy", "diseased", "unripe", "half", "ripe"]) {
    expect(TUNE.reserve[cls]).toHaveLength(150);
    for (const f of TUNE.reserve[cls]) expect(existsSync(join(PUBLIC, "tune", cls, f))).toBe(true);
  }
  const count = (m: ExamMode, k: string) => TUNE.eval[m].filter((x) => x.cls === k).length;
  expect([count("leaf", "healthy"), count("leaf", "diseased")]).toEqual([10, 10]);
  expect([count("ripeness", "unripe"), count("ripeness", "half"), count("ripeness", "ripe")]).toEqual([5, 5, 5]);

  await page.goto("/teacher/board?view=battle");
  const manifest = JSON.parse(readFileSync(join(PUBLIC, "train-samples", "manifest.json"), "utf8")) as Record<string, string[]>;
  const known = [
    ...Object.entries(manifest).flatMap(([cls, files]) => files.map((f) => `/train-samples/${cls}/${f}`)),
    ...BATTLE_PHOTOS.leaf,
    ...BATTLE_PHOTOS.ripeness,
  ];
  const tune = [
    ...Object.entries(TUNE.reserve).flatMap(([cls, files]) => files.map((f) => `/tune/${cls}/${f}`)),
    ...MODES.flatMap((m) => TUNE.eval[m].map((x) => `/tune/eval/${x.file}`)),
  ];
  // battle 시험지 검사와 같은 16×16 차이 지문: 다시 자른 같은 사진은 몇 비트만 다르다. 예비·평가끼리도 본다
  const nearest = await page.evaluate(async ({ known, tune }) => {
    const hash = async (src: string) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = 17;
      c.height = 16;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0, 17, 16);
      const d = ctx.getImageData(0, 0, 17, 16).data;
      const g = (x: number, y: number) => d[(y * 17 + x) * 4] * 0.3 + d[(y * 17 + x) * 4 + 1] * 0.59 + d[(y * 17 + x) * 4 + 2] * 0.11;
      const bits: number[] = [];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bits.push(g(x, y) > g(x + 1, y) ? 1 : 0);
      return bits;
    };
    const K = await Promise.all(known.map(hash));
    const T = await Promise.all(tune.map(hash));
    const dist = (a: number[], b: number[]) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);
    return T.map((t, i) => Math.min(...K.map((k) => dist(k, t)), ...T.filter((_, j) => j !== i).map((u) => dist(u, t))));
  }, { known, tune });
  expect(nearest).toHaveLength(750 + 37);
  expect(Math.min(...nearest)).toBeGreaterThan(30);
});
