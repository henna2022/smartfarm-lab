// 앱 화면 클립 녹화 — 씬마다 새 컨텍스트, 1440x900 webm + 시각 표식(marks.js).
// 사용: node film/record.mjs [scene ...]   (dev 서버 3000 필요)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// URL.pathname은 한글·공백이 %EA…로 남는다 — 반드시 fileURLToPath
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'clips');
// transfer 씬이 학습한 모델(IndexedDB)·메타(localStorage)를 통째로 저장 → camera 씬이 물려받아 진짜 판정을 찍는다
const TRANSFER_STATE = path.join(OUT, 'transfer-state.json');
const B = 'http://localhost:3000';
const W = 1440, H = 1000;
fs.mkdirSync(OUT, { recursive: true });

const now = () => new Date().toISOString();
const seededState = () => ({
  stations: { weather: { active: true, payload: { region: '서울', temp: 25, sky: '맑음' } }, transfer: { active: true, payload: { accuracy: 92, images: 100 } }, sensor: { active: true, payload: { device_id: 'esp32-01' } }, camera: { active: true, payload: { url: 'https://cam.smartfarm.app/live' } } },
  weather_cache: [{ id: 1, created_at: now(), region: '서울', temp: 25, sky: '맑음' }],
  diagnoses: [{ id: 2, created_at: now(), crop: '딸기', label: '건강한 잎', confidence: 88 }],
  sensor_readings: [{ id: 3, created_at: now(), device_id: 'esp32-01', temp: 24, hum: 60, soil: 55 }],
  camera_frames: [{ id: 4, created_at: now(), file: 'frame_0001.jpg', note: '딸기 잎 감지' }],
  transfer_runs: [{ epoch: 15, accuracy: 92 }], transfer_tests: [], camera_summary: '', automation_rules: [], quiz: null,
});

// 가짜 커서 — Playwright 영상엔 마우스가 안 찍히므로 mousemove를 따라가는 화살표를 띄운다
const CURSOR = `
(() => {
  const s = document.createElement('style');
  s.textContent = '#pwcur{position:fixed;z-index:2147483647;left:0;top:0;width:22px;height:22px;pointer-events:none;transform:translate(-4px,-3px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));transition:transform .08s}#pwcur.dn{transform:translate(-4px,-3px) scale(.82)}';
  document.documentElement.appendChild(s);
  const c = document.createElement('div'); c.id = 'pwcur';
  c.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l16 10-7 1.5L16 22l-3 1.3L9.6 15 4 19z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  const mount = () => document.body ? document.body.appendChild(c) : setTimeout(mount, 10); mount();
  addEventListener('mousemove', e => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => c.classList.add('dn'), true);
  addEventListener('mouseup', () => c.classList.remove('dn'), true);
})();`;

const ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ args: ARGS });
// 카메라 씬 전용 브라우저 — 기본 가짜 피드(초록 원판)는 모델이 판단보류로 떨어뜨리므로 견본 잎 사진을 640x480 mjpeg로 만들어 웹캠 대신 튼다.
// transfer 씬은 기본 피드 그대로: 웹캠 캡처 게이트(클래스당 2장)에 같은 잎 사진이 두 클래스로 들어가면 그 사진의 판정이 흐려진다.
const WEBCAM = path.join(OUT, 'webcam.mjpeg');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-i', path.join(OUT, '../../public/train-samples/healthy/healthy_02.jpg'), '-t', '1', '-r', '5', '-vf', 'scale=640:480:force_original_aspect_ratio=increase,crop=640:480', '-q:v', '3', WEBCAM]);
const leafBrowser = await chromium.launch({ args: [...ARGS, '--use-file-for-fake-video-capture=' + WEBCAM] });

// 시각 표식 — 컷 경계를 초 단위로 손으로 재지 않도록 씬마다 이름표를 남긴다(clips/marks.js)
const MARKS_FILE = path.join(OUT, 'marks.js');
const marks = fs.existsSync(MARKS_FILE) ? JSON.parse(fs.readFileSync(MARKS_FILE, 'utf8').replace(/^window\.MARKS\s*=\s*/, '').replace(/;\s*$/, '')) : {};
function saveMarks() { fs.writeFileSync(MARKS_FILE, 'window.MARKS = ' + JSON.stringify(marks, null, 1) + ';\n'); }

