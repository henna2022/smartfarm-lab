// scripts/make_guide_figs.mjs
//
// 교안·사용설명서·활동지가 공유하는 그림 13장을 만든다 (SPEC §5, 담당: FIG).
// scripts/make_worksheet_figs.mjs 를 본보기로 삼아 HTML 을 그려 Playwright chromium 으로
// PNG 를 뜬다 (Paperlogy 서체, lucide 계열 선 아이콘, deviceScaleFactor 2, 흰 배경).
//
//   node scripts/make_guide_figs.mjs   →   docs/guide-img/*.png  (+ .done)
//
// 그림 속 사실의 출처(지어내지 않음):
//   - scripts/make_guideline.py sec3   사전 준비 체크리스트 (전날까지/수업 직전)
//   - scripts/make_guideline.py sec10  "수업 후 체크" 목록
//   - scripts/make_guideline.py sec11  트러블슈팅: 증상으로 찾기
//   - scripts/make_guideline.py GLOSSARY (홀드아웃·과적합·전이학습·혼동행렬·판단보류·폴링 등)
//   - scripts/make_guideline.py sec4   수업 타임라인 구간표 (150분, 구간별 분)
//   - app/control/auto/page.tsx ruleText · lib/automation.ts AUTO_DEFAULTS  STEP 4 규칙 세 줄
//   - 덱 30장 SQL 문장 원문
// 총 수업 시간(합계)은 어디에도 쓰지 않는다 (SPEC §1-2).

import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs", "guide-img");
const FONTS = path.join(ROOT, "deck", "assets", "fonts");
fs.mkdirSync(OUT, { recursive: true });

// ── 팔레트 (SPEC §4) ──
const G1 = "#0F4636", G2 = "#2D7A5F", G3 = "#4ECAA0", G4 = "#A8E6C7", G5 = "#E8F8F0";
const PAPER = "#FAFAF7", INK = "#1A1A1A", GREY = "#474747";
const WARN_INK = "#8A3D06", WARN_BG = "#F2DEAC";
const CODE_BG = "#0F4636", CODE_FG = "#FDE68A";

const fontCss = `
@font-face{font-family:'Paperlogy';src:url('${pathToFileURL(path.join(FONTS, "Paperlogy-4Regular.ttf")).href}') format('truetype');font-weight:400}
@font-face{font-family:'Paperlogy';src:url('${pathToFileURL(path.join(FONTS, "Paperlogy-6SemiBold.ttf")).href}') format('truetype');font-weight:600}
@font-face{font-family:'Paperlogy';src:url('${pathToFileURL(path.join(FONTS, "Paperlogy-7Bold.ttf")).href}') format('truetype');font-weight:700}
@font-face{font-family:'Paperlogy';src:url('${pathToFileURL(path.join(FONTS, "Paperlogy-8ExtraBold.ttf")).href}') format('truetype');font-weight:800}
*{box-sizing:border-box} body{margin:0;background:#fff;font-family:'Paperlogy',sans-serif;color:${INK}}
#fig{display:inline-block;padding:10px;background:#fff}
#fig div,#fig span,#fig li{text-wrap:balance}  /* 좁은 카드 제목이 「두기」「학습」 같은 한두 글자 꼬리를 남기지 않게 줄 길이를 고르게 */
.mono{font-family:'SF Mono',SFMono-Regular,Menlo,Consolas,monospace;}
`;

// ── 아이콘: 선으로 그린 SVG, lucide 계열 (일부는 make_worksheet_figs.mjs 와 동일 경로 재사용) ──
const ICON = {
  wrench: `<path d="M14.7 6.3a5 5 0 0 0-6.4 6.4L3 18a2.1 2.1 0 0 0 3 3l5.3-5.3a5 5 0 0 0 6.4-6.4l-3 3-3-3 3-3Z"/>`,
  weather: `<path d="M12 2v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m19.1 4.9-1.4 1.4"/><path d="M15.9 9.1A5 5 0 1 0 8 12"/><path d="M13 22H7a4 4 0 0 1-.8-7.9A5.5 5.5 0 0 1 17 16h.5a3 3 0 0 1 0 6H13Z"/>`,
  ai: `<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="M5 12s2.5-4 7-4 7 4 7 4-2.5 4-7 4-7-4-7-4Z"/>`,
  sensor: `<path d="M14 4v10.5a4 4 0 1 1-4 0V4a2 2 0 1 1 4 0Z"/><path d="M12 9v6"/>`,
  camera: `<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3"/>`,
  board: `<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/>`,
  db: `<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>`,
  monitor: `<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>`,
  cloud: `<path d="M17.5 19H7a5 5 0 0 1-1-9.9 6 6 0 0 1 11.6-2A4.5 4.5 0 0 1 17.5 19Z"/>`,
  bulb: `<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6.5 6.5 0 0 0-3.8 11.8c.5.4.8 1 .8 1.7v.5h6v-.5c0-.7.3-1.3.8-1.7A6.5 6.5 0 0 0 12 3Z"/>`,
  refresh: `<path d="M20 11A8 8 0 1 0 18.6 16"/><path d="M20 5v6h-6"/>`,
  user: `<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>`,
  check: `<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.5 2.5 5-6"/>`,
  help: `<circle cx="12" cy="12" r="9"/><path d="M9.3 9a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2-2.6 3.6"/><path d="M12 17h.01"/>`,
  alert: `<path d="M12 3 2 20h20L12 3Z"/><path d="M12 9.5v4.5"/><path d="M12 17h.01"/>`,
  wifiOff: `<path d="M2 8.5a15 15 0 0 1 6.3-3.4"/><path d="M21.9 8.5a15 15 0 0 0-4.2-2.6"/><path d="M5 12.3a10 10 0 0 1 3.6-2"/><path d="M15.4 10.3a10 10 0 0 1 3.4 2"/><path d="M8.5 16a5 5 0 0 1 4-1.8"/><circle cx="12" cy="19.5" r="1" fill="currentColor" stroke="none"/><line x1="2" y1="2" x2="22" y2="22"/>`,
  images: `<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="10" r="1.6"/><path d="m4 18 5-5 3 3 4-5 4 5"/>`,
  lock: `<rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>`,
  target: `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>`,
  clipboard: `<rect x="7" y="3" width="10" height="4" rx="1"/><path d="M7 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1"/><path d="M9 12h6M9 16h5M9 8.5h2.5"/>`,
  eye: `<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>`,
  sun: `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`,
  droplet: `<path d="M12 2.5s6.5 7.6 6.5 12a6.5 6.5 0 0 1-13 0c0-4.4 6.5-12 6.5-12Z"/>`,
  humidity: `<path d="M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z"/><path d="M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97"/>`,
};
const icon = (k, size = 28, color = G1, sw = 1.8) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

