// scripts/make_worksheet_figs.mjs
//
// 활동지(scripts/make_worksheet.py)에 들어가는 그림을 만든다. 덱과 같은 서체(Paperlogy)로
// HTML 을 그려 Playwright chromium 으로 PNG 를 뜬다.
//
//   node scripts/make_worksheet_figs.mjs        → docs/worksheet-img/*.png
//
// 그림:
//   url.png     요청 URL 해부 · 진짜 주소 위에 네 부위를 색 밑줄·번호로 표시.
//   axes.png    빈 좌표축 · 가로 "판정한 비율(%)", 세로 "판정한 것 중 정확도(%)". 점은 학생이 손으로 찍는다.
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
  rule: `<path d="M4 6h16M4 12h10M4 18h6"/><path d="m16 16 2 2 4-4"/>`,
};
const icon = (k, size = 28, color = G1) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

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

// ── 3. 빈 좌표축(활동 1 한 걸음 더 ④) ──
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

// ── 4. 활동 첫머리용 작은 아이콘(활동 1~5) ──
const iconHtml = (k) => `<div id="fig">${icon(k, 64)}</div>`;

const jobs = [
  ["url.png", urlHtml], ["url-plain.png", urlPlainHtml], ["axes.png", axesHtml],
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
