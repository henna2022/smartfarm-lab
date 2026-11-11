import { test, expect } from "@playwright/test";
import { readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { blockWrites, lockRoom, passWebcamStep, seedModels, seededState, STATE_KEY } from "./helpers";
import { summarizeExam, FINAL_EXAM_COUNTS, FINAL_EXAM_VERSION } from "../lib/finalExam";
import { defaultHoldCount } from "../app/control/transfer/parseCells";

test("최종 시험: 100% 정답이어도 보류를 따로 세고 검증 크기는 유지한다", () => {
  expect(summarizeExam(Array.from({ length: 100 }, (_, i) => ({ correct: true, hold: i < 4 }))))
    .toEqual({ total: 100, correct: 100, held: 4, automaticCorrect: 96, accuracy: 100 });
  expect(summarizeExam([{ correct: false, hold: true }, { correct: true, hold: false }]))
    .toEqual({ total: 2, correct: 1, held: 1, automaticCorrect: 1, accuracy: 50 });
  expect(defaultHoldCount(50)).toBe(12); expect(defaultHoldCount(100)).toBe(12);
  const train = JSON.parse(readFileSync("public/train-samples/manifest.json", "utf8"));
  const exam = JSON.parse(readFileSync("public/final-exam/manifest.json", "utf8"));
  expect(exam.version).toBe(FINAL_EXAM_VERSION);
  // 잎 100장씩, 딸기 익음은 원래 견본 100장 + 검수 사진(2026-11-04): 덜 269·반쯤 314·다 203장
  const counts: Record<string, number> = { healthy: 100, diseased: 100, unripe: 269, half: 314, ripe: 203 };
  for (const [cls, n] of Object.entries(counts)) { expect(train[cls]).toHaveLength(n); expect(new Set(train[cls]).size).toBe(n); }
  // 미리 뽑은 견본 특징(lib/bundledEmbeddings): 견본 목록·파일 크기·특징 추출기가 맞아야 앱이 그 특징을 쓴다
  const emb = JSON.parse(readFileSync("public/train-samples/embeddings.json", "utf8"));
  expect(emb.modelWeightsSha256).toBe(createHash("sha256").update(readFileSync("public/models/mobilenet_v2_050_224/group1-shard1of1.bin")).digest("hex"));
  for (const [cls, c] of Object.entries(emb.classes as Record<string, { file: string; files: string[] }>)) {
    expect(c.files).toEqual(train[cls]);
    expect(statSync(join("public/train-samples", c.file)).size).toBe(c.files.length * emb.dim * 4);
  }
  for (const mode of ["leaf", "ripeness"] as const) {
    const items: { sourceId: string; file: string; label: string }[] = exam.tasks[mode];
    expect(items).toHaveLength(FINAL_EXAM_COUNTS[mode]);
    expect(new Set(items.map(i => i.sourceId)).size).toBe(items.length);
    for (const label of new Set(items.map(i => i.label))) expect(items.filter(i => i.label === label)).toHaveLength(mode === "leaf" ? 50 : 40);
  }
});

test("최종 시험: 옛 모델은 중복 정보 없이 시험할 수 없고 불완전한 시험지는 저장하지 않는다", async ({ page }) => {
  await blockWrites(page); await lockRoom(page); await seedModels(page, { leaf: [10, 0] });
  await page.goto("/control/transfer");
  await page.getByRole("button", { name: "잎 모델로 카메라 판정하기", exact: true }).click();
  const exam = page.getByRole("region", { name: "별도 최종 시험" });
  await expect(exam.getByRole("button", { name: "최종 시험 시작", exact: true })).toBeDisabled();
  await expect(exam).toContainText("기존 모델에는 학습 사진 정보가 없어요");
  await page.evaluate(() => {
    const key = "dg_model_meta_leaf:1"; const meta = JSON.parse(localStorage.getItem(key)!);
    meta.trainingFingerprints = ["recorded-training-photo"]; localStorage.setItem(key, JSON.stringify(meta));
  });
  await page.reload();
  await page.route("**/final-exam/manifest.json", r => r.fulfill({ json: { version: FINAL_EXAM_VERSION, tasks: { leaf: [] } } }));
  await exam.getByRole("button", { name: "최종 시험 시작", exact: true }).click();
  await expect(exam.getByRole("alert")).toContainText("점수를 저장하지 않았어요");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("dg_model_meta_leaf:1")!).finalExam)).toBeUndefined();
});