// 톱니(설정/기술) 아이콘: 정해진 lucide 경로 대신 각도 계산으로 생성한다
function gearIcon(size = 28, color = G1, teeth = 8) {
  const r1 = 7.2, r2 = 9.6, cx = 12, cy = 12;
  let ticks = "";
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * 2 * Math.PI;
    const x1 = (cx + r1 * Math.cos(a)).toFixed(2), y1 = (cy + r1 * Math.sin(a)).toFixed(2);
    const x2 = (cx + r2 * Math.cos(a)).toFixed(2), y2 = (cy + r2 * Math.sin(a)).toFixed(2);
    ticks += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round">${ticks}<circle cx="12" cy="12" r="5.4"/><circle cx="12" cy="12" r="1.5" fill="${color}" stroke="none"/></svg>`;
}

// 잎 아이콘: 건강(단색) · 병해(반점 텍스처 — 색조 하나에 기대지 않음)
const leafHealthy = (size = 26) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><path d="M11 20A7 7 0 0 1 9.8 6.3C15.5 5 17 4.5 20 3c-1 1.5-1.5 6.5-3 9.5A7 7 0 0 1 11 20Z" fill="${G4}" stroke="${G1}" stroke-width="1.4"/></svg>`;
const leafSick = (size = 26) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><path d="M11 20A7 7 0 0 1 9.8 6.3C15.5 5 17 4.5 20 3c-1 1.5-1.5 6.5-3 9.5A7 7 0 0 1 11 20Z" fill="#DCCFA8" stroke="${WARN_INK}" stroke-width="1.4" stroke-dasharray="2.5 2"/><circle cx="13.2" cy="8.8" r="1.05" fill="${WARN_INK}"/><circle cx="10.6" cy="12.6" r="0.95" fill="${WARN_INK}"/><circle cx="14.3" cy="14.2" r="0.85" fill="${WARN_INK}"/></svg>`;

// 화분 + 토양수분 프로브(두 날): desk.png 전용
const plantIcon = (size = 30, color = G1) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
  <path d="M7 10h10l-1.3 9a1.4 1.4 0 0 1-1.4 1.2h-4.6A1.4 1.4 0 0 1 8.3 19L7 10Z"/>
  <path d="M12 10V6" /><path d="M12 6c-1.7 0-3-1.2-3-2.8 2.2 0 3 1.5 3 2.8Z" fill="${G4}"/>
  <path d="M9.6 10.3v3M14.4 10.3v3" stroke-width="1.4"/>
</svg>`;
// 물통 + 호스: desk.png 전용
const hoseIcon = (size = 30, color = G1) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
  <path d="M5 8h6l-1 10.3a1.1 1.1 0 0 1-1.1 1H7.1a1.1 1.1 0 0 1-1.1-1L5 8Z"/>
  <path d="M5 8h6"/><path d="M11 12c3.2 0 5.4 2 6.6 6" />
</svg>`;

const esc = (s) => String(s).replace(/</g, "&lt;").replace(/>/g, "&gt;");

// 흑백에서도 갈리도록: 카드는 테두리보다 배경 틴트 위주. 강조만 진한 채움 + 굵기.
const card = (inner, { bg = "#fff", pad = "18px 16px" } = {}) =>
  `<div style="flex:1;min-width:0;border-radius:14px;background:${bg};padding:${pad};display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px;">${inner}</div>`;

// ============================================================
// 1. journey.png — 그림으로 보는 오늘 수업 (SPEC §5, §4 수업 타임라인 표)
// ============================================================
function journeyHtml() {
  // 시간 비중(%): scripts/make_guideline.py sec4 비중표(수업 시간은 선생님마다 달라 분·시각은 쓰지 않는다). 기울어진 글자 대신 위→아래 가로 막대로 쌓는다.
  const LABEL = 27, VALUE = 27, FOOT = 25;
  const BARMAX = 640, ROWH = 42, GAP = 18;
  const segs = [["도입 · 접속",5],["STEP 1 날씨",5],["STEP 2 잎 모델",30],
    ["STEP 2 딸기 · 카메라 판정",10],["STEP 3 실물 보드",20],["STEP 4 자동화",10],
    ["AI 성능 대결",5],["골든벨 · 마무리",5],["휴식 · 여유",10]];
  const max = Math.max(...segs.map((s) => s[1]));
  const scale = BARMAX / max;
  const rows = segs.map(([name, min], i) => {
    const isPrep = name === "휴식 · 여유";
    const w = Math.round(min * scale);
    return `
      <div style="text-align:right;white-space:nowrap;font:700 ${LABEL}px 'Paperlogy';color:${INK};">${name}</div>
      <div style="width:${BARMAX}px;height:${ROWH}px;background:#fff;border-radius:6px;">
        <div style="width:${w}px;height:100%;border-radius:6px;box-sizing:border-box;
          background:${isPrep ? G5 : G2};${isPrep ? `border:2px dashed ${G1};` : ""}"></div>
      </div>
      <div style="white-space:nowrap;font:700 ${VALUE}px 'Paperlogy';color:${INK};">약 ${min}%</div>`;
  }).join("");
  return `<div id="fig">
    <div style="display:grid;grid-template-columns:max-content ${BARMAX}px max-content;column-gap:22px;row-gap:${GAP}px;align-items:center;">
      ${rows}
    </div>
    <div style="font:500 ${FOOT}px 'Paperlogy';color:${GREY};margin-top:24px;">구간별 시간 비중 · 회차 길이에 맞춰 같은 비율로 나눔</div>
  </div>`;
}


