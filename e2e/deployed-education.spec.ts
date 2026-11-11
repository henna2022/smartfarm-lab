import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { blockWrites, enterPersonal, lockRoom, seedModels } from "./helpers";

const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

test("배포 교육자료: 슬라이드·캡처·학습/시험 명세가 검수한 정본과 동일하다", async ({ request }) => {
  for (const [url, local] of [
    ["/deck/slides-0912.dc.html", "deck/slides-0912.dc.html"],
    ["/deck/assets/img/app-camera-judge.jpg", "deck/assets/img/app-camera-judge.jpg"],
    ["/train-samples/manifest.json", "public/train-samples/manifest.json"],
    ["/final-exam/manifest.json", "public/final-exam/manifest.json"],
    ["/personal-python-examples/manifest.json", "public/personal-python-examples/manifest.json"],
  ]) {
    const response = await request.get(url);
    expect(response.status(), url).toBe(200);
    expect(sha(await response.body()), url).toBe(sha(readFileSync(local)));
  }
});

test("배포 교육자료: 학교 카메라의 지수·신뢰도 설명과 최종 시험 구분", async ({ page }) => {
  await blockWrites(page); await lockRoom(page);
  // Deliberately seeded weights test UI wording, not model quality.
  await seedModels(page, { ripeness: [0, 0, 10] });
  await page.goto("/control/transfer");
  await page.getByRole("button", { name: "딸기 익음 · 3단계 분류", exact: true }).click();
  await page.getByRole("button", { name: "딸기 모델로 카메라 판정하기", exact: true }).click();
  await expect(page.getByText("딸기 익음 모델로만 판정해요.", { exact: true })).toBeVisible();
  await expect(page.getByText(/신뢰도는 모델이 낸 분류 점수/)).toBeVisible();
  await expect(page.getByText(/실제 숙도나 당도를 측정한 값이 아니/)).toBeVisible();
  await expect(page.getByRole("region", { name: "별도 최종 시험" })).toContainText("기존 모델에는 학습 사진 정보가 없어요");
  await page.screenshot({ path: test.info().outputPath("school-camera-theory.png"), fullPage: true });
});

test("배포 교육자료: 개인 AI·Python의 학습 범위와 점수 해석", async ({ page }) => {
  await blockWrites(page);
  await enterPersonal(page); // 개인 학습 화면은 키트 연결코드로 연 세션이 있어야 열린다
  await page.addInitScript(() => localStorage.setItem("smartfarm_personal_v1", JSON.stringify({ plant: { cropId: "strawberry", stageId: "unknown" } })));
  await page.goto("/learn/confidence");
  await expect(page.getByText(/실제로 맞을 확률이 90%라고 보장하지 않아요/)).toBeVisible();
  await expect(page.getByText(/실제 모델의 추론 결과는 아니에요/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("personal-confidence.png"), fullPage: true });
  await page.goto("/learn/ai");
  await expect(page.getByText(/별도의 새 시험 사진이 필요해요/)).toBeVisible();
  await expect(page.getByText(/24장으로 분류기를 학습/)).toBeVisible();
  await page.goto("/learn/python-ai");
  await expect(page.getByText(/학습·검증·시험은 각각 100장/)).toBeVisible();
  await expect(page.getByText(/MobileNet 자체를 재학습하거나 객체를 탐지하는 실습은 아니/)).toBeVisible();
  await expect(page.getByText(/정답을 모르는 한 장에는 정확도를 표시하지 않아요/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("personal-python-theory.png"), fullPage: true });
});
