import { test, expect, type Page } from "@playwright/test";
import { enterPersonal } from "./helpers";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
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

const photoLabels = ["학습 건강 사진", "학습 병해 사진", "검증 건강 사진", "검증 병해 사진", "시험 건강 사진", "시험 병해 사진"];

async function uploadDataset(page: Page) {
  for (const [group, label] of photoLabels.entries()) {
    await page.getByLabel(label, { exact: true }).setInputFiles(Array.from({ length: 50 }, (_, i) => fixturePNG(group * 50 + i)));
    await expect(page.getByRole("region", { name: "직접 찍은 잎 사진 준비" })).toHaveAttribute("aria-busy", "false");
  }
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

test("직접 올린 사진은 부족한 수·중복·손상 파일을 학습 준비로 인정하지 않는다", async ({ page }) => {
  await page.goto("/learn/python-ai");
  const dataset = page.getByRole("region", { name: "직접 찍은 잎 사진 준비" });
  const healthy = page.getByLabel("학습 건강 사진", { exact: true });
  const validation = page.getByLabel("검증 건강 사진", { exact: true });
  const run = page.getByRole("button", { name: "파이썬 학습 실행", exact: true });
  await expect(run).toBeDisabled();
  await healthy.setInputFiles(Array.from({ length: 49 }, (_, id) => fixturePNG(id)));
  await expect(dataset).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("group", { name: /^학습 사진/ })).toContainText("건강 49 / 50장");
  await expect(run).toBeDisabled();

  // Identical pixels renamed across dataset groups must still be rejected.
  await validation.setInputFiles({ ...fixturePNG(0), name: "renamed-validation.png" });
  await expect(dataset.getByRole("alert")).toContainText("같은 사진");
  await expect(page.getByRole("group", { name: /^검증 사진/ })).toContainText("건강 0 / 50장");
  await validation.setInputFiles({ name: "corrupt.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await expect(dataset.getByRole("alert")).toContainText("파일 내용과 형식");
  await expect(page.getByRole("group", { name: /^검증 사진/ })).toContainText("건강 0 / 50장");
  await healthy.setInputFiles([fixturePNG(49), fixturePNG(50)]);
  await expect(dataset.getByRole("alert")).toContainText("50장까지");
  await expect(page.getByRole("group", { name: /^학습 사진/ })).toContainText("건강 49 / 50장");
  await expect(run).toBeDisabled();
});

test("실제 Python 실행은 오류·중지에서 복구하고 수정한 학습·노트북·완료 기록을 남긴다", async ({ page }) => {
  test.setTimeout(540_000);
  await page.goto("/learn/python-ai");
  await expect(page.getByRole("heading", { name: "파이썬으로 잎 분류기 학습하기" })).toBeVisible();
  const editor = page.getByRole("textbox", { name: "나의 Python 코드" });
  const run = page.getByRole("button", { name: "파이썬 학습 실행", exact: true });
  const complete = page.getByRole("button", { name: "미션 완료하기", exact: true });
  const output = page.getByLabel("Python 실행 기록", { exact: true });
  const results = page.getByRole("region", { name: "Python 학습 결과" });
  const downloadButton = page.getByRole("button", { name: "Jupyter 노트북 다운로드" });
  const starter = (await editor.inputValue()).replace("def train(X_train, y_train):", 'def train(X_train, y_train):\n    print("TRAIN_CALLED_ONCE")');
  await uploadDataset(page);
  await expect(complete).toBeDisabled();
  await page.getByRole("radio", { name: "학습 데이터", exact: true }).check();
  await page.getByRole("button", { name: "답 확인하기" }).click();
  await expect(complete).toBeDisabled();

  // No worker/runtime mocks: syntax errors must come from the real Python interpreter.
  await editor.fill("def broken(:\n    pass");
  await run.click();
  await expect(page.locator("main").getByRole("alert")).toContainText("SyntaxError", { timeout: 180_000 });
  await expect(editor).toBeEnabled();
  await expect(complete).toBeDisabled();

  await editor.fill('print("PYTHON_LOOP_STARTED", flush=True)\nwhile True:\n    pass');
  await run.click();
  await expect(output).toContainText("PYTHON_LOOP_STARTED", { timeout: 120_000 });
  await page.getByRole("button", { name: "실행 중지", exact: true }).click();
  await expect(editor).toBeEnabled();
  await expect(run).toBeEnabled();
  await expect(results).toHaveCount(0);
  await expect(complete).toBeDisabled();

  const firstCode = `print("PYTHON_SENTINEL", sum(i * i for i in range(7)))\n${starter.replace("epochs = 60", "epochs = 20")}`;
  await editor.fill(firstCode);
  await run.click();
  await expect(results).toBeVisible({ timeout: 120_000 });
  await expect(output).toContainText("PYTHON_SENTINEL 91");
  expect((await output.innerText()).match(/TRAIN_CALLED_ONCE/g)).toHaveLength(1);
  await expect(output).toContainText("epoch  20");
  await expect(results.getByRole("img")).toHaveAttribute("aria-label", /20회 학습/);
  const cells = results.getByRole("cell");
  const matrix = await cells.allTextContents();
  expect(matrix).toHaveLength(4);
  expect(matrix.map(Number).reduce((sum, count) => sum + count, 0)).toBe(100);
  await expect(results).toContainText(/정답 \d+ \/ 100장/);
  await expect(complete).toBeDisabled();

  // Editing invalidates the previous successful experiment until Python runs again.
  // Keep genuine gradient updates, then deliberately return an always-healthy predictor.
  // Balanced user labels make all three accuracies exactly 50%, independently of pixels.
  const finalCode = firstCode.replace("epochs = 20", "epochs = 10")
    .replace("return predict, history", "return lambda X_new: np.tile([1.0, 0.0], (len(X_new), 1)), history");
  await editor.fill(finalCode);
  await expect(complete).toBeDisabled();
  await expect(downloadButton).toHaveCount(0);
  await expect(page.getByRole("button", { name: "새 사진 100장 시험", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "새 사진 1장 예측", exact: true })).toBeDisabled();
  await run.click();
  await expect(results).toBeVisible({ timeout: 120_000 });
  await expect(results.getByRole("img")).toHaveAttribute("aria-label", /10회 학습/);
  await expect(output).toContainText("PYTHON_SENTINEL 91");
  await expect(results.getByText("50.0%", { exact: true })).toHaveCount(2);
  await expect(results.getByText("정답 50 / 100장", { exact: true })).toHaveCount(2);
  expect(await results.getByRole("cell").allTextContents()).toEqual(["50", "0", "50", "0"]);

  await expect(complete).toBeDisabled();
  const testButton = page.getByRole("button", { name: "새 사진 100장 시험", exact: true });
  await testButton.click();
  const testResults = page.getByRole("region", { name: "100장 시험 결과", exact: true });
  await expect(testResults).toBeVisible({ timeout: 120_000 });
  await expect(testResults).toContainText(/정답 \d+ \/ 100장/);
  const testMatrix = await testResults.getByRole("table", { name: /시험 혼동 행렬/ }).getByRole("cell").allTextContents();
  expect(testMatrix.map(Number).reduce((sum, count) => sum + count, 0)).toBe(100);
  expect(testMatrix).toEqual(["50", "0", "50", "0"]);
  await expect(testResults.getByText("50.0%", { exact: true })).toBeVisible();
  await expect(testResults.getByText("정답 50 / 100장", { exact: true })).toBeVisible();
  await testResults.screenshot({ path: test.info().outputPath("synthetic-fixture-only-test100.png") });
  await expect(output).toContainText(/새 사진 시험 \d+\/100/);
  await expect(output).not.toContainText("TRAIN_CALLED_ONCE");
  await expect(results.getByRole("img")).toHaveAttribute("aria-label", /10회 학습/);
  await expect(complete).toBeEnabled();

  await page.getByLabel("새 사진 한 장", { exact: true }).setInputFiles(fixturePNG(300));
  const predictButton = page.getByRole("button", { name: "새 사진 1장 예측", exact: true });
  await expect(predictButton).toBeEnabled();
  await predictButton.click();
  const prediction = page.getByRole("region", { name: "한 장 예측 결과", exact: true });
  await expect(prediction).toBeVisible({ timeout: 120_000 });
  await expect(prediction).toContainText("건강 점수");
  await expect(prediction).not.toContainText("정확도");
  await expect(output).not.toContainText("TRAIN_CALLED_ONCE");

  await testButton.click();
  await expect(testResults).toContainText("이미 시험한 사진을 다시 사용했어요", { timeout: 120_000 });
  await expect(output).not.toContainText("TRAIN_CALLED_ONCE");

  const pendingDownload = page.waitForEvent("download");
  await downloadButton.click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe("smartfarm-python-ai.ipynb");
  await download.saveAs(test.info().outputPath("smartfarm-python-ai.ipynb"));
  if (process.env.PYTHON_NOTEBOOK_EXPORT) await download.saveAs(process.env.PYTHON_NOTEBOOK_EXPORT);
  const path = await download.path();
  expect(path).toBeTruthy();
  const notebook = JSON.parse(await readFile(path!, "utf8"));
  expect(notebook.nbformat).toBe(4);
  expect(notebook.metadata.kernelspec.language).toBe("python");
  const codeCells = notebook.cells.filter((cell: { cell_type: string }) => cell.cell_type === "code");
  expect(codeCells.some((cell: { source: string }) => cell.source.includes(finalCode))).toBe(true);
  const datasetCell = codeCells.find((cell: { source: string }) => cell.source.startsWith("dataset_json = "));
  expect(datasetCell).toBeTruthy();
  const dataset = JSON.parse(JSON.parse(datasetCell.source.split("\n")[0].slice("dataset_json = ".length)));
  expect(dataset.trainX).toHaveLength(100);
  expect(dataset.trainY.filter((label: number) => label === 0)).toHaveLength(50);
  expect(dataset).not.toHaveProperty("valX");
  const parseCell = (prefix: string) => {
    const cell = codeCells.find((entry: { source: string }) => entry.source.startsWith(`${prefix} = `));
    expect(cell).toBeTruthy();
    return JSON.parse(JSON.parse(cell.source.split("\n")[0].slice(`${prefix} = `.length)));
  };
  const validation = parseCell("validation_json");
  const testData = parseCell("batch_json");
  expect(validation.valX).toHaveLength(100);
  expect(validation.valY.filter((label: number) => label === 0)).toHaveLength(50);
  expect(testData.X).toHaveLength(100);
  expect(testData.y.filter((label: number) => label === 0)).toHaveLength(50);
  for (const sources of [dataset.trainSources, validation.valSources, testData.sources]) {
    expect(sources).toHaveLength(100);
    expect(sources.every((source: { kind: string }) => source.kind === "upload")).toBe(true);
  }
  expect(dataset.trainX[0]).toHaveLength(1280);
  expect(dataset.trainFiles.filter((name: string) => validation.valFiles.includes(name) || testData.files.includes(name))).toEqual([]);
  expect(validation.valFiles.filter((name: string) => testData.files.includes(name))).toEqual([]);

  await complete.click();
  await expect(page.getByRole("heading", { name: "미션을 완료했어요!" })).toBeVisible();
  await page.getByRole("link", { name: "내 기록 확인하기" }).click();
  await expect(page.locator(".record-result")).toContainText("Python · 사진 학습");
  await expect(page.locator(".record-result")).toContainText("10회 가중치 갱신");
  await page.reload();
  await expect(page.locator(".record-result")).toContainText("10회 가중치 갱신");
});

test("예제 불러오기 실패·중지는 기존 사진을 유지하고 비우기는 확인 뒤 적용한다", async ({ page }) => {
  await page.goto("/learn/python-ai");
  await page.getByLabel("학습 건강 사진", { exact: true }).setInputFiles(fixturePNG(999));
  await expect(page.getByRole("region", { name: "직접 찍은 잎 사진 준비" })).toHaveAttribute("aria-busy", "false");
  const current = page.getByRole("group", { name: /^학습 사진/ });
  const load = page.getByRole("button", { name: "기본 예제 300장 불러오기", exact: true });
  await load.click();
  await page.getByRole("button", { name: "계속 내 사진 사용", exact: true }).click();
  await expect(current).toContainText("건강 1 / 50장");

  const pictures = /\/personal-python-examples\/(?:train|validation|test)\/.*\.jpg$/;
  let failed = false;
  await page.route(pictures, async route => {
    if (!failed) { failed = true; await route.fulfill({ status: 503, body: "test image unavailable" }); }
    else await route.continue();
  });
  await load.click();
  await page.getByRole("button", { name: "현재 사진을 예제로 바꾸기", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("예제 사진을 불러오지 못했어요");
  await expect(load).toBeEnabled();
  await expect(current).toContainText("건강 1 / 50장");
  await page.unroute(pictures);

  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(pictures, async route => { await held; await route.abort().catch(() => {}); });
  await load.click();
  await page.getByRole("button", { name: "현재 사진을 예제로 바꾸기", exact: true }).click();
  await page.getByRole("button", { name: "예제 불러오기 중지", exact: true }).click();
  release();
  await expect(load).toBeEnabled();
  await expect(current).toContainText("건강 1 / 50장");
  await expect(page.getByRole("status").filter({ hasText: "기존 사진과 학습 결과는 그대로 유지" })).toBeVisible();
  await page.unroute(pictures);

  await page.getByRole("button", { name: "모든 사진 비우기", exact: true }).click();
  await expect(current).toContainText("건강 1 / 50장");
  await page.getByRole("button", { name: "사진을 비우고 직접 올리기", exact: true }).click();
  await expect(current).toContainText("건강 0 / 50장");
  await expect(page.getByLabel("학습 건강 사진", { exact: true })).toBeEnabled();
});

test("기본 예제 300장은 실제 사진으로 100장씩 준비하고 Python 학습·별도 시험을 실행한다", async ({ page }) => {
  test.setTimeout(360_000);
  await page.goto("/learn/python-ai");
  const run = page.getByRole("button", { name: "파이썬 학습 실행", exact: true });
  await expect(run).toBeDisabled();
  await page.getByRole("button", { name: "기본 예제 300장 불러오기", exact: true }).click();
  await expect(run).toBeEnabled({ timeout: 120_000 });
  for (const group of ["학습", "검증", "시험"]) {
    const fieldset = page.getByRole("group", { name: new RegExp(`^${group} 사진`) });
    await expect(fieldset).toContainText("100 / 100장");
    await expect(fieldset).toContainText("건강 50 / 50장");
    await expect(fieldset).toContainText("병해 50 / 50장");
  }
  const editor = page.getByRole("textbox", { name: "나의 Python 코드" });
  const code = (await editor.inputValue()).replace("def train(X_train, y_train):", 'def train(X_train, y_train):\n    print("EXAMPLE_TRAIN_ONLY_ONCE")');
  await editor.fill(code);
  await run.click();
  const trained = page.getByRole("region", { name: "Python 학습 결과", exact: true });
  await expect(trained).toBeVisible({ timeout: 180_000 });
  const output = page.getByLabel("Python 실행 기록", { exact: true });
  expect((await output.innerText()).match(/EXAMPLE_TRAIN_ONLY_ONCE/g)).toHaveLength(1);
  expect((await trained.getByRole("cell").allTextContents()).map(Number).reduce((sum, n) => sum + n, 0)).toBe(100);
  await expect(trained.getByText(/정답 \d+ \/ 100장/)).toHaveCount(2);
  const testButton = page.getByRole("button", { name: "새 사진 100장 시험", exact: true });
  await testButton.click();
  const tested = page.getByRole("region", { name: "100장 시험 결과", exact: true });
  await expect(tested).toBeVisible({ timeout: 120_000 });
  expect((await tested.getByRole("table", { name: /시험 혼동 행렬/ }).getByRole("cell").allTextContents()).map(Number).reduce((sum, n) => sum + n, 0)).toBe(100);
  await expect(output).not.toContainText("EXAMPLE_TRAIN_ONLY_ONCE");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Jupyter 노트북 다운로드", exact: true }).click();
  const download = await downloading;
  await download.saveAs(test.info().outputPath("smartfarm-python-examples.ipynb"));
  if (process.env.PYTHON_EXAMPLE_NOTEBOOK_EXPORT) await download.saveAs(process.env.PYTHON_EXAMPLE_NOTEBOOK_EXPORT);
  const notebook = JSON.parse(await readFile((await download.path())!, "utf8"));
  const parse = (variable: string) => {
    const cell = notebook.cells.find((entry: { cell_type: string; source: string }) => entry.cell_type === "code" && entry.source.startsWith(`${variable} = `));
    expect(cell).toBeTruthy();
    return JSON.parse(JSON.parse(cell.source.split("\n")[0].slice(`${variable} = `.length)));
  };
  const train = parse("dataset_json"), validation = parse("validation_json"), batch = parse("batch_json");
  const partitions = [train.trainSources, validation.valSources, batch.sources];
  for (const sources of partitions) {
    expect(sources).toHaveLength(100);
    expect(sources.every((source: { kind: string; sourceId: string; url: string }) => source.kind === "example" && source.sourceId && source.url.startsWith("/personal-python-examples/"))).toBe(true);
  }
  const ids = partitions.map(sources => new Set(sources.map((source: { sourceId: string }) => source.sourceId)));
  expect([...ids[0]].filter(id => ids[1].has(id) || ids[2].has(id))).toEqual([]);
  expect([...ids[1]].filter(id => ids[2].has(id))).toEqual([]);
  await testButton.click();
  await expect(tested).toContainText("이미 시험한 사진을 다시 사용했어요", { timeout: 120_000 });
  await expect(output).not.toContainText("EXAMPLE_TRAIN_ONLY_ONCE");
  await page.getByRole("button", { name: "기본 예제 300장 불러오기", exact: true }).click();
  await page.getByRole("button", { name: "계속 내 사진 사용", exact: true }).click();
  await expect(trained).toBeVisible();
  await expect(tested).toBeVisible();
  await page.getByRole("button", { name: "기본 예제 300장 불러오기", exact: true }).click();
  await page.getByRole("button", { name: "현재 사진을 예제로 바꾸기", exact: true }).click();
  await expect(run).toBeEnabled({ timeout: 120_000 });
  await expect(trained).toHaveCount(0);
  await expect(tested).toHaveCount(0);
  await expect(testButton).toBeDisabled();
  await expect(editor).toHaveValue(code);
});

for (const width of [375, 768, 1440]) {
  test(`파이썬 실습 ${width}px에서 코드 편집과 접근성이 유지된다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/learn/python-ai");
    await expect(page.getByRole("textbox", { name: "나의 Python 코드" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter(v => v.impact === "critical" || v.impact === "serious")).toEqual([]);
  });
}
