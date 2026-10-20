import { test, expect } from "@playwright/test";
import { blockWrites } from "./helpers";

// ━━━ 테스트 모드 페이지 (/teacher/test) ━━━
//   /teacher 「이 PC 정리」 안의 스위치를 따로 연 페이지. 서버(/api/test-mode)는 목으로 받아
//   쿠키·비밀번호와 상관없이 화면이 응답에 맞게 바뀌는지만 본다. 쓰기는 하나도 나가지 않는다.
test("테스트 모드 페이지 — 틀린 비밀번호 안내, 켜기·끄기로 상태가 바뀐다", async ({ page }) => {
  await blockWrites(page);
  const posts: string[] = [];
  let on = false; // 창에 포커스가 돌아오면 앱이 상태를 다시 묻는다 — 목도 켜기·끄기를 기억한다
  await page.route("**/api/test-mode", async (route) => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: { on } });
    const body = req.postDataJSON() as { pin?: string; off?: boolean };
    posts.push(body.off ? "off" : `pin:${body.pin}`);
    if (body.off) { on = false; return route.fulfill({ json: { ok: true } }); }
    if (body.pin === "1111") return route.fulfill({ status: 403, json: { error: "WRONG_PIN" } });
    on = true;
    return route.fulfill({ json: { ok: true } });
  });

  await page.goto("/teacher/test");
  await expect(page.getByRole("heading", { name: "테스트 모드" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("이 PC는 테스트 모드가 꺼져 있습니다.");
  const pin = page.getByLabel("테스트 모드 비밀번호");
  const turnOn = page.getByRole("button", { name: "테스트 모드 켜기" });
  await expect(turnOn).toBeDisabled();

  await pin.fill("1111");
  await turnOn.click();
  // Next 의 경로 안내(__next-route-announcer__)도 role=alert 라 문구로 고른다
  await expect(page.getByRole("alert").filter({ hasText: "비밀번호가 맞지 않습니다." })).toBeVisible();

  await pin.fill("2468");
  await turnOn.click();
  await expect(page.getByRole("status")).toHaveText("이 PC는 테스트 모드가 켜져 있습니다.");
  await page.getByRole("button", { name: "테스트 모드 끄기" }).click();
  await expect(page.getByRole("status")).toHaveText("이 PC는 테스트 모드가 꺼져 있습니다.");
  expect(posts).toEqual(["pin:1111", "pin:2468", "off"]);
});

test("교사 화면 — 테스트 모드 칸에서 /teacher/test 로 가는 링크가 있다", async ({ page }) => {
  await blockWrites(page);
  await page.goto("/teacher");
  await expect(page.getByRole("link", { name: "테스트 모드 페이지 따로 열기 (새 탭)" })).toHaveAttribute("href", "/teacher/test");
});
