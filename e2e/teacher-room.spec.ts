import { test, expect } from "@playwright/test";
import { lockRoom, seededState, blockWrites, deviceRow, freshReadings, enableTestMode, seedModels, skipWithoutTestSecret } from "./helpers";
import { scoreExam } from "../lib/examScore";
import { BATTLE_ANSWERS } from "../app/api/battle/answers";

// ━━━ 교사용 방 0번 (보드 없는 화면 시연용, lib/sim 의 TEACHER_ROOM) ━━━
//   ▸ /teacher 「교사용 방 열기」(?room=0)로만 들어가고, 학생 방 고르기·순위표·자리 코드에는 없다.
//     AI 성능 대결은 테스트 모드 PC 에서만 시연으로 열린다(채점만 받고 순위표에 남지 않는다).
//   ▸ 서버 보호는 그대로: esp32-00 명령은 테스트 모드 쿠키가 있을 때만 서버가 받는다. 검사는 빈 patch 로 해서 보드까지 가지 않는다.

const TEST_PIN = process.env.EDU_TEST_PIN?.trim() || "0526";

test("교사용 방 — /teacher 링크로만 들어가고, 학생 방 고르기에는 없다", async ({ page }) => {
  await page.goto("/teacher");
  const link = page.getByRole("link", { name: "교사용 방 열기 (새 탭)" });
  const unconfigured = page.getByText("교육용 데이터베이스가 설정되지 않은", { exact: false });
  await expect(link.or(unconfigured).first()).toBeVisible();
  test.skip(await unconfigured.isVisible(), "교육용 Supabase 환경변수 미설정 빌드: 보드 현황 칸이 없다");
  await expect(link).toHaveAttribute("href", "/control?room=0");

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

test("?room — 이 PC에 고른 방과 다르면 묻고, 취소하면 지금 방 그대로·주소의 room 은 지운다", async ({ page }) => {
  await page.goto("/control");
  await page.evaluate(() => localStorage.setItem("dg_sim_room", "12"));
  const asked: string[] = [];
  page.once("dialog", (d) => (asked.push(d.message()), d.dismiss()));
  await page.goto("/control?room=13");
  await expect.poll(() => asked).toEqual(["이 PC는 12번 방이에요. 13번 방으로 바꿀까요?"]);
  await expect(page.getByText("12번방 • 보드 ESP32-12").first()).toBeVisible();
  await expect.poll(() => new URL(page.url()).search).toBe("");
  expect(await page.evaluate(() => localStorage.getItem("dg_sim_room"))).toBe("12");

  // 「교사용 방 열기」(?room=0) — 확인을 누르면 바뀐다
  page.once("dialog", (d) => (asked.push(d.message()), d.accept()));
  await page.goto("/control?room=0");
  await expect(page.getByText("교사용 방", { exact: true }).first()).toBeVisible();
  expect(asked[1]).toBe("이 PC는 12번 방이에요. 교사용 방으로 바꿀까요?");
  await expect.poll(() => new URL(page.url()).search).toBe("");

  // 같은 방이면 묻지 않는다
  page.on("dialog", (d) => (asked.push(d.message()), d.dismiss()));
  await page.goto("/control?room=0");
  await expect(page.getByText("교사용 방", { exact: true }).first()).toBeVisible();
  await expect.poll(() => new URL(page.url()).search).toBe("");
  await page.waitForTimeout(500);
  expect(asked).toHaveLength(2);
});

test("교사용 방 — AI 성능 대결은 테스트 모드가 아니면 안내만, 테스트 모드면 자리 코드 없이 열려 채점만 받고 순위표에 남지 않는다", async ({ page }) => {
  test.setTimeout(180_000);
  await blockWrites(page);
  const posts: Record<string, unknown>[] = [];
  const max = { leaf: 100, ripeness: 90 };
  await page.route("**/api/battle", (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: { rows: [], max } });
    const body = route.request().postDataJSON() as { leaf: { cls: string; hold: boolean }[] };
    posts.push(body);
    // 서버가 0번에 돌려주는 모양 그대로(app/api/battle/route.ts: 표에 쓰지 않고 saved:false)
    const leaf = scoreExam(BATTLE_ANSWERS.leaf, body.leaf);
    return route.fulfill({ json: { score: leaf.score, max, leaf, ripeness: null, saved: false, best: false } });
  });
  await lockRoom(page, "0");
  await page.addInitScript((state) => localStorage.setItem("dg_sim_state:0", JSON.stringify(state)), seededState());
  await page.goto("/control/battle");
  await expect(page.getByRole("heading", { name: "AI 성능 대결", level: 2 })).toBeVisible();
  if (await page.getByText("교육용 데이터베이스가 연결된 수업에서", { exact: false }).isVisible())
    test.skip(true, "교육용 Supabase 환경변수 미설정 빌드");
  await expect(page.getByText("교사용 방에서는 대결하지 않아요. 테스트 모드를 켜면 시연할 수 있어요.")).toBeVisible();
  await expect(page.locator("#cap-code")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "대결 시작" })).toHaveCount(0);

  // 테스트 모드: 학생과 같은 대결 화면, 자리 코드 칸은 없다
  await seedModels(page, { leaf: [10, 0] }, "0");
  await skipWithoutTestSecret(page, TEST_PIN);
  await enableTestMode(page, TEST_PIN);
  await page.goto("/control/battle");
  const start = page.getByRole("button", { name: "대결 시작" });
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByText("교사용 방에서는 대결하지 않아요.", { exact: false })).toHaveCount(0);
  await expect(page.locator("#cap-code")).toHaveCount(0);
  await expect(page.getByText("「자리 코드」를 넣으면", { exact: false })).toHaveCount(0);
  await start.click();
  await expect(page.getByText("교사용 방 점수는 순위표에 남지 않아요.")).toBeVisible({ timeout: 120_000 });
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ room: 0, token: null, ripeness: null });
  await expect(page.getByText("순위표가 아직 없어 점수만 보여요.")).toHaveCount(0);
});

