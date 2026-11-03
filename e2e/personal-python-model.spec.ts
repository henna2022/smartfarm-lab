import { test, expect, type Page } from "@playwright/test";
import { enterPersonal } from "./helpers";
import { deflateSync } from "node:zlib";

// Synthetic test pixels only: these fixtures do not represent independent leaf photos.
function fixturePNG(id: number) {
  const chunk = (type: string, bytes: Buffer) => {
    const contents = Buffer.concat([Buffer.from(type), bytes]);
    let crc = 0xffffffff;
    for (const byte of contents) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const size = Buffer.alloc(4), checksum = Buffer.alloc(4);
    size.writeUInt32BE(bytes.length); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([size, contents, checksum]);
  };
  const width = 64, height = 64;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const pixels = Buffer.alloc(height * (1 + width * 3));
  let seed = id + 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width * 3; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels[y * (1 + width * 3) + 1 + x] = seed >>> 24;
    }
  }
  return { name: `synthetic-test-only-${id}.png`, mimeType: "image/png", buffer: Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0)),
  ]) };
}

const forbidden = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  await enterPersonal(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem("smartfarm_personal_v1")) {
      localStorage.setItem("smartfarm_personal_v1", JSON.stringify({ plant: { cropId: "strawberry", stageId: "unknown" } }));
    }
  });
  const requests: string[] = [];
  forbidden.set(page, requests);
  // Block reads as well as writes: this lesson has no reason to contact school devices or DBs.
  await page.route(/\/api\/(?:device|score|battle|reset|tune-limit|room-code|test-mode)(?:[/?]|$)|\/rest\/v1\//, async route => {
    requests.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    await route.abort();
  });
});

test.afterEach(async ({ page }) => {
  expect(forbidden.get(page), "파이썬 개인 학습은 학교 API·DB를 호출하면 안 된다").toEqual([]);
});

async function storedModel(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("smartfarm_personal_python_models", 1);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    return new Promise<import("../lib/personal/python-model").SavedPythonModel | undefined>((resolve, reject) => {
      const tx = db.transaction("models", "readonly"), request = tx.objectStore("models").get("current");
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      tx.oncomplete = () => db.close();
    });
  });
}

async function putModel(page: Page, model: import("../lib/personal/python-model").SavedPythonModel) {
  await page.evaluate(async model => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("smartfarm_personal_python_models", 1);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("models", "readwrite");
      tx.objectStore("models").put(model, "current");
      tx.oncomplete = () => { db.close(); resolve(); }; tx.onabort = () => { db.close(); reject(tx.error); };
    });
  }, model);
}