async function ctx(name, opts = {}) {
  const c = await (opts.browser ?? browser).newContext({
    viewport: { width: W, height: H }, deviceScaleFactor: 1, locale: 'ko-KR', storageState: opts.storageState,
    recordVideo: { dir: OUT, size: { width: W, height: H } },
    permissions: ['geolocation', 'camera'], geolocation: { latitude: 37.5665, longitude: 126.978 },
  });
  await c.addInitScript(CURSOR);
  // 가짜 카메라의 장치 이름은 파일 경로(webcam.mjpeg)라 「연결된 카메라」 칸에 그대로 비친다 → 실물 웹캠 이름으로
  await c.addInitScript(() => Object.defineProperty(MediaDeviceInfo.prototype, 'label', { get() { return 'NC-150 USB Webcam'; } }));
  await c.addInitScript(() => localStorage.setItem('dg_sim_room', '1'));
  if (opts.state) await c.addInitScript((s) => localStorage.setItem('dg_sim_state:1', JSON.stringify(s)), opts.state);
  const p = await c.newPage();
  p._name = name; p._t0 = Date.now(); marks[name] = {};
  p.mark = (label) => { marks[name][label] = +((Date.now() - p._t0) / 1000).toFixed(2); };
  return [c, p];
}
async function done(c, p) {
  await p.waitForTimeout(800); p.mark('end');
  const v = p.video();
  await c.close();
  fs.renameSync(await v.path(), path.join(OUT, p._name + '.webm'));
  saveMarks();
  console.log('saved', p._name, JSON.stringify(marks[p._name]));
}
const sleep = (p, ms) => p.waitForTimeout(ms);
async function moveTo(p, loc, { steps = 22 } = {}) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error('no box');
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps });
  await sleep(p, 180);
}
async function click(p, loc, wait = 900) { await moveTo(p, loc); await p.mouse.down(); await sleep(p, 90); await p.mouse.up(); await sleep(p, wait); }
async function type(p, loc, text, delay = 30) { await click(p, loc, 250); await loc.fill(''); await loc.pressSequentially(text, { delay }); await sleep(p, 500); }
// 스크롤은 정수 픽셀로만. 휠로 소수점 픽셀을 굴리면 크로미움 스크롤 오프셋이 반픽셀에 걸려
// 정지 화면인데도 래스터가 매 프레임 1px씩 위아래로 흔들린다(1차본 떨림의 원인).
async function scrollBy(p, dy, ms = 900) {
  await p.evaluate(([dy, ms]) => new Promise((res) => {
    const y0 = window.scrollY, t0 = performance.now();
    (function step() {
      const k = Math.min(1, (performance.now() - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      window.scrollTo(0, Math.round(y0 + dy * e));
      if (k < 1) requestAnimationFrame(step); else res();
    })();
  }), [dy, ms]);
  await sleep(p, 100);
}
async function scrollToEl(p, loc, ms = 900, at = 0.5) {
  const b = await loc.boundingBox(); if (!b) return;
  const dy = Math.round(b.y + b.height / 2 - H * at);
  if (Math.abs(dy) > 4) await scrollBy(p, dy, ms);
}
const btn = (p, name) => p.getByRole('button', { name, exact: ['실행', '추가', '확인'].includes(name) });
const next = (p) => click(p, btn(p, '다음 ›'), 1400);

// 실물 보드 목 — 상태를 갖고 있어 제어 버튼이 눌리면 반영된다
function mockBoard(c) {
  const dev = { id: 'esp32-01', led_on: false, fan_on: false, pump_on: false, lcd_name: null, probe_pin: null, updated_at: now() };
  let n = 0;
  c.route('**/rest/v1/sensor_readings**', (r) => r.fulfill({ json: Array.from({ length: 8 }, (_, i) => ({ id: 500 + n - i, device_id: 'esp32-01', temp: +(24.2 + Math.sin((n - i) / 3) * 0.8).toFixed(1), hum: Math.round(60 + Math.cos((n - i) / 4) * 4), soil: dev._soilBoost ? 78 - i : 55 + ((n - i) % 3), created_at: new Date(Date.now() - i * 8000).toISOString() })) }).then(() => n++));
  c.route('**/rest/v1/devices**', (r) => r.fulfill({ json: [{ ...dev, updated_at: now() }] }));
  c.route('**/api/device', (r) => { const b = r.request().postDataJSON(); Object.assign(dev, b?.patch ?? {}); if (dev.pump_on) dev._soilBoost = true; r.fulfill({ json: [{ ...dev, updated_at: now() }] }); });
  c.route('**/api/score', (r) => r.fulfill({ json: { posted: true } }));
}

const scenes = {
  async hub() {
    const [c, p] = await ctx('hub', { state: seededState() });
    await p.goto(B + '/control'); await sleep(p, 1800); p.mark('top');
    await moveTo(p, p.getByRole('heading', { name: 'AI 비전 학습' }));
    await sleep(p, 800);
    await scrollBy(p, 700, 1800); await sleep(p, 1600); p.mark('scrolled');
    await scrollBy(p, -700, 1200); await sleep(p, 600); p.mark('lang');
    await click(p, btn(p, 'English'), 2200);
    await click(p, btn(p, '한국어'), 1200);
    await done(c, p);
  },
  async weather() {
    const [c, p] = await ctx('weather');
    await p.goto(B + '/control/weather'); await sleep(p, 1800); p.mark('guide');
    await scrollBy(p, 300, 900); await sleep(p, 900);
    await next(p); p.mark('editor');
    await sleep(p, 800);
    await type(p, p.getByPlaceholder('이름=값'), 'KMA_SERVICE_KEY=Ab3dEf9hIjKlMn0PqRsTuVwXyZ12345', 30);
    await click(p, btn(p, '저장'), 2200); p.mark('saved');
    await next(p); p.mark('live');
    await sleep(p, 1000);
    await click(p, btn(p, '내 위치 날씨 가져오기'), 3500);
    await scrollBy(p, 400, 1000); await sleep(p, 2000); p.mark('fetched');
    await done(c, p);
  },
  async transfer() {
    const [c, p] = await ctx('transfer');
    mockBoard(c);
    await p.goto(B + '/control/transfer');
    await p.getByRole('button', { name: /견본 불러오기/ }).first().waitFor({ timeout: 90000 });
    await sleep(p, 1200); p.mark('samples');
    const loads = p.getByRole('button', { name: /견본 불러오기/ });
    const n = await loads.count();
    for (let i = 0; i < n; i++) { await click(p, loads.nth(i), 1200); }
    await scrollToEl(p, p.getByText('건강한 잎', { exact: true }).first(), 900, 0.3);
    await p.getByText(/뽑는 중/).first().waitFor({ state: 'hidden', timeout: 60000 }).catch(() => {});
    await sleep(p, 1500); p.mark('samples-loaded');
    await next(p); p.mark('webcam');
    await click(p, btn(p, '웹캠 켜기'), 1500);
    const shots = p.getByRole('button', { name: /으로 캡처$/ });
    await shots.first().waitFor(); await sleep(p, 800);
    const sn = await shots.count();
    for (let r = 0; r < 2; r++) for (let i = 0; i < sn; i++) { await click(p, shots.nth(i), 300); await shots.nth(i).isEnabled(); await sleep(p, 500); }
    await sleep(p, 600);
    await next(p); await sleep(p, 1200);
    await next(p); p.mark('config');
    await type(p, p.locator('#transfer-config-cell'), 'const config = { epochs: 15, learningRate: 0.001 };', 30);
    await click(p, btn(p, '실행').first(), 600); p.mark('training');
    await scrollBy(p, 430, 900);
    // 학습이 끝나 다음 버튼이 열릴 때까지
    await p.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.includes('다음 ›') && !b.disabled), null, { timeout: 240000 });
    p.mark('trained');
    await sleep(p, 1500);
    await scrollToEl(p, p.getByText('정확도(acc) 곡선').first(), 1000, 0.45); await sleep(p, 2500); p.mark('chart');
    await next(p); p.mark('eval');
    await sleep(p, 1200);
    await click(p, btn(p, '홀드아웃 테스트 시작'), 1000);
    await p.getByText(/채점 중/).first().waitFor({ state: 'hidden', timeout: 90000 }).catch(() => {});
    await scrollToEl(p, p.getByText(/^맞음 /).first(), 1000, 0.3); await sleep(p, 3500); p.mark('evaluated');
    await c.storageState({ indexedDB: true, path: TRANSFER_STATE });
    await done(c, p);
  },
  async sensor() {
    const [c, p] = await ctx('sensor');
    mockBoard(c);
    await p.goto(B + '/control/sensor');
    await p.getByText('실물 모드').first().waitFor({ timeout: 30000 });
    await sleep(p, 2000); p.mark('board');
    await next(p); p.mark('lcd');
    await type(p, p.getByLabel('LCD 이름 변경 SQL 입력'), "update public.devices set lcd_name = 'HANA' where id = 'esp32-01';", 30);
    await click(p, btn(p, '실행'), 2200); p.mark('lcd-done');
    await next(p); p.mark('gpio');
    await type(p, p.getByLabel('GPIO 신호 보내기 SQL 입력'), "update public.devices set probe_pin = 18 where id = 'esp32-01';", 30);
    await click(p, btn(p, '실행'), 1800);
    for (const [pin, val] of Object.entries({ 18: 'led', 19: 'fan', 23: 'pump', 26: 'none', 27: 'none' })) {
      const sel = p.getByLabel(`GPIO ${pin} 관찰 결과`);
      await moveTo(p, sel); await sel.selectOption(val); await sleep(p, 350);
    }
    await click(p, btn(p, '채점하기'), 2200); p.mark('gpio-done');
    await next(p); p.mark('measure');
    await sleep(p, 3500);
    await scrollBy(p, 350, 900); await sleep(p, 2000); p.mark('measure-done');
    await next(p); p.mark('control');
    await click(p, btn(p, 'LED 켜기'), 2000);
    await click(p, btn(p, '환기팬 켜기'), 2000);
    await click(p, btn(p, '물 주기 (펌프 4초)'), 4500); p.mark('control-done');
    await next(p); p.mark('sql');
    await type(p, p.getByLabel('SELECT 조회 SQL 입력'), "select hum, soil, created_at from public.sensor_readings where device_id = 'esp32-01' order by created_at desc limit 5;", 28);
    await click(p, btn(p, '실행'), 1500);
    await scrollBy(p, 300, 900); await sleep(p, 2500); p.mark('sql-done');
    await done(c, p);
  },
  async camera() {
    if (!fs.existsSync(TRANSFER_STATE)) throw new Error('clips/transfer-state.json 없음 — transfer 씬을 먼저 녹화해야 내 모델로 판정하는 장면이 찍힌다');
    const [c, p] = await ctx('camera', { state: seededState(), storageState: TRANSFER_STATE, browser: leafBrowser });
    mockBoard(c);
    await p.goto(B + '/control/camera'); await sleep(p, 1500); p.mark('connect');
    await click(p, btn(p, '웹캠 연결하기'), 3000); p.mark('live');
    await next(p); p.mark('judge');
    await type(p, p.getByPlaceholder('판서의 코드 두 줄을 그대로 입력해요'), 'const shot = webcam.capture();\nconst result = model.predict(shot);', 30);
    await click(p, btn(p, '실행').locator('visible=true').first(), 1800);
    await click(p, btn(p, '촬영 · AI 판정'), 300);
    const verdict = p.getByText(/신뢰도 [\d.]+%/).first();
    await verdict.waitFor({ timeout: 60000 });
    await scrollToEl(p, verdict, 900, 0.8); await sleep(p, 3500); p.mark('shot');
    await next(p); p.mark('record');
    await sleep(p, 2500);
    await done(c, p);
  },
  async app() {
    const [c, p] = await ctx('app', { state: seededState() });
    mockBoard(c);
    await p.goto(B + '/control/app'); await sleep(p, 1800); p.mark('mockup');
    await scrollBy(p, 600, 1500); await sleep(p, 800); p.mark('vars');
    const vars = ['soil', 'hum', 'temp', 'outside_temp', 'rain_forecast', 'disease', 'pest', 'fruit', 'wilting'];
    for (const v of vars) { const row = p.locator(`#farmvar-${v}`); await type(p, row, v, 18); await row.press('Enter'); await sleep(p, 150); }
    await sleep(p, 800); p.mark('rule');
    const rule = p.getByPlaceholder('if soil < 40: give_water()');
    await type(p, rule, 'if soil < 40: give_water()', 30);
    await click(p, btn(p, '추가'), 1800);
    await type(p, rule, 'if hum > 80 and disease: fan_on()', 30);
    await click(p, btn(p, '추가'), 1800); p.mark('rule-done');
    await click(p, btn(p, '맑고 건조'), 1200);
    await scrollBy(p, 250, 800); await sleep(p, 2200); p.mark('sim-done');
    await scrollBy(p, -900, 1400); await sleep(p, 2500);
    await done(c, p);
  },
  async quiz() {
    const [c, p] = await ctx('quiz', { state: seededState() });
    await p.goto(B + '/control/quiz'); await sleep(p, 1500); p.mark('start');
    const radios = p.getByRole('radio');
    const n = await radios.count();
    for (let i = 0; i < Math.min(n, 12); i += 4) { await click(p, radios.nth(i + (i % 2)), 500); await scrollBy(p, 260, 500); }
    await done(c, p);
  },
  async teacher() {
    const [c, p] = await ctx('teacher', { state: seededState() });
    const scores = [3, 1, 7, 12, 5, 9, 2, 14, 8, 11, 4, 6, 10, 13, 15].map((room, i) => ({ room, val_acc: +(0.95 - i * 0.021).toFixed(3), samples: 24 + (i % 4) * 4, updated_at: now() }));
    await c.route('**/rest/v1/room_scores**', (r) => r.fulfill({ json: scores }));
    await p.goto(B + '/control'); await sleep(p, 1500); p.mark('hub');
    await click(p, btn(p, '선생님 확인'), 3500); p.mark('check');
    await p.keyboard.press('Escape'); await sleep(p, 800);
    await p.goto(B + '/teacher'); await sleep(p, 2500); p.mark('board');
    await scrollBy(p, 300, 1200); await sleep(p, 1500);
    await done(c, p);
  },
};

const want = process.argv.slice(2);
for (const [name, fn] of Object.entries(scenes)) {
  if (want.length && !want.includes(name)) continue;
  try { await fn(); } catch (e) { console.error('FAIL', name, e.message.split('\n').slice(0, 4).join(' / ')); }
}
await browser.close(); await leafBrowser.close();
