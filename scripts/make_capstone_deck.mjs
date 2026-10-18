// 캡스톤 발표용 슬라이드 생성기 (scripts/make_capstone_deck.mjs)
//
//   pptxgenjs 는 앱 런타임과 무관해 package.json 에 넣지 않는다 (문서 파이프라인 전용).
//   실행법은 둘 중 하나:
//     ① 저장소 루트에서 — package.json·package-lock.json 을 건드리지 않고 node_modules 에만 받는다
//        (다음 `npm ci` 때 사라진다):
//          npm i --no-save pptxgenjs
//          node scripts/make_capstone_deck.mjs docs/스마트팜실습실_캡스톤_발표.pptx
//     ② 저장소 밖 임시 폴더에 받아 그 폴더에서 실행:
//          mkdir -p /tmp/pptxbuild && cd /tmp/pptxbuild && npm i pptxgenjs
//          node <저장소>/scripts/make_capstone_deck.mjs <저장소>/docs/스마트팜실습실_캡스톤_발표.pptx
//   ESM `import "pptxgenjs"` 는 이 파일 위치 기준으로만 모듈을 찾아 ②가 통하지 않으므로,
//   아래 loadPptxgen() 이 실행한 폴더(cwd)의 node_modules 를 먼저 보고 저장소 쪽을 그다음에 본다.
//
//   ▸ 디자인 토큰: 예전 강사 배부용 pptx(2026-08-04 판, 2026-09-12 에 없앰)에서 추출한 값을 아래에 그대로 둔다.
//     팔레트 1B5E20 · 2E7D32 · 1E2B22 · 5B6B60 · F1F8F2 · D8E8DC · 66BB6A, 폰트 Paperlogy,
//     제목 좌측 알약 막대(0.1 x 0.5in) · 하단 좌측 브랜드 · 하단 우측 쪽번호, 카드 그림자 blur 7 / offset 3 / 12%.
//   ▸ 카피 규칙: 한국어 문장에 하이픈 금지, 이모지 금지, 담백한 설명체, 브랜드는 「스마트팜 실습실」,
//     총 수업 시간 주장 금지, 폴백은 「체험 모드」.
//   ▸ 각 장에 발표자 노트(addNotes)가 들어 있다. 15분 발표 기준 25장.
import { createRequire } from "node:module";
import path from "node:path";

function loadPptxgen() {
  const bases = [path.join(process.cwd(), "package.json"), import.meta.url];
  for (const base of bases) {
    try {
      const mod = createRequire(base)("pptxgenjs");
      return mod.default ?? mod;
    } catch (err) {
      if (err?.code !== "MODULE_NOT_FOUND") throw err;
    }
  }
  console.error(
    "pptxgenjs 를 찾을 수 없습니다. 저장소 루트에서 `npm i --no-save pptxgenjs` 하거나,",
    "임시 폴더에서 `npm i pptxgenjs` 한 뒤 그 폴더에서 실행하세요 (파일 상단 실행법 참고).",
  );
  process.exit(1);
}
const pptxgen = loadPptxgen();

const OUT = process.argv[2] || "capstone.pptx";

const C = {
  ink: "1E2B22",
  green: "2E7D32",
  dark: "1B5E20",
  muted: "5B6B60",
  card: "F1F8F2",
  border: "D8E8DC",
  light: "66BB6A",
  mint: "E7F4E9",
  white: "FFFFFF",
  warn: "D84315",
  code: "264710",
};
const F = "Paperlogy";
const MONO = "Courier New";

const W = 10;
const M = 0.65;
const CW = W - M * 2; // 8.7

const pres = new pptxgen();
pres.layout = "LAYOUT_16x9";
pres.author = "스마트팜 실습실";
pres.title = "스마트팜 실습실 · 캡스톤 발표";

const shadow = () => ({ type: "outer", angle: 90, blur: 7, offset: 3, color: C.dark, opacity: 0.12 });

let page = 0;

/** 본문 슬라이드 한 장 (제목 막대 · 제목 · 하단 브랜드 · 쪽번호) */
function sheet(title, notes) {
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.white };
  s.addShape(pres.ShapeType.roundRect, {
    x: M, y: 0.47, w: 0.1, h: 0.5, rectRadius: 0.05, fill: { color: C.green },
  });
  s.addText(title, {
    x: 0.91, y: 0.42, w: 8.44, h: 0.6, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 26, bold: true, color: C.dark,
  });
  s.addText("스마트팜 실습실", {
    x: M, y: 5.28, w: 3, h: 0.24, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 9, color: C.muted,
  });
  s.addText(String(page), {
    x: 8.45, y: 5.28, w: 0.9, h: 0.24, align: "right", valign: "middle", margin: 0,
    fontFace: F, fontSize: 9, color: C.muted,
  });
  if (notes) s.addNotes(notes);
  return s;
}

/** 카드 (배경 틴트 + 얇은 테두리 + 옅은 그림자) */
function card(s, { x, y, w, h, fill = C.card, line = C.border }) {
  s.addShape(pres.ShapeType.roundRect, {
    x, y, w, h, rectRadius: 0.08,
    fill: { color: fill },
    line: { color: line, width: 1 },
    shadow: shadow(),
  });
}

/** 번호 원 */
function numDot(s, { x, y, d = 0.42, n, fill = C.green, color = C.white }) {
  s.addShape(pres.ShapeType.ellipse, { x, y, w: d, h: d, fill: { color: fill } });
  s.addText(String(n), {
    x, y, w: d, h: d, align: "center", valign: "middle", margin: 0,
    fontFace: F, fontSize: 14, bold: true, color,
  });
}

/** 알약 라벨 */
function pill(s, { x, y, w, h = 0.32, text, fill = C.mint, color = C.dark, size = 11 }) {
  s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: h / 2, fill: { color: fill } });
  s.addText(text, {
    x, y, w, h, align: "center", valign: "middle", margin: 0,
    fontFace: F, fontSize: size, bold: true, color,
  });
}

/** 하단 한 줄 강조 띠 */
function banner(s, text, y = 4.55) {
  s.addShape(pres.ShapeType.roundRect, {
    x: M, y, w: CW, h: 0.5, rectRadius: 0.09, fill: { color: C.green },
  });
  s.addText(text, {
    x: M, y, w: CW, h: 0.5, align: "center", valign: "middle", margin: 0,
    fontFace: F, fontSize: 13, bold: true, color: C.white,
  });
}

/** 오른쪽 화살표 */
function arrow(s, { x, y, w = 0.26, h = 0.24 }) {
  s.addShape(pres.ShapeType.rightArrow, { x, y, w, h, fill: { color: C.light } });
}

/**
 * 가로 흐름도: 노드 n개를 균등 배치하고 사이에 화살표를 넣는다.
 * nodes: [{ title, sub, fill, color, subColor }]
 */
