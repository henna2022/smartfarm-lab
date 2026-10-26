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
// 학생 화면(STEP 2)과 같은 세 묶음: 클래스마다 견본에서 시험 25% · 검증 15% · 나머지 학습(app/control/yolo/page.tsx fillSplit).
//   ④ 학습은 validationData = 검증 묶음, ⑤ 채점은 시험 묶음, ⑥ 실험 ①-A·①-B 와 epoch 비교는 검증 묶음 점수.
const MODES = {
  leaf: { keys: ["healthy", "diseased"], names: ["건강한 잎", "병해 잎"], positive: 1 },
  ripeness: { keys: ["unripe", "half", "ripe"], names: ["덜 익음", "반쯤 익음", "다 익음"], positive: 2 }
};
// 출처: app/control/yolo/page.tsx PRINTED_SAMPLES — 인쇄 사진은 시험·검증 자동 선택에서 뺀다
const PRINTED = new Set(["unripe/unripe_05", "unripe/unripe_13", "unripe/unripe_19", "half/half_09", "half/half_14", "half/half_18", "ripe/ripe_09", "ripe/ripe_13", "ripe/ripe_20"].map((f) => f + ".jpg"));
const EMBED_DIM = 1280;
const HOLD_THRESHOLD = 0.75;
const RANGE_MASS = 0.9; // 출처: lib/leafModelConstants.ts RANGE_MASS (익음 구간 판정)
// 출처: lib/leafModelConstants.ts TASK_DEFS[모드].reference.epochs — 학생 흐름의 기본 epoch. 비교는 학생 미션(5, 15, 30)
const BASE_EPOCHS = { leaf: 15, ripeness: 15 };
const COMPARE_EPOCHS = [5, 30];
// 출처: app/control/yolo/page.tsx LABEL_NOISE_RATIOS(화면에 둘을 고른다) — 여기서는 고르기 위해 넷을 잰다
const NOISE_RATIOS = [0.1, 0.2, 0.3, 0.4];
// ⑨ 보충 사진 앞에서부터 N장(manifest 순서). 2026-10-25 에 40장(후보 20장을 더한 판)도 재 보고 20장으로 두었다(보고서)
const BIAS_FIX_COUNTS = [20];
const progress = (text) => { document.querySelector("#status").textContent = text; return window.reportProgress(text); };
const shuffle = (values) => {
  const a = values.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// 출처: app/control/yolo/parseCells.ts defaultHoldCount·defaultValCount, TRAIN_MIN=3.
function defaultHoldCount(base, len) {
  if (base <= 0 || len <= 0) return 0;
  const raw = Math.min(Math.max(2, Math.floor(base * 0.25)), len - 3 - 1);
  return Math.max(1, Math.min(raw, len));
}
function defaultValCount(base, remaining) {
  if (base <= 0) return 0;
  return Math.max(0, Math.min(Math.max(1, Math.floor((base * 15) / 100)), remaining - 3));
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("이미지를 불러오지 못했습니다: " + url));
    img.src = url;
  });
}