// ============================================================
// 2. dataflow.png — 데이터가 흐르는 길
// ============================================================
function dataflowHtml() {
  const W = 1200, LABEL = 26, SMALL = 24, ICONSZ = 34, BADGE = 30;
  const badge = (n) => `<span style="width:${BADGE}px;height:${BADGE}px;border-radius:50%;background:${G1};color:#fff;display:inline-flex;align-items:center;justify-content:center;font:800 ${Math.round(BADGE * 0.52)}px 'Paperlogy';flex:none;">${n}</span>`;
  const arrow = () => `<div style="flex:none;align-self:center;font:800 ${Math.round(ICONSZ * 0.9)}px 'Paperlogy';color:${G1};padding:0 12px;">→</div>`;
  const node = (n, ic, title, sub, bg = "#fff") => `<div style="flex:1;min-width:0;background:${bg};border:2px solid ${bg === "#fff" ? G2 : G4};border-radius:14px;padding:26px 16px;display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center;">
    <div style="display:flex;align-items:center;gap:8px;">${badge(n)}${icon(ic, ICONSZ, G1)}</div>
    <div style="font:700 ${LABEL}px/1.4 'Paperlogy';color:${INK};word-break:keep-all;">${title}</div>
    ${sub ? `<div style="font:500 ${SMALL}px/1.5 'Paperlogy';color:${GREY};word-break:keep-all;">${sub}</div>` : ""}
  </div>`;

  const row1 = `<div style="display:flex;align-items:stretch;gap:0;width:${W - 32}px;">
    ${node(1, "board", "보드", "온도 · 습도 · 흙 수분 · 밝기", G5)}${arrow()}
    ${node(2, "cloud", "인터넷", "", "#fff")}${arrow()}
    ${node(3, "db", "클라우드 데이터베이스", "측정값이 표에 쌓임", G5)}${arrow()}
    ${node(4, "monitor", "학생 PC 화면", "표 · 그래프", G5)}
  </div>`;

  const row2 = `<div style="display:flex;align-items:stretch;gap:0;width:${W - 32}px;">
    ${node(1, "bulb", "화면 버튼 클릭", "예: 「LED 켜기」", G5)}${arrow()}
    ${node(2, "db", "데이터 표의 명령 칸", "값이 바뀜", "#fff")}${arrow()}
    ${node(3, "board", "보드가 읽어서 실행", "LED · 환기팬 · 물펌프", G5)}
  </div>`;

  return `<div id="fig" style="width:${W}px;padding:24px 16px;">
    <div style="font:700 ${SMALL}px 'Paperlogy';color:${G2};margin-bottom:18px;">가는 길 (측정값)</div>
    ${row1}
    <div style="font:700 ${SMALL}px 'Paperlogy';color:${G2};margin-top:40px;margin-bottom:32px;">오는 길 (명령)</div>
    ${row2}
    <div style="font:500 ${SMALL}px/1.5 'Paperlogy';color:${GREY};margin-top:32px;">
      보드가 보낸 값은 보통 10초 안팎에 화면에 닿음
    </div>
  </div>`;
}

// ============================================================
// 3. desk.png — 책상 위 구성
// ============================================================
function deskHtml() {
  // 부품: deck/slides.dc.html:189-232; 책상/배선: make_guideline.py:1074,1081,1159-1162.
  // 선은 기능적 연결을 나타내며 실제 제품의 부품 위치·축척을 재현하지 않는다.
  const label = (x,y,t,size=24) => `<text x="${x}" y="${y}" font-size="${size}" fill="${INK}">${t}</text>`;
  const part = (ic,x,y,size=42) => `<g transform="translate(${x},${y})">${icon(ic,size)}</g>`;
  return `<div id="fig" style="width:1100px;word-break:keep-all;hyphens:none;">
    <svg width="1080" height="700" viewBox="0 0 1080 700" style="font-family:Paperlogy">
      <rect x="8" y="15" width="1064" height="670" rx="30" fill="${PAPER}" stroke="${GREY}"/>
      <rect x="50" y="55" width="230" height="130" rx="8" fill="${G5}" stroke="${G1}"/>
      ${part('monitor',65,75,54)}${label(135,113,'학생 PC')}
      <path d="M80 185V210H250" fill="none" stroke="${G1}" stroke-width="3"/>
      ${label(80,248,'USB 연결')}
      ${part('camera',265,185,48)}${label(325,210,'웹캠')}${label(325,241,'NC-150')}
      ${part('cloud',725,45,50)}${label(790,80,'인터넷')}
      <path d="M750 105V155H700V290" fill="none" stroke="${G1}" stroke-width="3" stroke-dasharray="7 6"/>
      ${label(722,235,'WiFi 연결')}
      <rect x="510" y="290" width="250" height="155" rx="12" fill="${G4}" stroke="${G1}"/>
      ${part('board',530,310,48)}${label(585,337,'스마트팜 보드')}
      <rect x="545" y="372" width="180" height="44" rx="3" fill="#fff" stroke="${GREY}" stroke-dasharray="4 3"/>
      ${label(563,404,'esp32-07',27)}
      <path d="M670 290V220H650 M620 290V208H546 M760 340H815 M760 395H815 M580 445V535 M510 390H200V455" fill="none" stroke="${G1}" stroke-width="2"/>
      ${part('bulb',633,180,34)}${label(618,172,'LED')}
      ${part('refresh',525,160)}${label(510,150,'환기팬')}
      ${part('sensor',820,313)}${label(870,340,'온습도 센서')}
      ${part('monitor',820,374)}${label(875,403,'LCD')}
      <path d="M760 440H815" fill="none" stroke="${G1}" stroke-width="2"/>
      ${part('sun',820,423)}${label(870,452,'조도센서')}
      <circle cx="200" cy="545" r="73" fill="${G5}" stroke="${G1}" stroke-width="2"/>
      <path d="M193 455V500 M207 455V500 M193 455H207" stroke="${G1}" stroke-width="5" stroke-linecap="square"/>
      ${label(215,440,'흙 수분 센서')}${label(170,553,'화분')}
      <rect x="525" y="535" width="125" height="80" rx="18" fill="${G5}" stroke="${G1}"/>
      ${label(547,582,'물펌프')}
      <circle cx="900" cy="560" r="60" fill="${G5}" stroke="${G1}" stroke-width="2"/>
      ${label(870,568,'물통')}
      <path d="M840 570H650 M525 570H275" fill="none" stroke="${G2}" stroke-width="7"/>
      <path d="m730 562 -12 8 12 8 m-330 -16 -12 8 12 8" fill="none" stroke="${G1}" stroke-width="2"/>
      ${label(700,615,'호스')}${label(340,615,'호스')}
      ${label(45,657,'위에서 본 연결 배치도 · 부품 위치와 크기는 설명용',23)}
    </svg>
  </div>`;
}


