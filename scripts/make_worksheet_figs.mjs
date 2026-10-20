// scripts/make_worksheet_figs.mjs
//
// 활동지(scripts/make_worksheet.py)에 들어가는 그림을 만든다. 덱과 같은 서체(Paperlogy)로
// HTML 을 그려 Playwright chromium 으로 PNG 를 뜬다.
//
//   node scripts/make_worksheet_figs.mjs        → docs/worksheet-img/*.png
//
// 그림:
//   map.png     오늘의 지도 · 네 가지 기술 상자(빈 라벨) → 캡스톤. 슬라이드 3·4 의 구조.
//               위 칸 4개, 아래 줄에 결과 상자(2행 구성). 기술 이름 쓰는 줄이 인쇄 3cm 이상 되도록
//               결과 상자를 같은 줄에서 빼 위 칸 4개가 폭을 다 나눠 갖게 한다(FIX-SPEC r2 §2-SHEET-13).
//   url.png     요청 URL 해부 · 진짜 주소 위에 네 부위를 색 밑줄·번호로 표시.
//   loop.png    오늘의 순환도 · 보드 → DB → 앱 → 모델 → 규칙 → 보드. 화살표마다 빈 칸.
//               빈 칸은 인쇄 16.8cm 배치 기준 34×10mm 이상·글자 9.5pt 이상(FIX-SPEC r2 §2-SHEET-4).
//   axes.png    빈 좌표축 · 가로 "판정한 비율(%)", 세로 "판정한 것 중 정확도(%)". 점은 학생이 손으로 찍는다.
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
// 인쇄 폭 16.8cm / 1000px: 번호·칸 이름 20px = 9.52pt.
const mapHtml = `<div id="fig" style="width:1000px;">
  <div style="display:flex;align-items:stretch;gap:8px;">
    ${["weather", "ai", "sensor", "camera"].map((k, i) => `
    <div style="flex:1;border:2px solid ${G1};border-radius:14px;padding:20px 8px 16px;background:#fff;">
      <div style="display:flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;">
        <span style="width:30px;height:30px;border-radius:7px;background:${G1};color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;">${i + 1}</span>
        ${icon(k, 24)}
        <span style="font-size:20px;color:${GREY};font-weight:600;white-space:nowrap;">STEP ${i + 1}</span>
      </div>
      <div style="margin-top:18px;height:70px;border-bottom:1.5px solid ${INK};"></div>
      <div style="font-size:20px;color:${GREY};margin-top:5px;text-align:center;">기술 이름</div>
    </div>
    ${i < 3 ? `<span style="display:flex;align-items:center;font-size:20px;color:${G1};font-weight:700;">+</span>` : ""}`).join("")}
  </div>
  <div style="display:flex;justify-content:center;align-items:center;gap:10px;margin-top:12px;">
    <span style="font-size:24px;color:${G1};font-weight:800;">↓</span>
    <div style="flex:0 0 620px;border:2px solid ${G1};border-radius:14px;padding:12px 16px 10px;background:#E8F3EC;text-align:center;">
      <div style="font-size:20px;color:${GREY};font-weight:600;line-height:1.3;">네 개를 다 연결하면 열리는 마지막 활동</div>
      <div style="margin-top:12px;height:50px;border-bottom:1.5px solid ${INK};"></div>
    </div>
  </div>
</div>`;

// ── 2. 요청 URL 해부 ──
// 인쇄 pt = CSS px × (인쇄 폭 cm / #fig 폭 CSS px) × 72 / 2.54.
// deviceScaleFactor=2는 글자와 이미지 폭을 함께 두 배로 만들어 이 비율은 같다.
// URL: 1180px → 16.8cm. 24px = 9.69pt. 주소 순서를 유지하며 두 줄로 배치한다.
const seg = (t, c, n) =>
  `<span style="position:relative;display:inline-block;border-bottom:5px solid ${c};padding-bottom:2px;margin:0 1px;">${t}<span style="position:absolute;left:0;right:0;top:100%;margin-top:6px;text-align:center;font-family:'Paperlogy',sans-serif;font-size:24px;font-weight:800;color:${c};">${n}</span></span>`;