function flow(s, { y, h, nodes, gap = 0.34, titleSize = 12, subSize = 9.5 }) {
  const n = nodes.length;
  const w = (CW - gap * (n - 1)) / n;
  nodes.forEach((node, i) => {
    const x = M + i * (w + gap);
    card(s, { x, y, w, h, fill: node.fill || C.card, line: node.line || C.border });
    s.addText(node.title, {
      x: x + 0.12, y: y + 0.14, w: w - 0.24, h: 0.3, align: "center", valign: "middle", margin: 0,
      fontFace: F, fontSize: titleSize, bold: true, color: node.color || C.dark,
    });
    s.addText(node.sub, {
      x: x + 0.12, y: y + 0.46, w: w - 0.24, h: h - 0.58, align: "center", valign: "top", margin: 0,
      fontFace: F, fontSize: subSize, color: node.subColor || C.muted, lineSpacingMultiple: 1.15,
    });
    if (i < n - 1) {
      arrow(s, { x: x + w + (gap - 0.26) / 2, y: y + h / 2 - 0.12 });
    }
  });
}

/** 캡션 한 줄 */
function caption(s, text, y, opts = {}) {
  s.addText(text, {
    x: M, y, w: CW, h: opts.h || 0.3, align: opts.align || "center", valign: "middle", margin: 0,
    fontFace: F, fontSize: opts.size || 9.5, color: opts.color || C.muted, lineSpacingMultiple: 1.2,
  });
}

// ───────────────────────────────────────────────────────────── 01 표지
{
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.card };
  s.addText("스마트팜 실습실", {
    x: 0.9, y: 1.35, w: 8.4, h: 0.99, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 44, bold: true, color: C.green,
  });
  s.addShape(pres.ShapeType.roundRect, {
    x: 0.92, y: 2.54, w: 1.9, h: 0.066, rectRadius: 0.033, fill: { color: C.light },
  });
  s.addText("공공데이터·AI·IoT를 브라우저 하나로 잇는 체험형 웹앱", {
    x: 0.9, y: 2.71, w: 8.4, h: 0.66, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 21, color: C.dark,
  });
  s.addText("학생이 만든 규칙 한 줄이 책상 위 보드를 실제로 움직인다", {
    x: 0.92, y: 3.36, w: 8.4, h: 0.4, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 13, color: C.muted,
  });
  s.addText("교내 캡스톤 경진대회 발표", {
    x: 0.92, y: 4.5, w: 6.4, h: 0.34, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 14, bold: true, color: C.dark,
  });
  s.addText("서울로봇인공지능과학관 고등학생 수업 운영", {
    x: 0.92, y: 4.84, w: 6.4, h: 0.3, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 11, color: C.muted,
  });
  s.addNotes(
    "인사와 제목 소개. 한 문장 요약: 스마트팜 실습실은 학생이 브라우저에서 공공데이터·AI·IoT를 차례로 연결해, 마지막에 자기가 쓴 규칙으로 진짜 보드를 움직이게 하는 웹앱입니다.\n오늘 발표는 왜 만들었는지와, 그 웹이 어떻게 흘러가는지 두 축으로 진행합니다."
  );
}

// ───────────────────────────────────────────────────────────── 02 발표 순서
{
  const s = sheet("발표 순서", "네 부분입니다. 앞의 둘은 짧게, 세 번째 메커니즘에 시간을 가장 많이 씁니다.");
  const items = [
    ["왜 만들었나", "사람이 줄어드는 농촌, 화면 속에만 있던 실습"],
    ["무엇을 만들었나", "날씨·AI 비전·센서·카메라를 한 화면에서 잇는 실습실"],
    ["어떻게 흘러가나", "브라우저에서 보드까지 데이터가 지나는 길과 그 설계 이유"],
    ["무엇으로 확인했나", "회귀 시험 94종과 실제 수업 운영에서 나온 기록"],
  ];
  const cw = (CW - 0.4) / 2;
  const ch = 1.42;
  items.forEach((it, i) => {
    const x = M + (i % 2) * (cw + 0.4);
    const y = 1.35 + Math.floor(i / 2) * (ch + 0.34);
    card(s, { x, y, w: cw, h: ch });
    numDot(s, { x: x + 0.3, y: y + 0.28, n: i + 1 });
    s.addText(it[0], {
      x: x + 0.86, y: y + 0.26, w: cw - 1.1, h: 0.46, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 16, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x: x + 0.3, y: y + 0.82, w: cw - 0.6, h: 0.48, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
}

// ───────────────────────────────────────────────────────────── 03 문제 1
{
  const s = sheet(
    "농사를 짓는 사람이 늙어 가고 있다",
    "먼저 왜 만들었는지입니다. 국가데이터처 농림어업총조사 확정치입니다. 농가인구 두 명 중 한 명이 65세 이상이고, 39세 이하는 열 명 중 한 명 남짓입니다. 농가인구는 5년 전보다 19만 3천 명 많지만, 국가데이터처는 조사 명부를 행정자료로 넓힌 영향이 크다고 설명해 화면에서는 늘었다고 말하지 않습니다. 사람이 비운 자리를 기술이 채워야 하는 상황입니다."
  );
  const stats = [
    ["농가인구", "250만 7천 명", "국민 100명 중 약 5명이다", C.card, C.dark, C.muted],
    ["65세 이상 비율", "51.3%", "두 명 중 한 명이 고령인구다", C.dark, C.white, "D8E8DC"],
    ["39세 이하 비율", "12.9%", "농가인구 열 명 중 한 명 남짓이다", C.card, C.dark, C.muted],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  stats.forEach((st, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.4, w: cw, h: 2.2, fill: st[3], line: st[3] === C.dark ? C.dark : C.border });
    s.addText(st[0], {
      x: x + 0.26, y: 1.6, w: cw - 0.52, h: 0.3, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 11, bold: true, color: st[5],
    });
    s.addText(st[1], {
      x: x + 0.26, y: 1.95, w: cw - 0.52, h: 0.62, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 21, bold: true, color: st[4],
    });
    s.addText(st[2], {
      x: x + 0.26, y: 2.66, w: cw - 0.52, h: 0.72, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: st[5], lineSpacingMultiple: 1.2,
    });
  });
  caption(s, "출처: 국가데이터처, 2025 농림어업총조사(확정), 2026년 9월 발표", 3.72);
  banner(s, "비어 가는 자리를 채우는 기술이 스마트팜이다", 4.22);
}

// ───────────────────────────────────────────────────────────── 04 문제 2
{
  const s = sheet(
    "그런데 배우는 자리에서는 늘 화면 속 이야기였다",
    "기존 교육용 스마트팜 실습은 대부분 시뮬레이션입니다. 버튼을 누르면 미리 정해 둔 값이 나오고, 모델은 이미 학습돼 있고, 기계는 영상으로만 봅니다. 학생이 만든 것이 실제로 무엇을 바꾸는지 확인할 수 없습니다. 그 간격을 없애는 것이 이 프로젝트의 출발점입니다."
  );
  const cw = (CW - 0.4) / 2;
  const rows = [
    ["지금까지의 실습", C.card, C.border, C.muted, C.dark, [
      "버튼을 누르면 미리 정해 둔 값이 나온다",
      "AI 모델은 이미 학습된 상태로 주어진다",
      "기계는 영상과 사진으로만 본다",
      "수업이 끝나면 손에 남는 결과가 없다",
    ]],
    ["필요했던 실습", C.dark, C.dark, "D8E8DC", C.white, [
      "기상청 데이터가 실제로 화면에 들어온다",
      "내가 찍은 사진으로 내가 직접 학습시킨다",
      "책상 위 보드가 실제 값을 올려 보낸다",
      "내가 쓴 규칙이 진짜 펌프를 돌린다",
    ]],
  ];
  rows.forEach((r, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.35, w: cw, h: 2.85, fill: r[1], line: r[2] });
    s.addText(r[0], {
      x: x + 0.3, y: 1.55, w: cw - 0.6, h: 0.4, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 15, bold: true, color: r[4],
    });
    r[5].forEach((line, j) => {
      s.addText(line, {
        x: x + 0.3, y: 2.06 + j * 0.5, w: cw - 0.6, h: 0.44, align: "left", valign: "middle", margin: 0,
        fontFace: F, fontSize: 11, color: r[3], lineSpacingMultiple: 1.1,
      });
    });
  });
  banner(s, "그래서 네 가지가 전부 진짜로 동작하는 실습실을 만들었다", 4.42);
}

// ───────────────────────────────────────────────────────────── 05 무엇을 만들었나
{
  const s = sheet(
    "네 가지 기술을 한 화면에서 잇는다",
    "학생은 방 번호를 고르고 네 단계를 차례로 지나갑니다. 네 단계가 각각 하나의 데이터를 만들고, 마지막에 그 데이터를 규칙으로 조합해 자기 앱을 완성합니다."
  );
  const items = [
    ["공공데이터 날씨", "기상청 초단기실황을 서버가 대신 불러온다"],
    ["AI 비전", "브라우저 안에서 내 모델을 직접 학습시킨다"],
    ["IoT 센서", "책상 위 ESP32 보드가 실제 값을 올려 보낸다"],
    ["카메라 영상", "웹캠으로 찍은 잎을 내 모델이 판정한다"],
  ];
  const cw = (CW - 0.4) / 2;
  const ch = 1.28;
  items.forEach((it, i) => {
    const x = M + (i % 2) * (cw + 0.4);
    const y = 1.35 + Math.floor(i / 2) * (ch + 0.3);
    card(s, { x, y, w: cw, h: ch });
    numDot(s, { x: x + 0.3, y: y + 0.26, n: i + 1 });
    s.addText(it[0], {
      x: x + 0.86, y: y + 0.24, w: cw - 1.1, h: 0.46, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 15, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x: x + 0.3, y: y + 0.76, w: cw - 0.6, h: 0.4, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.muted,
    });
  });
  banner(s, "네 가지를 이어 붙이면 내 규칙으로 움직이는 스마트팜 앱이 된다", 4.42);
}

// ───────────────────────────────────────────────────────────── 06 설계 원칙
{
  const s = sheet(
    "설계할 때 지킨 세 가지",
    "이 세 가지가 뒤에 나오는 모든 구조 결정의 이유입니다. 특히 두 번째, 어느 경로가 막혀도 수업은 계속돼야 한다는 조건이 폴백 설계를 만들었습니다."
  );
  const items = [
    ["전부 진짜로 동작한다", "시연용으로 꾸민 값이 아니라 실제 공공 API, 실제 학습, 실제 보드를 쓴다"],
    ["막혀도 멈추지 않는다", "키·네트워크·보드·웹캠 중 무엇이 끊겨도 체험 모드로 수업을 이어간다"],
    ["설치가 없다", "학교 PC에서 주소만 열면 시작된다. 계정도 프로그램 설치도 필요 없다"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  items.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.4, w: cw, h: 2.5 });
    numDot(s, { x: x + (cw - 0.5) / 2, y: 1.68, d: 0.5, n: i + 1 });
    s.addText(it[0], {
      x: x + 0.2, y: 2.3, w: cw - 0.4, h: 0.42, align: "center", valign: "middle", margin: 0,
      fontFace: F, fontSize: 14, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x: x + 0.24, y: 2.78, w: cw - 0.48, h: 0.94, align: "center", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.25,
    });
  });
  banner(s, "수업은 다시 찍을 수 없다. 그래서 안전한 실패를 먼저 설계했다", 4.22);
}

