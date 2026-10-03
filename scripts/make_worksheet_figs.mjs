// scripts/make_worksheet_figs.mjs
//
// 활동지(scripts/make_worksheet.py)에 들어가는 그림을 만든다. 덱과 같은 서체(Paperlogy)로
// HTML 을 그려 Playwright chromium 으로 PNG 를 뜬다.
//
//   node scripts/make_worksheet_figs.mjs        → docs/worksheet-img/*.png
//
// 그림:
//   map.png     오늘의 지도 — 네 가지 기술 상자(빈 라벨) → 캡스톤. 슬라이드 3·4 의 구조.
//               위 칸 4개, 아래 줄에 결과 상자(2행 구성). 기술 이름 쓰는 줄이 인쇄 3cm 이상 되도록
//               결과 상자를 같은 줄에서 빼 위 칸 4개가 폭을 다 나눠 갖게 한다(FIX-SPEC r2 §2-SHEET-13).
//   url.png     요청 URL 해부 — 진짜 주소 위에 네 부위를 색 밑줄·번호로 표시.
//   loop.png    오늘의 순환도 — 보드 → DB → 앱 → 모델 → 규칙 → 보드. 화살표마다 빈 칸.
//               빈 칸은 인쇄 16.8cm 배치 기준 34×10mm 이상·글자 9.5pt 이상(FIX-SPEC r2 §2-SHEET-4).
//   axes.png    빈 좌표축 — 가로 "판정한 비율(%)", 세로 "판정한 것 중 정확도(%)". 점은 학생이 손으로 찍는다.
//   leaf.png / soil-wet.png / soil-ok.png / soil-dry.png   활동 6 표의 작은 그림.
//   icon-weather.png / icon-ai.png / icon-sensor.png / icon-camera.png / icon-rule.png
//               활동 1~5 제목 앞의 작은 아이콘(make_worksheet.py 의 section_icon 이 붙인다).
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
#fig div,#fig span,#fig li{text-wrap:balance}  /* 좁은 칸의 한두 글자 꼬리를 막는다(교안 그림과 같은 규칙) */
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
// 두 줄 구성: 윗줄 = 기술 상자 4개(+ 만으로 연결, 화살표 없이 폭을 아낀다),
// 아랫줄 = 결과 상자 하나(↓ 로 연결). 결과 상자를 윗줄에서 빼야 기술 상자가
// 폭을 4등분해서 더 넓게 쓰고, "기술 이름" 쓰는 줄이 인쇄 3cm 이상이 된다(실측 스크립트로 검증).
const mapHtml = `<div id="fig" style="width:1000px;">
  <div style="display:flex;align-items:stretch;gap:8px;">
    ${["weather", "ai", "sensor", "camera"].map((k, i) => `
    <div style="flex:1;border:2px solid ${G1};border-radius:14px;padding:16px 8px 12px;background:#fff;">
      <div style="display:flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;">
        <span style="width:24px;height:24px;border-radius:7px;background:${G1};color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;">${i + 1}</span>
        ${icon(k, 24)}
        <span style="font-size:14px;color:${GREY};font-weight:600;white-space:nowrap;">STEP ${i + 1}</span>
      </div>
      <div style="margin-top:14px;height:40px;border-bottom:1.5px solid ${INK};"></div>
      <div style="font-size:13px;color:${GREY};margin-top:5px;text-align:center;">기술 이름</div>
    </div>
    ${i < 3 ? `<span style="display:flex;align-items:center;font-size:20px;color:${G1};font-weight:700;">+</span>` : ""}`).join("")}
  </div>
  <div style="display:flex;justify-content:center;align-items:center;gap:10px;margin-top:12px;">
    <span style="font-size:22px;color:${G1};font-weight:800;">↓</span>
    <div style="flex:0 0 420px;border:2px solid ${G1};border-radius:14px;padding:12px 16px 10px;background:#E8F3EC;text-align:center;">
      <div style="font-size:15px;color:${GREY};font-weight:600;line-height:1.3;">네 개를 다 연결하면 열리는 마지막 활동</div>
      <div style="margin-top:8px;height:30px;border-bottom:1.5px solid ${INK};"></div>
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
  ["db", "데이터베이스", "표에 쌓입니다"],
  ["app", "앱", "화면 · 시뮬레이터"],
  ["model", "모델", "내가 가르친 AI"],
  ["rule", "규칙", "if 조건: 행동()"],
];
// 캔버스·상자 크기는 손 계산이 아니라 스크립트로 실측해 골랐다(FIX-SPEC r2 §2-SHEET-4):
// 활동지에는 이 그림을 16.8cm 폭으로 앉힌다(figure(doc,"loop.png",16.8)). 그 배치 기준으로
// 빈 칸(학생이 무엇이 흐르는지 적는 점선 상자)이 인쇄 34×10mm 이상, 글자가 9.5pt 이상이 되도록
// 캔버스 1400×980·반지름 320·상자 285×85·오프셋 155·글자 28px 로 맞췄고, 5개 상자·5개 노드가
// 서로 겹치지 않는 것도 좌표를 미리 계산해 확인했다(겹치면 손글씨 쓸 자리가 없어진다).
const W = 1400, H = 980, cx = W / 2, cy = H / 2, R = 320;
const NODE_W = 202, NODE_H = 123, BOX_W = 285, BOX_H = 85, BOX_OFFSET = 155, BOX_FONT = 28;
const pos = nodes.map((_, i) => {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / nodes.length;
  return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
});
let loopSvg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="font-family:'Paperlogy',sans-serif;">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="11" markerHeight="11" orient="auto"><path d="M0 0L10 5L0 10z" fill="${G1}"/></marker></defs>`;
for (let i = 0; i < nodes.length; i++) {
  const [x1, y1] = pos[i], [x2, y2] = pos[(i + 1) % nodes.length];
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
  const sx = x1 + ux * 116, sy = y1 + uy * 116, ex = x2 - ux * 122, ey = y2 - uy * 122;
  loopSvg += `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${G1}" stroke-width="4" marker-end="url(#ar)"/>`;
  // 화살표 중간의 빈 칸(무엇이 흐르나) — 인쇄 34×10mm 이상 되도록 키운 상자
  const mx = (sx + ex) / 2, my = (sy + ey) / 2;
  const ox = mx - cx, oy = my - cy, ol = Math.hypot(ox, oy);   // 중심에서 바깥으로
  const bx = mx + (ox / ol) * BOX_OFFSET, by = my + (oy / ol) * BOX_OFFSET;
  loopSvg += `<rect x="${bx - BOX_W / 2}" y="${by - BOX_H / 2}" width="${BOX_W}" height="${BOX_H}" rx="8" fill="#fff" stroke="${GREY}" stroke-dasharray="6 4" stroke-width="2"/>`;
  loopSvg += `<text x="${bx}" y="${by + 10}" text-anchor="middle" font-size="${BOX_FONT}" fill="${GREY}">무엇이 흐르나?</text>`;
}
for (let i = 0; i < nodes.length; i++) {
  const [x, y] = pos[i], [k, t, s] = nodes[i];
  loopSvg += `<g transform="translate(${x - NODE_W / 2},${y - NODE_H / 2})"><rect width="${NODE_W}" height="${NODE_H}" rx="22" fill="${i === 0 ? "#E8F3EC" : "#fff"}" stroke="${G1}" stroke-width="3.5"/>
    <g transform="translate(${(NODE_W - 39) / 2},14)">${icon(k, 39).replace("<svg ", `<svg x="0" y="0" `)}</g>
    <text x="${NODE_W / 2}" y="84" text-anchor="middle" font-size="25" font-weight="800" fill="${G1}">${t}</text>
    <text x="${NODE_W / 2}" y="110" text-anchor="middle" font-size="15" fill="${GREY}">${s}</text></g>`;
}
loopSvg += `<text x="${cx}" y="${cy - 8}" text-anchor="middle" font-size="22" font-weight="700" fill="${G1}">닫힌 루프</text>
<text x="${cx}" y="${cy + 22}" text-anchor="middle" font-size="17" fill="${GREY}">규칙이 보드를 움직이면, 센서가 그 결과를 다시 잽니다</text></svg>`;
const loopHtml = `<div id="fig">${loopSvg}</div>`;

