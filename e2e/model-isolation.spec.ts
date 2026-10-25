import { test, expect } from "@playwright/test";
import { blockWrites, lockRoom, seedModels, STATE_KEY } from "./helpers";

for (const task of ["leaf", "ripeness"] as const) {
  test(`${task}: 다른 모델 파일이 없어도 새로고침 후 현재 모델의 견본만 판정`, async ({ page }) => {
    await blockWrites(page);
    await lockRoom(page);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("No camera", "NotFoundError"); };
    });
    await seedModels(page, task === "leaf" ? { leaf: [10, 0] } : { ripeness: [0, 0, 10] });
    await page.evaluate((mode) => {
      localStorage.setItem("dg_transfer_task:1", mode);
      // A broken OTHER model must not block the selected model.
      const other = mode === "leaf" ? "ripeness" : "leaf";
      localStorage.setItem(`dg_model_meta_${other}:1`, JSON.stringify({
        task: other, accuracy: 80, scope: { centroids: [], threshold: -1 },
      }));
    }, task);
    await page.goto("/control/transfer");
    const cameraLink = page.getByRole("button", { name: task === "leaf" ? "잎 모델로 카메라 판정하기" : "딸기 모델로 카메라 판정하기", exact: true });
    await expect(cameraLink).toBeEnabled({ timeout: 90_000 });
    await cameraLink.click();
    await page.reload();
    await expect(page.getByRole("heading", { name: "카메라로 판정하기" })).toBeVisible();
    const webcam = page.getByRole("button", { name: "웹캠 켜기" });
    await expect(webcam).toBeEnabled({ timeout: 90_000 });
    await webcam.click();
    const photos: string[] = [];
    page.on("request", (request) => {
      if (/\/train-samples\/[^/]+\/[^/]+\.jpg/.test(request.url())) photos.push(request.url());
    });
    await page.getByRole("button", { name: "견본 사진으로 판정", exact: true }).click();
    await expect(page.getByText("STEP 2를 마쳤어요.", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("견본 사진으로 동작을 확인했어요.", { exact: false })).toBeVisible();
    const state = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STATE_KEY);
    expect(state.camera_frames).toHaveLength(1);
    expect(state.stations.transfer.payload.cameraTasks).toEqual({ [task]: true });
    expect(state.camera_frames[0].note).toMatch(task === "leaf" ? /^건강한 잎 / : /^다 익음 /);
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatch(task === "leaf" ? /\/(healthy|diseased)\// : /\/(unripe|half|ripe)\//);
    await expect(page.locator("dl dt")).toHaveText([task === "leaf" ? "잎 질병 모델" : "딸기 익음 모델"]);
    if (task === "leaf") await expect(page.getByText("실제 숙도나 당도를 측정한 값이 아니에요.", { exact: false })).toHaveCount(0);
    await page.getByRole("button", { name: "Switch to English" }).click();
    await expect(page.locator("dl dt")).toHaveText([task === "leaf" ? "Leaf disease model" : "Strawberry ripeness model"]);
    await expect(page.getByText("This checks operation with a sample photo.", { exact: false })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
