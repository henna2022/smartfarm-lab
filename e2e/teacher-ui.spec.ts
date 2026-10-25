import { test, expect, type Page } from "@playwright/test";
import { blockWrites } from "./helpers";

// ━━━ 선생님 화면 디자인 (2026-10-20, 2026-10-21 AI 성능 대결로 바꿈) ━━━
//   ▸ 전자칠판 보기는 교실 뒤 6~8m 에서 읽혀야 한다. 15개 방이 스크롤 없이 한 화면에.
//   ▸ 조회는 전부 목, 쓰기 요청은 blockWrites 로 끊는다.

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

test("전자칠판 AI 성능 대결: 15방 표 글자가 칸 안에, 머리 낱말이 꺾이지 않고 스크롤이 없다 (한·영, 1280·1920·3840)", async ({ page }) => {
  await blockWrites(page);
  const now = new Date().toISOString();
  // 만점 190(화면 「100.00 / 100」) · 두 자리·세 자리 점수 · 한쪽만 낸 방 — 가장 넓은 줄들
  const rows = Array.from({ length: 15 }, (_, i) => ({
    room: i + 1, score: 190 - i * 9, leaf_score: i === 3 ? null : 100 - i * 5, ripe_score: i === 5 ? null : 90 - i * 4,
    correct: 0, held: 0, wrong: 0, updated_at: now,
  }));
  await page.route("**/api/battle", (route) => route.fulfill({ json: { rows, max: { leaf: 100, ripeness: 90 } } }));
  for (const lang of ["ko", "en"] as const) {
    await page.addInitScript((l) => localStorage.setItem("dg_lang", l), lang);
    for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 3840, height: 2160 }]) {
      await page.setViewportSize(size);
      await page.goto("/teacher/board");
      await expect(page.getByRole("heading", { name: lang === "en" ? "AI performance battle" : "AI 성능 대결" })).toBeVisible();
      await skipIfNoDb(page);
      await expect(page.getByRole("row")).toHaveCount(16);
      expect(await overflowing(page), `${lang} ${size.width}×${size.height}`).toEqual([]);
    }
  }
});

test("/teacher 1366×768: 오른쪽 단이 화면 안에 들어가고 테스트 모드까지 그 단 안에서 닿는다", async ({ page }) => {
  await blockWrites(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/teacher");
  const heading = page.getByRole("heading", { name: "테스트 모드 (단계 잠금 풀기)" });
  await expect(heading).toBeAttached();
  // 공통 시험·대결 순위 칸을 빼서(2026-10-21) 왼쪽 단이 짧아졌다 — 900 이 안 되면 끝까지 내린다
  await page.evaluate(() => scrollTo(0, 900));
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(0);
  const box = await heading.evaluate((h) => {
    let col = h.parentElement!;
    while (col && getComputedStyle(col).overflowY !== "auto") col = col.parentElement!;
    const r = col.getBoundingClientRect();
    col.scrollTop = col.scrollHeight;
    return { colBottom: r.bottom, headBottom: h.getBoundingClientRect().bottom, scrollY: scrollY };
  });
  expect(box.colBottom).toBeLessThanOrEqual(768);
  expect(box.headBottom).toBeLessThanOrEqual(768);
  expect(box.scrollY).toBe(before); // 바깥 화면은 그대로
  await expect(page.getByRole("button", { name: "테스트 모드 켜기" })).toBeInViewport();
});

test("/teacher AI 성능 대결 칸: 전자칠판 보기·자리 코드표는 새 탭, 예전 공통 시험·대결 순위 칸은 없다", async ({ page }) => {
  await blockWrites(page);
  await page.route("**/rest/v1/room_scores**", (route) => route.fulfill({ json: [] }));
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 설정되지 않은 빌드", { exact: false }).first().isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "AI 성능 대결" }) });
  await expect(section.getByRole("link", { name: "전자칠판 보기 (새 탭)" })).toHaveAttribute("href", "/teacher/board");
  await expect(section.getByRole("link", { name: "자리 코드표 (새 탭)" })).toHaveAttribute("href", "/teacher/codes");
  await expect(page.getByRole("heading", { name: "AI 공통 시험" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toHaveCount(0);
  await expect(page.getByText("공통 시험", { exact: false })).toHaveCount(0);
});

test("/teacher 내 AI 성능 검토하기 제한 시간: −·+ 1분 단위 3~15분, 비밀번호가 틀리면 알리고 맞으면 저장한다(서버는 목)", async ({ page }) => {
  await blockWrites(page);
  await page.route("**/rest/v1/room_scores**", (route) => route.fulfill({ json: [] }));
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/tune-limit", (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: { minutes: 5, tableMissing: true } });
    const body = route.request().postDataJSON();
    posts.push(body);
    return body.pin === "4300" ? route.fulfill({ json: { ok: true, minutes: body.minutes } }) : route.fulfill({ status: 403, json: { error: "BAD_PIN" } });
  });
  await page.goto("/teacher");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "AI 성능 대결" }) });
  if (!(await section.isVisible())) test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");
  await expect(section.getByText("지금 5분")).toBeVisible();
  await expect(section.getByText("설정 표가 아직 없어 5분으로 돌아요(migration-013).")).toBeVisible();
  const less = section.getByRole("button", { name: "1분 줄이기" });
  const more = section.getByRole("button", { name: "1분 늘리기" });
  const shown = section.locator("output");
  await expect(shown).toHaveText("5분");
  await less.click();
  await less.click();
  await expect(shown).toHaveText("3분");
  await expect(less).toBeDisabled(); // 3분 아래로는 못 내린다
  for (let i = 0; i < 12; i++) await more.click();
  await expect(shown).toHaveText("15분");
  await expect(more).toBeDisabled(); // 15분 위로는 못 올린다
  for (let i = 0; i < 5; i++) await less.click();
  await expect(shown).toHaveText("10분");
  await section.getByLabel("비밀번호").fill("0000");
  await section.getByRole("button", { name: "저장" }).click();
  await expect(section.getByRole("alert")).toHaveText("비밀번호가 맞지 않아요.");
  await section.getByLabel("비밀번호").fill("4300");
  await section.getByRole("button", { name: "저장" }).click();
  await expect(section.getByRole("status").filter({ hasText: "저장했어요" })).toHaveText("10분으로 저장했어요."); // <output>(10분)도 status 역할
  await expect(section.getByText("지금 10분")).toBeVisible();
  expect(posts).toEqual([{ pin: "0000", minutes: 10 }, { pin: "4300", minutes: 10 }]);
});
