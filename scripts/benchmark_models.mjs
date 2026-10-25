// scripts/benchmark_models.mjs
//
// 스마트팜 실습의 MobileNet 특징 추출 + 작은 분류층 성능을 반복 측정한다.
// 실행법 (저장소 루트에서):
//   node scripts/benchmark_models.mjs --runs 30 [--modes leaf,ripeness] [--out result.json]
//   여러 번 잰 결과를 합쳐 평균·범위를 내기(브라우저 없이): node scripts/benchmark_models.mjs --merge a.json,b.json,c.json [--out merged.json]
//
// 브라우저 하네스는 이 파일 안에만 두고, 모델과 견본은 임시 로컬 서버로 제공한다.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const scriptDir = path.dirname(decodeURIComponent(new URL(import.meta.url).pathname));
const repoRoot = path.resolve(scriptDir, "..");
const tfPath = path.join(repoRoot, "node_modules", "@tensorflow", "tfjs", "dist", "tf.min.js");
const publicRoot = path.join(repoRoot, "public");

function usage(message) {
  if (message) console.error(`오류: ${message}\n`);
  console.error("사용법: node scripts/benchmark_models.mjs --runs 30 [--out result.json] [--modes leaf,ripeness] | --merge a.json,b.json [--out merged.json]");
  process.exit(message ? 1 : 0);
}

function parseArgs(argv) {
  const opts = { runs: 30, modes: ["leaf", "ripeness"], out: null, merge: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") usage();
    if (!["--runs", "--modes", "--out", "--merge"].includes(arg)) usage(`알 수 없는 옵션: ${arg}`);
    const value = argv[++i];
    if (!value || value.startsWith("--")) usage(`${arg} 값이 없습니다.`);
    if (arg === "--runs") opts.runs = Number(value);
    if (arg === "--out") opts.out = path.resolve(value);
    if (arg === "--merge") opts.merge = value.split(",").map((v) => path.resolve(v.trim())).filter(Boolean);
    if (arg === "--modes") opts.modes = [...new Set(value.split(",").map((v) => v.trim()).filter(Boolean))];
  }
  if (!Number.isInteger(opts.runs) || opts.runs < 1) usage("--runs는 1 이상의 정수여야 합니다.");
  if (!opts.modes.length || opts.modes.some((m) => !["leaf", "ripeness"].includes(m))) {
    usage("--modes에는 leaf와 ripeness만 쓸 수 있습니다.");
  }
  return opts;
}

