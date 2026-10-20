import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blockWrites } from "./helpers";

// ━━━ 선생님 화면 디자인 (2026-10-20) ━━━
//   ▸ 전자칠판 보기는 교실 뒤 6~8m 에서 읽혀야 한다. 대결 15개 방을 두 단으로 나눠 글자를 키웠다.
//   ▸ DB 조회는 전부 목, 쓰기 요청은 blockWrites 로 끊는다.

const sample = (p: string) =>
  `data:image/jpeg;base64,${readFileSync(join(__dirname, "..", "public", "train-samples", p)).toString("base64")}`;
const PHOTOS = [sample("healthy/healthy_01.jpg"), sample("healthy/healthy_02.jpg"), sample("diseased/blight_01.jpg"), sample("diseased/blight_02.jpg")];
const DIR = join(__dirname, "..", "public", "train-samples");

const skipIfNoDb = async (page: Page) => {
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은", { exact: false }).isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");
};

/** 칸 글자가 칸 밖으로 나가거나, 머리 낱말이 중간에서 꺾이거나(「Ran/k」), 화면이 스크롤되면 그 글자를 돌려준다 */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth) out.push("page scrolls");
    for (const e of document.querySelectorAll('[role="cell"], [role="columnheader"]')) {
      const b = e.getBoundingClientRect();
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (n.parentElement?.closest(".sr-only")) continue; // 화면에 안 보이는 글자(모드 이름)는 빼고
        const r = document.createRange();
        r.selectNodeContents(n);
        const t = r.getBoundingClientRect();
        if (t.width && (t.left < b.left - 1 || t.right > b.right + 1)) out.push(e.textContent ?? "");
        if (e.getAttribute("role") !== "columnheader") continue;
        for (const m of (n.textContent ?? "").matchAll(/\S+/g)) {
          const w = document.createRange();
          w.setStart(n, m.index!);
          w.setEnd(n, m.index! + m[0].length);
          if (new Set([...w.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(`낱말 꺾임 ${m[0]}`);
        }
      }
    }
    return out;
  });

test("전자칠판 대결: 15개 방을 두 단으로 크게, 음수 순수익은 빨강, 모드가 섞이면 그룹마다 머리", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const now = new Date().toISOString();
  await page.route("**/rest/v1/room_farm_scores**", (route) =>
    route.fulfill({
      json: [
        { room: 10, disease_score: 88, growth_score: 104320, mode: "disease", updated_at: now },
        { room: 2, disease_score: 90, growth_score: 41000, mode: "disease", updated_at: now },
        { room: 5, disease_score: 64, growth_score: -12450, mode: "disease", updated_at: now },
        { room: 9, disease_score: 80, growth_score: 50000, mode: "ripe", updated_at: now },
      ],
    })
  );
  await page.goto("/teacher/board?view=farm");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  await skipIfNoDb(page);
  const rows = page.getByRole("row");
  await expect(rows).toHaveCount(16); // 머리 1 + 15개 방 (둘째 단 머리·그룹 머리는 화면용)
  await expect(rows.nth(3)).toContainText("-12,450원");

  // 두 단: 9번째 방은 첫째 방보다 오른쪽에 있다. 행 글자는 1080 에서 50px 이상
  const cell = (i: number) => rows.nth(i).getByRole("cell").first();
  const [a, b] = [await cell(1).boundingBox(), await cell(9).boundingBox()];
  expect(b!.x).toBeGreaterThan(a!.x + 600);
  expect(await cell(1).evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(50);

  // 음수는 빨강, 양수는 초록이 아니라는 데서 구별된다
  const color = (text: string) => page.getByRole("cell", { name: text }).evaluate((e) => getComputedStyle(e).color);
  expect(await color("-12,450원")).toBe("rgb(192, 57, 43)");
  expect(await color("104,320원")).not.toBe("rgb(192, 57, 43)");
  // 병해 칸에는 점수만(보조 순위 없음)
  await expect(rows.nth(1).getByRole("cell").last()).toHaveText("88점");

  // 모드가 섞이면 그룹 머리가 「1위」가 두 번 나오는 까닭을 말한다
  await expect(page.getByText("잎 모드", { exact: true })).toBeVisible();
  await expect(page.getByText("익음 모드", { exact: true })).toBeVisible();
  await expect(rows.nth(4)).toContainText("1위");
  await expect(rows.nth(4)).toContainText("익음");

  expect(await overflowing(page)).toEqual([]);
  for (const size of [{ width: 1280, height: 720 }, { width: 3840, height: 2160 }]) {
    await page.setViewportSize(size);
    expect(await overflowing(page), `${size.width}×${size.height}`).toEqual([]);
  }
});