// ── 3-1. 빈 좌표축(활동 2 한 걸음 더 ④) ──
// 판단보류 기준 5개를 손으로 찍는 그래프. 점은 넣지 않는다(학생이 직접 찍는다).
const AX = 760, AY = 620, AM = { l: 78, r: 24, t: 24, b: 64 };
const plotW = AX - AM.l - AM.r, plotH = AY - AM.t - AM.b;
const ax0 = AM.l, ay0 = AM.t + plotH;
let axesSvg = `<svg width="${AX}" height="${AY}" viewBox="0 0 ${AX} ${AY}" xmlns="http://www.w3.org/2000/svg" style="font-family:'Paperlogy',sans-serif;">`;
for (let v = 0; v <= 100; v += 20) {
  const gx = ax0 + (v / 100) * plotW, gy = ay0 - (v / 100) * plotH;
  axesSvg += `<line x1="${gx}" y1="${AM.t}" x2="${gx}" y2="${ay0}" stroke="#DDD" stroke-width="1"/>`;
  axesSvg += `<line x1="${ax0}" y1="${gy}" x2="${AM.l + plotW}" y2="${gy}" stroke="#DDD" stroke-width="1"/>`;
  axesSvg += `<text x="${gx}" y="${ay0 + 20}" text-anchor="middle" font-size="14" fill="${GREY}">${v}</text>`;
  axesSvg += `<text x="${ax0 - 10}" y="${gy + 5}" text-anchor="end" font-size="14" fill="${GREY}">${v}</text>`;
}
axesSvg += `<line x1="${ax0}" y1="${AM.t}" x2="${ax0}" y2="${ay0}" stroke="${INK}" stroke-width="2"/>`;
axesSvg += `<line x1="${ax0}" y1="${ay0}" x2="${AM.l + plotW}" y2="${ay0}" stroke="${INK}" stroke-width="2"/>`;
axesSvg += `<text x="${ax0 + plotW / 2}" y="${AY - 8}" text-anchor="middle" font-size="16" font-weight="700" fill="${G1}">판정한 비율(%)</text>`;
axesSvg += `<text x="18" y="${AM.t + plotH / 2}" text-anchor="middle" font-size="16" font-weight="700" fill="${G1}" transform="rotate(-90 18 ${AM.t + plotH / 2})">판정한 것 중 정확도(%)</text>`;
const axesHtml = `<div id="fig">${axesSvg}</div>`;