// ============================================================
// 4. room.png — 방 번호 = 보드 스티커 번호
// ============================================================
function roomHtml() {
  const W = 1000, LABEL = 26, SMALL = 24, ICONSZ = 40, MY_ROOM = 7;
  const nums = Array.from({ length: 15 }, (_, i) => i + 1);
  const grid = nums.map((n) => {
    const hot = n === MY_ROOM;
    return `<div style="width:56px;height:56px;border-radius:10px;display:flex;align-items:center;justify-content:center;
      font:${hot ? 800 : 600} ${LABEL}px 'Paperlogy';
      background:${hot ? G1 : "#fff"};color:${hot ? "#fff" : INK};
      border:${hot ? "none" : `1.5px solid ${G4}`};">${n}</div>`;
  }).join("");

  return `<div id="fig" style="width:${W}px;">
    <div style="display:flex;align-items:center;gap:26px;">
      <div style="display:flex;flex-direction:column;align-items:center;gap:10px;">
        ${icon("board", ICONSZ, G1)}
        <div style="border:2px dashed ${G2};border-radius:8px;padding:6px 14px;font:800 ${LABEL}px 'Paperlogy';color:${G1};">esp32-07</div>
        <div style="font:500 ${SMALL}px 'Paperlogy';color:${GREY};">책상 위 보드 스티커</div>
      </div>
      <div style="font:800 ${Math.round(ICONSZ * 0.85)}px 'Paperlogy';color:${G1};">→</div>
      <div>
        <div style="display:grid;grid-template-columns:repeat(5,56px);gap:8px;">${grid}</div>
        <div style="font:500 ${SMALL}px 'Paperlogy';color:${GREY};margin-top:10px;">화면의 방 번호 버튼(1~15)</div>
      </div>
    </div>
    <div style="font:600 ${SMALL}px 'Paperlogy';color:${G1};margin-top:18px;">스티커 끝 숫자 = 내 방 번호</div>
  </div>`;
}

// ============================================================
// 5. ai-flow.png — AI를 가르치는 다섯 단계
// ============================================================
function aiFlowHtml() {
  const W = 1300, LABEL = 27, SMALL = 25, ICONSZ = 32, BADGE = 34;
  const steps = [
    { n: "①", ic: "images", t: "사진 모으기", s: "견본 사진 + 내가 찍은 사진" },
    { n: "②", ic: "lock", t: "검증·시험 사진 떼어 두기", s: "학습 · 검증 · 시험 세 묶음" },
    { n: "③", ic: "refresh", t: "공부시키기", s: "<span style='white-space:nowrap'>epoch 되풀이</span> · 검증 점수" },
    { n: "④", ic: "target", t: "처음 보는 사진으로 시험", s: "시험 정확도(홀드아웃)" },
    { n: "⑤", ic: "clipboard", t: "성적표 읽기", s: "혼동행렬" },
  ];
  const boxes = steps.map((s, i) => `
    ${card(`
      <span style="width:${BADGE}px;height:${BADGE}px;border-radius:50%;background:${G1};color:#fff;display:inline-flex;align-items:center;justify-content:center;font:800 ${Math.round(BADGE * 0.5)}px 'Paperlogy';">${s.n}</span>
      ${icon(s.ic, ICONSZ, G1)}
      <div style="font:700 ${LABEL}px/1.45 'Paperlogy';color:${INK};word-break:keep-all;">${s.t}</div>
      <div style="font:500 ${SMALL}px/1.45 'Paperlogy';color:${GREY};word-break:keep-all;">${s.s}</div>
    `, { bg: G5, pad: "26px 16px" })}
    ${i < steps.length - 1 ? `<div style="flex:none;display:flex;align-items:center;font:800 ${Math.round(ICONSZ * 0.8)}px 'Paperlogy';color:${G1};padding:0 8px;">→</div>` : ""}
  `).join("");

  return `<div id="fig" style="width:${W}px;">
    <div style="display:flex;align-items:stretch;">${boxes}</div>
    <div style="font:500 ${SMALL}px 'Paperlogy';color:${GREY};margin-top:26px;">
      문제집으로 공부하고, 모의고사로 공부 방법을 고르고, 안 본 시험지로 마지막에 한 번 시험을 봄
    </div>
  </div>`;
}