const HARNESS_HTML = String.raw`<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>모델 성능 측정</title></head>
<body><pre id="status">준비 중</pre><script src="/tf.min.js"></script><script>
const MODES = {
  leaf: { keys: ["healthy", "diseased"], names: ["건강한 잎", "병해 잎"], noise: [5, 10], positive: 1 },
  ripeness: { keys: ["unripe", "half", "ripe"], names: ["덜 익음", "반쯤 익음", "다 익음"], noise: [2, 4], positive: 2 }
};
const EMBED_DIM = 1280;
const HOLD_THRESHOLD = 0.75;
const RANGE_MASS = 0.9; // 출처: lib/leafModelConstants.ts RANGE_MASS (익음 구간 판정)
// 출처: lib/leafModelConstants.ts TASK_DEFS[모드].reference.epochs — 학생 흐름의 기본 epoch.
// 비교 epoch 는 기본값 말고 학생 미션(5, 15, 30)의 나머지 둘.
const BASE_EPOCHS = { leaf: 15, ripeness: 15 };
const COMPARE_EPOCHS = { leaf: [5, 30], ripeness: [5, 30] };
const progress = (text) => { document.querySelector("#status").textContent = text; return window.reportProgress(text); };
const shuffle = (values) => {
  const a = values.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// 출처: app/control/transfer/parseCells.ts defaultHoldCount, MIN_PER_CLASS=4.
function defaultHoldCount(len) {
  if (len <= 0) return 0;
  const raw = Math.min(12, Math.max(2, Math.floor(len * 0.25)), len - 4 + 1);
  return Math.max(1, Math.min(raw, len));
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("이미지를 불러오지 못했습니다: " + url));
    img.src = url;
  });
}

// 출처: lib/trainer.ts embedImage. 견본은 app/control/transfer/page.tsx 929~930행처럼
// snapshotToCanvas를 거치지 않고 HTMLImageElement에서 바로 임베딩한다.
async function embedImage(extractor, url) {
  const img = await loadImage(url);
  const emb = tf.tidy(() => {
    const px = tf.browser.fromPixels(img).toFloat();
    const input = tf.image.resizeBilinear(px, [224, 224], true).div(255).expandDims(0);
    return extractor.predict(input).squeeze();
  });
  const data = new Float32Array(await emb.data());
  emb.dispose();
  return data;
}

// 출처: lib/trainer.ts createHead.
function createHead(numClasses) {
  const head = tf.sequential({ layers: [
    tf.layers.dense({ inputShape: [EMBED_DIM], units: 64, activation: "relu" }),
    tf.layers.dropout({ rate: 0.25 }),
    tf.layers.dense({ units: numClasses, activation: "softmax" })
  ] });
  head.compile({ optimizer: tf.train.adam(0.001), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
  return head;
}

function disposeHead(head) {
  try { head.optimizer && head.optimizer.dispose(); } catch (_) {}
  head.dispose();
}

async function trainAndPredict(train, test, numClasses, epochs) {
  const head = createHead(numClasses);
  const flat = new Float32Array(train.length * EMBED_DIM);
  train.forEach((s, i) => flat.set(s.emb, i * EMBED_DIM));
  const xs = tf.tensor2d(flat, [train.length, EMBED_DIM]);
  const labelTensor = tf.tensor1d(train.map((s) => s.label), "int32");
  const ys = tf.oneHot(labelTensor, numClasses);
  labelTensor.dispose();
  try {
    await head.fit(xs, ys, { epochs, batchSize: 16, shuffle: true });
    const testFlat = new Float32Array(test.length * EMBED_DIM);
    test.forEach((s, i) => testFlat.set(s.emb, i * EMBED_DIM));
    const testXs = tf.tensor2d(testFlat, [test.length, EMBED_DIM]);
    try {
      const output = head.predict(testXs);
      const rows = await output.array();
      output.dispose();
      return rows;
    } finally { testXs.dispose(); }
  } finally {
    xs.dispose(); ys.dispose(); disposeHead(head);
  }
}

function evaluate(test, probs, numClasses) {
  const matrix = Array.from({ length: numClasses }, () => Array(numClasses).fill(0));
  let correct = 0, held = 0, decidedCorrect = 0, ranged = 0, rangedCorrect = 0;
  const ripenessSums = Array(numClasses).fill(0), ripenessCounts = Array(numClasses).fill(0);
  probs.forEach((row, i) => {
    let predicted = 0;
    for (let j = 1; j < row.length; j++) if (row[j] > row[predicted]) predicted = j;
    const truth = test[i].label;
    matrix[truth][predicted]++;
    if (truth === predicted) correct++;
    const isHeld = row[predicted] < HOLD_THRESHOLD;
    if (isHeld) held++; else if (truth === predicted) decidedCorrect++;
    // 구간 판정(3단계): 확신도는 낮아도 이웃 두 단계에 확률이 몰렸으면 「A~B 사이」로 답한다(학습 범위 검사는 뺀 값)
    if (isHeld && numClasses === 3) {
      const lo = row[0] + row[1] >= RANGE_MASS ? 0 : row[1] + row[2] >= RANGE_MASS ? 1 : -1;
      if (lo >= 0) { ranged++; if (truth === lo || truth === lo + 1) rangedCorrect++; }
    }
    if (numClasses === 3) {
      // 출처: lib/leafModelConstants.ts ripenessPercent.
      ripenessSums[truth] += Math.round(row[1] * 50 + row[2] * 100);
      ripenessCounts[truth]++;
    }
  });
  const perClass = matrix.map((_, c) => {
    const tp = matrix[c][c];
    const fp = matrix.reduce((sum, row, r) => sum + (r === c ? 0 : row[c]), 0);
    const fn = matrix[c].reduce((sum, n, p) => sum + (p === c ? 0 : n), 0);
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    return { precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
  });
  return {
    accuracy: correct / test.length, matrix, perClass,
    macroF1: perClass.reduce((s, m) => s + m.f1, 0) / numClasses,
    holdRate: held / test.length,
    rangeRate: numClasses === 3 ? ranged / test.length : null,
    rangeCoverage: numClasses === 3 && ranged ? rangedCorrect / ranged : null,
    holdAfterRangeRate: numClasses === 3 ? (held - ranged) / test.length : null,
    decidedAccuracy: test.length === held ? null : decidedCorrect / (test.length - held),
    ripenessByActual: numClasses === 3 ? ripenessSums.map((s, i) => s / ripenessCounts[i]) : null
  };
}

function binaryFold(matrix, positive) {
  const tp = matrix[positive][positive];
  const fn = matrix[positive].reduce((s, n, i) => s + (i === positive ? 0 : n), 0);
  const fp = matrix.reduce((s, row, i) => s + (i === positive ? 0 : row[positive]), 0);
  const tn = matrix.reduce((sum, row, r) => sum + row.reduce((s, n, c) => s + (r !== positive && c !== positive ? n : 0), 0), 0);
  const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
  return { matrix: [[tn, fp], [fn, tp]], precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
}

async function runMode(mode, samples, runs) {
  const spec = MODES[mode], results = [];
  for (let run = 1; run <= runs; run++) {
    await progress(mode + " " + run + "/" + runs + "회 학습 중");
    const train = [], test = [];
    spec.keys.forEach((key, label) => {
      const mixed = shuffle(samples[key].map((emb) => ({ emb, label })));
      const held = defaultHoldCount(mixed.length);
      test.push(...mixed.slice(0, held)); train.push(...mixed.slice(held));
    });
    // 잎 편향 시험도 이 기본 모델의 같은 가중치로 판정한다.
    const biasTest = mode === "leaf" ? samples.bias_test.map((emb) => ({ emb, label: 0 })) : [];
    const baseEpochs = BASE_EPOCHS[mode];
    const baseProbs = await trainAndPredict(train, test.concat(biasTest), spec.keys.length, baseEpochs);
    const base = evaluate(test, baseProbs.slice(0, test.length), spec.keys.length);
    base.binary = binaryFold(base.matrix, spec.positive);
    const smallTrain = spec.keys.flatMap((_, label) => shuffle(train.filter((s) => s.label === label)).slice(0, 4));
    const small = evaluate(test, await trainAndPredict(smallTrain, test, spec.keys.length, baseEpochs), spec.keys.length).accuracy;
    const noise = {};
    for (const k of spec.noise) {
      const changed = new Set(shuffle(train).slice(0, k));
      const noisy = train.map((s) => changed.has(s) ? { emb: s.emb, label: (s.label + 1) % spec.keys.length } : s);
      noise[k] = evaluate(test, await trainAndPredict(noisy, test, spec.keys.length, baseEpochs), spec.keys.length).accuracy;
    }
    const epochs = {};
    for (const n of COMPARE_EPOCHS[mode]) epochs[n] = evaluate(test, await trainAndPredict(train, test, spec.keys.length, n), spec.keys.length).accuracy;
    let bias = null;
    if (mode === "leaf") {
      const before = evaluate(biasTest, baseProbs.slice(test.length), 2);
      const fixedTrain = train.concat(samples.bias_fix.map((emb) => ({ emb, label: 0 })));
      const fixedProbs = await trainAndPredict(fixedTrain, test.concat(biasTest), 2, baseEpochs);
      const fixedTest = evaluate(test, fixedProbs.slice(0, test.length), 2);
      const after = evaluate(biasTest, fixedProbs.slice(test.length), 2);
      bias = { beforeCorrect: Math.round(before.accuracy * biasTest.length), afterCorrect: Math.round(after.accuracy * biasTest.length), testAccuracyAfter: fixedTest.accuracy };
    }
    results.push({ testCount: test.length, base, smallAccuracy: small, noiseAccuracy: noise, epochAccuracy: epochs, bias });
  }
  return { classes: spec.names, baseEpochs: BASE_EPOCHS[mode], runs: results };
}

window.runBenchmark = async ({ runs, modes }) => {
  await tf.ready();
  const backend = tf.getBackend();
  const manifest = await (await fetch("/train-samples/manifest.json")).json();
  const extractor = await tf.loadGraphModel("/models/mobilenet_v2_050_224/model.json");
  tf.tidy(() => extractor.predict(tf.zeros([1, 224, 224, 3])));
  const needed = new Set(modes.flatMap((m) => MODES[m].keys));
  if (modes.includes("leaf")) { needed.add("bias_test"); needed.add("bias_fix"); }
  const samples = {};
  let done = 0, total = [...needed].reduce((s, key) => s + manifest[key].length, 0);
  for (const key of needed) {
    samples[key] = [];
    for (const file of manifest[key]) {
      samples[key].push(await embedImage(extractor, "/train-samples/" + key + "/" + file));
      done++;
      if (done % 5 === 0 || done === total) await progress("임베딩 " + done + "/" + total + "장");
    }
  }
  const result = { backend, modes: {} };
  for (const mode of modes) result.modes[mode] = await runMode(mode, samples, runs);
  extractor.dispose();
  return result;
};
</script></body></html>`;