// ── 4. 활동 6 작은 그림 ──
const leafHtml = `<div id="fig"><svg width="72" height="72" viewBox="0 0 24 24" fill="#F2D46B" stroke="#8A6D1F" stroke-width="1.4" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.3C15.5 5 17 4.5 20 3c-1 1.5-1.5 6.5-3 9.5A7 7 0 0 1 11 20Z"/><path d="M2 21c0-3 1.85-5.4 5.08-6" fill="none"/></svg></div>`;
const soil = (drops) => `<div id="fig"><svg width="72" height="72" viewBox="0 0 24 24"><path d="M3 21h18M3 21c0-3 2-6 9-6s9 3 9 6" fill="#8B5A2B" stroke="#5C3A17" stroke-width="1.2"/>${
  // 방울 중심을 흙 가운데(12)에 맞춰 간격 7로 늘어놓는다. 경로 중심이 12*.55=6.6 이라 translate = 중심-6.6.
  // (예전 4+i*6.2 는 셋째 방울이 x 26.3 까지 가 viewBox 24 밖으로 잘렸고, 한 방울짜리도 왼쪽으로 치우쳤다)
  [...Array(drops).keys()].map((k) => `<path transform="translate(${(12 + (k - (drops - 1) / 2) * 7 - 6.6).toFixed(2)},3) scale(.55)" d="M12 2s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11Z" fill="#4A90E2" stroke="#2B5FA8" stroke-width="1.4"/>`).join("")
}</svg></div>`;

// ── 5. 활동 첫머리용 작은 아이콘(활동 1~5) ──
const iconHtml = (k) => `<div id="fig">${icon(k, 64)}</div>`;

const jobs = [
  ["map.png", mapHtml], ["url.png", urlHtml], ["loop.png", loopHtml], ["axes.png", axesHtml],
  ["leaf.png", leafHtml], ["soil-wet.png", soil(3)], ["soil-ok.png", soil(1)], ["soil-dry.png", soil(0)],
  ["icon-weather.png", iconHtml("weather")], ["icon-ai.png", iconHtml("ai")],
  ["icon-sensor.png", iconHtml("sensor")], ["icon-camera.png", iconHtml("camera")],
  ["icon-rule.png", iconHtml("rule")],
];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 2 });
for (const [name, raw] of jobs) {
  const html = raw.replace(/ · /g, "\u00A0· ");   // 가운뎃점이 줄 맨 앞에 오지 않게
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}</style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  // 그림 상자 밖으로 삐져나간 요소(잘림)가 있으면 멈춘다 — soil-wet 셋째 방울 잘림이 이 검사가 없어 그대로 나갔다
  const out = await page.evaluate(() => {
    const b = document.querySelector("#fig").getBoundingClientRect();
    return [...document.querySelectorAll("#fig *")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width && r.height && (r.left < b.left - 0.5 || r.top < b.top - 0.5 || r.right > b.right + 0.5 || r.bottom > b.bottom + 0.5);
    }).map((el) => el.tagName + " " + (el.textContent || "").trim().slice(0, 40));
  });
  if (out.length) throw new Error(`${name}: 그림 밖으로 나간 요소 ${out.length}개 — ${out.slice(0, 3).join(" | ")}`);
  await page.locator("#fig").screenshot({ path: path.join(OUT, name), omitBackground: false });
  console.log("wrote", path.relative(ROOT, path.join(OUT, name)));
}
await browser.close();