// ============================================================
// 6. transfer.png — 적은 사진으로도 배우는 까닭
// ============================================================
function transferHtml() {
  const W = 1000, LABEL = 24, SMALL = 23, ICONSZ = 40;
  return `<div id="fig" style="width:${W}px;">
    <div style="display:flex;align-items:center;gap:16px;">
      <div style="flex:1.6;background:${G5};border-radius:16px;padding:26px 20px;display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;">
        ${icon("eye", ICONSZ, G1)}
        <div style="font:700 ${LABEL}px/1.35 'Paperlogy';color:${INK};word-break:keep-all;">사진을 이미 아주 많이 본 눈</div>
        <div style="font:600 ${SMALL}px 'Paperlogy';color:${GREY};">(MobileNet)</div>
      </div>
      <div style="flex:none;font:800 ${Math.round(ICONSZ * 0.7)}px 'Paperlogy';color:${G1};">+</div>
      <div style="flex:1;background:#fff;border:1.5px solid ${G4};border-radius:16px;padding:26px 16px;display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;">
        ${icon("ai", ICONSZ * 0.75, G1)}
        <div style="font:700 ${LABEL}px/1.35 'Paperlogy';color:${INK};word-break:keep-all;">오늘 새로 가르치는 판단기</div>
      </div>
      <div style="flex:none;font:800 ${Math.round(ICONSZ * 0.7)}px 'Paperlogy';color:${G1};">=</div>
      <div style="flex:1.4;background:${G1};border-radius:16px;padding:26px 16px;display:flex;align-items:center;justify-content:center;text-align:center;">
        <div style="font:700 ${LABEL}px/1.4 'Paperlogy';color:#fff;word-break:keep-all;">클래스마다 적은 사진으로도 학습</div>
      </div>
    </div>
    <div style="font:500 ${SMALL}px 'Paperlogy';color:${GREY};margin-top:18px;">이 방법의 이름: 전이학습</div>
  </div>`;
}

// ============================================================
// 7. overfit.png — 외우기와 실력은 다르다(과적합)
// ============================================================
function overfitHtml() {
  // 개념 곡선(실측 수치 아님): scripts/make_guideline.py:1235,1476-1477.
  const curve = (values, top) => values.map((v,i) => `${i ? 'L' : 'M'}${65+i*92},${top+(1-v)*130}`).join(' ');
  return `<div id="fig" style="width:1000px;word-break:keep-all;hyphens:none;">
    <svg width="980" height="480" viewBox="0 0 980 480" style="font-family:Paperlogy;font-size:24px;fill:${INK}">
      <text x="450" y="28">여기서부터 검증 정확도가 제자리 · 하락</text>
      <path d="M65 85V220H910 M65 290V425H910" fill="none" stroke="${INK}" stroke-width="1.5"/>
      <path d="M525 45V425" fill="none" stroke="${GREY}" stroke-width="1.5" stroke-dasharray="4 5"/>
      <text x="65" y="68">훈련 loss (실선)</text>
      <text x="65" y="272">검증 정확도 (점선)</text>
      <path d="${curve([.98,.68,.46,.30,.21,.15,.11,.08,.06,.05],85)}" fill="none" stroke="${G1}" stroke-width="4"/>
      <path d="${curve([.08,.35,.57,.72,.79,.82,.75,.65,.58,.52],290)}" fill="none" stroke="${G1}" stroke-width="4" stroke-dasharray="9 6"/>
      <text x="490" y="465" text-anchor="middle">epoch(학습 사진을 되풀이해 본 횟수)</text>
    </svg>
    <div style="font-size:23px;color:${GREY};">연습문제 답만 외운 학생은 새 문제에 약해짐</div>
  </div>`;
}


// ============================================================
// 8. confusion.png — AI 성적표 네 칸(혼동행렬)
// ============================================================
function confusionHtml() {
  const W = 1100, LABEL = 25, SMALL = 23;
  const cellW = 300, cellH = 146, headW = 220, headH = 90;
  const cell = (title, sub, hit) => `<div style="width:${cellW}px;height:${cellH}px;border-radius:12px;background:${hit ? G4 : "#fff"};border:${hit ? "none" : `2px solid ${G2}`};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:20px 16px;text-align:center;">
    <div style="font:700 ${LABEL}px/1.4 'Paperlogy';color:${INK};word-break:keep-all;">${title}</div>
    <div style="font:600 ${SMALL}px 'Paperlogy';color:${GREY};">${sub}</div>
  </div>`;
  const rowHead = (leaf, t) => `<div style="width:${headW}px;height:${cellH}px;display:flex;align-items:center;justify-content:center;gap:8px;">${leaf}<span style="font:700 ${LABEL}px/1.4 'Paperlogy';color:${INK};word-break:keep-all;">${t}</span></div>`;
  const colHead = (t) => `<div style="width:${cellW}px;height:${headH}px;display:flex;align-items:center;justify-content:center;"><span style="font:700 ${LABEL}px/1.4 'Paperlogy';color:${INK};text-align:center;word-break:keep-all;">${t}</span></div>`;

  return `<div id="fig" style="width:${W}px;">
    <div style="display:flex;gap:14px;">
      <div style="width:${headW}px;height:${headH}px;"></div>
      ${colHead("AI 건강 판정")}${colHead("AI 병해 판정")}
    </div>
    <div style="display:flex;gap:14px;">
      ${rowHead(leafHealthy(30), "실제 건강")}
      ${cell("맞음", "(TN)", true)}
      ${cell("괜히 병이라고 함", "오탐 (FP)", false)}
    </div>
    <div style="display:flex;gap:14px;margin-top:14px;">
      ${rowHead(leafSick(30), "실제 병해")}
      ${cell("병을 놓침", "놓침 (FN)", false)}
      ${cell("맞음", "(TP)", true)}
    </div>
    <div style="font:500 ${SMALL}px 'Paperlogy';color:${GREY};margin-top:26px;">음영 두 칸(대각선): 맞힌 경우 · 흰 두 칸: 틀린 경우</div>
  </div>`;
}

