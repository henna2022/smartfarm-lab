import { test, expect } from "@playwright/test";
import { lockRoom, seededState, blockWrites, deviceRow, freshReadings } from "./helpers";

// ━━━ 교사용 방 0번 (보드 없는 화면 시연용, lib/sim 의 TEACHER_ROOM) ━━━
//   ▸ /teacher 「교사용 방 열기」(?room=0)로만 들어가고, 학생 방 고르기·순위표·자리 코드·공통 시험에는 없다.
//   ▸ 서버 보호는 그대로: esp32-00 명령은 테스트 모드 쿠키가 있을 때만 서버가 받는다. 검사는 빈 patch 로 해서 보드까지 가지 않는다.

const TEST_PIN = process.env.EDU_TEST_PIN?.trim() || "0526";
const WATER = { id: 1, source: "sensor", condition: "토양수분이 40% 아래로 내려가면(마름)", action: "물을 준다" };
const TESTS = [
  ...Array.from({ length: 6 }, () => ({ truth: "병", pred: "병" })),
  ...Array.from({ length: 6 }, () => ({ truth: "건강", pred: "건강" })),
];

test("교사용 방 — /teacher 링크로만 들어가고, 학생 방 고르기에는 없다", async ({ page }) => {
  await page.goto("/teacher");
  await expect(page.getByRole("link", { name: "교사용 방 열기 (새 탭)" })).toHaveAttribute("href", "/control?room=0");

  await page.goto("/control");
  await expect(page.getByRole("button", { name: "15번 방" })).toBeVisible();
  await expect(page.getByRole("button", { name: "0번 방", exact: true })).toHaveCount(0);

  await page.goto("/control?room=0");
  await expect(page.getByText("교사용 방", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("esp32-00", { exact: false })).toHaveCount(0); // 보드가 없어 보드 번호를 쓰지 않는다
  await expect.poll(() => new URL(page.url()).search).toBe(""); // 쓴 ?room 은 주소에서 지운다
  await page.reload();
  await expect(page.getByText("교사용 방", { exact: true }).first()).toBeVisible();
});

test("교사용 방 — 캡스톤에서 자리 코드·공통 시험이 없고, 대결 점수를 순위표로 보내지 않는다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await blockWrites(page);
  const posts: string[] = [];
  await page.route("**/api/farm-score", (route) => {
    posts.push(route.request().postData() ?? "");
    return route.fulfill({ json: { posted: true, score: 0 } });
  });
  await lockRoom(page, "0");
  await page.addInitScript(
    (state) => localStorage.setItem("dg_sim_state:0", JSON.stringify(state)),
    { ...seededState(), yolo_tests: TESTS, automation_rules: [WATER] }
  );
  await page.goto("/control/app");
  await expect(page.getByRole("heading", { name: "자동 스마트팜 대결" })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 연결된 수업에서", { exact: false }).isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");

  await expect(page.locator("#cap-code")).toHaveCount(0);
  await expect(page.getByText("교사용 방에서는 답안을 내지 않아요.")).toBeVisible();
  await expect(page.getByRole("button", { name: "시험 시작" })).toHaveCount(0);

  const p = page.getByRole("group", { name: "④ 병해 대결 · 가상 7일" });
  await p.getByRole("button", { name: "병해 대결 시작" }).click();
  await expect(p.getByRole("status").getByText(/^\d+점$/)).toBeVisible();
  await expect(p.getByText("자리 코드", { exact: false })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(posts).toHaveLength(0);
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

test("교사용 방 — 테스트 모드가 없어 보드 명령이 거절되면(TEACHER_ONLY) 인터넷 대신 테스트 모드 안내를 보인다", async ({ page }) => {
  await lockRoom(page, "0");
  await page.route("**/rest/v1/sensor_readings**", (route) => route.fulfill({ json: freshReadings("esp32-00") }));
  await page.route("**/rest/v1/devices**", (route) => route.fulfill({ json: [deviceRow({ id: "esp32-00" })] }));
  await page.route("**/api/device", (route) => route.fulfill({ status: 403, json: { error: "TEACHER_ONLY" } }));
  await page.goto("/control/sensor");
  const realBadge = page.getByText("실물 모드");
  await expect(realBadge.or(page.getByRole("button", { name: /전원 (켜|끄)기/ })).first()).toBeVisible({ timeout: 30_000 });
  test.skip(!(await realBadge.isVisible()), "교육용 DB 미설정 빌드");

  await page.getByRole("button", { name: "다음 ›" }).click();
  await page.getByLabel("LCD 이름 변경 SQL 입력").fill("update public.devices set lcd_name = 'HANA' where id = 'esp32-00';");
  await page.getByRole("button", { name: "실행" }).click();
  await expect(
    page.getByText("교사용 방 보드는 테스트 모드를 켠 PC에서만 움직여요. /teacher에서 테스트 모드를 다시 켜 주세요.")
  ).toBeVisible();
  await expect(page.getByText("인터넷을 확인하고", { exact: false })).toHaveCount(0);
});