const urlHtml = `<div id="fig" style="width:1180px;padding:12px 12px 52px;">
  <div style="font-family:Menlo,monospace;font-size:24px;letter-spacing:-0.2px;white-space:nowrap;line-height:1.3;">
    <div style="padding-bottom:52px;">${seg("https", "#C0392B", "①")}<span style="color:${GREY}">://</span>${seg("apis.data.go.kr", "#2C5F2D", "②")}<span style="color:${GREY}">/1360000/VilageFcstInfoService_2.0/</span></div>
    <div>${seg("getUltraSrtNcst", "#B45309", "③")}${seg("?", "#4A6FA5", "④")}<span style="color:${GREY}">serviceKey=…</span></div>
  </div>
</div>`;
// 활동지용: 같은 주소를 밑줄·번호 없이(정답이 드러나지 않게). 밑줄 그림(url.png)은 답지에만 싣는다.
const urlPlainHtml = `<div id="fig" style="width:1180px;padding:12px;">
  <div style="font-family:Menlo,monospace;font-size:24px;letter-spacing:-0.2px;white-space:nowrap;line-height:1.6;">
    <div>https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/</div>
    <div>getUltraSrtNcst?serviceKey=…</div>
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
// 인쇄 폭 16.8cm / 바깥 여백 포함 1412px: 26px = 8.77pt, 30px = 10.12pt.
// 노드, 빈 칸, 화살표 경로를 따로 지정해 테두리와 화살촉 사이 여백을 확보한다.
const W = 1400, H = 1460, cx = W / 2;
const NODE_W = 360, NODE_H = 190, BOX_W = 360, BOX_H = 120, BOX_FONT = 30;
const pos = [[700, 180], [1100, 520], [1000, 1100], [400, 1100], [300, 520]];
const boxes = [[1120, 200], [1180, 820], [700, 1350], [220, 820], [280, 200]];
// 화살촉은 경로 끝에서 약 4px 더 나간다. 노드와도 최소 15px 떨어뜨린다.
const routes = [
  "895,280 1020,405",
  "1100,635 900,700 900,940 1000,985",
  "805,1100 595,1100",
  "400,985 500,940 500,700 300,635",
  "380,405 505,280",
];
let loopSvg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="font-family:'Paperlogy',sans-serif;">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="11" markerHeight="11" orient="auto"><path d="M0 0L10 5L0 10z" fill="${G1}"/></marker></defs>`;
for (let i = 0; i < nodes.length; i++) {
  loopSvg += `<polyline points="${routes[i]}" fill="none" stroke="${G1}" stroke-width="4" stroke-linejoin="round" marker-end="url(#ar)"/>`;
  const [bx, by] = boxes[i];
  loopSvg += `<rect x="${bx - BOX_W / 2}" y="${by - BOX_H / 2}" width="${BOX_W}" height="${BOX_H}" rx="8" fill="#fff" stroke="${GREY}" stroke-dasharray="6 4" stroke-width="2"/>`;
  loopSvg += `<text x="${bx}" y="${by + 11}" text-anchor="middle" font-size="${BOX_FONT}" fill="${GREY}">무엇이 흐르나?</text>`;
}
for (let i = 0; i < nodes.length; i++) {
  const [x, y] = pos[i], [k, t, s] = nodes[i];
  loopSvg += `<g transform="translate(${x - NODE_W / 2},${y - NODE_H / 2})"><rect width="${NODE_W}" height="${NODE_H}" rx="22" fill="${i === 0 ? "#E8F3EC" : "#fff"}" stroke="${G1}" stroke-width="3.5"/>
    <g transform="translate(${(NODE_W - 44) / 2},20)">${icon(k, 44).replace("<svg ", `<svg x="0" y="0" `)}</g>
    <text x="${NODE_W / 2}" y="112" text-anchor="middle" font-size="32" font-weight="800" fill="${G1}">${t}</text>
    <text x="${NODE_W / 2}" y="158" text-anchor="middle" font-size="26" fill="${GREY}">${s}</text></g>`;
}
loopSvg += `<text x="${cx}" y="650" text-anchor="middle" font-size="30" font-weight="700" fill="${G1}">닫힌 루프</text>
<text x="${cx}" y="700" text-anchor="middle" font-size="26" fill="${GREY}"><tspan x="${cx}">규칙이 보드를 움직이면,</tspan><tspan x="${cx}" dy="40">센서가 그 결과를 다시 잽니다</tspan></text></svg>`;
const loopHtml = `<div id="fig">${loopSvg}</div>`;