// ============================================================
// 9. hold.png — 모르면 모른다고 하기(판단보류)
// ============================================================
function holdHtml() {
  const W = 1100, LABEL = 26, SMALL = 24;
  const CW = W - 40, CH = 354, PAD_L = 60, PAD_B = 60, PAD_T = 70;
  const plotH = CH - PAD_T - PAD_B, plotW = CW - PAD_L - 210;
  const bars = [
    { v: 92, label: "92%", tag: "사진 1 · 판정", ic: "check", hold: false },
    { v: 81, label: "81%", tag: "사진 2 · 판정", ic: "check", hold: false },
    { v: 60, label: "60%", tag: "사진 3 · 판단보류", ic: "help", hold: true },
  ];
  const barW = 150, gap = (plotW - barW * 3) / 2;
  const thY = PAD_T + (1 - 0.75) * plotH;
  let barsHtml = "";
  bars.forEach((b, i) => {
    const x = PAD_L + i * (barW + gap);
    const h = (b.v / 100) * plotH;
    const y = PAD_T + plotH - h;
    barsHtml += `<rect x="${x}" y="${y.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" rx="6"
      fill="${b.hold ? G5 : G2}" stroke="${b.hold ? G1 : "none"}" stroke-width="${b.hold ? 2 : 0}" stroke-dasharray="${b.hold ? "6 5" : "0"}"/>`;
    // 기준선(75%) 아래 막대는 위쪽 여백이 좁아 라벨을 위에 두면 기준선이 라벨을 가로지른다 → 막대 안 위쪽에 둔다
    const ly = b.hold ? y + 40 : y - 14, iy = b.hold ? y + 17 : y - 37;
    barsHtml += `<text x="${x + barW / 2 + 16}" y="${ly.toFixed(1)}" text-anchor="middle" font-family="Paperlogy" font-weight="800" font-size="${LABEL}" fill="${INK}">${b.label}</text>`;
    barsHtml += `<g transform="translate(${x + barW / 2 - 66},${iy.toFixed(1)})">${icon(b.ic, 28, b.hold ? WARN_INK : G1)}</g>`;
    barsHtml += `<text x="${x + barW / 2}" y="${PAD_T + plotH + 34}" text-anchor="middle" font-family="Paperlogy" font-weight="${b.hold ? 800 : 600}" font-size="${LABEL}" fill="${b.hold ? WARN_INK : INK}">${b.tag}</text>`;
  });

  return `<div id="fig" style="width:${W}px;">
    <svg width="${CW}" height="${CH}" viewBox="0 0 ${CW} ${CH}">
      <text x="${PAD_L - 12}" y="24" font-family="Paperlogy" font-weight="700" font-size="22" fill="${GREY}">세로축: AI의 확신 · 사진 한 장씩</text>
      <line x1="${PAD_L - 12}" y1="${thY.toFixed(1)}" x2="${CW - 170}" y2="${thY.toFixed(1)}" stroke="${GREY}" stroke-width="2" stroke-dasharray="7 5"/>
      <text x="${CW - 8}" y="${(thY + 8).toFixed(1)}" text-anchor="end" font-family="Paperlogy" font-weight="700" font-size="${SMALL}" fill="${GREY}">75% 기준선</text>
      <line x1="${PAD_L - 12}" y1="${PAD_T + plotH}" x2="${CW}" y2="${PAD_T + plotH}" stroke="${INK}" stroke-width="1.6"/>
      ${barsHtml}
    </svg>
    <div style="font:500 ${SMALL}px 'Paperlogy';color:${GREY};margin-top:6px;">확신이 75%에 못 미치면 억지로 답하지 않음</div>
  </div>`;
}

// ============================================================
// 10. prep.png — 준비 시간표
// ============================================================
function prepHtml() {
  const W = 1300, HEAD = 29, ITEM = 27, ICONSZ = 32;
  const tech = (text) => ({ text, tech: true });
  const cols = [
    { ic: "wrench", head: "전날 · 기술 담당자", items: [
      "교육용 Supabase 깨우기",
      "데이터베이스 설정 003 · 007 (필수)<br><span class='mono' style='white-space:nowrap'>migration-003 · 007</span>",
      "추가 설정: 004 · 006 권장, 005 선택<br><span class='mono' style='white-space:nowrap'>migration-004 · 005 · 006</span>",
      "물 주기 정리 설정 010 (필수, 앱 배포 전)<br><span class='mono' style='white-space:nowrap'>migration-010</span>",
      "자동화 · 대결 순위 설정 011 · 012 (필수)<br><span class='mono' style='white-space:nowrap'>migration-011 · 012</span>",
      "펌웨어 STEP 4판 15대 업로드",
      "조도센서 15대 장착 확인",
      "종합 점검 명령 실행",
      "테스트 모드 · 초기화 비밀번호를 선생님에게 전달",
    ] },
    { ic: "user", head: "전날 · 선생님", items: [
      "보드 15대 배치 · 전원 확인",
      "물통 · 호스, 토양수분 프로브 확인",
      "웹캠 연결, 브라우저 저장 점검",
      "앱 설치 · 접속 테스트 (PC마다)",
      "교실 조명 스위치 · 창가 자리 확인",
      "자리 모종 딸기 열매 단계 확인",
      "좌석 · 방 배정표, 인쇄물 준비",
      "2-a 영상 구간 정하기 (대본 2장 여백)",
      "테스트 모드 익혀 두기 (리허설하는 날)",
    ] },
    { ic: "clock", owner: "user", head: "수업 직전", items: [
      "/teacher 「실습 데이터 초기화」",
      "자리 코드표 인쇄 · 자리마다 (날마다 바뀜)",
      "칠판에 견본 인증키 적기",
      "물통 수위 · 호스 방향 확인",
      "판서 슬라이드 점검",
      "학생 초기화 안내 준비",
    ] },
    { ic: "check", owner: "user", head: "수업 후", items: [
      "/teacher 「실습 데이터 초기화」 (자동화도 꺼짐)",
      "각 PC의 모든 방 초기화",
      tech("데이터베이스 정리 · 보드 설정 초기화"),
      "보드 전원 차단 · 물통 회수",
      "활동지 수합",
    ] },
  ];
  const techTag = `<span style="display:inline-flex;align-items:center;gap:4px;margin-top:3px;font:700 19px 'Paperlogy';color:${G2};white-space:nowrap;">${icon("wrench", 16, G2, 1.6)}기술 담당자</span>`;
  const col = (c) => `<div style="flex:1;min-width:0;background:${G5};border-radius:14px;padding:28px 22px;">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px;">
      ${c.icFn ? c.icFn(ICONSZ, G1) : icon(c.ic, ICONSZ, G1)}
      <div style="font:700 ${HEAD}px/1.25 'Paperlogy';color:${G1};word-break:keep-all;">${c.head}</div>
      ${c.owner ? icon(c.owner, 22, G2) : ""}
    </div>
    ${c.items.map((raw) => {
      const it = typeof raw === "string" ? { text: raw, tech: false } : raw;
      return `<div style="display:flex;gap:8px;align-items:flex-start;margin-top:14px;">
      <svg width="22" height="30" style="flex:none"><rect x="2" y="7" width="16" height="16" fill="none" stroke="${G1}" stroke-width="1.5"/></svg>
      <span style="font:500 ${ITEM}px/1.5 'Paperlogy';color:${INK};word-break:keep-all;">${it.text}${it.tech ? `<br>${techTag}` : ""}</span>
    </div>`;
    }).join("")}
  </div>`;

  return `<div id="fig" style="width:${W}px;">
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:28px;align-items:start;">${cols.map(col).join("")}</div>
  </div>`;
}