// ───────────────────────────────────────────────────────────── 07 전체 구조
{
  const s = sheet(
    "전체 구조 한 장",
    "이제 메커니즘입니다. 층은 넷입니다. 학생 브라우저, 우리 서버의 API 라우트, 외부 서비스, 그리고 책상 위 보드입니다. 핵심 규칙 하나만 기억하시면 됩니다. 읽기는 브라우저가 직접 하고, 쓰기는 반드시 서버를 지납니다."
  );
  flow(s, {
    y: 1.35, h: 1.5,
    nodes: [
      { title: "학생 브라우저", sub: "화면 10개\n상태·모델 저장\n학습과 판정 실행" },
      { title: "우리 서버", sub: "API 라우트 9개\n키 보관·값 검증\n요청 제한" },
      { title: "외부 서비스", sub: "기상청 초단기실황\n교육용 Supabase" },
      { title: "ESP32 보드", sub: "방마다 한 대\n측정값 전송\n제어 상태 확인" },
    ],
  });
  const hops = [
    ["브라우저 → 서버", "화면에서 누른 명령은 전부 우리 서버로 먼저 간다"],
    ["서버 → 외부", "검증과 제한을 통과한 요청만 밖으로 나간다"],
    ["외부 ↔ 보드", "보드는 몇 초마다 올리고 몇 초마다 확인한다"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  hops.forEach((h, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 3.08, w: cw, h: 1.02, fill: C.white, line: C.border });
    s.addText(h[0], {
      x: x + 0.2, y: 3.2, w: cw - 0.4, h: 0.32, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 11.5, bold: true, color: C.green,
    });
    s.addText(h[1], {
      x: x + 0.2, y: 3.54, w: cw - 0.4, h: 0.46, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  banner(s, "읽기는 브라우저가 직접, 쓰기는 반드시 서버를 지난다", 4.32);
}

// ───────────────────────────────────────────────────────────── 08 화면 흐름
{
  const s = sheet(
    "학생이 지나는 순서",
    "방 번호를 고르면 그 방의 진행 상태가 만들어집니다. 앞 단계를 끝내야 다음이 열리는 잠금이 있고, 마지막 선생님 확인 화면은 서버 없이 진행 상태를 코드로 보여 줍니다."
  );
  const steps = ["방 선택", "STEP 1\n날씨", "STEP 2\nAI 비전", "STEP 3\n센서", "STEP 4\n카메라", "캡스톤", "마무리"];
  const n = steps.length;
  const gap = 0.14;
  const w = (CW - gap * (n - 1)) / n;
  steps.forEach((t, i) => {
    const x = M + i * (w + gap);
    const isLast = i === n - 1;
    card(s, { x, y: 1.4, w, h: 0.82, fill: isLast ? C.dark : C.card, line: isLast ? C.dark : C.border });
    s.addText(t, {
      x, y: 1.4, w, h: 0.82, align: "center", valign: "middle", margin: 0,
      fontFace: F, fontSize: 10.5, bold: true, color: isLast ? C.white : C.dark, lineSpacingMultiple: 1.1,
    });
  });
  const cw = (CW - 0.4) / 2;
  const info = [
    ["단계 잠금", "앞 단계를 끝내야 다음이 열린다. 진행 상태는 방 번호별로 브라우저에 남아, 새로고침을 해도 이어서 진행한다.\n검수용 잠금 해제는 서버가 서명한 쿠키로만 켜진다."],
    ["선생님 확인", "방 번호와 진행 코드를 전체화면으로 띄운다. 교사는 순회하지 않고 한눈에 진도를 확인한다.\n서버에 아무것도 보내지 않는 방식이다."],
  ];
  info.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 2.5, w: cw, h: 1.72 });
    s.addText(it[0], {
      x: x + 0.28, y: 2.68, w: cw - 0.56, h: 0.36, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 14, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x: x + 0.28, y: 3.06, w: cw - 0.56, h: 1.0, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.25,
    });
  });
  s.addText("R07-W1Y1S0C0", {
    x: M, y: 4.36, w: CW, h: 0.34, align: "center", valign: "middle", margin: 0,
    fontFace: MONO, fontSize: 15, bold: true, color: C.green,
  });
  caption(s, "7번 방, 날씨와 AI는 끝냈고 센서와 카메라는 아직이라는 뜻이다", 4.72);
}