for (const mode of ["leaf", "ripeness"] as const) {
  test(`${mode}: 확대 견본 실제 학습 → 별도 최종 시험 → 정답·보류 저장·복원`, async ({ page }, info) => {
    test.setTimeout(600_000);
    await blockWrites(page); await lockRoom(page);
    const finalRequests: string[] = [];
    page.on("request", r => { if (/\/final-exam\/.*\.jpg/.test(r.url())) finalRequests.push(r.url()); });
    await page.goto("/control/transfer");
    if (mode === "ripeness") await page.getByRole("button", { name: "딸기 익음 · 3단계 분류", exact: true }).click();
    for (const name of mode === "leaf" ? ["건강한 잎", "병해 잎"] : ["덜 익음", "반쯤 익음", "다 익음"]) {
      const load = page.getByRole("button", { name: name + " 견본 불러오기", exact: true });
      await expect(load).toBeEnabled({ timeout: 120_000 }); await load.click();
      await expect(load).toHaveAccessibleDescription(/^견본 불러오기 완료/, { timeout: 180_000 }); // 익음은 「…미리 뽑아 둔 것을 썼어요」가 붙는다
    }
    const next = page.getByRole("button", { name: "다음" });
    await next.click(); await passWebcamStep(page); await next.click(); await next.click();
    await page.locator("#transfer-config-cell").fill("const config = { epochs: 15, learningRate: 0.001 };");
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.getByRole("button", { name: "다시 실행", exact: true })).toBeVisible({ timeout: 120_000 });
    await next.click(); await page.getByRole("button", { name: "홀드아웃 테스트 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({ timeout: 60_000 });
    const metaBefore = await page.evaluate(mode => JSON.parse(localStorage.getItem(`dg_model_meta_${mode}:1`)! ), mode);
    expect(metaBefore.samples).toBe(mode === "leaf" ? 176 : 750); // 견본 − 검증 12장씩
    expect(metaBefore.trainingFingerprints).toHaveLength(mode === "leaf" ? 200 : 786);
    expect(metaBefore.finalExam).toBeUndefined();
    expect(finalRequests).toHaveLength(0); // Final corpus must never enter training or validation.
    await page.getByRole("button", { name: mode === "leaf" ? "잎 모델로 카메라 판정하기" : "딸기 모델로 카메라 판정하기", exact: true }).click();
    const exam = page.getByRole("region", { name: "별도 최종 시험" });
    await exam.getByRole("button", { name: "최종 시험 시작", exact: true }).click();
    await expect(exam.getByRole("button", { name: "같은 최종 시험 다시 보기", exact: true })).toBeVisible({ timeout: 240_000 });
    const metaAfter = await page.evaluate(mode => JSON.parse(localStorage.getItem(`dg_model_meta_${mode}:1`)! ), mode);
    const result = metaAfter.finalExam;
    expect(result.total).toBe(FINAL_EXAM_COUNTS[mode]);
    expect(new Set(finalRequests).size).toBe(result.total);
    expect(result.correct).toBeGreaterThanOrEqual(result.automaticCorrect);
    expect(result.automaticCorrect).toBeLessThanOrEqual(result.total - result.held);
    expect(result.accuracy).toBe(Math.round(result.correct / result.total * 1000) / 10);
    expect(metaAfter.accuracy).toBe(metaBefore.accuracy); // Validation and final are separate.
    expect(metaAfter.savedAt).toBe(metaBefore.savedAt);
    await expect(exam).toContainText(`정답 ${result.correct}/${result.total}장`);
    await expect(exam).toContainText(`판단보류 ${result.held}장`);
    console.log("FINAL_EXAM_RESULT", mode, JSON.stringify(result));
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`${mode}-final-mobile.png`), fullPage: true });
    await page.reload();
    await expect(page.locator(`#model-status-${mode}`)).toHaveText(`최종 ${result.correct}/${result.total}장 · 보류 ${result.held}장`);
    await expect(exam).toContainText(`정답 ${result.correct}/${result.total}장`);
    if (mode === "leaf") {
      // A training photo smuggled into the final corpus must abort, preserving the last full result.
      await page.route("**/final-exam/leaf_001.jpg", r => r.fulfill({ path: join(process.cwd(), "public/train-samples/healthy/healthy_01.jpg"), contentType: "image/jpeg" }));
      await exam.getByRole("button", { name: "같은 최종 시험 다시 보기", exact: true }).click();
      await expect(exam.getByRole("alert")).toContainText("같은 사진이 있어 점수를 저장하지 않았어요", { timeout: 90_000 });
      const after = await page.evaluate(() => JSON.parse(localStorage.getItem("dg_model_meta_leaf:1")!).finalExam);
      expect(after).toEqual(result);
    }
    await page.getByRole("button", { name: "Switch to English" }).click();
    await expect(page.getByRole("region", { name: "Separate final exam" })).toContainText(`On hold ${result.held}`);
  });
}


test("모델 판정 기준을 바꾸면 이전 최종 점수는 지우고 학습 사진 기록은 보존한다", async ({ page }) => {
  await blockWrites(page); await lockRoom(page);
  await page.addInitScript(([key, state]) => localStorage.setItem(key, JSON.stringify(state)), [STATE_KEY, seededState()] as const);
  await seedModels(page, { leaf: [2, 0] });
  await page.evaluate(version => {
    const key = "dg_model_meta_leaf:1"; const meta = JSON.parse(localStorage.getItem(key)!);
    meta.trainingFingerprints = ["original-training-fingerprint"];
    meta.finalExam = { version, total: 100, correct: 50, held: 0, automaticCorrect: 50, accuracy: 50, attempts: 1, at: new Date().toISOString() };
    localStorage.setItem(key, JSON.stringify(meta));
  }, FINAL_EXAM_VERSION);
  await page.goto("/control/battle/tune");
  await expect(page.getByText("50.00점 / 100점").first()).toBeVisible({ timeout: 90_000 });
  await page.getByLabel("판단보류 기준 신뢰도 (50~95%)").first().fill("90");
  await page.getByRole("button", { name: "기준만 바꿔 다시 평가하기" }).first().click();
  await expect(page.getByText("최고 점수를 넘어 대결에 쓰는 모델로 저장했어요.").first()).toBeVisible({ timeout: 30_000 });
  const meta = await page.evaluate(() => JSON.parse(localStorage.getItem("dg_model_meta_leaf:1")!));
  expect(meta.holdThreshold).toBe(90);
  expect(meta.trainingFingerprints).toEqual(["original-training-fingerprint"]);
  expect(meta.finalExam).toBeUndefined();
});