// ============================================================
// 11. trouble.png — 막혔을 때 이렇게
// ============================================================
function troubleHtml() {
  const W = 1200, HEAD = 28, ITEM = 25, ICONSZ = 34, BADGE = 32;
  const badge = (n) => `<span style="width:${BADGE}px;height:${BADGE}px;border-radius:50%;background:${G1};color:#fff;display:inline-flex;align-items:center;justify-content:center;font:800 ${Math.round(BADGE * 0.5)}px 'Paperlogy';flex:none;">${n}</span>`;

  const branch = (ic, title, items, action) => `<div style="flex:1;min-width:0;background:#fff;border:2px solid ${G2};border-radius:14px;padding:26px 22px;">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px;">${icon(ic, ICONSZ, G1)}<span style="font:700 ${HEAD}px 'Paperlogy';color:${INK};">${title}</span></div>
    <div style="font:500 ${ITEM}px/1.55 'Paperlogy';color:${GREY};word-break:keep-all;">예) ${items}</div>
    <div style="margin-top:18px;font:600 ${ITEM}px/1.55 'Paperlogy';color:${G1};word-break:keep-all;">${action}</div>
  </div>`;

  return `<div id="fig" style="width:${W}px;">
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;">
      ${badge("①")}${icon("alert", ICONSZ, G1)}
      <span style="font:700 ${HEAD}px 'Paperlogy';color:${INK};">한 대만인가, 모두인가?</span>
    </div>
    <div style="display:flex;gap:24px;margin-bottom:30px;">
      ${branch("monitor", "한 대만", "화면 멈춤 · 방 번호 오선택 · 보드 고장", `<div>1. 새로고침(F5)</div><div>2. 방 번호 확인</div><div style="padding-left:20px;">잘못 골랐다면 선생님이 /teacher에서 방 배정 다시 하기</div><div>3. 보드 고장이면 체험 모드로 계속</div><div style="padding-left:20px;">기술 담당자에게 재플래시 요청</div>`)}
      ${branch("wifiOff", "모두 다", "WiFi 끊김 · 인터넷 끊김", "앱은 스스로 체험 모드로 이어 갑니다<br>보드는 뒤에서 자동 재접속을 시도합니다<br>인터넷이 돌아오면 선생님이<br>「실물 보드 다시 찾기」를 누릅니다")}
    </div>

    <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;">
      ${badge("②")}
      <span style="font:700 ${HEAD}px 'Paperlogy';color:${INK};">화면 안내문을 먼저 읽습니다</span>
    </div>

    <div style="display:flex;align-items:center;gap:12px;margin-bottom:24px;">
      ${badge("③")}
      <span style="font:700 ${HEAD}px 'Paperlogy';color:${INK};">급하면 「체험 모드」로 계속합니다</span>
    </div>

    <div style="font:500 ${ITEM}px 'Paperlogy';color:${GREY};">대부분 학생 잘못이 아님</div>
  </div>`;
}

// ============================================================
// 12. sql.png — SQL 문장 읽는 법 (deck/slides.dc.html:1756-1758)
// ============================================================
function sqlHtml() {
  const W = 1100, CODE = 26, MEAN = 26;
  const rows = [
    ["SELECT hum, soil, created_at", "무엇을 고를까"],
    ["FROM public.sensor_readings", "어느 표에서"],
    ["WHERE device_id = 'esp32-07'", "어떤 줄만"],
    ["ORDER BY created_at DESC", "어떤 순서로"],
    ["LIMIT 5;", "몇 줄만"],
  ];
  const rowHtml = ([code, mean]) => `<div style="display:flex;align-items:center;gap:18px;margin-top:12px;">
    <div class="mono" style="background:${CODE_BG};color:${CODE_FG};border-radius:8px;padding:10px 16px;font-size:${CODE}px;white-space:pre;flex:none;">${esc(code)}</div>
    <div style="font:800 ${CODE}px 'Paperlogy';color:${G1};flex:none;">→</div>
    <div style="font:600 ${MEAN}px 'Paperlogy';color:${INK};word-break:keep-all;">${mean}</div>
  </div>`;

  // 앱 SQL 칸은 여러 줄 입력을 받는다(Enter 줄바꿈). 줄 안의 두 칸 띄우기만 오류라 그것만 말해 둔다.
  return `<div id="fig" style="width:${W}px;">
    ${rows.map(rowHtml).join("")}
    <div style="display:flex;align-items:center;gap:8px;margin-top:20px;font:600 ${MEAN - 2}px 'Paperlogy';color:${WARN_INK};">${icon("alert", 26, WARN_INK)}여러 줄로 나눠 쳐도 됩니다 · 한 줄 안에서 띄어쓰기는 한 칸</div>
  </div>`;
}