// ───────────────────────────────────────────────────────────── 09 저장소
{
  const s = sheet(
    "데이터가 사는 세 곳",
    "저장소를 셋으로 나눈 이유는 분명합니다. 학생의 사진과 학습 결과는 기기 밖으로 나갈 이유가 없고, 보드 값은 교실 전체가 공유해야 합니다. 학교 PC에서 저장이 막히는 경우까지 폴백을 넣었습니다."
  );
  const items = [
    ["localStorage", "브라우저 안", "방 번호와 단계 진행, 실습 테이블이 들어간다. 저장이 막힌 PC에서는 메모리로 대체하고 배너로 알린다"],
    ["IndexedDB", "브라우저 안", "학습한 모델 가중치가 방 번호별로 들어간다. STEP 4는 여기서 내 모델을 다시 꺼내 쓴다"],
    ["Supabase", "교실 밖", "보드가 올린 측정값과 제어 상태가 들어간다. 세 곳 중 유일하게 네트워크 너머에 있다"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  items.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.4, w: cw, h: 2.24 });
    s.addText(it[0], {
      x: x + 0.24, y: 1.6, w: cw - 0.48, h: 0.36, align: "left", valign: "middle", margin: 0,
      fontFace: MONO, fontSize: 14, bold: true, color: C.dark,
    });
    pill(s, { x: x + 0.24, y: 2.02, w: 1.0, h: 0.28, text: it[1], size: 9.5 });
    s.addText(it[2], {
      x: x + 0.24, y: 2.44, w: cw - 0.48, h: 1.16, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.25,
    });
  });
  banner(s, "학생이 찍은 사진과 학습한 모델은 기기 밖으로 나가지 않는다", 3.98);
}

// ───────────────────────────────────────────────────────────── 10 STEP 1 흐름
{
  const s = sheet(
    "STEP 1 · 날씨가 화면에 도착하기까지",
    "첫 단계는 공공데이터입니다. 브라우저가 기상청을 직접 부르지 못하는 이유가 둘 있습니다. 하나는 다른 출처의 응답을 브라우저가 막는 CORS이고, 다른 하나는 인증키가 화면에 노출되는 문제입니다. 그래서 서버가 대신 부릅니다."
  );
  flow(s, {
    y: 1.35, h: 1.4,
    nodes: [
      { title: "브라우저", sub: "내 위치를\n확인한다" },
      { title: "/api/geocode", sub: "위경도로\n동 이름을 찾는다" },
      { title: "/api/kma", sub: "격자로 바꿔\n기상청을 부른다" },
      { title: "화면", sub: "기온과 하늘 상태를\n카드로 보여준다" },
    ],
    titleSize: 12,
  });
  const cw = (CW - 0.4) / 2;
  const why = [
    ["왜 서버를 거치나", "브라우저에서 기상청을 직접 부르면 다른 출처라는 이유로 응답이 막힌다.\n인증키를 화면에 두면 개발자도구에서 그대로 보인다. 키는 서버 환경변수에만 둔다."],
    ["막히면 어떻게 되나", "키가 없거나 기상청이 응답하지 않으면 오류 코드를 그대로 던지지 않는다.\n한국어 안내와 함께 체험 모드 날씨로 넘어가 실습을 계속한다."],
  ];
  why.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 3.0, w: cw, h: 1.5, fill: C.white });
    s.addText(it[0], {
      x: x + 0.28, y: 3.16, w: cw - 0.56, h: 0.34, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 13, bold: true, color: C.green,
    });
    s.addText(it[1], {
      x: x + 0.28, y: 3.52, w: cw - 0.56, h: 0.86, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.25,
    });
  });
  caption(s, "브라우저는 우리 서버에만 말을 건다. 바깥과 이야기하는 쪽은 언제나 서버다", 4.62);
}

// ───────────────────────────────────────────────────────────── 11 STEP 1 서버
{
  const s = sheet(
    "STEP 1 · 서버가 대신 하는 네 가지",
    "서버는 단순 전달자가 아닙니다. 좌표를 기상청 격자로 바꾸고, 같은 격자 요청은 60초 동안 한 번만 밖으로 내보내고, 요청 수를 제한합니다. 교실 전체가 하나의 공인 IP로 나가기 때문에 제한 설계가 특히 중요했습니다."
  );
  const items = [
    ["격자 변환", "위경도를 기상청이 쓰는 격자 좌표로 바꾼다. 범위를 벗어난 좌표는 상류로 보내지 않는다"],
    ["60초 캐시", "같은 격자의 요청은 60초 동안 한 번만 기상청으로 나간다. 한 반이 동시에 눌러도 호출은 한 번이다"],
    ["요청 제한", "요청자 IP와 상류 예산 두 단계로 상한을 둔다. 교실 전체가 한 IP로 나가기 때문이다"],
    ["실패 수렴", "키 문제도 네트워크 문제도 하나의 안내로 모아 체험 모드로 넘긴다"],
  ];
  const cw = (CW - 0.4) / 2;
  const ch = 1.18;
  items.forEach((it, i) => {
    const x = M + (i % 2) * (cw + 0.4);
    const y = 1.35 + Math.floor(i / 2) * (ch + 0.28);
    card(s, { x, y, w: cw, h: ch });
    s.addText(it[0], {
      x: x + 0.28, y: y + 0.16, w: cw - 0.56, h: 0.34, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 14, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x: x + 0.28, y: y + 0.52, w: cw - 0.56, h: 0.56, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  card(s, { x: M, y: 4.22, w: CW, h: 0.72, fill: C.white, line: C.light });
  s.addText("학생이 화면에 붙여넣는 인증키는 잠금을 여는 연출에만 쓰인다. 실제 호출에는 서버가 보관한 키를 쓰고, 학생 키는 서버로 전송되지도 않는다.", {
    x: M + 0.28, y: 4.22, w: CW - 0.56, h: 0.72, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 10.5, color: C.ink, lineSpacingMultiple: 1.2,
  });
}

// ───────────────────────────────────────────────────────────── 12 STEP 2 파이프라인
{
  const s = sheet(
    "STEP 2 · 학습이 브라우저 안에서 일어난다",
    "두 번째 단계가 이 프로젝트에서 기술적으로 가장 무거운 부분입니다. 학생 노트북 안에서 실제 전이학습이 돌아갑니다. 특징 추출기는 고정하고, 그 위에 붙인 작은 층만 학습합니다. 원리는 티처블 머신과 같습니다. 잎 질병 두 부류 말고 딸기 익음 세 단계 모드도 있고, 평가 뒤에는 견본 사진 구도에 숨은 편향을 학생이 직접 찾아 고친 뒤 다시 학습합니다."
  );
  flow(s, {
    y: 1.35, h: 1.42,
    nodes: [
      { title: "사진 모으기", sub: "잎 두 부류 또는\n딸기 익음 세 단계로 모은다" },
      { title: "특징 추출", sub: "MobileNet v2가 사진을\n숫자 1280개로 바꾼다" },
      { title: "헤드 학습", sub: "그 숫자 위에 작은 층을\n직접 학습시킨다" },
      { title: "모델 저장", sub: "학습 결과를 방 번호별\nIndexedDB에 넣는다" },
    ],
  });
  const cw = (CW - 0.4) / 2;
  const notes = [
    ["고정한 부분과 학습하는 부분", "이미지에서 특징을 뽑는 큰 신경망은 가중치를 고정해 그대로 쓴다.\n학생이 학습시키는 것은 그 위에 얹은 작은 분류층이다. 그래서 사진 수십 장으로도 학습이 끝난다."],
    ["외부로 나가지 않는다", "특징 추출기 약 2.8MB를 앱과 함께 배포한다.\n학습 중에 외부 CDN을 부르지 않아 과학관과 학교 방화벽 안에서도 그대로 돌아간다."],
  ];
  notes.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 3.02, w: cw, h: 1.52, fill: C.white });
    s.addText(it[0], {
      x: x + 0.28, y: 3.18, w: cw - 0.56, h: 0.34, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 13, bold: true, color: C.green,
    });
    s.addText(it[1], {
      x: x + 0.28, y: 3.54, w: cw - 0.56, h: 0.88, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.25,
    });
  });
  caption(s, "평가 뒤에는 견본 사진의 치우침(편향)을 찾아 고치고 다시 학습한다", 4.66);
}