test("전자칠판 대결: 병해 대결만 돌린 반은 병해 순위로 1위를 강조하고 생육 열을 뺀다", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const now = new Date().toISOString();
  await page.route("**/rest/v1/room_farm_scores**", (route) =>
    route.fulfill({
      json: [
        { room: 4, disease_score: 72, growth_score: null, mode: "disease", updated_at: now },
        { room: 11, disease_score: 95, growth_score: null, mode: "disease", updated_at: now },
      ],
    })
  );
  await page.goto("/teacher/board?view=farm");
  await skipIfNoDb(page);
  const rows = page.getByRole("row");
  await expect(rows.nth(1)).toContainText("1위");
  await expect(rows.nth(1)).toContainText("11번");
  await expect(rows.nth(2)).toContainText("2위");
  await expect(page.getByRole("columnheader")).toHaveText(["순위", "방", "병해 대결"]);
  expect(await rows.nth(1).getByRole("cell").first().evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 3840, height: 2160 }]) {
    await page.setViewportSize(size);
    expect(await overflowing(page), `${size.width}×${size.height}`).toEqual([]);
  }
});

test("전자칠판 시험: 진행 중에는 「답안 낸 방」을 한 번만, 마감 뒤 사진 칸은 맞힘·보류·틀림 글자로", async ({ page }) => {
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
            photos: [{ ok: 2, hold: 0, wrong: 0 }, { ok: 1, hold: 1, wrong: 0 }, { ok: 2, hold: 0, wrong: 0 }, { ok: 1, hold: 0, wrong: 1 }],
          }
        : { closed: false, rooms: [2, 5] },
    })
  );
  await page.goto("/teacher/board?view=exam");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  await expect(page.getByText("답안 낸 방 2 / 15", { exact: false })).toHaveCount(1);
  await expect(page.getByText("진행 중", { exact: false })).toBeVisible();

  closed = true;
  await page.reload();
  await expect(page.getByText("맞힘 1 · 보류 0 · 틀림 1")).toBeVisible();
  await expect(page.getByText(/○|△|×/)).toHaveCount(0);
  // 4장이면 사진을 크게: 사진 한 장이 화면 높이의 25% 이상
  const h = await page.getByRole("img", { name: "시험 사진 1" }).evaluate((e) => e.getBoundingClientRect().height);
  expect(h).toBeGreaterThanOrEqual(270);
  expect(await overflowing(page)).toEqual([]);
});

/** 사진 카드의 글자가 카드 밖으로 나가거나 카드가 목록·화면 밖으로 나가면 그 글자를 돌려준다 */
const cardsOverflowing = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const li of document.querySelectorAll("section ul > li")) {
      const b = li.getBoundingClientRect();
      if (b.bottom > innerHeight + 1 || b.right > innerWidth + 1) out.push(`card ${li.textContent}`);
      for (const p of li.querySelectorAll("p")) {
        const t = p.getBoundingClientRect();
        if (t.bottom > b.bottom + 1 || t.right > b.right + 1 || t.left < b.left - 1) out.push(p.textContent ?? "");
      }
    }
    return out;
  });