// ── 3-1. 빈 좌표축(활동 2 한 걸음 더 ④) ──
// 판단보류 기준 5개를 손으로 찍는 그래프. 점은 넣지 않는다(학생이 직접 찍는다).
// 인쇄 폭 11.2cm / 여백 포함 772px: 눈금 23px = 9.48pt, 축 제목 28px = 11.54pt.
// 축은 0부터 둔다(자르면 변화가 과장됨). 점이 몰리는 80~100에만 옅은 5% 보조선을 넣는다.
const AX = 760, AY = 700, AM = { l: 112, r: 40, t: 32, b: 100 };
const plotW = AX - AM.l - AM.r, plotH = AY - AM.t - AM.b;
const ax0 = AM.l, ay0 = AM.t + plotH;
let axesSvg = `<svg width="${AX}" height="${AY}" viewBox="0 0 ${AX} ${AY}" xmlns="http://www.w3.org/2000/svg" style="font-family:'Paperlogy',sans-serif;">`;
for (const v of [85, 90, 95]) {
  const gx = ax0 + (v / 100) * plotW, gy = ay0 - (v / 100) * plotH;
  axesSvg += `<line x1="${gx}" y1="${AM.t}" x2="${gx}" y2="${ay0}" stroke="#E2E2E2" stroke-width="1" stroke-dasharray="5 4"/>`;
  axesSvg += `<line x1="${ax0}" y1="${gy}" x2="${AM.l + plotW}" y2="${gy}" stroke="#E2E2E2" stroke-width="1" stroke-dasharray="5 4"/>`;
}
for (let v = 0; v <= 100; v += 20) {
  const gx = ax0 + (v / 100) * plotW, gy = ay0 - (v / 100) * plotH;
  axesSvg += `<line x1="${gx}" y1="${AM.t}" x2="${gx}" y2="${ay0}" stroke="#DDD" stroke-width="1"/>`;
  axesSvg += `<line x1="${ax0}" y1="${gy}" x2="${AM.l + plotW}" y2="${gy}" stroke="#DDD" stroke-width="1"/>`;
  axesSvg += `<text x="${gx}" y="${ay0 + 32}" text-anchor="middle" font-size="23" fill="${GREY}">${v}</text>`;
  axesSvg += `<text x="${ax0 - 10}" y="${gy + 8}" text-anchor="end" font-size="23" fill="${GREY}">${v}</text>`;
}
axesSvg += `<line x1="${ax0}" y1="${AM.t}" x2="${ax0}" y2="${ay0}" stroke="${INK}" stroke-width="2"/>`;
axesSvg += `<line x1="${ax0}" y1="${ay0}" x2="${AM.l + plotW}" y2="${ay0}" stroke="${INK}" stroke-width="2"/>`;
axesSvg += `<text x="${ax0 + plotW / 2}" y="${AY - 14}" text-anchor="middle" font-size="28" font-weight="700" fill="${G1}">판정한 비율(%)</text>`;
axesSvg += `<text x="30" y="${AM.t + plotH / 2}" text-anchor="middle" font-size="28" font-weight="700" fill="${G1}" transform="rotate(-90 30 ${AM.t + plotH / 2})">판정한 것 중 정확도(%)</text>`;
axesSvg += `</svg>`;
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
  ["map.png", mapHtml], ["url.png", urlHtml], ["url-plain.png", urlPlainHtml], ["loop.png", loopHtml], ["axes.png", axesHtml],
  ["leaf.png", leafHtml], ["soil-wet.png", soil(3)], ["soil-ok.png", soil(1)], ["soil-dry.png", soil(0)],
  ["icon-weather.png", iconHtml("weather")], ["icon-ai.png", iconHtml("ai")],
  ["icon-sensor.png", iconHtml("sensor")], ["icon-camera.png", iconHtml("camera")],
  ["icon-rule.png", iconHtml("rule")],
];
// 인자로 이름을 주면 그 그림만 다시 뜬다(예: node scripts/make_worksheet_figs.mjs axes.png). 없으면 모두.
const only = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 2 });
for (const [name, raw] of jobs.filter(([n]) => !only.length || only.includes(n))) {
  const html = raw.replace(/ · /g, "\u00A0· ");   // 가운뎃점이 줄 맨 앞에 오지 않게
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}</style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  // 그림 상자 밖으로 삐져나간 요소(잘림)가 있으면 멈춘다 · soil-wet 셋째 방울 잘림이 이 검사가 없어 그대로 나갔다
  const out = await page.evaluate(() => {
    const b = document.querySelector("#fig").getBoundingClientRect();
    return [...document.querySelectorAll("#fig *")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width && r.height && (r.left < b.left - 0.5 || r.top < b.top - 0.5 || r.right > b.right + 0.5 || r.bottom > b.bottom + 0.5);
    }).map((el) => el.tagName + " " + (el.textContent || "").trim().slice(0, 40));
  });
  if (out.length) throw new Error(`${name}: 그림 밖으로 나간 요소 ${out.length}개 · ${out.slice(0, 3).join(" | ")}`);
  await page.locator("#fig").screenshot({ path: path.join(OUT, name), omitBackground: false });
  console.log("wrote", path.relative(ROOT, path.join(OUT, name)));
}
await browser.close();