// ───────────────────────────────────────────────────────────── 13 STEP 2 이유
{
  const s = sheet(
    "STEP 2 · 왜 서버가 아니라 브라우저인가",
    "학습을 서버로 보내면 구조는 단순해집니다. 그래도 브라우저를 고른 이유가 넷입니다. 특히 첫 번째, 학생 사진이 기기 밖으로 나가지 않는다는 점은 미성년자 대상 수업에서 양보할 수 없는 조건이었습니다."
  );
  const items = [
    ["사진이 나가지 않는다", "학생 얼굴이 함께 찍혀도 기기 안에서 끝난다. 서버는 사진을 받지 않는다"],
    ["서버 비용이 없다", "열다섯 명이 동시에 학습해도 서버가 하는 일은 없다. 계산은 각자의 PC가 한다"],
    ["방화벽 안에서 돈다", "외부 CDN을 부르지 않는다. 망이 닫힌 곳에서도 학습이 그대로 진행된다"],
    ["결과가 즉시 보인다", "학습 곡선과 정확도가 화면에서 바로 그려져 실험을 반복할 수 있다"],
  ];
  const cw = (CW - 0.4) / 2;
  const ch = 1.18;
  items.forEach((it, i) => {
    const x = M + (i % 2) * (cw + 0.4);
    const y = 1.35 + Math.floor(i / 2) * (ch + 0.28);
    card(s, { x, y, w: cw, h: ch });
    numDot(s, { x: x + 0.28, y: y + 0.22, d: 0.36, n: i + 1 });
    s.addText(it[0], {
      x: x + 0.76, y: y + 0.18, w: cw - 1.0, h: 0.44, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 14, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x: x + 0.28, y: y + 0.66, w: cw - 0.56, h: 0.44, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  banner(s, "그래픽 가속이 없는 PC는 자동으로 CPU 계산으로 내려가 학습을 마친다", 4.22);
}

// ───────────────────────────────────────────────────────────── 14 STEP 3 두 갈래
{
  const s = sheet(
    "STEP 3 · 보드와 브라우저가 만나는 두 갈래",
    "세 번째 단계는 실물입니다. 길이 둘로 나뉩니다. 올라가는 길은 측정값이고, 내려오는 길은 제어입니다. 실시간 구독 대신 폴링만 쓰는 이유는 학교망에서 웹소켓이 막히는 경우가 있기 때문입니다."
  );
  pill(s, { x: M, y: 1.3, w: 2.1, h: 0.3, text: "올라가는 길 · 측정값", size: 10 });
  flow(s, {
    y: 1.68, h: 0.95,
    nodes: [
      { title: "ESP32 보드", sub: "온도·습도·토양수분" },
      { title: "몇 초마다 전송", sub: "행 하나를 추가한다" },
      { title: "Supabase", sub: "측정값 표에 쌓인다" },
      { title: "브라우저", sub: "2초마다 읽어 그린다" },
    ],
    titleSize: 11, subSize: 9.5,
  });
  pill(s, { x: M, y: 2.85, w: 2.1, h: 0.3, text: "내려오는 길 · 제어", size: 10 });
  flow(s, {
    y: 3.23, h: 0.95,
    nodes: [
      { title: "브라우저", sub: "LED·팬·급수 버튼" },
      { title: "/api/device", sub: "값을 검사하고 보낸다" },
      { title: "Supabase", sub: "제어 상태가 바뀐다" },
      { title: "ESP32 보드", sub: "3초마다 확인해 실행" },
    ],
    titleSize: 11, subSize: 9.5,
  });
  caption(s, "학교망에서 웹소켓이 막히는 경우가 있어 실시간 구독 대신 REST 폴링만 쓴다", 4.4);
  caption(s, "그래서 버튼을 누르고 보드가 반응하기까지 최대 3초가 걸린다", 4.72);
}

// ───────────────────────────────────────────────────────────── 15 STEP 3 보안
{
  const s = sheet(
    "STEP 3 · 읽기는 직접, 쓰기는 반드시 서버로",
    "여기가 설계에서 가장 고민한 부분입니다. 브라우저에 심는 키는 개발자도구에서 그대로 보입니다. 그 키로 남의 방 보드를 켜고 끌 수 있다는 뜻입니다. 그래서 쓰기 경로를 하나로 모으고 세 가지 검사를 넣었습니다."
  );
  const lw = 3.5;
  card(s, { x: M, y: 1.35, w: lw, h: 2.9, fill: C.dark, line: C.dark });
  s.addText("문제", {
    x: M + 0.28, y: 1.55, w: lw - 0.56, h: 0.34, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 14, bold: true, color: C.white,
  });
  s.addText(
    "교육용 데이터베이스의 공개 키는 브라우저 번들에 그대로 들어간다.\n\n브라우저가 데이터베이스로 직접 쓰는 구조라면, 개발자도구를 연 학생이 같은 키로 아무 방 보드나 조작할 수 있다.\n\n인증이 없는 수업용 구조라 키를 숨길 방법이 없다.",
    {
      x: M + 0.28, y: 1.95, w: lw - 0.56, h: 2.1, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: "D8E8DC", lineSpacingMultiple: 1.25,
    }
  );
  const rx = M + lw + 0.35;
  const rw = CW - lw - 0.35;
  const checks = [
    ["보드 이름 검사", "esp32-01부터 16까지만 통과한다. 교탁 보드는 목록에 없다"],
    ["값 검사", "바꿀 수 있는 항목만 통과한다. 표시 문구는 16자, 탐구용 핀은 다섯 개로 제한한다"],
    ["요청 제한", "IP는 분당 240회, 보드 한 대는 분당 40회까지만 받는다"],
  ];
  checks.forEach((c, i) => {
    const y = 1.35 + i * 1.0;
    card(s, { x: rx, y, w: rw, h: 0.88, fill: C.white });
    s.addText(c[0], {
      x: rx + 0.24, y: y + 0.1, w: rw - 0.48, h: 0.32, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12.5, bold: true, color: C.green,
    });
    s.addText(c[1], {
      x: rx + 0.24, y: y + 0.42, w: rw - 0.48, h: 0.4, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.15,
    });
  });
  banner(s, "서비스 키를 넣으면 데이터베이스 단에서 브라우저 쓰기를 아예 잠근다", 4.45);
}

// ───────────────────────────────────────────────────────────── 16 한계 명시
{
  const s = sheet(
    "막는 것과 막지 못하는 것을 나눠 적었다",
    "보안 설계에서 중요한 것은 무엇을 못 막는지 아는 것입니다. 인증이 없는 수업용 구조라, 요청한 브라우저가 정말 그 방인지는 서버도 알 수 없습니다. 이 한계를 코드 주석과 문서에 그대로 적어 두었습니다."
  );
  const cw = (CW - 0.4) / 2;
  const cols = [
    ["막는다", C.card, C.dark, C.muted, [
      "규격을 벗어난 값과 항목",
      "허용하지 않은 보드와 핀 번호",
      "무제한 반복 요청",
      "다른 사이트에서 건너온 숨은 요청",
      "저장소 값을 고쳐 잠금을 푸는 시도",
    ]],
    ["막지 못한다", C.white, C.warn, C.ink, [
      "요청한 브라우저가 정말 그 방인지",
      "보드 제어·리더보드의 방 번호 사칭",
      "학생 인증이 없는 한 구분할 길이 없다",
      "계정 체계는 수업 범위를 넘어선다",
      "그래서 코드와 문서에 그대로 적어 두었다",
    ]],
  ];
  cols.forEach((col, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.35, w: cw, h: 2.9, fill: col[1], line: i === 1 ? C.warn : C.border });
    s.addText(col[0], {
      x: x + 0.3, y: 1.55, w: cw - 0.6, h: 0.38, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 15, bold: true, color: col[2],
    });
    col[4].forEach((line, j) => {
      s.addText(line, {
        x: x + 0.3, y: 2.06 + j * 0.42, w: cw - 0.6, h: 0.38, align: "left", valign: "middle", margin: 0,
        fontFace: F, fontSize: 10.5, color: col[3],
      });
    });
  });
  banner(s, "한계를 문서에 적어 두는 것까지가 설계다", 4.45);
}

// ───────────────────────────────────────────────────────────── 17 STEP 4
{
  const s = sheet(
    "STEP 4 · 내가 학습시킨 모델이 판정한다",
    "네 번째 단계는 앞서 학습한 모델을 실제로 쓰는 자리입니다. 웹캠으로 잎을 찍으면 STEP 2에서 만든 내 모델이 판정합니다. 신뢰도가 낮거나 학습한 사진과 너무 다른 장면이면 억지로 답하지 않고 판단보류를 표시합니다."
  );
  flow(s, {
    y: 1.35, h: 1.4,
    nodes: [
      { title: "웹캠 열기", sub: "브라우저가 카메라\n권한을 묻는다" },
      { title: "한 장면 잡기", sub: "화면의 프레임\n하나를 가져온다" },
      { title: "내 모델 실행", sub: "STEP 2에서 저장한\n모델을 꺼내 쓴다" },
      { title: "결과 표시", sub: "부류와 신뢰도를\n화면에 적는다" },
    ],
  });
  const cw = (CW - 0.4) / 2;
  const notes = [
    ["모른다고 말하게 만들었다", "가장 높은 확률이 75%에 못 미치거나 학습한 사진과 너무 다르면(학습 범위 밖) 판단보류로 적는다.\n틀린 확신보다 모른다고 말하는 편이 교육적으로 낫다고 판단했다."],
    ["프레임은 전송되지 않는다", "찍은 장면은 브라우저 안에서 계산에만 쓰이고 저장되지도 전송되지도 않는다.\n카메라 권한을 거부하면 예제 이미지로 판정을 이어간다."],
  ];
  notes.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 3.02, w: cw, h: 1.52, fill: C.white });
    s.addText(it[0], {
      x: x + 0.28, y: 3.18, w: cw - 0.56, h: 0.34, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 13, bold: true, color: C.green,
    });
    s.addText(it[1], {
      x: x + 0.28, y: 3.54, w: cw - 0.56, h: 0.88, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.25,
    });
  });
  caption(s, "네 단계가 끝나면 학생 손에는 날씨·진단·측정값·판정 네 가지 데이터가 남는다", 4.66);
}