// 출처: lib/trainer.ts embedImage. 견본은 snapshotToCanvas를 거치지 않고 HTMLImageElement에서 바로 임베딩한다.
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
function createHead(numClasses, learningRate) {
  const head = tf.sequential({ layers: [
    tf.layers.dense({ inputShape: [EMBED_DIM], units: 64, activation: "relu" }),
    tf.layers.dropout({ rate: 0.25 }),
    tf.layers.dense({ units: numClasses, activation: "softmax" })
  ] });
  head.compile({ optimizer: tf.train.adam(learningRate), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
  return head;
}

function disposeHead(head) {
  try { head.optimizer && head.optimizer.dispose(); } catch (_) {}
  head.dispose();
}

const toXs = (rows) => { const f = new Float32Array(rows.length * EMBED_DIM); rows.forEach((s, i) => f.set(s.emb, i * EMBED_DIM)); return tf.tensor2d(f, [rows.length, EMBED_DIM]); };
const toYs = (rows, n) => { const t = tf.tensor1d(rows.map((s) => s.label), "int32"); const y = tf.oneHot(t, n); t.dispose(); return y; };

// 출처: lib/trainer.ts trainHead — 배치 16, shuffle, validationData(검증 묶음). epoch 마다 화면에 그리는 값(logs)을 남긴다.
//   predictSets 는 학습이 끝난 같은 가중치로 확률을 낸다.
async function trainAndPredict(train, numClasses, epochs, { lr = 0.001, val = null, predictSets = [] } = {}) {
  const head = createHead(numClasses, lr);
  const xs = toXs(train), ys = toYs(train, numClasses);
  const vx = val ? toXs(val) : null, vy = val ? toYs(val, numClasses) : null;
  const log = [];
  try {
    await head.fit(xs, ys, { epochs, batchSize: 16, shuffle: true, ...(vx ? { validationData: [vx, vy] } : {}),
      callbacks: { onEpochEnd: (e, g) => { log.push({ loss: g.loss, acc: g.acc ?? g.accuracy, valLoss: g.val_loss, valAcc: g.val_acc ?? g.val_accuracy }); } } });
    const outs = [];
    for (const set of predictSets) {
      if (!set.length) { outs.push([]); continue; }
      const x = toXs(set), output = head.predict(x);
      outs.push(await output.array());
      output.dispose(); x.dispose();
    }
    return { log, outs };
  } finally {
    xs.dispose(); ys.dispose(); vx && vx.dispose(); vy && vy.dispose(); disposeHead(head);
  }
}

const argmaxRow = (row) => { let p = 0; for (let j = 1; j < row.length; j++) if (row[j] > row[p]) p = j; return p; };
const accOf = (set, probs) => probs.filter((row, i) => argmaxRow(row) === set[i].label).length / set.length;

function evaluate(test, probs, numClasses) {
  const matrix = Array.from({ length: numClasses }, () => Array(numClasses).fill(0));
  let correct = 0, held = 0, decidedCorrect = 0, ranged = 0, rangedCorrect = 0;
  const ripenessSums = Array(numClasses).fill(0), ripenessCounts = Array(numClasses).fill(0);
  probs.forEach((row, i) => {
    const predicted = argmaxRow(row);
    const truth = test[i].label;
    matrix[truth][predicted]++;
    if (truth === predicted) correct++;
    // 앱과 같은 규칙(lib/trainer.ts predictEmbedding): 신뢰도를 0.1% 단위로 반올림한 뒤 기준과 비교한다
    const isHeld = Math.round(row[predicted] * 1000) < Math.round(HOLD_THRESHOLD * 1000);
    if (isHeld) held++; else if (truth === predicted) decidedCorrect++;
    // 구간 판정(3단계): 확신도는 낮아도 이웃 두 단계에 확률이 몰렸으면 「A~B 사이」로 답한다(학습 범위 검사는 뺀 값)
    if (isHeld && numClasses === 3) {
      const lo = row[0] + row[1] >= RANGE_MASS ? 0 : row[1] + row[2] >= RANGE_MASS ? 1 : -1;
      if (lo >= 0) { ranged++; if (truth === lo || truth === lo + 1) rangedCorrect++; }
    }
    if (numClasses === 3) {
      // 출처: lib/leafModelConstants.ts ripenessPercent(익음 점수).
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

async function runMode(mode, samples, runs) {
  const spec = MODES[mode], n = spec.keys.length, results = [];
  for (let run = 1; run <= runs; run++) {
    await progress(mode + " " + run + "/" + runs + "회 학습 중");
    const train = [], val = [], test = [];
    spec.keys.forEach((key, label) => {
      const list = samples[key].map((s) => ({ emb: s.emb, label, file: s.file }));
      const pool = shuffle(list.filter((s) => !PRINTED.has(key + "/" + s.file)));
      const nTest = defaultHoldCount(list.length, list.length);
      const nVal = defaultValCount(list.length, list.length - nTest);
      const t = pool.slice(0, nTest), v = pool.slice(nTest, nTest + nVal);
      test.push(...t); val.push(...v);
      train.push(...list.filter((s) => !t.includes(s) && !v.includes(s)));
    });
    // 잎 편향 시험도 이 기본 모델의 같은 가중치로 판정한다.
    const biasTest = mode === "leaf" ? samples.bias_test.map((s) => ({ emb: s.emb, label: 0 })) : [];
    const baseEpochs = BASE_EPOCHS[mode];
    const baseRun = await trainAndPredict(train, n, baseEpochs, { val, predictSets: [test, val, biasTest] });
    const [testProbs, valProbs, biasProbs] = baseRun.outs;
    const base = evaluate(test, testProbs, n);
    const valAcc = accOf(val, valProbs);
    const firstTrain100 = baseRun.log.findIndex((e) => e.acc >= 1 - 1e-9);
    const trainStat = { firstEpoch100: firstTrain100 >= 0 ? firstTrain100 + 1 : null, finalAcc: baseRun.log[baseRun.log.length - 1].acc, finalValLogAcc: baseRun.log[baseRun.log.length - 1].valAcc, curve: baseRun.log.map((e) => e.acc) };
    // ⑥ 실험 ①-A: 클래스당 4장, 검증 묶음으로 채점
    const smallTrain = spec.keys.flatMap((_, label) => shuffle(train.filter((s) => s.label === label)).slice(0, 4));
    const small = accOf(val, (await trainAndPredict(smallTrain, n, baseEpochs, { predictSets: [val] })).outs[0]);
    // ⑥ 실험 ①-B: 클래스마다 학습 사진의 r 만큼 라벨을 다음 클래스로(잎만 — 익음 모드에는 ⑥이 없다)
    const noise = {}, noiseCount = {};
    if (mode === "leaf") {
      for (const r of NOISE_RATIOS) {
        const bad = new Set(spec.keys.flatMap((_, label) => { const own = train.filter((s) => s.label === label); return shuffle(own).slice(0, Math.round(own.length * r)); }));
        const noisy = train.map((s) => bad.has(s) ? { emb: s.emb, label: (s.label + 1) % n } : s);
        noise[r] = accOf(val, (await trainAndPredict(noisy, n, baseEpochs, { predictSets: [val] })).outs[0]);
        noiseCount[r] = bad.size;
      }
    }
    // epoch 비교(검증 묶음). 15 는 기본 학습 그대로
    const epochs = { [baseEpochs]: valAcc };
    for (const e of COMPARE_EPOCHS) epochs[e] = accOf(val, (await trainAndPredict(train, n, e, { predictSets: [val] })).outs[0]);
    // 학습률 0.1 미션(epoch 15): loss 곡선, 검증 점수, 모든 사진을 한 부류로 답했는가
    const lrRun = await trainAndPredict(train, n, baseEpochs, { lr: 0.1, val, predictSets: [val.concat(test)] });
    const lrPred = new Set(lrRun.outs[0].map(argmaxRow));
    const lr01 = { loss: lrRun.log.map((e) => e.loss), valAcc: lrRun.log[lrRun.log.length - 1].valAcc, oneClass: lrPred.size === 1,
      flatAfter2: Math.max(...lrRun.log.slice(1).map((e) => Math.abs(e.loss - lrRun.log[1].loss))),
      flatEpochs: lrRun.log.slice(1).filter((e) => Math.abs(e.loss - lrRun.log[1].loss) < 0.01).length };
    let bias = null;
    if (mode === "leaf") {
      const before = accOf(biasTest, biasProbs);
      bias = { beforeCorrect: Math.round(before * biasTest.length), after: {} };
      for (const k of BIAS_FIX_COUNTS) {
        if (samples.bias_fix.length < k) continue;
        const fixedTrain = train.concat(samples.bias_fix.slice(0, k).map((s) => ({ emb: s.emb, label: 0 })));
        const [ft, fv, fb] = (await trainAndPredict(fixedTrain, 2, baseEpochs, { val, predictSets: [test, val, biasTest] })).outs;
        const fixedTest = evaluate(test, ft, 2);
        bias.after[k] = { correct: Math.round(accOf(biasTest, fb) * biasTest.length), testAccuracy: fixedTest.accuracy, valAccuracy: accOf(val, fv),
          healthyRecall: fixedTest.perClass[0].recall, diseasedRecall: fixedTest.perClass[1].recall };
      }
    }
    results.push({ testCount: test.length, valCount: val.length, trainCount: train.length, base, valAcc, trainStat, smallAccuracy: small, noiseAccuracy: noise, noiseCount, epochAccuracy: epochs, lr01, bias });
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
      samples[key].push({ file, emb: await embedImage(extractor, "/train-samples/" + key + "/" + file) });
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

const rate = (values) => values.length ? values.filter(Boolean).length / values.length : null;
function summarize(raw, elapsedMs, runCount) {
  const summary = { generatedAt: new Date().toISOString(), runs: runCount, backend: raw.backend, elapsedMs, modes: {} };
  for (const [mode, data] of Object.entries(raw.modes)) {
    const runs = data.runs, matrix = addMatrices(runs.map((r) => r.base.matrix));
    const folded = binaryFromMatrix(matrix, mode === "leaf" ? 1 : 2);
    const first100 = runs.map((r) => r.trainStat.firstEpoch100).filter((e) => e != null);
    const biasKeys = mode === "leaf" ? Object.keys(runs[0].bias.after) : [];
    summary.modes[mode] = {
      classes: data.classes, baseEpochs: data.baseEpochs, testCountPerRun: runs[0].testCount, valCountPerRun: runs[0].valCount, trainCountPerRun: runs[0].trainCount,
      base: {
        accuracy: stats(runs.map((r) => r.base.accuracy)), macroF1: stats(runs.map((r) => r.base.macroF1)),
        test100Rate: rate(runs.map((r) => r.base.accuracy >= 1 - 1e-9)),
        valAccuracy: stats(runs.map((r) => r.valAcc)), val100Rate: rate(runs.map((r) => r.valAcc >= 1 - 1e-9)),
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
      train: {
        reach100Rate: rate(runs.map((r) => r.trainStat.firstEpoch100 != null)),
        firstEpoch100: stats(first100),
        final100Rate: rate(runs.map((r) => r.trainStat.finalAcc >= 1 - 1e-9)),
        finalAcc: stats(runs.map((r) => r.trainStat.finalAcc)),
        meanCurve: runs[0].trainStat.curve.map((_, e) => runs.reduce((s, r) => s + r.trainStat.curve[e], 0) / runs.length)
      },
      smallAccuracy: stats(runs.map((r) => r.smallAccuracy)),
      noiseAccuracy: Object.fromEntries(Object.keys(runs[0].noiseAccuracy).map((k) => [k, { acc: stats(runs.map((r) => r.noiseAccuracy[k])), flipped: stats(runs.map((r) => r.noiseCount[k])) }])),
      epochAccuracy: Object.fromEntries(Object.keys(runs[0].epochAccuracy).map((n) => [n, stats(runs.map((r) => r.epochAccuracy[n]))])),
      lr01: {
        oneClassRate: rate(runs.map((r) => r.lr01.oneClass)), valAcc: stats(runs.map((r) => r.lr01.valAcc)),
        flatRate: rate(runs.map((r) => r.lr01.flatAfter2 < 1e-3)),
        flatEpochs: stats(runs.map((r) => r.lr01.flatEpochs)),
        meanLoss: runs[0].lr01.loss.map((_, e) => runs.reduce((s, r) => s + r.lr01.loss[e], 0) / runs.length)
      },
      bias: mode === "leaf" ? {
        beforeCorrect: stats(runs.map((r) => r.bias.beforeCorrect)),
        after: Object.fromEntries(biasKeys.map((k) => [k, {
          correct: stats(runs.map((r) => r.bias.after[k].correct)), testAccuracy: stats(runs.map((r) => r.bias.after[k].testAccuracy)),
          valAccuracy: stats(runs.map((r) => r.bias.after[k].valAccuracy)), healthyRecall: stats(runs.map((r) => r.bias.after[k].healthyRecall)),
          diseasedRecall: stats(runs.map((r) => r.bias.after[k].diseasedRecall)),
          testDeltaPhotos: stats(runs.map((r) => Math.round((r.bias.after[k].testAccuracy - r.base.accuracy) * r.testCount)))
        }]))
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
const numberRange = (s) => s ? `${s.mean.toFixed(1)} (표준편차 ${s.stddev.toFixed(1)}, 범위 ${s.min.toFixed(0)}~${s.max.toFixed(0)})` : "해당 없음";
const share = (v, runs) => v == null ? "해당 없음" : `${(v * 100).toFixed(1)}% (${Math.round(v * runs)}/${runs}번)`;
function markdown(summary) {
  const lines = ["# 스마트팜 실습실 모델 성능 측정", "", `- 회차: 모드별 ${summary.runs}회`, `- 백엔드: ${summary.backend}`, `- 걸린 시간: ${(summary.elapsedMs / 1000).toFixed(1)}초`, ""];
  for (const [mode, data] of Object.entries(summary.modes)) {
    const title = mode === "leaf" ? "잎 질병 모델" : "딸기 익음 모델";
    const R = summary.runs;
    lines.push(`## ${title}`, "", `회차마다 학습 ${data.trainCountPerRun}장 · 검증 ${data.valCountPerRun}장 · 시험 ${data.testCountPerRun}장, 기본 epoch ${data.baseEpochs}·learningRate 0.001입니다.`, "", "| 지표 | 결과 |", "|---|---:|",
      `| 시험 정확도(⑤) | ${pct(data.base.accuracy)} |`, `| 시험 정확도 100%인 회차 | ${share(data.base.test100Rate, R)} |`,
      `| 검증 정확도(④ 마지막 epoch) | ${pct(data.base.valAccuracy)} |`, `| 검증 정확도 100%인 회차 | ${share(data.base.val100Rate, R)} |`,
      `| 훈련 정확도가 한 번이라도 100%에 닿은 회차 | ${share(data.train.reach100Rate, R)} |`,
      `| 그 회차에서 처음 100%가 된 epoch | ${numberRange(data.train.firstEpoch100)} |`,
      `| 마지막 epoch 훈련 정확도가 100%인 회차 | ${share(data.train.final100Rate, R)} |`,
      `| 마지막 epoch 훈련 정확도 | ${pct(data.train.finalAcc)} |`,
      `| Macro F1(시험) | ${pct(data.base.macroF1)} |`,
      `| 판단보류 비율(확신도 75% 미만, 학습 범위 검사는 뺀 값) | ${pct(data.base.holdRate)} |`,
      ...(data.base.rangeRate ? [`| 그중 구간 판정으로 답한 비율 | ${pct(data.base.rangeRate)} |`, `| 구간 판정의 정답 포함률 | ${pct(data.base.rangeCoverage)} |`, `| 구간 판정 뒤 남는 판단보류 비율 | ${pct(data.base.holdAfterRangeRate)} |`] : []),
      `| 판정한 것만의 정확도(시험) | ${pct(data.base.decidedAccuracy)} |`,
      `| 실험 ①-A 클래스당 4장(검증) | ${pct(data.smallAccuracy)} |`);
    for (const [k, v] of Object.entries(data.noiseAccuracy)) lines.push(`| 실험 ①-B 라벨 ${Math.round(k * 100)}% 오염(평균 ${v.flipped.mean.toFixed(1)}장, 검증) | ${pct(v.acc)} |`);
    for (const [k, value] of Object.entries(data.epochAccuracy)) lines.push(`| epoch ${k} 검증 정확도 | ${pct(value)} |`);
    lines.push(`| learningRate 0.1: 모든 사진을 한 부류로 답한 회차 | ${share(data.lr01.oneClassRate, R)} |`, `| learningRate 0.1: epoch 2~15 loss 가 0.001 안쪽으로 그대로인 회차 | ${share(data.lr01.flatRate, R)} |`, `| learningRate 0.1: epoch 2~15 중 epoch 2 의 loss 와 0.01 안쪽인 epoch 수(14개 중) | ${numberRange(data.lr01.flatEpochs)} |`, `| learningRate 0.1: 마지막 검증 정확도 | ${pct(data.lr01.valAcc)} |`);
    if (data.bias) {
      lines.push(`| ⑨ 보충 전 bias_test 건강 판정(10장 중) | ${numberRange(data.bias.beforeCorrect)} |`);
      for (const [k, v] of Object.entries(data.bias.after)) lines.push(`| ⑨ 보충 ${k}장 뒤 bias_test 건강 판정 | ${numberRange(v.correct)} |`, `| ⑨ 보충 ${k}장 뒤 시험 정확도 | ${pct(v.testAccuracy)} |`, `| ⑨ 보충 ${k}장 뒤 시험 정확도 변화(장) | ${numberRange(v.testDeltaPhotos)} |`, `| ⑨ 보충 ${k}장 뒤 시험 병해 재현율 · 건강 재현율 | ${(v.diseasedRecall.mean * 100).toFixed(1)}% · ${(v.healthyRecall.mean * 100).toFixed(1)}% |`);
    }
    lines.push("", `learningRate 0.1 평균 loss(epoch 1~${data.lr01.meanLoss.length}): ${data.lr01.meanLoss.map((v) => v.toFixed(3)).join(" · ")}`);
    lines.push("", `기본 학습 평균 훈련 정확도(epoch 1~${data.train.meanCurve.length}): ${data.train.meanCurve.map((v) => (v * 100).toFixed(1)).join(" · ")}`);
    lines.push("", "시험 혼동행렬 합계, 행은 실제이고 열은 예측입니다.", "", `| 실제 \\ 예측 | ${data.classes.join(" | ")} |`, `|---|${data.classes.map(() => "---:").join("|")}|`);
    data.base.confusionMatrixTotal.forEach((row, i) => lines.push(`| ${data.classes[i]} | ${row.join(" | ")} |`));
    lines.push("", "| 클래스 | 정밀도 | 재현율 | F1 |", "|---|---:|---:|---:|");
    data.base.perClass.forEach((m) => lines.push(`| ${m.name} | ${(m.precision * 100).toFixed(1)}% | ${(m.recall * 100).toFixed(1)}% | ${(m.f1 * 100).toFixed(1)}% |`));
    const pos = mode === "leaf" ? "병해=양성" : "다 익음=양성";
    lines.push("", `${pos} 2칸 접기: 정밀도 ${(data.base.positiveFold.precision * 100).toFixed(1)}%, 재현율 ${(data.base.positiveFold.recall * 100).toFixed(1)}%, F1 ${(data.base.positiveFold.f1 * 100).toFixed(1)}%.`);
    if (data.base.ripenessByActual) {
      lines.push("", "실제 단계별 평균 익음 점수(판단보류 포함):", "");
      for (const item of data.base.ripenessByActual) lines.push(`- ${item.name}: ${item.percent.mean.toFixed(1)} (표준편차 ${item.percent.stddev.toFixed(1)}, 범위 ${item.percent.min.toFixed(1)}~${item.percent.max.toFixed(1)})`);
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
