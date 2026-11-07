// scripts/make_sample_embeddings.mjs
//
// 견본 사진 특징(임베딩)을 미리 뽑아 public/train-samples/embeddings/<클래스>.f32 와 embeddings.json 으로 둔다(2026-11-04).
//   node scripts/make_sample_embeddings.mjs [unripe,half,ripe]
// 딸기 익음 견본 786장을 교실 PC 에서 한 장씩 뽑으면 8~13분이 걸린다(베타 10회차 실측 1장 0.66~1.0초). 앱(lib/bundledEmbeddings.ts)은
// 이 파일이 있으면 그 특징을 쓰고, 없거나 견본 목록과 다르면 예전처럼 한 장씩 뽑는다. 특징 계산은 lib/trainer.ts embedImage 와 같다.
// 견본이나 public/models 를 바꾸면 다시 돌린다(e2e/final-exam.spec.ts 가 목록·크기·모델 해시를 확인한다).

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { chromium } from "@playwright/test";

const repoRoot = path.resolve(path.dirname(decodeURIComponent(new URL(import.meta.url).pathname)), "..");
const publicRoot = path.join(repoRoot, "public");
const samplesRoot = path.join(publicRoot, "train-samples");
const MODEL = "/models/mobilenet_v2_050_224/model.json";
const keys = (process.argv[2] ?? "unripe,half,ripe").split(",");
const manifest = JSON.parse(fs.readFileSync(path.join(samplesRoot, "manifest.json"), "utf8"));

// 출처: lib/trainer.ts loadExtractor·embedImage
const HARNESS = String.raw`<!doctype html><meta charset="utf-8"><script src="/tf.min.js"></script><script>
const load = (url) => new Promise((ok, bad) => { const img = new Image(); img.onload = () => ok(img); img.onerror = () => bad(new Error(url)); img.src = url; });
window.run = async ({ urls, model }) => {
  await tf.ready();
  const ex = await tf.loadGraphModel(model);
  const out = [];
  for (const url of urls) {
    const img = await load(url);
    const t = tf.tidy(() => ex.predict(tf.image.resizeBilinear(tf.browser.fromPixels(img).toFloat(), [224, 224], true).div(255).expandDims(0)).squeeze());
    out.push(Array.from(await t.data())); t.dispose();
  }
  return { backend: tf.getBackend(), out };
};
</script>`;

const tfPath = path.join(repoRoot, "node_modules/@tensorflow/tfjs/dist/tf.min.js");
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(HARNESS); }
  const file = p === "/tf.min.js" ? tfPath : path.join(publicRoot, p);
  if (file !== tfPath && !file.startsWith(publicRoot)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200); res.end(data); });
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const indexPath = path.join(samplesRoot, "embeddings.json");
  const index = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, "utf8")) : { classes: {} };
  fs.mkdirSync(path.join(samplesRoot, "embeddings"), { recursive: true });
  for (const key of keys) {
    const files = manifest[key];
    const { backend, out } = await page.evaluate((cfg) => window.run(cfg), { urls: files.map((f) => `/train-samples/${key}/${f}`), model: MODEL });
    const flat = new Float32Array(out.flat());
    fs.writeFileSync(path.join(samplesRoot, "embeddings", `${key}.f32`), Buffer.from(flat.buffer));
    index.classes[key] = { file: `embeddings/${key}.f32`, files };
    index.backend = backend;
    console.log(key, files.length, backend);
  }
  index.model = MODEL;
  index.modelWeightsSha256 = crypto.createHash("sha256").update(fs.readFileSync(path.join(publicRoot, "models/mobilenet_v2_050_224/group1-shard1of1.bin"))).digest("hex");
  index.dim = 1280;
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n");
} finally {
  await browser.close(); server.close();
}
