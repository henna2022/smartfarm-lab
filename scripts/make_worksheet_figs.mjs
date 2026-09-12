// scripts/make_worksheet_figs.mjs
//
// 활동지(scripts/make_worksheet.py)에 들어가는 그림을 만든다. 덱과 같은 서체(Paperlogy)로
// HTML 을 그려 Playwright chromium 으로 PNG 를 뜬다.
//
//   node scripts/make_worksheet_figs.mjs        → docs/worksheet-img/*.png
//
// 그림 다섯 장:
//   map.png     오늘의 지도 — 네 가지 기술 상자(빈 라벨) → 캡스톤. 슬라이드 3·4 의 구조.
//   url.png     요청 URL 해부 — 진짜 주소 위에 네 부위를 색 밑줄·번호로 표시.
//   loop.png    오늘의 순환도 — 보드 → DB → 앱 → 모델 → 규칙 → 보드. 화살표마다 빈 칸.
//   leaf.png / soil-wet.png / soil-ok.png / soil-dry.png   활동 6 표의 작은 그림.
//
// 의존성: 저장소 node_modules 의 playwright (make_manual.mjs 와 동일).

import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs", "worksheet-img");
const FONTS = path.join(ROOT, "deck", "assets", "fonts");
fs.mkdirSync(OUT, { recursive: true });

const G1 = "#0F4636", G3 = "#2C5F2D", INK = "#1A1A1A", GREY = "#666666";
const fontCss = `
@font-face{font-family:'Paperlogy';src:url('${pathToFileURL(path.join(FONTS, "Paperlogy-4Regular.ttf")).href}') format('truetype');font-weight:400}
@font-face{font-family:'Paperlogy';src:url('${pathToFileURL(path.join(FONTS, "Paperlogy-6SemiBold.ttf")).href}') format('truetype');font-weight:600}
@font-face{font-family:'Paperlogy';src:url('${pathToFileURL(path.join(FONTS, "Paperlogy-7Bold.ttf")).href}') format('truetype');font-weight:700}
@font-face{font-family:'Paperlogy';src:url('${pathToFileURL(path.join(FONTS, "Paperlogy-8ExtraBold.ttf")).href}') format('truetype');font-weight:800}
*{box-sizing:border-box} body{margin:0;background:#fff;font-family:'Paperlogy',sans-serif;color:${INK}}
#fig{display:inline-block;padding:6px}
`;

// ── 아이콘(lucide 계열 단순 경로) ──
const ICON = {
  weather: `<path d="M12 2v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m19.1 4.9-1.4 1.4"/><path d="M15.9 9.1A5 5 0 1 0 8 12"/><path d="M13 22H7a4 4 0 0 1-.8-7.9A5.5 5.5 0 0 1 17 16h.5a3 3 0 0 1 0 6H13Z"/>`,
  ai: `<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="M5 12s2.5-4 7-4 7 4 7 4-2.5 4-7 4-7-4-7-4Z"/>`,
  sensor: `<path d="M14 4v10.5a4 4 0 1 1-4 0V4a2 2 0 1 1 4 0Z"/><path d="M12 9v6"/>`,
  camera: `<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3"/>`,
  board: `<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/>`,
  db: `<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>`,
  app: `<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>`,
  model: `<path d="M12 2a4 4 0 0 1 4 4c0 1.5-.8 2.8-2 3.5V12h3a3 3 0 0 1 3 3v1a4 4 0 1 1-2 0v-1a1 1 0 0 0-1-1h-3v2.5a4 4 0 1 1-4 0V14H7a1 1 0 0 0-1 1v1a4 4 0 1 1-2 0v-1a3 3 0 0 1 3-3h3V9.5A4 4 0 0 1 12 2Z"/>`,
  rule: `<path d="M4 6h16M4 12h10M4 18h6"/><path d="m16 16 2 2 4-4"/>`,
};
const icon = (k, size = 28, color = G1) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

// ── 1. 오늘의 지도 ──
const mapHtml = `<div id="fig" style="width:1000px;">
  <div style="display:flex;align-items:center;gap:10px;">
    ${["weather", "ai", "sensor", "camera"].map((k, i) => `
    <div style="flex:1;border:2px solid ${G1};border-radius:14px;padding:16px 14px 12px;background:#fff;">
      <div style="display:flex;align-items:center;gap:6px;white-space:nowrap;">
        <span style="width:26px;height:26px;border-radius:8px;background:${G1};color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;">${i + 1}</span>
        ${icon(k, 26)}
        <span style="font-size:16px;color:${GREY};font-weight:600;white-space:nowrap;">STEP ${i + 1}</span>
      </div>
      <div style="margin-top:16px;height:44px;border-bottom:1.5px solid ${INK};"></div>
      <div style="font-size:15px;color:${GREY};margin-top:5px;">기술 이름</div>
    </div>
    ${i < 3 ? `<span style="font-size:22px;color:${G1};font-weight:700;">+</span>` : ""}`).join("")}
    <span style="font-size:26px;color:${G1};font-weight:800;margin:0 4px;">→</span>
    <div style="flex:1.15;border:2px solid ${G1};border-radius:14px;padding:16px 14px 12px;background:#E8F3EC;">
      <div style="font-size:17px;color:${GREY};font-weight:600;line-height:1.35;">네 개를 다 연결하면<br>열리는 마지막 활동</div>
      <div style="margin-top:12px;height:44px;border-bottom:1.5px solid ${INK};"></div>
    </div>
  </div>
</div>`;