function safeFile(root, relative) {
  const resolved = path.resolve(root, relative);
  return resolved === root || resolved.startsWith(root + path.sep) ? resolved : null;
}

function sendFile(res, file) {
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404); res.end("Not found"); return; }
    const ext = path.extname(file).toLowerCase();
    const types = { ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".bin": "application/octet-stream" };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream", "Content-Length": stat.size });
    fs.createReadStream(file).pipe(res);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (pathname === "/") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(HARNESS_HTML); return; }
    if (pathname === "/tf.min.js") { sendFile(res, tfPath); return; }
    for (const prefix of ["/models/", "/train-samples/"]) {
      if (pathname.startsWith(prefix)) {
        const file = safeFile(publicRoot, pathname.slice(1));
        if (file) sendFile(res, file); else { res.writeHead(403); res.end("Forbidden"); }
        return;
      }
    }
    res.writeHead(404); res.end("Not found");
  });
}

function stats(values) {
  const usable = values.filter((v) => Number.isFinite(v));
  if (!usable.length) return null;
  const mean = usable.reduce((s, v) => s + v, 0) / usable.length;
  const variance = usable.reduce((s, v) => s + (v - mean) ** 2, 0) / usable.length;
  return { mean, stddev: Math.sqrt(variance), min: Math.min(...usable), max: Math.max(...usable) };
}