test("교사용 방 — 대결 설명·내 AI 성능 검토하기도 테스트 모드에서만 열리고, 검토 타이머를 다시 시작할 수 있다", async ({ page }) => {
  await blockWrites(page);
  await lockRoom(page, "0");
  await page.addInitScript((state) => localStorage.setItem("dg_sim_state:0", JSON.stringify(state)), seededState());
  await page.goto("/control/battle/tune");
  await expect(page.getByText("교사용 방에서는 검토하지 않아요. 테스트 모드를 켜면 시연할 수 있어요.")).toBeVisible();
  await page.goto("/control/battle/intro");
  await expect(page.getByText("교사용 방에서는 대결하지 않아요. 테스트 모드를 켜면 시연할 수 있어요.")).toBeVisible();

  await skipWithoutTestSecret(page, TEST_PIN);
  await enableTestMode(page, TEST_PIN);
  await page.goto("/control/battle/intro");
  await expect(page.getByRole("link", { name: "내 AI 성능 검토하기" })).toBeVisible();
  await page.evaluate(() =>
    localStorage.setItem("dg_tune_start:0", JSON.stringify({ day: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }), at: Date.now() - 60 * 60_000 }))
  );
  await page.getByRole("link", { name: "내 AI 성능 검토하기" }).click();
  await expect(page.getByText("제한 시간이 지났어요. 대결을 시작해요.")).toBeVisible();
  await page.getByRole("button", { name: "타이머 다시 시작" }).click();
  await expect(page.getByRole("timer")).toHaveText(/남은 시간 [45]:\d\d/);
  // WebGL 없는 테스트 PC는 CPU로 평가 사진의 특징을 준비한다. 타이머 재시작과
  // 독립적인 실제 모델 준비가 끝날 때까지 기다린다(다른 AI 검사와 같은 60초 한도).
  await expect(page.getByRole("button", { name: "다시 학습하고 평가하기" }).first()).toBeEnabled({ timeout: 60_000 });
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

  await page.getByRole("button", { name: "다음" }).click();
  await page.getByLabel("LCD 이름 변경 SQL 입력").fill("UPDATE public.devices SET lcd_name = 'HANA' WHERE id = 'esp32-00';");
  await page.getByRole("button", { name: "실행" }).click();
  await expect(
    page.getByText("교사용 방 보드는 테스트 모드를 켠 PC에서만 움직여요. /teacher에서 테스트 모드를 다시 켜 주세요.")
  ).toBeVisible();
  await expect(page.getByText("인터넷을 확인하고", { exact: false })).toHaveCount(0);
});
