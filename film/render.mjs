// 필름 렌더 — 프레임 단위로 __seek(t) → 스크린샷 → ffmpeg. 사용: node render.mjs [check|mp4] [out]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const DIR = path.dirname(fileURLToPath(import.meta.url)); // URL.pathname은 한글 경로가 %EA…로 남는다
const URL_ = pathToFileURL(path.join(DIR, 'film.html')).href;
const mode = process.argv[2] || 'check';
const out = process.argv[3] || (mode === 'check' ? DIR + '/out/check.png' : DIR + '/out/film.mp4');

import fs from 'node:fs'; fs.mkdirSync(DIR + '/out', { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
p.on('pageerror', e => console.error('PAGE ERROR', e.message));
await p.goto(URL_);
await p.evaluate(() => window.__ready);
const total = await p.evaluate(() => window.__total), fps = await p.evaluate(() => window.__fps);
console.log('total', total.toFixed(1) + 's', 'fps', fps);

if (mode === 'check') {
  // 컷마다 중간 시점 한 장씩 → 컨택트 시트
  const shots = await p.evaluate(() => SHOTS.map(s => s.start + s.dur * 0.6));
  const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'png', '-i', '-', '-vf', `scale=640:-1,tile=4x${Math.ceil(shots.length / 4)}:padding=6:color=white`, '-frames:v', '1', out]);
  for (const t of shots) { await p.evaluate(t => window.__seek(t), t); ff.stdin.write(await p.screenshot({ type: 'png' })); }
  ff.stdin.end(); await new Promise(r => ff.on('close', r)); console.log('wrote', out);
} else {
  const n = Math.ceil(total * fps);
  const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t1 = Date.now();
  for (let i = 0; i < n; i++) {
    await p.evaluate(t => window.__seek(t), i / fps);
    const buf = await p.screenshot({ type: 'png' });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (i % 300 === 0) console.log(`${i}/${n} ${((Date.now() - t1) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r)); console.log('wrote', out);
}
await b.close();