function addMatrices(matrices) {
  return matrices.reduce((sum, matrix) => sum.map((row, r) => row.map((n, c) => n + matrix[r][c])), matrices[0].map((row) => row.map(() => 0)));
}

function summarize(raw, elapsedMs, runCount) {
  const summary = { generatedAt: new Date().toISOString(), runs: runCount, backend: raw.backend, elapsedMs, modes: {} };
  for (const [mode, data] of Object.entries(raw.modes)) {
    const runs = data.runs, matrix = addMatrices(runs.map((r) => r.base.matrix));
    const folded = binaryFromMatrix(matrix, mode === "leaf" ? 1 : 2);
    summary.modes[mode] = {
      classes: data.classes, baseEpochs: data.baseEpochs, testCountPerRun: runs[0].testCount,
      base: {
        accuracy: stats(runs.map((r) => r.base.accuracy)), macroF1: stats(runs.map((r) => r.base.macroF1)),
        holdRate: stats(runs.map((r) => r.base.holdRate)),
        rangeRate: mode === "ripeness" ? stats(runs.map((r) => r.base.rangeRate)) : null,
        rangeCoverage: mode === "ripeness" ? stats(runs.map((r) => r.base.rangeCoverage)) : null,
        holdAfterRangeRate: mode === "ripeness" ? stats(runs.map((r) => r.base.holdAfterRangeRate)) : null,
        decidedAccuracy: stats(runs.map((r) => r.base.decidedAccuracy)),
        confusionMatrixTotal: matrix,
        perClass: data.classes.map((name, i) => ({ name, precision: ratio(matrix[i][i], matrix.reduce((s, row) => s + row[i], 0)), recall: ratio(matrix[i][i], matrix[i].reduce((s, n) => s + n, 0)), f1: f1FromMatrix(matrix, i) })),
        positiveFold: folded,
        ripenessByActual: mode === "ripeness" ? data.classes.map((name, i) => ({ name, percent: stats(runs.map((r) => r.base.ripenessByActual[i])) })) : null
      },
      smallAccuracy: stats(runs.map((r) => r.smallAccuracy)),
      noiseAccuracy: Object.fromEntries(Object.keys(runs[0].noiseAccuracy).map((k) => [k, stats(runs.map((r) => r.noiseAccuracy[k]))])),
      epochAccuracy: Object.fromEntries(Object.keys(runs[0].epochAccuracy).map((n) => [n, stats(runs.map((r) => r.epochAccuracy[n]))])),
      bias: mode === "leaf" ? {
        beforeCorrect: stats(runs.map((r) => r.bias.beforeCorrect)), afterCorrect: stats(runs.map((r) => r.bias.afterCorrect)),
        testAccuracyAfter: stats(runs.map((r) => r.bias.testAccuracyAfter))
      } : null,
      rawRuns: runs
    };
  }
  return summary;
}