// ───────────────────────────────────────────────────────────── 18 캡스톤 규칙
{
  const s = sheet(
    "캡스톤 · 내가 쓴 규칙이 진짜 기계를 움직인다",
    "마지막이 캡스톤입니다. 학생은 앞의 네 데이터에 이름을 붙이고, 파이썬 형태의 조건문을 직접 씁니다. 검사를 통과한 규칙은 10초마다 최신 센서값으로 평가되고, 참이 되면 서버를 지나 진짜 펌프가 돕니다. 딸기 익음 모드로 학습한 방은 딸기가 다 익었는지(ripe)도 조건으로 쓸 수 있습니다."
  );
  card(s, { x: M, y: 1.32, w: CW, h: 0.92, fill: C.code, line: C.code });
  s.addText("if soil < 40: give_water()", {
    x: M + 0.35, y: 1.32, w: CW - 0.7, h: 0.92, align: "left", valign: "middle", margin: 0,
    fontFace: MONO, fontSize: 20, bold: true, color: C.white,
  });
  s.addText("학생이 직접 타이핑하는 한 줄", {
    x: M, y: 2.3, w: CW, h: 0.26, align: "center", valign: "middle", margin: 0,
    fontFace: F, fontSize: 9.5, color: C.muted,
  });
  flow(s, {
    y: 2.66, h: 1.24,
    nodes: [
      { title: "규칙 작성", sub: "네 데이터에 이름을 붙이고\n조건문을 쓴다" },
      { title: "검사", sub: "빠진 괄호와 잘못된 이름을\n한국어로 짚어 준다" },
      { title: "10초마다 평가", sub: "최신 측정값으로\n조건이 참인지 본다" },
      { title: "보드 동작", sub: "서버를 지나 LED·팬·펌프가\n실제로 움직인다" },
    ],
  });
  caption(s, "조건이 참이 되는 순간 책상 위 펌프에서 물이 나온다. 이 장면이 수업의 마지막 장면이다", 4.08);
  banner(s, "데이터를 만든 사람과 규칙을 쓴 사람과 기계를 움직인 사람이 같다", 4.45);
}