test("전자칠판 시험(영어): 마감 15방 표는 방 칸이 숫자만, 사진 4·6·10장 카드 글자가 카드 안에 든다", async ({ page }) => {
  await blockWrites(page);
  await page.addInitScript(() => localStorage.setItem("dg_lang", "en"));
  const now = new Date().toISOString();
  let n = 4;
  const answers = () => Array.from({ length: n }, (_, i) => (i % 2 ? "diseased" : "healthy"));
  await page.route("**/rest/v1/class_challenge**", (route) =>
    route.fulfill({
      json: route.request().url().includes("select=photos")
        ? [{ photos: answers().map((_, i) => PHOTOS[i % 4]) }]
        : [{ id: 7, mode: "leaf", created_at: now, closed_at: now }],
    })
  );
  await page.route("**/api/challenge", (route) =>
    route.fulfill({
      json: {
        closed: true, rooms: Array.from({ length: 15 }, (_, i) => i + 1), answers: answers(),
        // 1번 방은 만점 — 10장이면 「100 / 100」과 「10 · 0 · 0」이 이웃 칸에 붙는 가장 넓은 줄
        results: Array.from({ length: 15 }, (_, i) =>
          i === 0 ? { room: 1, score: n * 10, correct: n, held: 0, wrong: 0, created_at: now }
            : { room: i + 1, score: n * 10 - i * 3, correct: n - 1, held: 1, wrong: i % 3, created_at: now }),
        // 15개 방 합이 15 — 두 자리 숫자가 한 칸에 들어가는 가장 긴 경우
        photos: answers().map((_, i) => (i % 2 ? { ok: 12, hold: 2, wrong: 1 } : { ok: 2, hold: 1, wrong: 12 })),
      },
    })
  );
  for (const count of [4, 6, 10]) {
    n = count;
    for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 3840, height: 2160 }]) {
      await page.setViewportSize(size);
      await page.goto("/teacher/board?view=exam");
      await expect(page.getByRole("heading", { name: "Common AI test" })).toBeVisible();
      await skipIfNoDb(page);
      await expect(page.getByRole("img", { name: `Test photo ${count}` })).toBeVisible();
      const where = `${count}장 ${size.width}×${size.height}`;
      await expect(page.getByRole("columnheader")).toHaveText(["Rank", "Room", "Score", "OK · hold · wrong"]);
      await expect(page.getByText("OK 12 · hold 2 · wrong 1").first()).toBeVisible();
      const rooms = await page.getByRole("row").evaluateAll((rows) => rows.slice(1).map((r) => r.querySelectorAll('[role="cell"]')[1]?.textContent ?? ""));
      expect(rooms, where).toHaveLength(15);
      expect(rooms.every((t) => /^\d+$/.test(t)), `${where} ${rooms.join(",")}`).toBe(true);
      expect(await overflowing(page), where).toEqual([]);
      expect(await cardsOverflowing(page), where).toEqual([]);
    }
  }

  // 영어 대결 칠판(모드 섞임 4열): 머리 「Room」이 꺾이지 않는다
  await page.route("**/rest/v1/room_farm_scores**", (route) =>
    route.fulfill({
      json: [
        { room: 10, disease_score: 88, growth_score: 104320, mode: "disease", updated_at: now },
        { room: 5, disease_score: 64, growth_score: -12450, mode: "disease", updated_at: now },
        { room: 9, disease_score: 100, growth_score: 50000, mode: "ripe", updated_at: now },
      ],
    })
  );
  for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 3840, height: 2160 }]) {
    await page.setViewportSize(size);
    await page.goto("/teacher/board?view=farm");
    await expect(page.getByRole("row").nth(3)).toBeVisible();
    expect(await overflowing(page), `대결 ${size.width}×${size.height}`).toEqual([]);
  }
});

