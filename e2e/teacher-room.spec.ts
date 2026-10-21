import { test, expect } from "@playwright/test";
import { lockRoom } from "./helpers";

// ━━━ 교사용 방 0번은 없다 (2026-10-21 운영자 결정: 시연은 모두 HTML 슬라이드에서) ━━━
//   ▸ /teacher 에 「교사용 방 열기」가 없고, ?room=0·옛 PC 에 남은 저장값 "0" 은 방 고르기 화면으로 간다.
//   ▸ 서버 보호는 그대로: esp32-00 명령은 테스트 모드 쿠키가 있을 때만 서버가 받는다. 검사는 빈 patch 로 해서 보드까지 가지 않는다.

const TEST_PIN = process.env.EDU_TEST_PIN?.trim() || "0526";

test("교사용 방 없음 — /teacher 에 버튼이 없고, ?room=0 은 0번 방을 열지 않는다", async ({ page }) => {
  await page.goto("/teacher");
  await expect(page.getByRole("heading", { name: "수업 현황", level: 1 })).toBeVisible();
  await expect(page.getByText("교사용 방", { exact: false })).toHaveCount(0);

  await page.goto("/control?room=0");
  await expect(page.getByRole("button", { name: "15번 방" })).toBeVisible(); // 방 고르기 화면
  await expect(page.getByRole("button", { name: "0번 방", exact: true })).toHaveCount(0);
  await expect(page.getByText("교사용", { exact: false })).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).search).toBe(""); // 못 알아들은 ?room 은 주소에서 지운다
});

test("교사용 방 없음 — 옛 PC 에 남은 방 저장값 0 은 방 고르기 화면으로 간다", async ({ page }) => {
  await lockRoom(page, "0");
  await page.goto("/control");
  await expect(page.getByRole("button", { name: "15번 방" })).toBeVisible();
  await expect(page.getByText("교사용", { exact: false })).toHaveCount(0);
});

test("교탁 보드 — esp32-00 명령은 테스트 모드 PC 에서만 받는다", async ({ page }) => {
  await page.goto("/control");
  const device = (deviceId: string) =>
    page.evaluate(async (id) => {
      const r = await fetch("/api/device", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: id, patch: {} }), // 빈 patch — 통과해도 보드까지 가지 않는다
      });
      return { status: r.status, error: ((await r.json().catch(() => ({}))) as { error?: string }).error };
    }, deviceId);
  const probe = await device("esp32-00");
  if (probe.status === 503) test.skip(true, "교육용 DB 미설정 빌드");
  expect(probe).toEqual({ status: 403, error: "TEACHER_ONLY" });
  expect(await device("esp32-01")).toEqual({ status: 400, error: "BAD_PATCH" });
  expect(await device("esp32-17")).toEqual({ status: 400, error: "BAD_DEVICE_ID" });

  const on = await page.evaluate(async (pin) => (await fetch("/api/test-mode", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) })).status, TEST_PIN);
  test.skip(on === 503, "서버에 EDU_TEST_SECRET 이 없음");
  expect(on).toBe(200);
  expect(await device("esp32-00")).toEqual({ status: 400, error: "BAD_PATCH" });
  await page.evaluate(() => fetch("/api/test-mode", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ off: true }) }));
  expect(await device("esp32-00")).toEqual({ status: 403, error: "TEACHER_ONLY" });
});