async function predictPhoto(page: Page) {
  await page.getByLabel("새 사진 한 장", { exact: true }).setInputFiles(fixturePNG(9123));
  const button = page.getByRole("button", { name: "새 사진 1장 예측", exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  const prediction = page.getByRole("region", { name: "한 장 예측 결과", exact: true });
  await expect(prediction).toBeVisible({ timeout: 120_000 });
  return prediction.innerText();
}

test("저장한 실제 Python 분류기는 재접속 후 재학습 없이 같은 예측을 복원하고 저장 실패·손상에서 보호된다", async ({ page }) => {
  test.setTimeout(540_000);
  await page.goto("/learn/python-ai");
  const panel = page.getByRole("region", { name: "내 모델 보관함", exact: true });
  const save = panel.getByRole("button", { name: "모델 저장", exact: true });
  const restore = panel.getByRole("button", { name: "저장한 모델 불러오기", exact: true });
  const editor = page.getByRole("textbox", { name: "나의 Python 코드" });
  const output = page.getByLabel("Python 실행 기록", { exact: true });
  const trained = page.getByRole("region", { name: "Python 학습 결과", exact: true });
  await expect(panel).toContainText("저장한 모델이 아직 없어요");
  await expect(save).toBeDisabled();
  await expect(restore).toBeDisabled();
  const firstTrainingPhoto = page.waitForResponse(response => /\/personal-python-examples\/train\/.*\.jpg$/.test(new URL(response.url()).pathname));
  await page.getByRole("button", { name: "기본 예제 300장 불러오기", exact: true }).click();
  const run = page.getByRole("button", { name: "파이썬 학습 실행", exact: true });
  await expect(run).toBeEnabled({ timeout: 120_000 });
  const trainingPhotoBytes = await (await firstTrainingPhoto).body();
  const code = (await editor.inputValue()).replace("epochs = 60", "epochs = 20")
    .replace("def train(X_train, y_train):", 'def train(X_train, y_train):\n    print("MODEL_TRAIN_SENTINEL")');
  await editor.fill(code);
  await run.click();
  await expect(trained).toBeVisible({ timeout: 180_000 });
  await expect(output).toContainText("MODEL_TRAIN_SENTINEL");
  const originalPrediction = await predictPhoto(page);
  await panel.getByRole("textbox", { name: "모델 이름", exact: true }).fill("창가의 저장 분류기");
  await save.click();
  await expect(panel.getByRole("status")).toContainText("모델 저장 완료", { timeout: 120_000 });
  const snapshot = await storedModel(page);
  expect(snapshot).toBeTruthy();
  expect(snapshot!.name).toBe("창가의 저장 분류기");
  expect(snapshot!.predictor.pickle.length).toBeGreaterThan(100);
  expect(snapshot!.predictor.probe.X).toHaveLength(3);
  expect(snapshot!.trainIds).toHaveLength(100);
  expect(snapshot!.valIds).toHaveLength(100);

  // Simulate a genuine IndexedDB write failure, while leaving reads and the existing record intact.
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    Object.assign(window, { __restoreModelPut: () => { IDBObjectStore.prototype.put = original; } });
    IDBObjectStore.prototype.put = function(value: unknown, key?: IDBValidKey) {
      if (this.name === "models") throw new DOMException("test quota exhausted", "QuotaExceededError");
      return original.call(this, value, key!);
    };
  });
  await panel.getByRole("textbox", { name: "모델 이름", exact: true }).fill("실패한 덮어쓰기");
  await save.click();
  await panel.getByRole("button", { name: "현재 모델로 덮어쓰기", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("브라우저 저장소를 사용할 수 없어요", { timeout: 120_000 });
  await page.evaluate(() => (window as unknown as { __restoreModelPut: () => void }).__restoreModelPut());
  expect(await storedModel(page)).toEqual(snapshot);

  const photoRequests: string[] = [];
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/personal-python-examples/")) photoRequests.push(request.url()); });
  await page.reload();
  await expect(restore).toBeEnabled();
  await expect(trained).toHaveCount(0);
  await expect(run).toBeDisabled();
  await restore.click();
  await expect(panel.getByRole("status")).toContainText("모델 불러오기 완료", { timeout: 120_000 });
  for (const group of ["학습", "검증", "시험"]) {
    await expect(page.getByRole("group", { name: new RegExp(`^${group} 사진`) })).toContainText("0 / 100장");
  }
  await expect(output).not.toContainText("MODEL_TRAIN_SENTINEL");
  await expect(output).toContainText("train은 실행하지 않았어요");
  await expect(editor).toHaveValue(code);
  await expect(page.getByRole("button", { name: "Jupyter 노트북 다운로드", exact: true })).toBeDisabled();
  await page.getByLabel("새 사진 한 장", { exact: true }).setInputFiles({ name: "renamed-used-training.jpg", mimeType: "image/jpeg", buffer: trainingPhotoBytes });
  await expect(page.locator("main").getByRole("alert")).toContainText("같은 사진");
  expect(await predictPhoto(page)).toBe(originalPrediction);
  expect(photoRequests).toEqual([]);

  // Editing the active code cannot overwrite the stored model or silently keep it active.
  await editor.fill(`${code}\n# changed after restoring`);
  await expect(trained).toHaveCount(0);
  await expect(page.getByRole("button", { name: "새 사진 1장 예측", exact: true })).toBeDisabled();
  expect(await storedModel(page)).toEqual(snapshot);
  await restore.click();
  await expect(panel.getByRole("status")).toContainText("모델 불러오기 완료", { timeout: 120_000 });
  await expect(editor).toHaveValue(code);
  const preservedPredictionButton = page.getByRole("button", { name: "새 사진 1장 예측", exact: true });
  await expect(preservedPredictionButton).toBeEnabled();
  await preservedPredictionButton.click();
  const preservedPrediction = page.getByRole("region", { name: "한 장 예측 결과", exact: true });
  await expect(preservedPrediction).toBeVisible({ timeout: 120_000 });
  expect(await preservedPrediction.innerText()).toBe(originalPrediction);

  // A bad digest is rejected before unpickling and leaves the running model usable.
  await putModel(page, { ...snapshot!, digest: "0".repeat(64) });
  await restore.click();
  await expect(panel.getByRole("alert")).toContainText("무결성 검사");
  await expect(trained).toBeVisible();
  expect(await predictPhoto(page)).toBe(originalPrediction);
  expect((await storedModel(page))!.digest).toBe("0".repeat(64));
  await page.reload();
  await expect(panel.getByRole("alert")).toContainText("무결성 검사");
  await expect(restore).toBeDisabled();
  await panel.getByRole("button", { name: "저장본 삭제", exact: true }).click();
  await panel.getByRole("button", { name: "저장본 삭제 확인", exact: true }).click();
  await expect(panel).toContainText("저장한 모델이 아직 없어요");
  expect(await storedModel(page)).toBeUndefined();
  await page.reload();
  await expect(panel).toContainText("저장한 모델이 아직 없어요");
  await expect(restore).toBeDisabled();
  expect(photoRequests).toEqual([]);
});