// ───────────────────────────────────────────────────────────── 18-b 캡스톤 대결
{
  const s = sheet(
    "캡스톤 · 같은 조건에서 겨룬다",
    "캡스톤은 규칙을 쓰는 데서 끝나지 않습니다. 모든 방이 같은 조건에서 겨루는 세 판을 붙였습니다. 공통 시험은 선생님이 낸 같은 사진으로 모든 방의 AI를 채점하고, 두 대결은 학생이 쓴 규칙으로 가상 하우스를 돌립니다. 날씨와 난수를 고정해 같은 규칙이면 같은 점수가 나오고, 순위표에 오르는 점수는 서버가 같은 계산으로 다시 셉니다."
  );
  const rounds = [
    ["③", "AI 공통 시험", "선생님이 낸 사진을 모든 방의 모델이 같은 조건에서 판정한다.\n맞힘 10 · 판단보류 7 · 틀림 0"],
    ["④", "병해 대결 · 가상 7일", "가을비 사흘 동안 잿빛곰팡이병을 얼마나 막았는지 본다.\n지킨 포기 − 헛걸음·전기·마른 흙"],
    ["⑤", "생육 대결 · 가상 30일", "같은 날씨에서 한 달을 운영한 가상 순수익이다.\n수확 × 품질 − 물·전기·헛걸음"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  rounds.forEach((r, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.4, w: cw, h: 2.2 });
    pill(s, { x: x + 0.24, y: 1.6, w: 0.5, h: 0.3, text: r[0], size: 11 });
    s.addText(r[1], {
      x: x + 0.24, y: 2.0, w: cw - 0.48, h: 0.4, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 15, bold: true, color: C.dark,
    });
    s.addText(r[2], {
      x: x + 0.24, y: 2.48, w: cw - 0.48, h: 0.96, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  caption(s, "가상 농장의 카메라 판정 확률은 그 방 STEP 2 모델의 시험 성적을 따른다", 3.8);
  banner(s, "모니터링만 하면 스마트팜이 아니다. 판단하고 움직여야 점수가 난다", 4.3);
}

// ───────────────────────────────────────────────────────────── 19 안전장치
{
  const s = sheet(
    "물이 넘치지 않게 하는 세 개의 시계",
    "실물을 움직이면 안전이 기능보다 앞섭니다. 급수 간격 제한을 앱과 서버와 보드 세 곳에 각각 두었습니다. 어느 하나가 우회되거나 새로고침으로 초기화돼도 물은 넘치면 안 되기 때문입니다."
  );
  const clocks = [
    ["앱", "60초", "화면이 명령을 보낸 시각을 기억해 그 안에는 다시 보내지 않는다"],
    ["서버", "55초", "같은 보드의 급수 요청은 이 시간 안에 하나만 상류로 통과시킨다"],
    ["보드", "55초", "명령이 도착해도 아직 쿨다운 중이면 펌프를 돌리지 않는다"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  clocks.forEach((c, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.4, w: cw, h: 1.94 });
    pill(s, { x: x + 0.24, y: 1.6, w: 0.86, h: 0.3, text: c[0], size: 10 });
    s.addText(c[1], {
      x: x + 0.24, y: 1.98, w: cw - 0.48, h: 0.6, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 30, bold: true, color: C.dark,
    });
    s.addText(c[2], {
      x: x + 0.24, y: 2.62, w: cw - 0.48, h: 0.6, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  const extra = [
    ["연동 한 번에 급수 5회까지", "조건이 계속 참이어도 무한히 물을 주지 않는다. 다시 켜면 처음부터 센다"],
    ["LED와 팬은 30초 안에 다시 뒤집지 않는다", "경계값 근처에서 값이 흔들려도 몇 초마다 켜졌다 꺼지는 일이 없다"],
  ];
  const ew = (CW - 0.4) / 2;
  extra.forEach((e, i) => {
    const x = M + i * (ew + 0.4);
    card(s, { x, y: 3.5, w: ew, h: 1.0, fill: C.white });
    s.addText(e[0], {
      x: x + 0.26, y: 3.62, w: ew - 0.52, h: 0.3, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 11.5, bold: true, color: C.green,
    });
    s.addText(e[1], {
      x: x + 0.26, y: 3.94, w: ew - 0.52, h: 0.44, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10, color: C.muted, lineSpacingMultiple: 1.15,
    });
  });
  caption(s, "같은 장치를 세 곳에 둔 이유는 어느 하나가 지나쳐도 물은 넘치면 안 되기 때문이다", 4.62);
}

// ───────────────────────────────────────────────────────────── 20 폴백
{
  const s = sheet(
    "하나가 막혀도 수업은 멈추지 않는다",
    "이 표가 두 번째 설계 원칙의 실제 구현입니다. 다섯 가지 실패를 모두 미리 정의해 두었습니다. 어떤 경우에도 오류 화면 대신 다음 활동으로 넘어갑니다. 수업은 다시 찍을 수 없기 때문입니다."
  );
  const rows = [
    ["기상청 키나 네트워크가 막혔다", "체험 모드 날씨로 이어간다"],
    ["보드가 없거나 응답이 없다", "체험 모드 측정값으로 이어간다"],
    ["카메라 권한을 거부했다", "예제 이미지로 판정을 이어간다"],
    ["브라우저 저장이 막혔다", "메모리에 담고 배너로 알린다"],
    ["그래픽 가속을 쓸 수 없다", "CPU 계산으로 내려가 학습을 마친다"],
  ];
  const rh = 0.56;
  rows.forEach((r, i) => {
    const y = 1.38 + i * (rh + 0.12);
    card(s, { x: M, y, w: CW, h: rh, fill: i % 2 === 0 ? C.card : C.white });
    s.addText(r[0], {
      x: M + 0.3, y, w: 4.4, h: rh, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 11.5, color: C.ink,
    });
    arrow(s, { x: M + 4.75, y: y + rh / 2 - 0.11, w: 0.24, h: 0.22 });
    s.addText(r[1], {
      x: M + 5.2, y, w: CW - 5.5, h: rh, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 11.5, bold: true, color: C.dark,
    });
  });
  caption(s, "체험 모드는 화면에 그대로 표시된다. 지금 실물인지 아닌지 학생이 늘 알 수 있다", 4.94);
}

// ───────────────────────────────────────────────────────────── 21 검증
{
  const s = sheet(
    "무엇으로 확인했나",
    "마지막 부분입니다. 화면을 손으로 눌러 보는 대신 자동 회귀 시험을 붙였습니다. 접근성과 모바일 화면까지 포함해 94종이고, 수업 전에는 명령 한 줄로 전체를 점검합니다."
  );
  const stats = [
    ["94종", "자동 회귀 시험", "기능 70 · 접근성 12 · 모바일 12"],
    ["0건", "접근성 위반", "허브부터 캡스톤까지 자동 검사"],
    ["10회차", "베타테스트", "학생 시점 점검과 개선 반영"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  stats.forEach((st, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.4, w: cw, h: 1.86, fill: i === 0 ? C.dark : C.card, line: i === 0 ? C.dark : C.border });
    s.addText(st[0], {
      x: x + 0.24, y: 1.6, w: cw - 0.48, h: 0.66, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 32, bold: true, color: i === 0 ? C.white : C.dark,
    });
    s.addText(st[1], {
      x: x + 0.24, y: 2.28, w: cw - 0.48, h: 0.3, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12, bold: true, color: i === 0 ? "D8E8DC" : C.green,
    });
    s.addText(st[2], {
      x: x + 0.24, y: 2.6, w: cw - 0.48, h: 0.5, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10, color: i === 0 ? "D8E8DC" : C.muted, lineSpacingMultiple: 1.2,
    });
  });
  card(s, { x: M, y: 3.44, w: CW, h: 1.06, fill: C.white, line: C.light });
  s.addText("수업 전 점검은 명령 한 줄이다", {
    x: M + 0.3, y: 3.56, w: CW - 0.6, h: 0.32, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 12.5, bold: true, color: C.green,
  });
  s.addText("코드 검사, 빌드, 서버 키 확인, 배포본 회귀 시험, 접근성 검사를 한 번에 돌린다. 초록불이 아니면 그날 수업 자료를 배포하지 않는다.", {
    x: M + 0.3, y: 3.9, w: CW - 0.6, h: 0.48, align: "left", valign: "top", margin: 0,
    fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.2,
  });
  caption(s, "회귀 시험은 배포본을 상대로도 그대로 돌려 실제 서비스 상태를 확인한다", 4.66);
}

// ───────────────────────────────────────────────────────────── 22 규모
{
  const s = sheet(
    "만든 것의 크기",
    "규모입니다. 앱과 서버가 2만 6천 줄, 회귀 시험이 4천 5백 줄, 보드 펌웨어가 900줄 남짓입니다. 화면 10개와 API 라우트 9개, 그리고 교실에서 동시에 도는 보드 15대가 하나의 앱으로 묶여 있습니다. 고장에 대비한 예비 보드가 1대 더 있습니다."
  );
  const stats = [
    ["26,440", "줄", "앱과 서버 코드"],
    ["4,500", "줄", "자동 회귀 시험 코드"],
    ["911", "줄", "ESP32 보드 펌웨어"],
    ["15 + 1", "대", "동시에 도는 실물 보드\n(예비 1대)"],
  ];
  const cw = (CW - 0.3 * 3) / 4;
  stats.forEach((st, i) => {
    const x = M + i * (cw + 0.3);
    card(s, { x, y: 1.4, w: cw, h: 1.6 });
    s.addText([
      { text: st[0], options: { fontSize: 24, bold: true, color: C.dark } },
      { text: " " + st[1], options: { fontSize: 12, bold: true, color: C.green } },
    ], {
      x: x + 0.18, y: 1.62, w: cw - 0.36, h: 0.56, align: "center", valign: "middle", margin: 0,
      fontFace: F,
    });
    s.addText(st[2], {
      x: x + 0.18, y: 2.24, w: cw - 0.36, h: 0.6, align: "center", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  const parts = [
    ["실습 화면 10개", "허브, STEP 1부터 4, 캡스톤,\n마무리 퀴즈(10문항), 교사 화면,\n전자칠판, 자리 코드표"],
    ["API 라우트 9개", "날씨, 지역 이름, 보드 제어, 기록,\n대결 점수, 공통 시험, 자리 코드,\n초기화, 잠금 해제"],
    ["강사 자료 한 벌", "교안, 활동지, 슬라이드, 사용설명서, 문제해결 카드"],
  ];
  const pw = (CW - 0.34 * 2) / 3;
  parts.forEach((p, i) => {
    const x = M + i * (pw + 0.34);
    card(s, { x, y: 3.2, w: pw, h: 1.12, fill: C.white });
    s.addText(p[0], {
      x: x + 0.24, y: 3.34, w: pw - 0.48, h: 0.32, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12, bold: true, color: C.green,
    });
    s.addText(p[1], {
      x: x + 0.24, y: 3.68, w: pw - 0.48, h: 0.54, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  caption(s, "앱만 만든 것이 아니라 그 앱으로 수업을 진행할 수 있는 상태까지 만들었다", 4.5);
}

// ───────────────────────────────────────────────────────────── 23 한계와 다음
{
  const s = sheet(
    "한계와 다음 단계",
    "남은 과제입니다. 세 가지 한계가 분명하고, 각각에 다음 수가 있습니다. 특히 인증을 붙이면 지금 막지 못한다고 적어 둔 방 사칭 문제를 구조적으로 해결할 수 있습니다."
  );
  const rows = [
    ["보드 제어·리더보드는 방 사칭을 막지 못한다", "캡스톤 점수에 붙인 자리 코드나 학생 인증을\n여기까지 넓히면 막을 수 있다"],
    ["폴링이라 반응까지 최대 3초가 걸린다", "망이 허용되는 환경에서는 실시간 구독을 함께 쓸 수 있다"],
    ["판정이 딸기 한 작물에 머문다", "작물을 늘리면 같은 흐름으로 다른 작물도 판정한다"],
  ];
  const cw = (CW - 0.4) / 2;
  s.addText("지금의 한계", {
    x: M + 0.3, y: 1.3, w: cw - 0.6, h: 0.3, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 12, bold: true, color: C.muted,
  });
  s.addText("다음 단계", {
    x: M + cw + 0.7, y: 1.3, w: cw - 0.6, h: 0.3, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 12, bold: true, color: C.green,
  });
  rows.forEach((r, i) => {
    const y = 1.68 + i * 0.88;
    card(s, { x: M, y, w: cw, h: 0.74, fill: C.white });
    s.addText(r[0], {
      x: M + 0.28, y, w: cw - 0.56, h: 0.74, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 11, color: C.ink, lineSpacingMultiple: 1.15,
    });
    arrow(s, { x: M + cw + 0.07, y: y + 0.26, w: 0.26, h: 0.22 });
    card(s, { x: M + cw + 0.4, y, w: cw, h: 0.74, fill: C.card });
    s.addText(r[1], {
      x: M + cw + 0.68, y, w: cw - 0.56, h: 0.74, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 11, bold: true, color: C.dark, lineSpacingMultiple: 1.15,
    });
  });
  banner(s, "지금도 수업에서 쓰이고 있고, 다음 차수 기록이 다시 설계로 들어간다", 4.46);
}

// ───────────────────────────────────────────────────────────── 24 마무리
{
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.card };
  s.addText("학생이 쓴 한 줄이", {
    x: 0.9, y: 1.5, w: 8.2, h: 0.72, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 32, bold: true, color: C.dark,
  });
  s.addText("책상 위 펌프를 돌린다", {
    x: 0.9, y: 2.22, w: 8.2, h: 0.82, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 38, bold: true, color: C.green,
  });
  s.addShape(pres.ShapeType.roundRect, {
    x: 0.92, y: 3.2, w: 1.9, h: 0.066, rectRadius: 0.033, fill: { color: C.light },
  });
  s.addText("공공데이터와 AI와 실물 기계를 한 수업 안에서 잇는 경험을,\n설치 없이 브라우저 하나로 만들었습니다.", {
    x: 0.9, y: 3.4, w: 8.2, h: 0.8, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 14, color: C.muted, lineSpacingMultiple: 1.3,
  });
  s.addText("스마트팜 실습실", {
    x: 0.92, y: 4.62, w: 4, h: 0.3, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 12, bold: true, color: C.dark,
  });
  s.addText("doctor-green-edu.vercel.app", {
    x: 4.9, y: 4.62, w: 4.2, h: 0.3, align: "right", valign: "middle", margin: 0,
    fontFace: MONO, fontSize: 11, color: C.muted,
  });
  s.addNotes("마무리 문장입니다. 질문을 받겠습니다. 시연 요청이 있으면 배포 주소에서 바로 보여 줄 수 있습니다.");
}

await pres.writeFile({ fileName: OUT });
console.log("wrote", OUT, "slides:", page);