// ============================================================
// 13. rule.png — STEP 4 자동화 규칙 세 줄 (app/control/auto ruleText, 기본 기준값 lib/automation AUTO_DEFAULTS)
// ============================================================
function ruleHtml() {
  const W = 900, LABEL = 26, SMALL = 22, ICONSZ = 36;
  const row = (ic, cond, act, actIc) => `<div style="display:flex;align-items:center;gap:18px;margin-top:14px;">
      <div style="flex:1;background:${G5};border-radius:14px;padding:22px 18px;text-align:center;">
        <div style="font:600 ${SMALL}px 'Paperlogy';color:${GREY};margin-bottom:8px;">만약 … 이면</div>
        <div style="display:flex;align-items:center;justify-content:center;gap:8px;">
          ${ic}
          <span style="font:700 ${LABEL}px 'Paperlogy';color:${INK};">${cond}</span>
        </div>
      </div>
      <div style="flex:none;font:800 ${Math.round(ICONSZ)}px 'Paperlogy';color:${G1};">→</div>
      <div style="flex:1;background:${G1};border-radius:14px;padding:22px 18px;text-align:center;">
        <div style="font:600 ${SMALL}px 'Paperlogy';color:${G4};margin-bottom:8px;">그러면</div>
        <div style="display:flex;align-items:center;justify-content:center;gap:8px;">
          ${icon(actIc, ICONSZ, "#fff")}
          <span style="font:700 ${LABEL}px 'Paperlogy';color:#fff;">${act}</span>
        </div>
      </div>
    </div>`;
  return `<div id="fig" style="width:${W}px;">
    ${row(icon("sun", ICONSZ, G1), "밝기 &lt; 40", "LED 켜기", "bulb")}
    ${row(icon("humidity", ICONSZ, G1), "습도 &gt; 70", "환기팬 돌리기", "refresh")}
    ${row(plantIcon(ICONSZ, G1), "흙 수분 &lt; 40", "물 주기 · 3분 쉼", "droplet")}
    <div style="margin-top:16px;font:500 ${SMALL}px 'Paperlogy';color:${GREY};">숫자는 기본 기준값 · 물은 4초(1·6·9·14번 보드는 10초) · 보드가 측정할 때마다 판단</div>
  </div>`;
}

// ============================================================
const jobs = [
  ["journey.png", journeyHtml],
  ["dataflow.png", dataflowHtml],
  ["desk.png", deskHtml],
  ["room.png", roomHtml],
  ["ai-flow.png", aiFlowHtml],
  ["transfer.png", transferHtml],
  ["overfit.png", overfitHtml],
  ["confusion.png", confusionHtml],
  ["hold.png", holdHtml],
  ["prep.png", prepHtml],
  ["trouble.png", troubleHtml],
  ["sql.png", sqlHtml],
  ["rule.png", ruleHtml],
];

// 인자로 이름을 주면 그 그림만 다시 뜬다(예: node scripts/make_guide_figs.mjs prep.png). 없으면 13장 모두.
const only = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1700, height: 1300 }, deviceScaleFactor: 2 });
for (const [name, fn] of jobs.filter(([n]) => !only.length || only.includes(n))) {
  const html = fn().replace(/ · /g, "\u00A0· ");   // 가운뎃점이 줄 맨 앞에 오지 않게
  const edited = !["room.png", "transfer.png", "confusion.png", "sql.png"].includes(name);
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}${edited ? "#fig{word-break:keep-all;hyphens:none} #fig .mono{white-space:nowrap}" : ""}</style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  // Check every descendant, including SVG text and transformed labels, before taking the PNG.
  const overflow = await page.evaluate(() => {
    const root = document.querySelector("#fig"), bounds = root.getBoundingClientRect();
    return [...root.querySelectorAll("*")].flatMap(el => {
      const r = el.getBoundingClientRect();
      const hasText = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
      const outside = r.left < bounds.left || r.top < bounds.top || r.right > bounds.right || r.bottom > bounds.bottom;
      // Inline text spans have no client box; Range still measures their visible text.
      const textOverflow = hasText && el.scrollWidth > el.clientWidth;
      if (!outside && !textOverflow) return [];
      return [{ element: el.tagName, text: (el.textContent || "").trim().slice(0,160),
        outside, textOverflow, rect: { x:r.x, y:r.y, width:r.width, height:r.height },
        scrollWidth:el.scrollWidth, clientWidth:el.clientWidth }];
    });
  });
  if (overflow.length) {
    console.error(`Overflow/bounds check FAILED: ${name}`, JSON.stringify(overflow, null, 2));
    await browser.close();
    process.exit(1);
  }
  console.log(`Overflow/bounds check passed: ${name}`);
  await page.locator("#fig").screenshot({ path: path.join(OUT, name), omitBackground: false });
  console.log("wrote", path.relative(ROOT, path.join(OUT, name)));
}
await browser.close();
// .done 은 이 스크립트가 찍지 않는다 — 담당자가 13장을 Read 로 눈으로 확인한 뒤 직접 만든다(SPEC §5, §7).