test("/teacher 1366×768: 오른쪽 단이 화면 안에 들어가고 테스트 모드까지 그 단 안에서 닿는다", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/teacher");
  const heading = page.getByRole("heading", { name: "테스트 모드 (단계 잠금 풀기)" });
  await expect(heading).toBeAttached();
  await page.evaluate(() => scrollTo(0, 900));
  const box = await heading.evaluate((h) => {
    let col = h.parentElement!;
    while (col && getComputedStyle(col).overflowY !== "auto") col = col.parentElement!;
    const r = col.getBoundingClientRect();
    col.scrollTop = col.scrollHeight;
    return { colBottom: r.bottom, headBottom: h.getBoundingClientRect().bottom, scrollY: scrollY };
  });
  expect(box.colBottom).toBeLessThanOrEqual(768);
  expect(box.headBottom).toBeLessThanOrEqual(768);
  expect(box.scrollY).toBe(900); // 바깥 화면은 그대로
  await expect(page.getByRole("button", { name: "테스트 모드 켜기" })).toBeInViewport();
});

test("시험 내기: 꺼져 있으면 무엇이 빠졌는지 버튼 옆에 한 줄로 알려 준다", async ({ page }) => {
  await blockWrites(page);
  await page.route("**/rest/v1/class_challenge**", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/challenge", (route) => route.fulfill({ json: { closed: false, rooms: [] } }));
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  const panel = page.locator("section", { has: page.getByRole("heading", { name: "AI 공통 시험" }) });
  await panel.locator("summary", { hasText: "선생님 도구" }).click();
  const create = panel.getByRole("button", { name: "시험 내기" });
  // 읽지 못한 사진: 안내는 「사진 고르기」 바로 밑(시험 내기 버튼보다 위)에
  await panel.getByLabel(/사진 고르기/).setInputFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
  const readFail = panel.getByRole("alert").filter({ hasText: "읽지 못한 사진이 있어요" });
  await expect(readFail).toBeVisible();
  expect((await readFail.boundingBox())!.y).toBeLessThan((await create.boundingBox())!.y);
  await panel.getByLabel(/사진 고르기/).setInputFiles([join(DIR, "healthy/healthy_01.jpg"), join(DIR, "diseased/blight_01.jpg")]);
  await expect(create).toBeDisabled();
  await expect(create).toHaveAccessibleDescription("아직 낼 수 없어요: 사진 2장 더 · 정답 안 고른 사진 2장 · 비밀번호");

  await panel.getByLabel(/사진 고르기/).setInputFiles([join(DIR, "healthy/healthy_02.jpg"), join(DIR, "diseased/blight_02.jpg")]);
  for (const [i, a] of ["건강한 잎", "병해 잎", "건강한 잎"].entries()) await panel.getByLabel(`정답 ${i + 1}`).selectOption({ label: a });
  await expect(create).toHaveAccessibleDescription("아직 낼 수 없어요: 정답 안 고른 사진 1장 · 비밀번호");
  await panel.getByLabel("정답 4").selectOption({ label: "병해 잎" });
  // 비밀번호가 없으면 비우기 버튼도 왜 꺼졌는지 말한다
  const clear = panel.getByRole("button", { name: "이 방 시험 답안·대결 점수 비우기" });
  await expect(clear).toBeDisabled();
  await expect(clear).toHaveAccessibleDescription("비밀번호를 넣으면 시험 내기·마감·방 기록 비우기가 켜져요.");
  await panel.getByLabel("비밀번호", { exact: true }).fill("1234");
  await expect(create).toBeEnabled();
  await expect(panel.getByText("아직 낼 수 없어요", { exact: false })).toHaveCount(0);
  await expect(panel.getByText("비밀번호를 넣으면", { exact: false })).toHaveCount(0);

  // 낸 뒤: 사진 칸이 비어도 「아직 낼 수 없어요」는 숨기고, 결과는 「시험 내기」 바로 밑에(목이 받는다)
  await create.click();
  const done = panel.getByRole("status").filter({ hasText: "시험을 냈어요." });
  await expect(done).toBeVisible();
  await expect(panel.getByText("아직 낼 수 없어요", { exact: false })).toHaveCount(0);
  const [b1, b2] = [await create.boundingBox(), await done.boundingBox()];
  expect(b2!.y - (b1!.y + b1!.height)).toBeLessThan(40);
  expect(b2!.y).toBeLessThan((await clear.boundingBox())!.y);
});

for (const statusFails of [false, true])
test(`시험 내기: 진행 중 시험을 바꾸면 확인창이 ${statusFails ? "현황을 못 읽었다고(방 수를 단정하지 않고)" : "답안 낸 방 수와 버려지는 것을"} 말하고, 취소하면 아무것도 보내지 않는다`, async ({ page }) => {
  await blockWrites(page);
  const now = new Date().toISOString();
  const posts: string[] = [];
  await page.route("**/rest/v1/class_challenge**", (route) =>
    route.fulfill({
      json: route.request().url().includes("select=photos") ? [{ photos: PHOTOS }] : [{ id: 7, mode: "leaf", created_at: now, closed_at: null }],
    })
  );
  await page.route("**/api/challenge", (route) => {
    const body = route.request().postDataJSON() as { action: string };
    if (body.action !== "status") posts.push(body.action);
    if (statusFails) return route.fulfill({ status: 500, json: { error: "FETCH_FAILED" } });
    return route.fulfill({ json: { closed: false, rooms: [2, 5] } });
  });
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toBeVisible();
  await skipIfNoDb(page);
  const panel = page.locator("section", { has: page.getByRole("heading", { name: "AI 공통 시험" }) });
  await expect(panel.getByText(statusFails ? "시험 현황을 읽지 못하고 있어요" : "답안 낸 방 2 / 15", { exact: false }).first()).toBeVisible();
  await panel.locator("summary", { hasText: "선생님 도구" }).click();
  await panel.getByLabel(/사진 고르기/).setInputFiles(
    ["healthy/healthy_01.jpg", "diseased/blight_01.jpg", "healthy/healthy_02.jpg", "diseased/blight_02.jpg"].map((f) => join(DIR, f))
  );
  for (const [i, a] of ["건강한 잎", "병해 잎", "건강한 잎", "병해 잎"].entries()) await panel.getByLabel(`정답 ${i + 1}`).selectOption({ label: a });
  await panel.getByLabel("비밀번호", { exact: true }).fill("1234");
  let message = "";
  page.once("dialog", (d) => {
    message = d.message();
    return d.dismiss();
  });
  await panel.getByRole("button", { name: "시험 내기" }).click();
  await expect.poll(() => message).toContain(
    statusFails ? "시험 현황을 읽지 못했어요. 이미 낸 방이 있으면" : "답안을 낸 2개 방의 답안은 버려지고 점수도 공개되지 않아요"
  );
  await page.waitForTimeout(300);
  expect(posts).toEqual([]);
});

test("/teacher 대결 표: 모드가 섞이면 모드마다 머리 행이 하나씩, 각 모드 첫 줄이 1위", async ({ page }) => {
  await blockWrites(page);
  const now = new Date().toISOString();
  await page.route("**/rest/v1/room_scores**", (route) => route.fulfill({ json: [] }));
  await page.route("**/rest/v1/room_farm_scores**", (route) =>
    route.fulfill({
      json: [
        { room: 3, disease_score: 70, growth_score: 30000, mode: "ripe", updated_at: now },
        { room: 2, disease_score: 90, growth_score: 41000, mode: "disease", updated_at: now },
        { room: 9, disease_score: 80, growth_score: 50000, mode: "ripe", updated_at: now },
        { room: 10, disease_score: 88, growth_score: 104320, mode: "disease", updated_at: now },
      ],
    })
  );
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  await skipIfNoDb(page);
  const rows = page.locator("table", { has: page.getByRole("columnheader", { name: "생육 대결 (가상 순수익)" }) }).locator("tbody tr");
  await expect(rows).toHaveCount(6);
  const texts = await rows.allTextContents();
  expect(texts.filter((t) => t === "잎 모드")).toHaveLength(1);
  expect(texts.filter((t) => t === "익음 모드")).toHaveLength(1);
  expect(texts[0]).toBe("잎 모드");
  expect(texts[1]).toContain("1위");
  expect(texts[1]).toContain("10번 방");
  expect(texts[3]).toBe("익음 모드");
  expect(texts[4]).toContain("1위");
  expect(texts[4]).toContain("9번 방");
});