const ratio = (a, b) => b ? a / b : 0;
function f1FromMatrix(matrix, c) {
  const p = ratio(matrix[c][c], matrix.reduce((s, row) => s + row[c], 0));
  const r = ratio(matrix[c][c], matrix[c].reduce((s, n) => s + n, 0));
  return p + r ? 2 * p * r / (p + r) : 0;
}
function binaryFromMatrix(matrix, positive) {
  const tp = matrix[positive][positive];
  const fn = matrix[positive].reduce((s, n, i) => s + (i === positive ? 0 : n), 0);
  const fp = matrix.reduce((s, row, i) => s + (i === positive ? 0 : row[positive]), 0);
  const tn = matrix.reduce((sum, row, r) => sum + row.reduce((s, n, c) => s + (r !== positive && c !== positive ? n : 0), 0), 0);
  const precision = ratio(tp, tp + fp), recall = ratio(tp, tp + fn);
  return { confusionMatrixTotal: [[tn, fp], [fn, tp]], precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
}

const pct = (s) => s ? `${(s.mean * 100).toFixed(1)}% (표준편차 ${(s.stddev * 100).toFixed(1)}, 범위 ${(s.min * 100).toFixed(1)}~${(s.max * 100).toFixed(1)}%)` : "해당 없음";
const numberRange = (s) => `${s.mean.toFixed(1)} (표준편차 ${s.stddev.toFixed(1)}, 범위 ${s.min.toFixed(0)}~${s.max.toFixed(0)})`;
function markdown(summary) {
  const lines = ["# 스마트팜 실습실 모델 성능 측정", "", `- 회차: 모드별 ${summary.runs}회`, `- 백엔드: ${summary.backend}`, `- 걸린 시간: ${(summary.elapsedMs / 1000).toFixed(1)}초`, ""];
  for (const [mode, data] of Object.entries(summary.modes)) {
    const title = mode === "leaf" ? "잎 질병 모델" : "익음 정도 모델";
    lines.push(`## ${title}`, "", `시험 문제는 회차마다 ${data.testCountPerRun}장, 기본 epoch ${data.baseEpochs}입니다.`, "", "| 지표 | 결과 |", "|---|---:|",
      `| 기본 시험 정확도 | ${pct(data.base.accuracy)} |`, `| Macro F1 | ${pct(data.base.macroF1)} |`,
      `| 판단보류 비율(확신도 75% 미만, 학습 범위 검사는 뺀 값) | ${pct(data.base.holdRate)} |`,
      ...(data.base.rangeRate ? [`| 그중 구간 판정으로 답한 비율 | ${pct(data.base.rangeRate)} |`, `| 구간 판정의 정답 포함률 | ${pct(data.base.rangeCoverage)} |`, `| 구간 판정 뒤 남는 판단보류 비율 | ${pct(data.base.holdAfterRangeRate)} |`] : []),
      `| 판단한 것만의 정확도 | ${pct(data.base.decidedAccuracy)} |`,
      `| 클래스당 4장 학습 정확도 | ${pct(data.smallAccuracy)} |`);
    for (const [k, value] of Object.entries(data.noiseAccuracy)) lines.push(`| 라벨 ${k}장 오염 정확도 | ${pct(value)} |`);
    for (const [k, value] of Object.entries(data.epochAccuracy)) lines.push(`| epoch ${k} 정확도 | ${pct(value)} |`);
    if (data.bias) lines.push(`| 편향 보완 전 건강 판정 수, 10장 중 | ${numberRange(data.bias.beforeCorrect)} |`, `| 편향 보완 후 건강 판정 수, 10장 중 | ${numberRange(data.bias.afterCorrect)} |`, `| 편향 보완 후 시험 정확도 | ${pct(data.bias.testAccuracyAfter)} |`);
    lines.push("", "혼동행렬 합계, 행은 실제이고 열은 예측입니다.", "", `| 실제 \\ 예측 | ${data.classes.join(" | ")} |`, `|---|${data.classes.map(() => "---:").join("|")}|`);
    data.base.confusionMatrixTotal.forEach((row, i) => lines.push(`| ${data.classes[i]} | ${row.join(" | ")} |`));
    lines.push("", "| 클래스 | 정밀도 | 재현율 | F1 |", "|---|---:|---:|---:|");
    data.base.perClass.forEach((m) => lines.push(`| ${m.name} | ${(m.precision * 100).toFixed(1)}% | ${(m.recall * 100).toFixed(1)}% | ${(m.f1 * 100).toFixed(1)}% |`));
    const pos = mode === "leaf" ? "병해=양성" : "다 익음=양성";
    lines.push("", `${pos} 2칸 접기: 정밀도 ${(data.base.positiveFold.precision * 100).toFixed(1)}%, 재현율 ${(data.base.positiveFold.recall * 100).toFixed(1)}%, F1 ${(data.base.positiveFold.f1 * 100).toFixed(1)}%.`);
    if (data.base.ripenessByActual) {
      lines.push("", "실제 단계별 평균 익음 정도:", "");
      for (const item of data.base.ripenessByActual) lines.push(`- ${item.name}: ${item.percent.mean.toFixed(1)}% (표준편차 ${item.percent.stddev.toFixed(1)}, 범위 ${item.percent.min.toFixed(1)}~${item.percent.max.toFixed(1)}%)`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

const opts = parseArgs(process.argv.slice(2));
if (opts.merge) {
  // 이미 잰 결과 파일(--out 으로 저장한 JSON)의 회차들을 이어 붙여 같은 표를 다시 만든다
  const parts = opts.merge.map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  const raw = { backend: parts[0].backend, modes: {} };
  for (const mode of Object.keys(parts[0].modes)) {
    raw.modes[mode] = { classes: parts[0].modes[mode].classes, baseEpochs: parts[0].modes[mode].baseEpochs, runs: parts.flatMap((p) => p.modes[mode].rawRuns) };
  }
  const total = raw.modes[Object.keys(raw.modes)[0]].runs.length;
  const merged = summarize(raw, parts.reduce((s, p) => s + p.elapsedMs, 0), total);
  if (opts.out) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, JSON.stringify(merged, null, 2) + "\n", "utf8");
  }
  console.log(markdown(merged));
  process.exit(0);
}
if (!fs.existsSync(tfPath)) usage("node_modules의 tf.min.js를 찾을 수 없습니다. 먼저 의존성을 설치하세요.");
const server = createServer();
let browser;
try {
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.exposeFunction("reportProgress", (message) => console.error(`[진행] ${message}`));
  page.on("console", (msg) => { if (msg.type() === "error") console.error(`[브라우저] ${msg.text()}`); });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "load" });
  const started = Date.now();
  const raw = await page.evaluate((config) => window.runBenchmark(config), { runs: opts.runs, modes: opts.modes });
  const summary = summarize(raw, Date.now() - started, opts.runs);
  if (opts.out) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, JSON.stringify(summary, null, 2) + "\n", "utf8");
  }
  console.log(markdown(summary));
} catch (error) {
  console.error("측정에 실패했습니다:", error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