// ── 2. 요청 URL 해부 ──
const seg = (t, c, n) =>
  `<span style="position:relative;display:inline-block;border-bottom:5px solid ${c};padding-bottom:2px;margin:0 1px;">${t}<span style="position:absolute;left:0;right:0;top:100%;margin-top:6px;text-align:center;font-size:15px;font-weight:800;color:${c};">${n}</span></span>`;
const urlHtml = `<div id="fig" style="width:1180px;padding:8px 8px 34px;">
  <div style="font-family:Menlo,monospace;font-size:19px;letter-spacing:-0.2px;white-space:nowrap;line-height:1.3;">
    ${seg("https", "#C0392B", "①")}<span style="color:${GREY}">://</span>${seg("apis.data.go.kr", "#2C5F2D", "②")}<span style="color:${GREY}">/1360000/VilageFcstInfoService_2.0/</span>${seg("getUltraSrtNcst", "#B45309", "③")}${seg("?", "#4A6FA5", "④")}<span style="color:${GREY}">serviceKey=…</span>
  </div>
</div>`;

// ── 3. 오늘의 순환도 ──
const nodes = [
  ["board", "보드", "센서 · LED · 펌프"],
  ["db", "데이터베이스", "표에 쌓인다"],
  ["app", "앱", "화면 · 시뮬레이터"],
  ["model", "모델", "내가 가르친 AI"],
  ["rule", "규칙", "if 조건: 행동()"],
];
const W = 1000, H = 640, cx = 500, cy = 330, R = 215;
const pos = nodes.map((_, i) => {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / nodes.length;
  return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
});
let loopSvg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="font-family:'Paperlogy',sans-serif;">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" fill="${G1}"/></marker></defs>`;
for (let i = 0; i < nodes.length; i++) {
  const [x1, y1] = pos[i], [x2, y2] = pos[(i + 1) % nodes.length];
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
  const sx = x1 + ux * 78, sy = y1 + uy * 78, ex = x2 - ux * 82, ey = y2 - uy * 82;
  loopSvg += `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${G1}" stroke-width="3" marker-end="url(#ar)"/>`;
  // 화살표 중간의 빈 칸(무엇이 흐르나)
  const mx = (sx + ex) / 2, my = (sy + ey) / 2;
  const ox = mx - cx, oy = my - cy, ol = Math.hypot(ox, oy);   // 중심에서 바깥으로
  const bx = mx + (ox / ol) * 74, by = my + (oy / ol) * 74;
  loopSvg += `<rect x="${bx - 62}" y="${by - 17}" width="124" height="34" rx="6" fill="#fff" stroke="${GREY}" stroke-dasharray="4 3" stroke-width="1.5"/>`;
  loopSvg += `<text x="${bx}" y="${by + 5}" text-anchor="middle" font-size="12" fill="${GREY}">무엇이 흐르나?</text>`;
}
for (let i = 0; i < nodes.length; i++) {
  const [x, y] = pos[i], [k, t, s] = nodes[i];
  loopSvg += `<g transform="translate(${x - 72},${y - 44})"><rect width="144" height="88" rx="16" fill="${i === 0 ? "#E8F3EC" : "#fff"}" stroke="${G1}" stroke-width="2.5"/>
    <g transform="translate(58,10)">${icon(k, 28).replace("<svg ", `<svg x="0" y="0" `)}</g>
    <text x="72" y="60" text-anchor="middle" font-size="18" font-weight="800" fill="${G1}">${t}</text>
    <text x="72" y="78" text-anchor="middle" font-size="11" fill="${GREY}">${s}</text></g>`;
}
loopSvg += `<text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="16" font-weight="700" fill="${G1}">닫힌 루프</text>
<text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="12" fill="${GREY}">규칙이 보드를 움직이면, 센서가 그 결과를 다시 잰다</text></svg>`;
const loopHtml = `<div id="fig">${loopSvg}</div>`;

// ── 4. 활동 6 작은 그림 ──
const leafHtml = `<div id="fig"><svg width="72" height="72" viewBox="0 0 24 24" fill="#F2D46B" stroke="#8A6D1F" stroke-width="1.4" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.3C15.5 5 17 4.5 20 3c-1 1.5-1.5 6.5-3 9.5A7 7 0 0 1 11 20Z"/><path d="M2 21c0-3 1.85-5.4 5.08-6" fill="none"/></svg></div>`;
const soil = (drops) => `<div id="fig"><svg width="72" height="72" viewBox="0 0 24 24"><path d="M3 21h18M3 21c0-3 2-6 9-6s9 3 9 6" fill="#8B5A2B" stroke="#5C3A17" stroke-width="1.2"/>${
  [0, 1, 2].slice(0, drops).map((i) => `<path transform="translate(${4 + i * 6.2},3) scale(.55)" d="M12 2s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11Z" fill="#4A90E2" stroke="#2B5FA8" stroke-width="1.4"/>`).join("")
}</svg></div>`;

const jobs = [
  ["map.png", mapHtml], ["url.png", urlHtml], ["loop.png", loopHtml],
  ["leaf.png", leafHtml], ["soil-wet.png", soil(3)], ["soil-ok.png", soil(1)], ["soil-dry.png", soil(0)],
];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 2 });
for (const [name, html] of jobs) {
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}</style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.locator("#fig").screenshot({ path: path.join(OUT, name), omitBackground: false });
  console.log("wrote", path.relative(ROOT, path.join(OUT, name)));
}
await browser.close();
