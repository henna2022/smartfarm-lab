// 캡스톤 발표용 슬라이드 생성기 (scripts/make_capstone_deck.mjs)
//
//   pptxgenjs 는 앱 런타임과 무관해 package.json 에 넣지 않는다 (문서 파이프라인 전용).
//   실행법은 둘 중 하나:
//     ① 저장소 루트에서. package.json·package-lock.json 을 건드리지 않고 node_modules 에만 받는다
//        (다음 `npm ci` 때 사라진다):
//          npm i --no-save pptxgenjs
//          node scripts/make_capstone_deck.mjs docs/스마트팜실습실_캡스톤_발표.pptx
//     ② 저장소 밖 임시 폴더에 받아 그 폴더에서 실행:
//          mkdir -p /tmp/pptxbuild && cd /tmp/pptxbuild && npm i pptxgenjs
//          node <저장소>/scripts/make_capstone_deck.mjs <저장소>/docs/스마트팜실습실_캡스톤_발표.pptx
//   ESM `import "pptxgenjs"` 는 이 파일 위치 기준으로만 모듈을 찾아 ②가 통하지 않으므로,
//   아래 loadPptxgen() 이 실행한 폴더(cwd)의 node_modules 를 먼저 보고 저장소 쪽을 그다음에 본다.
//   PDF(글꼴 포함본)는 끝에 --pdf 를 붙이면 pptx 옆에 같이 쓴다(LibreOffice·Paperlogy 설치된 맥에서, 확인은 pdffonts):
//          node scripts/make_capstone_deck.mjs docs/스마트팜실습실_캡스톤_발표.pptx --pdf
//     soffice --convert-to pdf 를 그대로 쓰면 한글과 숫자·영문·괄호 사이에 아시아 문자 간격이 들어가
//     「250 만 7 천 명」처럼 벌어진다. --pdf 는 임시 프로필의 파이썬 매크로로 모든 문단의 그 간격을 끄고 내보낸다.
//     (PowerPoint 자동화는 저장 위치 권한 창에서 멈춰 쓰지 않는다.)
//
//   ▸ 디자인 토큰: 앱 팔레트(app/globals.css)를 따른다. 표면 4ECAA0(잉크 글자) · 글자색 2D7A5F ·
//     짙은 색 0F4636/175E48 · 연한 바탕 E8F4EE. 네이비 계열은 쓰지 않는다(예외: 18쪽 코드 상자는 앱 코드 편집기와 같은 0F172A). 폰트 Paperlogy.
//   ▸ 앱 캡처: docs/capstone-img/*.png (2026-10-18, 개발 서버 12번 방, 쓰기 요청 전부 차단, 체험 모드).
//     capstone-exam 은 docs/guide-img/cap/cap-capstone-exam.png(e5c5217)에서 제목~점수~첫 줄 카드만
//     (0,0)-(1128,972) 로 자른 것(공통 시험 점수는 화면 예시). capstone-rules 는 cap-capstone-rule.png(e5c5217)의
//     아래 규칙 카드 하나만 (90,435)-(1478,731) 로 자른 것. 두 원본을 다시 찍으면 카드 테두리를 다시 찾아 같은 여백으로 자른다.
//     capstone-battle 은 docs/guide-img/cap/cap-capstone-battle.png(bb982d6)에서 ④ 병해 대결 제목~점수~자리 코드 안내만
//     (66,321)-(730,648) 로 잘라 19쪽 같은 상자에서 크게 보이게 한 것(PDF 실측 제목 약 15pt · 설명 11pt · 점수 38pt).
//     5·9·12·14쪽 캡처는 상자 폭이 정해져 있어 의미 있는 범위를 남기면 본문이 10pt 아래라 자르지 않았다.
//   ▸ 카피 규칙: 제목은 핵심 낱말만, 본문은 개조식, 한 장에 강조 하나, 엠대시·이모지 금지,
//     브랜드는 「스마트팜 실습실」, 총 수업 시간 주장 금지, 폴백은 「체험 모드」.
//   ▸ 수치 출처: 회귀 시험 전체 = `npx playwright test --list`(서버 검증 셋을 뺀 목록, a11y·mobile 포함)
//     + `SERVER_PROBES=1 npx playwright test --list`(서버 검증 3개). 기본 실행은 목록에서 a11y·mobile(A11Y·MOBILE 없으면 건너뜀)을 뺀 수.
//     코드 줄 수는 한 커밋의 app/·lib/ .ts·.tsx, e2e/ 전체, firmware/src·include 의 .cpp·.h 줄 수 합. 화면 수는 app 아래 page.tsx(루트 이동 페이지 뺌).
//     다시 세면 2·7·22·23쪽, 노트, 23쪽 캡션의 기준(지금 기준: 2026-10-20 · 6e829c7: 131개 = 기본 실행 104 · 접근성 12 · 모바일 12 · 서버 검증 3,
//     27,874·5,613·825줄, 화면 12개)과 README.md·docs/beta-test-checklist.md 의 같은 값을 함께 바꾼다.
//   ▸ 각 장에 발표자 노트(addNotes)가 들어 있다. 15분 발표 기준 25장.
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";
import path from "node:path";

function loadPptxgen() {
  const bases = [path.join(process.cwd(), "package.json"), import.meta.url];
  for (const base of bases) {
    try {
      const req = createRequire(base);
      const mod = req("pptxgenjs");
      return { pptxgen: mod.default ?? mod, JSZip: req("jszip") }; // jszip 은 pptxgenjs 의존성이라 함께 깔린다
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
const { pptxgen, JSZip } = loadPptxgen();

const OUT = process.argv[2] || "capstone.pptx";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const C = {
  ink: "1A1A1A",
  dark: "0F4636",
  deep: "175E48",
  green: "2D7A5F",
  surface: "4ECAA0",
  muted: "55625C",
  card: "E8F4EE",
  border: "CFE3D8",
  white: "FFFFFF",
  warn: "B45309",
};
const F = "Paperlogy";
const MONO = F;

const W = 10;
const M = 0.65;
const CW = W - M * 2; // 8.7

const pres = new pptxgen();
pres.layout = "LAYOUT_16x9";
pres.author = "스마트팜 실습실";
pres.title = "스마트팜 실습실 캡스톤 발표";

// Paperlogy Bold advance widths: wrap only at spaces, never inside a Korean word.
const textAdvances = {" ": 0.22, "!": 0.3133, "\"": 0.4689, "#": 0.7933, "$": 0.6344, "%": 0.9989, "&": 0.7933, "'": 0.2478, "(": 0.33, ")": 0.3311, "*": 0.47, "+": 0.6589, ",": 0.2778, "-": 0.4278, ".": 0.2778, "/": 0.3789, "0": 0.6667, "1": 0.6667, "2": 0.6667, "3": 0.6667, "4": 0.6667, "5": 0.6667, "6": 0.6667, "7": 0.6667, "8": 0.6667, "9": 0.6667, ":": 0.2778, ";": 0.2778, "<": 0.6589, "=": 0.6589, ">": 0.6589, "?": 0.6489, "@": 1.15, "A": 0.7633, "B": 0.7667, "C": 0.7367, "D": 0.8344, "E": 0.6689, "F": 0.6467, "G": 0.7811, "H": 0.8156, "I": 0.3067, "J": 0.5278, "K": 0.74, "L": 0.6011, "M": 0.9744, "N": 0.8211, "O": 0.8567, "P": 0.73, "Q": 0.8567, "R": 0.7344, "S": 0.6344, "T": 0.6078, "U": 0.7956, "V": 0.7422, "W": 1.1811, "X": 0.7056, "Y": 0.67, "Z": 0.67, "[": 0.3367, "\\": 0.3789, "]": 0.3367, "^": 0.66, "_": 0.5556, "`": 0.4489, "a": 0.6222, "b": 0.7033, "c": 0.5944, "d": 0.7044, "e": 0.6367, "f": 0.3744, "g": 0.7133, "h": 0.7033, "i": 0.2878, "j": 0.2944, "k": 0.66, "l": 0.2878, "m": 1.0844, "n": 0.6989, "o": 0.6622, "p": 0.7033, "q": 0.7033, "r": 0.4244, "s": 0.5278, "t": 0.4289, "u": 0.6944, "v": 0.5944, "w": 0.9511, "x": 0.59, "y": 0.5944, "z": 0.5433, "{": 0.3567, "|": 0.34, "}": 0.3567, "~": 0.6589};
function wrapWords(text, width, size) {
  // 한글 글자 폭은 Paperlogy 실측 0.88em. LibreOffice 의 한글·영문 사이 자동 간격을 감안해 0.92em 과 여유 5% 를 둔다
  const limit = width * 72 / size * 0.95;
  const measure = value => [...value].reduce((sum, ch) => sum + (textAdvances[ch] ?? 0.92), 0);
  const greedy = (words, max) => {
    const rows = [];
    let row = "";
    for (const word of words) {
      const next = row ? `${row} ${word}` : word;
      if (row && measure(next) > max) { rows.push(row); row = word; }
      else row = next;
    }
    rows.push(row);
    return rows;
  };
  return text.split("\n").map(line => {
    const words = line.split(" ");
    const rows = greedy(words, limit);
    if (rows.length < 2) return line;
    // 줄 수는 그대로 두고 가장 긴 줄이 가장 짧아지게 나눈다(한두 글자 꼬리 방지)
    let lo = Math.max(...words.map(measure));
    let hi = limit;
    for (let i = 0; i < 24; i += 1) {
      const mid = (lo + hi) / 2;
      if (greedy(words, mid).length <= rows.length) hi = mid;
      else lo = mid;
    }
    return greedy(words, hi).join("\n");
  }).join("\n");
}
const addSlide = pres.addSlide.bind(pres);
pres.addSlide = (...args) => {
  const slide = addSlide(...args);
  const addText = slide.addText.bind(slide);
  slide.addText = (text, options) => {
    if (typeof text === "string" && options?.fontSize && options?.w) {
      text = wrapWords(text, options.w, options.fontSize);
    } else if (Array.isArray(text) && options?.fontSize && options?.w) {
      // 줄을 나눈 조각은 soft break 로 이어 붙인다(새 문단·새 글머리를 만들지 않게)
      text = text.flatMap(run => {
        // pptxgenjs 는 run 마다 문단 속성(pPr)을 다시 쓰므로, 이어지는 조각도 같은 글머리·간격 옵션을 그대로 가져가야
        // 글머리가 사라지거나 내어쓰기가 풀리지 않는다(글머리 문자는 문단 첫머리에만 찍힌다)
        const { bullet, breakLine } = run.options ?? {};
        const parts = wrapWords(String(run.text), options.w - (bullet ? 0.16 : 0),
          run.options?.fontSize ?? options.fontSize).split("\n");
        return parts.map((part, k) => ({
          text: part,
          options: {
            ...run.options,
            ...(k === 0 ? {} : { softBreakBefore: true }),
            breakLine: k === parts.length - 1 ? breakLine : false,
          },
        }));
      });
    }
    return addText(text, options);
  };
  return slide;
};

const shadow = () => ({ type: "outer", angle: 90, blur: 2, offset: 1, color: C.dark, opacity: 0.045 });

let page = 0;

/** 본문 슬라이드 한 장 (제목 막대 · 제목 · 하단 브랜드·구분 · 쪽번호) */
function sheet(title, notes, tag) {
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.white };
  s.addShape(pres.ShapeType.roundRect, {
    x: M, y: 0.47, w: 0.1, h: 0.5, rectRadius: 0.05, fill: { color: C.surface },
  });
  s.addText(title, {
    x: 0.91, y: 0.42, w: 8.44, h: 0.6, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 26, bold: true, color: C.dark,
  });
  s.addText(tag ? `스마트팜 실습실   ${tag}` : "스마트팜 실습실", {
    x: M, y: 5.28, w: 4, h: 0.24, align: "left", valign: "middle", margin: 0,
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
function card(s, { x, y, w, h, fill = C.white, line = C.border }) {
  s.addShape(pres.ShapeType.roundRect, {
    x, y, w, h, rectRadius: 0.08,
    fill: { color: fill === C.card ? C.white : fill },
    line: { color: line, width: 0.7 },
    shadow: shadow(),
  });
}

/** 번호 원 */
function numDot(s, { x, y, d = 0.42, n, fill = C.card, color = C.dark }) {
  s.addShape(pres.ShapeType.ellipse, { x, y, w: d, h: d, fill: { color: fill } });
  s.addText(String(n), {
    x, y, w: d, h: d, align: "center", valign: "middle", margin: 0,
    fontFace: F, fontSize: 14, bold: true, color,
  });
}

/** 알약 라벨 */
function pill(s, { x, y, w, h = 0.32, text, fill = C.card, color = C.dark, size = 11 }) {
  s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: h / 2, fill: { color: fill } });
  s.addText(text, {
    x, y, w, h, align: "center", valign: "middle", margin: 0,
    fontFace: F, fontSize: size, bold: true, color,
  });
}

/** 개조식 목록 */
function bullets(s, lines, { x, y, w, h, size = 11, color = C.ink, valign = "top", spacing = 5 }) {
  s.addText(
    // 한 항목 안의 \n 은 새 글머리가 아니라 같은 항목 안의 줄바꿈(soft break)으로 넣는다
    lines.flatMap((t, i) => t.split("\n").map((part, j, arr) => ({
      text: part,
      options: {
        bullet: { indent: 11 }, paraSpaceAfter: spacing,
        ...(j === 0 ? {} : { softBreakBefore: true }),
        breakLine: j === arr.length - 1 && i < lines.length - 1,
      },
    }))),
    { x, y, w, h, align: "left", valign, margin: 0, fontFace: F, fontSize: size, color, lineSpacingMultiple: 1.15 },
  );
}

/** 앱 캡처: 상자 안에 비율을 지켜 넣고 얇은 테두리를 두른다 */
function shot(s, rel, { x, y, w, h, align = "center" }) {
  const file = path.join(ROOT, rel);
  const b = readFileSync(file);
  const pw = b.readUInt32BE(16);
  const ph = b.readUInt32BE(20);
  const r = Math.min(w / pw, h / ph);
  const iw = pw * r;
  const ih = ph * r;
  const ix = align === "left" ? x : align === "right" ? x + w - iw : x + (w - iw) / 2;
  const iy = y + (h - ih) / 2;
  s.addImage({ path: file, x: ix, y: iy, w: iw, h: ih });
  s.addShape(pres.ShapeType.rect, { x: ix, y: iy, w: iw, h: ih, fill: { type: "none" }, line: { color: C.border, width: 0.75 } });
  return { x: ix, y: iy, w: iw, h: ih };
}

/** 오른쪽 화살표 */
function arrow(s, { x, y, w = 0.26, h = 0.24 }) {
  s.addShape(pres.ShapeType.rightArrow, { x, y, w, h, fill: { color: C.surface } });
}

/**
 * 가로 흐름도: 노드 n개를 균등 배치하고 사이에 화살표를 넣는다.
 * nodes: [{ title, sub, fill, color, subColor }]
 */
function flow(s, { y, h, nodes, x0 = M, width = CW, gap = 0.34, titleSize = 12, subSize = 11 }) {
  const n = nodes.length;
  const w = (width - gap * (n - 1)) / n;
  nodes.forEach((node, i) => {
    const x = x0 + i * (w + gap);
    card(s, { x, y, w, h, fill: node.fill || C.card, line: node.line || C.border });
    s.addText(node.title, {
      x: x + 0.1, y: y + 0.14, w: w - 0.2, h: 0.3, align: "center", valign: "middle", margin: 0,
      fontFace: F, fontSize: titleSize, bold: true, color: node.color || C.dark,
    });
    s.addText(node.sub, {
      x: x + 0.1, y: y + 0.46, w: w - 0.2, h: h - 0.58, align: "center", valign: "top", margin: 0,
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
    x: opts.x ?? M, y, w: opts.w ?? CW, h: opts.h || 0.3, align: opts.align || "center", valign: "middle", margin: 0,
    fontFace: F, fontSize: opts.size || 9.5, color: opts.color || C.muted, lineSpacingMultiple: 1.2,
  });
}

/** 제목 + 개조식 카드 (제목 글자색 green) */
function bulletCard(s, { x, y, w, h, title, lines, fill = C.white, size = 11 }) {
  card(s, { x, y, w, h, fill });
  s.addText(title, {
    x: x + 0.26, y: y + 0.14, w: w - 0.52, h: 0.34, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 13, bold: true, color: C.green,
  });
  bullets(s, lines, { x: x + 0.26, y: y + 0.54, w: w - 0.52, h: h - 0.66, size });
}

// ───────────────────────────────────────────────────────────── 01 표지
{
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.card };
  s.addText("스마트팜 실습실", {
    x: 0.92, y: 1.45, w: 8.4, h: 0.99, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 44, bold: true, color: C.dark,
  });
  s.addShape(pres.ShapeType.roundRect, {
    x: 0.92, y: 2.64, w: 1.9, h: 0.066, rectRadius: 0.033, fill: { color: C.surface },
  });
  s.addText("공공데이터·AI·IoT를 브라우저 하나로 잇는 체험형 웹 실습", {
    x: 0.92, y: 2.81, w: 8.4, h: 0.66, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 21, color: C.green,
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
    "안녕하세요. 스마트팜 실습실을 발표하겠습니다.\n학생이 브라우저에서 공공데이터, AI, IoT를 차례로 연결하고, 마지막에 자기가 쓴 규칙으로 실제 보드를 움직여 보는 웹앱입니다.\n왜 만들었는지, 그리고 데이터가 어떤 길로 흐르는지를 중심으로 말씀드리겠습니다."
  );
}

// ───────────────────────────────────────────────────────────── 02 발표 순서
{
  const s = sheet("발표 순서", "발표는 네 부분입니다. 배경과 구성은 짧게 하고, 세 번째 구조 설명에 시간을 가장 많이 쓰겠습니다.");
  const items = [
    ["배경", "농촌 고령화, 화면 속에만 머무는 실습"],
    ["구성", "날씨·AI 비전·센서·카메라 네 단계와 캡스톤"],
    ["구조", "브라우저에서 보드까지 데이터 경로와 설계 이유"],
    ["검증", "회귀 시험 131개, 수업 운영 기록"],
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
      fontFace: F, fontSize: 12, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
}

// ───────────────────────────────────────────────────────────── 03 배경 1
{
  const s = sheet(
    "농가 고령화",
    "먼저 배경입니다. 국가데이터처 2025 농림어업총조사 확정치를 보면 농가인구 두 명 중 한 명이 65세 이상입니다. 39세 이하는 4월 잠정 발표 기준으로 열 명 중 한 명 남짓입니다.\n농가인구는 5년 전보다 19만 3천 명 많게 나왔는데, 국가데이터처는 조사 명부를 행정자료로 넓힌 영향이 크다고 설명합니다. 그래서 늘었다고는 말하지 않겠습니다.\n줄어드는 일손을 기술로 메워야 하고, 스마트팜은 그 방법 가운데 하나입니다.",
    "배경"
  );
  const stats = [
    ["농가인구", "250만 7천 명", "국민 100명 중 약 5명", false],
    ["65세 이상 비율", "51.3%", "두 명 중 한 명", true],
    ["39세 이하 비율", "12.9%", "열 명 중 한 명 남짓", false],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  stats.forEach((st, i) => {
    const x = M + i * (cw + 0.4);
    const hi = st[3];
    card(s, { x, y: 1.45, w: cw, h: 3.15, fill: hi ? C.surface : C.card, line: hi ? C.surface : C.border });
    s.addText(st[0], {
      x: x + 0.26, y: 1.8, w: cw - 0.52, h: 0.3, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12, bold: true, color: hi ? C.ink : C.muted,
    });
    s.addText(st[1], {
      x: x + 0.18, y: 2.55, w: cw - 0.36, h: 0.7, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: i === 0 ? 22 : 34, bold: true, color: hi ? C.ink : C.dark,
    });
    s.addText(st[2], {
      x: x + 0.26, y: 3.65, w: cw - 0.52, h: 0.6, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 12, color: hi ? C.ink : C.muted, lineSpacingMultiple: 1.2,
    });
  });
  caption(s, "출처: 국가데이터처, 2025 농림어업총조사. 농가인구·65세 이상은 확정(2026년 9월), 39세 이하는 잠정(2026년 4월)", 4.8);
}

// ───────────────────────────────────────────────────────────── 04 배경 2
{
  const s = sheet(
    "기존 실습의 한계",
    "그런데 교육용 스마트팜 실습은 시뮬레이션인 경우가 많습니다. 버튼을 누르면 정해 둔 값이 나오고, 모델은 이미 학습돼 있고, 기계는 영상으로만 봅니다.\n학생이 만든 것이 실제로 무엇을 바꾸는지 확인하기 어렵습니다.\n그래서 오른쪽 네 가지가 모두 실제로 동작하는 실습을 목표로 잡았습니다.",
    "배경"
  );
  const cw = (CW - 0.4) / 2;
  const rows = [
    ["지금까지의 실습", false, [
      "버튼을 누르면 미리 정한 값 출력",
      "이미 학습된 AI 모델 제공",
      "기계는 영상·사진으로만 관찰",
      "수업 후 남는 결과물 없음",
    ]],
    ["필요했던 실습", true, [
      "기상청 실데이터 수신",
      "내 사진으로 직접 학습",
      "책상 위 보드의 실측값 전송",
      "내가 쓴 규칙으로 실제 펌프 구동",
    ]],
  ];
  rows.forEach((r, i) => {
    const x = M + i * (cw + 0.4);
    const hi = r[1];
    card(s, { x, y: 1.35, w: cw, h: 3.6, fill: hi ? C.dark : C.card, line: hi ? C.dark : C.border });
    s.addText(r[0], {
      x: x + 0.3, y: 1.62, w: cw - 0.6, h: 0.4, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 16, bold: true, color: hi ? C.white : C.dark,
    });
    bullets(s, r[2], { x: x + 0.3, y: 2.2, w: cw - 0.6, h: 2.5, size: 15, spacing: 34, color: hi ? C.white : C.muted });
  });
}

// ───────────────────────────────────────────────────────────── 05 구성
{
  const s = sheet(
    "네 단계 구성",
    "학생은 방 번호를 고르고 네 단계를 차례로 지나갑니다. 위 화면은 실제 허브 화면으로, 12번 방이 날씨와 AI 단계를 끝낸 상태입니다.\n단계마다 데이터가 하나씩 생기고, 마지막 캡스톤에서 그 데이터를 규칙으로 엮어 자기 앱을 완성합니다.",
    "구성"
  );
  shot(s, "docs/capstone-img/hub-steps.png", { x: M, y: 1.3, w: CW, h: 1.75 });
  const items = [
    ["공공데이터 날씨", "기상청 초단기실황\n서버가 대신 호출"],
    ["AI 비전", "브라우저 안\n전이학습"],
    ["IoT 센서", "책상 위 ESP32 보드\n실측값 전송"],
    ["카메라", "웹캠 장면을\n내 모델이 판정"],
  ];
  const gap = 0.14;
  const cw = (CW - 0.24 - gap * 3) / 4;
  items.forEach((it, i) => {
    const x = M + 0.12 + i * (cw + gap);
    s.addText(it[0], {
      x, y: 3.3, w: cw, h: 0.32, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 13, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x, y: 3.66, w: cw, h: 0.6, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  caption(s, "캡스톤에서 네 데이터를 규칙으로 엮어 보드 구동", 4.55, { align: "left", size: 11.5, color: C.green });
  caption(s, "허브 화면(12번 방, 개발 서버)", 3.06, { align: "right", size: 10 });
}

// ───────────────────────────────────────────────────────────── 06 설계 원칙
{
  const s = sheet(
    "설계 원칙",
    "설계할 때 세 가지를 지켰습니다.\n첫째, 실제 공공 API와 실제 학습, 실제 보드를 씁니다.\n둘째, 무엇이 끊겨도 체험 모드로 수업을 이어 갑니다.\n셋째, 설치 없이 주소만 열면 시작합니다.\n뒤에 나오는 구조 결정은 대부분 두 번째 조건에서 나왔습니다. 수업은 중간에 멈췄다가 다시 시작하기 어렵기 때문입니다.",
    "구성"
  );
  const items = [
    ["실제 동작", "실제 공공 API\n실제 학습\n실제 보드"],
    ["중단 없는 수업", "키·네트워크·보드·웹캠 중\n하나가 끊겨도 체험 모드로 진행"],
    ["설치 없음", "학교 PC에서 주소만 열면 시작\n학생 계정·프로그램 설치 불필요"],
  ];
  const cw = CW;
  items.forEach((it, i) => {
    const x = M;
    const y = 1.35 + i * 1.18;
    card(s, { x, y, w: cw, h: 1.02, fill: i === 1 ? C.surface : C.white });
    numDot(s, { x: x + 0.28, y: y + 0.12, d: 0.5, n: i + 1 });
    s.addText(it[0], {
      x: x + 1.0, y: y + 0.16, w: 2.5, h: 0.34, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 16, bold: true, color: i === 1 ? C.ink : C.dark,
    });
    s.addText(it[1], {
      x: x + 3.8, y: y + 0.16, w: 4.6, h: 0.72, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 13, color: i === 1 ? C.ink : C.muted, lineSpacingMultiple: 1.15,
    });
  });
}

// ───────────────────────────────────────────────────────────── 07 전체 구조
{
  const s = sheet(
    "전체 구조",
    "이제 구조입니다. 층은 넷입니다. 학생 브라우저, 저희 서버의 API 라우트, 기상청·OpenStreetMap·교육용 Supabase 같은 외부 서비스, 그리고 책상 위 보드입니다.\nSTEP 1 화면의 지역 이름은 서버가 OpenStreetMap의 Nominatim에 물어 받아 옵니다.\n측정값 같은 읽기는 브라우저가 Supabase에서 직접 가져오고, 보드 제어 같은 쓰기는 반드시 저희 서버를 거칩니다. 이 구분이 뒤의 보안 설계로 이어집니다.",
    "구조"
  );
  flow(s, {
    y: 1.35, h: 1.6,
    nodes: [
      { title: "학생 브라우저", sub: "화면 12개\n상태·모델 저장\n학습·판정 실행" },
      { title: "우리 서버", sub: "API 라우트 9개\n키 보관·값 검증\n요청 제한" },
      { title: "외부 서비스", sub: "기상청 초단기실황\nOSM 지역 이름\n교육용 Supabase" },
      { title: "ESP32 보드", sub: "방마다 한 대\n측정값 전송\n제어 상태 확인" },
    ],
  });
  const hops = [
    ["읽기", "브라우저가 Supabase에서\n측정값 직접 조회"],
    ["쓰기", "브라우저 → 우리 서버 → 외부\n검증·제한 통과분만 전달"],
    ["보드", "몇 초 간격으로\n측정값 전송·제어 상태 확인"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  hops.forEach((h, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 3.25, w: cw, h: 1.4, fill: C.white });
    s.addText(h[0], {
      x: x + 0.24, y: 3.4, w: cw - 0.48, h: 0.34, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 13, bold: true, color: C.green,
    });
    s.addText(h[1], {
      x: x + 0.24, y: 3.8, w: cw - 0.48, h: 0.75, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.ink, lineSpacingMultiple: 1.25,
    });
  });
}

// ───────────────────────────────────────────────────────────── 08 화면 흐름
{
  const s = sheet(
    "화면 순서",
    "방 번호를 고르면 그 방의 진행 상태가 만들어지고, 앞 단계를 끝내야 다음 단계가 열립니다.\n선생님 확인 버튼을 누르면 방 번호와 진행 코드가 전체화면으로 뜹니다. 아래 코드는 7번 방이 날씨와 AI를 끝냈고 센서와 카메라는 아직이라는 뜻입니다.\n이 코드는 서버를 거치지 않고 화면에서 바로 만듭니다.",
    "구조"
  );
  const steps = ["방 선택", "STEP 1\n날씨", "STEP 2\nAI 비전", "STEP 3\n센서", "STEP 4\n카메라", "캡스톤", "마무리"];
  const n = steps.length;
  const gap = 0.14;
  const w = (CW - gap * (n - 1)) / n;
  steps.forEach((t, i) => {
    const x = M + i * (w + gap);
    const hi = i === 5;
    card(s, { x, y: 1.4, w, h: 0.82, fill: hi ? C.surface : C.card, line: hi ? C.surface : C.border });
    s.addText(t, {
      x, y: 1.4, w, h: 0.82, align: "center", valign: "middle", margin: 0,
      fontFace: F, fontSize: 11, bold: true, color: hi ? C.ink : C.dark, lineSpacingMultiple: 1.1,
    });
  });
  const cw = (CW - 0.4) / 2;
  const info = [
    ["단계 잠금", [
      "앞 단계 완료 후 다음 단계 열림",
      "방 번호별 진행 상태를 브라우저에 저장",
      "검수용 잠금 해제는 서버 서명 쿠키로만",
    ]],
    ["선생님 확인", [
      "방 번호·진행 코드 전체화면 표시",
      "교사가 자리를 돌지 않고 진도 확인",
      "서버 전송 없음",
    ]],
  ];
  info.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    bulletCard(s, { x, y: 2.5, w: cw, h: 1.66, title: it[0], lines: it[1], fill: C.white });
  });
  s.addText("R07-W1Y1S0C0", {
    x: M, y: 4.36, w: CW, h: 0.34, align: "center", valign: "middle", margin: 0,
    fontFace: MONO, fontSize: 15, bold: true, color: C.green,
  });
  caption(s, "7번 방 · 날씨·AI 완료, 센서·카메라 미완료", 4.72);
}

// ───────────────────────────────────────────────────────────── 09 저장소
{
  const s = sheet(
    "데이터 저장 위치",
    "데이터는 세 곳에 나눠 둡니다. 방 번호와 진행 상태, 실습 테이블은 localStorage, 학습한 모델은 IndexedDB에 둡니다. 교실 전체가 함께 봐야 하는 보드 측정값과 제어 상태, 점수 기록만 Supabase에 둡니다.\n아래 화면은 허브의 실습용 데이터베이스입니다. 이 PC라고 표시된 표는 모두 브라우저 안에 있습니다.\n학교 PC에서 저장이 막히면 메모리로 대신하고 배너로 알려 줍니다.",
    "구조"
  );
  const items = [
    ["localStorage", "브라우저", "방 번호·단계 진행·실습 테이블\n저장 막힘 시 메모리로 대체"],
    ["IndexedDB", "브라우저", "방 번호별 학습 모델 가중치\nSTEP 4가 같은 모델 재사용"],
    ["Supabase", "교실 밖", "보드 측정값·제어 상태·점수 기록\n유일한 네트워크 저장소"],
  ];
  const cw = (CW - 0.24 * 2) / 3;
  items.forEach((it, i) => {
    const x = M + i * (cw + 0.24);
    card(s, { x, y: 1.3, w: cw, h: 1.55 });
    s.addText(it[0], {
      x: x + 0.20, y: 1.40, w: cw - 0.48, h: 0.36, align: "left", valign: "middle", margin: 0,
      fontFace: MONO, fontSize: 14, bold: true, color: C.dark,
    });
    pill(s, { x: x + 0.20, y: 1.82, w: 0.8, h: 0.28, text: it[1], fill: C.card, size: 9.5 });
    s.addText(it[2], {
      x: x + 0.20, y: 2.15, w: cw - 0.40, h: 0.62, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.muted, lineSpacingMultiple: 1.12,
    });
  });
  shot(s, "docs/capstone-img/hub-db.png", { x: M, y: 2.98, w: CW, h: 2.2 });
}

// ───────────────────────────────────────────────────────────── 10 STEP 1 흐름
{
  const s = sheet(
    "공공데이터 날씨",
    "STEP 1은 공공데이터입니다. 브라우저가 기상청을 직접 부르지 않는 이유는 두 가지입니다. 다른 출처 응답을 브라우저가 막는 CORS 문제, 그리고 인증키가 화면에 그대로 드러나는 문제입니다.\n그래서 서버가 대신 부르고, 키는 서버 환경변수에만 둡니다.\n키가 없거나 기상청이 응답하지 않으면 한국어 안내와 함께 체험 모드 날씨로 넘어갑니다.",
    "STEP 1"
  );
  flow(s, {
    y: 1.35, h: 1.4,
    nodes: [
      { title: "브라우저", sub: "내 위치 확인" },
      { title: "/api/geocode", sub: "위경도로\nOSM 지역 이름 조회" },
      { title: "/api/kma", sub: "격자 변환 후\n기상청 호출" },
      { title: "화면", sub: "기온·하늘 상태\n카드 표시" },
    ],
  });
  const cw = (CW - 0.4) / 2;
  const why = [
    ["서버 경유 이유", [
      "브라우저 직접 호출 시 다른 출처 응답 차단(CORS)",
      "화면에 둔 인증키는 개발자도구로 노출",
      "키는 서버 환경변수에만 보관",
    ]],
    ["실패 시", [
      "키 없음·기상청 무응답 시 오류 코드 대신 한국어 안내",
      "체험 모드 날씨로 실습 계속",
    ]],
  ];
  why.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    bulletCard(s, { x, y: 3.0, w: cw, h: 1.75, title: it[0], lines: it[1] });
  });
}

// ───────────────────────────────────────────────────────────── 11 STEP 1 서버
{
  const s = sheet(
    "날씨 서버 역할",
    "서버는 세 가지를 맡습니다. 좌표를 기상청 격자로 바꾸고, 같은 격자 요청은 60초 동안 한 번만 밖으로 내보내고, 요청 수를 두 단계로 제한합니다.\n교실 전체가 공인 IP 하나로 나가기 때문에 제한 설계가 특히 중요했습니다.\n학생이 화면에 붙여 넣는 인증키는 잠금을 여는 연출에만 쓰고 서버로 보내지 않습니다. 실제 호출에는 서버가 보관한 키를 씁니다.",
    "STEP 1"
  );
  const items = [
    ["격자 변환", "위경도 → 기상청 격자 좌표\n범위 밖 좌표는 상류로 보내지 않음"],
    ["60초 캐시", "같은 격자 요청은 60초에 한 번만 기상청으로\n한 반이 동시에 눌러도 호출 한 번"],
    ["요청 제한", "요청자 IP·상류 예산 두 단계 상한\n교실 전체가 공인 IP 하나로 나가기 때문"],
    ["실패 수렴", "키 문제·네트워크 문제를 한 가지 안내로\n체험 모드로 전환"],
  ];
  const cw = (CW - 0.4) / 2;
  const ch = 1.22;
  items.forEach((it, i) => {
    const x = M + (i % 2) * (cw + 0.4);
    const y = 1.35 + Math.floor(i / 2) * (ch + 0.24);
    card(s, { x, y, w: cw, h: ch });
    s.addText(it[0], {
      x: x + 0.28, y: y + 0.16, w: cw - 0.56, h: 0.34, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 14, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x: x + 0.28, y: y + 0.54, w: cw - 0.56, h: 0.6, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  s.addText("학생이 붙여 넣는 키는 잠금 해제 연출용, 실제 호출은 서버 보관 키", {
    x: M + 0.28, y: 4.3, w: CW - 0.56, h: 0.7, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 11, color: C.ink, lineSpacingMultiple: 1.2,
  });
}

// ───────────────────────────────────────────────────────────── 12 STEP 2 파이프라인
{
  const s = sheet(
    "브라우저 전이학습",
    "STEP 2가 기술적으로 가장 무거운 부분입니다. 학생 PC 안에서 실제 전이학습이 돌아갑니다.\nMobileNet v2가 사진을 숫자 1280개로 바꾸고, 그 위에 붙인 작은 층만 학습합니다. 원리는 티처블 머신과 같습니다.\n잎 질병 두 부류 말고 딸기 익음 세 단계 모드도 있고, 평가가 끝나면 견본 사진 구도에 숨은 편향을 학생이 직접 찾아 고친 뒤 다시 학습합니다.\n오른쪽은 견본 사진을 두 부류로 불러온 화면입니다.",
    "STEP 2"
  );
  flow(s, {
    y: 1.3, h: 1.25,
    nodes: [
      { title: "사진 모으기", sub: "잎 두 부류 또는\n딸기 익음 세 단계" },
      { title: "특징 추출", sub: "MobileNet v2\n사진 → 숫자 1280개" },
      { title: "헤드 학습", sub: "그 위 작은 층만\n직접 학습" },
      { title: "모델 저장", sub: "방 번호별\nIndexedDB" },
    ],
    subSize: 11,
  });
  const lw = 3.8;
  bullets(s, [
    "특징 추출기는 가중치 고정, 학습은 분류층만",
    "사진 수십 장으로 학습 완료",
    "특징 추출기 약 2.8MB를 앱과 함께 배포",
    "외부 CDN 호출 없음, 방화벽 안에서 동작",
    "평가 뒤 견본 사진의 편향을 찾아 고치고 재학습",
  ], { x: M, y: 2.85, w: lw, h: 2.2, size: 11.5, spacing: 8 });
  shot(s, "docs/capstone-img/yolo-samples.png", { x: M + lw + 0.3, y: 2.7, w: CW - lw - 0.3, h: 2.35, align: "right" });
}

// ───────────────────────────────────────────────────────────── 13 STEP 2 이유
{
  const s = sheet(
    "브라우저 학습 이유",
    "학습을 서버로 보내면 구조는 단순해집니다. 그래도 브라우저를 고른 이유가 넷입니다.\n가장 중요한 건 첫 번째입니다. 미성년자 수업이라 학생 사진이 기기 밖으로 나가지 않아야 했습니다.\n그래픽 가속이 안 되는 PC는 자동으로 CPU 계산으로 바뀌어 학습을 마칩니다.",
    "STEP 2"
  );
  const items = [
    ["사진 외부 전송 없음", "학생 얼굴이 찍혀도 기기 안에서 처리\n서버는 사진을 받지 않음"],
    ["서버 비용 없음", "열다섯 방이 동시에 학습해도 서버 부담 없음\n계산은 각 PC가 담당"],
    ["방화벽 안 동작", "외부 CDN 호출 없음\n망이 닫힌 곳에서도 학습 진행"],
    ["즉시 확인", "학습 곡선·정확도를 화면에 바로 표시\n반복 실험 가능"],
  ];
  const cw = (CW - 0.4) / 2;
  const ch = 1.58;
  items.forEach((it, i) => {
    const x = M + (i % 2) * (cw + 0.4);
    const y = 1.35 + Math.floor(i / 2) * (ch + 0.26);
    card(s, { x, y, w: cw, h: ch });
    numDot(s, { x: x + 0.28, y: y + 0.2, d: 0.36, n: i + 1 });
    s.addText(it[0], {
      x: x + 0.76, y: y + 0.16, w: cw - 1.0, h: 0.44, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 14, bold: true, color: C.dark,
    });
    s.addText(it[1], {
      x: x + 0.28, y: y + 0.78, w: cw - 0.56, h: 0.68, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 12, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  caption(s, "그래픽 가속이 없는 PC는 CPU 계산으로 자동 전환", 4.92, { align: "left", size: 11, color: C.green });
}

// ───────────────────────────────────────────────────────────── 14 STEP 3 두 갈래
{
  const s = sheet(
    "센서와 제어",
    "STEP 3은 실물 보드입니다. 길이 둘입니다.\n측정값은 보드에서 Supabase로 8~10초에 한 줄씩 올라가고, 브라우저가 2초마다 다시 읽어 그래프를 그립니다. 제어는 브라우저에서 저희 서버를 거쳐 Supabase에 기록되고, 보드가 3초마다 확인해 실행하도록 설정했습니다.\n학교망에서 웹소켓이 막히는 경우가 있어 실시간 구독 대신 폴링만 씁니다. 보드는 측정값을 보내는 동안 명령을 확인하지 못해서, 실제로 재 보면 버튼을 누르고 보드가 반응하기까지 5초에서 16초가 걸립니다.\n오른쪽은 체험 모드에서 측정값을 네 번 보낸 화면입니다.",
    "STEP 3"
  );
  const fw = 5.25;
  pill(s, { x: M, y: 1.3, w: 1.9, h: 0.3, text: "측정값 보드 → 화면", size: 10 });
  flow(s, {
    x0: M, width: fw, y: 1.62, h: 0.94, gap: 0.16,
    nodes: [
      { title: "ESP32", sub: "온도·습도\n토양수분" },
      { title: "8~10초마다", sub: "행 하나 추가" },
      { title: "Supabase", sub: "측정값 표 누적" },
      { title: "브라우저", sub: "2초마다\n읽어 그림" },
    ],
    titleSize: 11.5, subSize: 10.5,
  });
  pill(s, { x: M, y: 2.8, w: 1.9, h: 0.3, text: "제어 화면 → 보드", size: 10 });
  flow(s, {
    x0: M, width: fw, y: 3.16, h: 0.94, gap: 0.16,
    nodes: [
      { title: "브라우저", sub: "LED·팬·급수\n버튼 누름" },
      { title: "/api/device", sub: "값 검사 후 전달" },
      { title: "Supabase", sub: "제어 상태 변경" },
      { title: "ESP32", sub: "3초마다\n확인·실행" },
    ],
    titleSize: 11.5, subSize: 10.5,
  });
  bullets(s, [
    "실시간 구독 대신 REST 폴링(학교망 웹소켓 차단 대비)",
    "보드 확인 주기 3초, 실측 반응 5~16초",
  ], { x: M, y: 4.35, w: fw, h: 0.7, size: 11, spacing: 4, color: C.muted });
  const cap = shot(s, "docs/capstone-img/sensor-live.png", { x: M + fw + 0.3, y: 1.25, w: CW - fw - 0.3, h: 3.72, align: "right" });
  caption(s, "체험 모드 화면(12번 방)", cap.y + cap.h + 0.04, { x: cap.x, w: cap.w, h: 0.22, size: 10 });
}

// ───────────────────────────────────────────────────────────── 15 STEP 3 보안
{
  const s = sheet(
    "쓰기 경로 보안",
    "설계에서 가장 고민한 부분입니다. 교육용 데이터베이스의 공개 키는 브라우저 번들에 그대로 들어가서 개발자도구로 볼 수 있습니다.\n브라우저가 데이터베이스에 바로 쓰는 구조라면, 그 키로 남의 방 보드를 켜고 끌 수 있습니다.\n그래서 쓰기 경로를 서버 하나로 모으고 보드 이름, 값, 요청 수를 검사합니다.\n서버 전용 키를 등록하고 잠금 마이그레이션을 적용하면, 데이터베이스 단에서도 보드 제어 표와 점수 표에 대한 브라우저 쓰기를 막습니다. 측정값 표는 보드가 써야 해서 횟수 제한만 둡니다.",
    "STEP 3"
  );
  const lw = 3.5;
  card(s, { x: M, y: 1.35, w: lw, h: 3.35, fill: C.dark, line: C.dark });
  s.addText("문제", {
    x: M + 0.28, y: 1.55, w: lw - 0.56, h: 0.34, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 15, bold: true, color: C.white,
  });
  bullets(s, [
    "교육용 DB 공개 키는 브라우저 번들에 포함",
    "브라우저가 DB에 직접 쓰면 개발자도구로 아무 방 보드나 조작 가능",
    "인증 없는 수업용 구조라 키 은닉 불가",
  ], { x: M + 0.28, y: 2.02, w: lw - 0.56, h: 2.4, size: 14, spacing: 12, color: C.white });
  const rx = M + lw + 0.35;
  const rw = CW - lw - 0.35;
  const checks = [
    ["보드 이름 검사", "esp32-00~16만 통과, 00번(교탁)은 테스트 모드 PC만"],
    ["값 검사", "바꿀 수 있는 항목만 통과, 표시 문구 16자·탐구용 핀 5개 제한"],
    ["요청 제한", "IP당 분당 240회, 보드 한 대당 분당 40회"],
  ];
  checks.forEach((c, i) => {
    const y = 1.35 + i * 0.93;
    card(s, { x: rx, y, w: rw, h: 0.82, fill: C.white });
    s.addText(c[0], {
      x: rx + 0.24, y: y + 0.08, w: rw - 0.48, h: 0.32, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12.5, bold: true, color: C.green,
    });
    s.addText(c[1], {
      x: rx + 0.24, y: y + 0.42, w: rw - 0.48, h: 0.34, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.ink,
    });
  });
  caption(s, "서버 전용 키 + 잠금 마이그레이션을 적용하면\nDB 단에서도 브라우저 쓰기 차단", 4.18, { x: rx, w: rw, h: 0.52, align: "left", size: 11, color: C.green });
}

// ───────────────────────────────────────────────────────────── 16 한계 명시
{
  const s = sheet(
    "막는 것과 못 막는 것",
    "막지 못하는 것도 따로 적어 두었습니다. 학생 인증이 없는 수업용 구조라서, 요청한 브라우저가 정말 그 방인지는 서버도 알 수 없습니다.\n계정 체계를 붙이는 것은 수업 범위를 넘어서서, 이 한계를 코드 주석과 문서에 그대로 남겨 두었습니다.\n단계 잠금은 진도를 확인하려는 장치라서 브라우저 저장소를 고치면 건너뛸 수 있습니다. 서버가 막는 것은 저장소 값으로 테스트 모드를 켜는 시도입니다.",
    "STEP 3"
  );
  const cw = (CW - 0.4) / 2;
  const cols = [
    ["막는다", false, [
      "규격을 벗어난 값과 항목",
      "허용하지 않은 보드와 핀 번호",
      "무제한 반복 요청",
      "다른 사이트에서 건너온 숨은 요청",
      "저장소 값을 고쳐 테스트 모드를 켜는 시도",
    ]],
    ["못 막는다", true, [
      "요청한 브라우저가 실제 그 방인지 여부",
      "보드 제어·리더보드의 방 번호 사칭",
      "저장소를 고친 단계 잠금 건너뛰기",
      "학생 인증 없음(계정은 수업 범위 밖)",
      "코드 주석과 문서에 한계 명시",
    ]],
  ];
  cols.forEach((col, i) => {
    const x = M + i * (cw + 0.4);
    const hi = col[1];
    card(s, { x, y: 1.35, w: cw, h: 3.65, fill: hi ? C.white : C.card, line: C.border });
    s.addText(col[0], {
      x: x + 0.3, y: 1.55, w: cw - 0.6, h: 0.38, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 16, bold: true, color: C.dark,
    });
    bullets(s, col[2], { x: x + 0.3, y: 2.15, w: cw - 0.6, h: 2.65, size: 14, spacing: 13, color: hi ? C.ink : C.muted });
  });
}

// ───────────────────────────────────────────────────────────── 17 STEP 4
{
  const s = sheet(
    "카메라 판정",
    "STEP 4는 앞에서 학습한 모델을 실제로 쓰는 단계입니다. 웹캠으로 잎을 비추면 STEP 2에서 만든 내 모델이 판정합니다.\n가장 높은 확률이 75%에 못 미치거나 학습한 사진과 너무 다른 장면이면 답을 내지 않고 판단보류로 표시합니다. 틀린 확신보다 모른다고 말하는 편이 교육적으로 낫다고 봤습니다.\n장면 이미지는 저장하거나 전송하지 않고, 판정 결과만 이 PC의 실습 표에 남깁니다. 카메라 권한을 거부하면 예제 이미지로 이어 갑니다.",
    "STEP 4"
  );
  flow(s, {
    y: 1.35, h: 1.4,
    nodes: [
      { title: "웹캠 열기", sub: "브라우저가\n카메라 권한 요청" },
      { title: "장면 잡기", sub: "화면 프레임\n하나 추출" },
      { title: "내 모델 실행", sub: "STEP 2에서\n저장한 모델" },
      { title: "결과 표시", sub: "부류·신뢰도 표시" },
    ],
  });
  const cw = (CW - 0.4) / 2;
  const notes = [
    ["판단보류", [
      "최고 확률 75% 미만이면 보류",
      "학습한 사진과 너무 다른 장면(학습 범위 밖)도 보류",
      "틀린 확신 대신 모른다고 표시",
    ]],
    ["장면 처리", [
      "장면 이미지는 저장·전송 없음",
      "판정 결과만 이 PC 실습 표에 기록",
      "카메라 권한 거부 시 예제 이미지로 진행",
    ]],
  ];
  notes.forEach((it, i) => {
    const x = M + i * (cw + 0.4);
    bulletCard(s, { x, y: 3.0, w: cw, h: 1.8, title: it[0], lines: it[1] });
  });
}

// ───────────────────────────────────────────────────────────── 18 캡스톤 규칙
{
  const s = sheet(
    "캡스톤 규칙",
    "마지막은 캡스톤입니다. 학생은 앞에서 만든 데이터에 변수 이름을 붙이고, 파이썬 형태의 조건문을 직접 씁니다. 가운데 작은 화면이 실제로 추가된 규칙 카드이고, 위 코드는 그 카드에 들어간 코드를 그대로 옮긴 것입니다.\n실물 연동을 켜 두면 검사를 통과한 규칙이 10초마다 최신 측정값으로 평가되고, 참이 되는 순간 서버를 거쳐 실제 펌프가 돕니다.\n딸기 익음 모드로 학습한 방은 딸기가 다 익었는지도 조건으로 쓸 수 있습니다.",
    "캡스톤"
  );
  s.addShape(pres.ShapeType.roundRect, {
    x: M, y: 1.3, w: CW, h: 1.25, rectRadius: 0.08,
    fill: { color: "0F172A" }, line: { color: "0F172A" },
  });
  s.addText("if soil < 40:\n    give_water()   # 펌프 4초", {
    x: M + 0.32, y: 1.48, w: CW - 0.64, h: 0.9, margin: 0,
    align: "left", valign: "middle", fontFace: MONO, fontSize: 20,
    color: C.white, lineSpacingMultiple: 1.25,
  });
  shot(s, "docs/capstone-img/capstone-rules.png", { x: M + (CW - 4.6) / 2, y: 2.68, w: 4.6, h: 0.95 });
  flow(s, {
    y: 3.85, h: 1.2,
    nodes: [
      { title: "규칙 작성", sub: "네 데이터에 이름 붙이고\n조건문 작성" },
      { title: "검사", sub: "빠진 괄호·잘못된 이름\n한국어로 안내" },
      { title: "10초마다 평가", sub: "최신 측정값으로\n조건 판정" },
      { title: "보드 동작", sub: "서버를 거쳐\nLED·팬·펌프 구동" },
    ],
  });
}

// ───────────────────────────────────────────────────────────── 19 캡스톤 대결
{
  const s = sheet(
    "캡스톤 대결",
    "캡스톤에는 모든 방이 같은 조건에서 겨루는 세 판이 있습니다.\n공통 시험은 선생님이 낸 같은 사진으로 모든 방의 AI를 채점하고, 두 대결은 학생 규칙으로 가상 하우스를 돌립니다.\n날씨와 난수를 고정해서 같은 규칙이면 같은 점수가 나오고, 공통 시험과 대결 순위표에 오르는 점수는 서버가 같은 계산으로 다시 셉니다.\n가상 농장의 카메라 판정 확률은 그 방 STEP 2 모델의 시험 성적을 따릅니다. 화면 속 공통 시험 점수는 예시입니다.",
    "캡스톤"
  );
  const rounds = [
    ["③", "AI 공통 시험", ["선생님이 낸 같은 사진으로 채점", "맞힘 10 · 판단보류 7 · 틀림 0"]],
    ["④", "병해 대결", ["가을비 사흘, 잿빛곰팡이병 방어", "지킨 포기에서\n헛걸음·전기·마른 흙을 뺀 점수"]],
    ["⑤", "생육 대결", ["같은 날씨로 가상 30일 운영", "수확 × 품질에서\n물·전기·헛걸음을 뺀 점수"]],
  ];
  // 시험과 대결을 두 열로 묶어 설명 바로 아래에 화면을 배치한다.
  const leftW = 3.25;
  const rightX = 4.20;
  const rightW = 5.15;
  rounds.forEach((r, i) => {
    const x = i === 0 ? M : rightX + (i - 1) * 2.70;
    const w = i === 0 ? leftW : 2.45;
    const y = 1.22;
    s.addText(`${r[0]}  ${r[1]}`, {
      x, y, w, h: 0.34, margin: 0, valign: "middle",
      fontFace: F, fontSize: 12, bold: true, color: C.dark,
    });
    bullets(s, r[2], { x, y: y + 0.40, w, h: 0.78,
      size: 10.5, spacing: 0, color: C.muted });
  });
  shot(s, "docs/capstone-img/capstone-exam.png", { x: M, y: 2.22, w: leftW, h: 2.80 });
  shot(s, "docs/capstone-img/capstone-battle.png", { x: rightX, y: 2.46, w: rightW, h: 2.54 });
  caption(s, "공통 시험 점수 화면(예시)", 5.02, { x: M, w: leftW, h: 0.24, size: 10 });
}

// ───────────────────────────────────────────────────────────── 20 안전장치
{
  const s = sheet(
    "급수 안전장치",
    "실물 펌프를 움직이므로 급수 간격 제한을 앱, 서버, 보드 세 곳에 각각 두었습니다. 어느 하나가 우회되거나 새로고침으로 초기화돼도 물이 넘치지 않게 하려는 것입니다.\n연동 한 번에 급수는 다섯 번까지이고, LED와 팬은 30초 안에 다시 뒤집지 않아서 경계값 근처에서 켜졌다 꺼졌다 하지 않습니다.",
    "캡스톤"
  );
  const clocks = [
    ["앱", "60초", "명령 보낸 시각 기억, 그 안에는 재전송 없음"],
    ["서버", "55초", "같은 보드 급수 요청은 한 건만 통과"],
    ["보드", "55초", "쿨다운 중이면 명령이 와도 펌프 정지 유지"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  clocks.forEach((c, i) => {
    const x = M + i * (cw + 0.4);
    card(s, { x, y: 1.4, w: cw, h: 1.94 });
    pill(s, { x: x + 0.24, y: 1.6, w: 0.86, h: 0.3, text: c[0], fill: C.card, size: 10 });
    s.addText(c[1], {
      x: x + 0.24, y: 1.98, w: cw - 0.48, h: 0.6, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 30, bold: true, color: C.dark,
    });
    s.addText(c[2], {
      x: x + 0.24, y: 2.66, w: cw - 0.48, h: 0.6, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  const extra = [
    ["연동 한 번에 급수 5회까지", "조건이 계속 참이어도 무한 급수 없음, 다시 켜면 처음부터 계산"],
    ["LED·팬 30초 재전환 금지", "경계값 근처에서 값이 흔들려도 깜빡임 없음"],
  ];
  const ew = (CW - 0.4) / 2;
  extra.forEach((e, i) => {
    const x = M + i * (ew + 0.4);
    card(s, { x, y: 3.55, w: ew, h: 1.1, fill: C.white });
    s.addText(e[0], {
      x: x + 0.26, y: 3.68, w: ew - 0.52, h: 0.32, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12, bold: true, color: C.green,
    });
    s.addText(e[1], {
      x: x + 0.26, y: 4.04, w: ew - 0.52, h: 0.5, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 11, color: C.ink, lineSpacingMultiple: 1.15,
    });
  });
}

// ───────────────────────────────────────────────────────────── 21 폴백
{
  const s = sheet(
    "체험 모드 전환",
    "두 번째 설계 원칙을 실제로 구현한 표입니다. 예상되는 실패 다섯 가지마다 대체 경로를 정해 두었습니다.\n어떤 경우에도 오류 화면에서 멈추지 않고 다음 활동으로 넘어갑니다.\n체험 모드일 때는 화면에 항상 표시돼서, 학생이 지금 실물인지 아닌지 알 수 있습니다.",
    "구조"
  );
  const rows = [
    ["기상청 키·네트워크 차단", "체험 모드 날씨로 진행"],
    ["보드 없음·응답 없음", "체험 모드 측정값으로 진행"],
    ["카메라 권한 거부", "예제 이미지로 판정"],
    ["브라우저 저장 차단", "메모리 저장, 배너 안내"],
    ["그래픽 가속 불가", "CPU 계산으로 학습 완료"],
  ];
  const rh = 0.56;
  rows.forEach((r, i) => {
    const y = 1.38 + i * (rh + 0.12);
    card(s, { x: M, y, w: CW, h: rh, fill: i % 2 === 0 ? C.card : C.white });
    s.addText(r[0], {
      x: M + 0.3, y, w: 4.4, h: rh, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12.5, color: C.ink,
    });
    arrow(s, { x: M + 4.75, y: y + rh / 2 - 0.11, w: 0.24, h: 0.22 });
    s.addText(r[1], {
      x: M + 5.2, y, w: CW - 5.5, h: rh, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12.5, bold: true, color: C.dark,
    });
  });
  caption(s, "체험 모드 여부는 화면에 상시 표시", 4.94);
}

// ───────────────────────────────────────────────────────────── 22 검증
{
  const s = sheet(
    "검증",
    "확인 방법입니다. 화면을 손으로 눌러 보는 대신 자동 회귀 시험을 붙였습니다. 기본 실행 104개, 접근성 12개, 모바일 12개, 서버 검증 3개로 모두 131개입니다.\n서버 검증 3개는 서버에 실제 요청을 보내기 때문에 서버 검사 코드를 고친 날에만 따로 돌립니다.\n베타테스트는 회차마다 보는 관점을 바꿔 열다섯 번 돌렸고, 접근성은 axe 기준 심각 등급 위반 0건입니다.\n수업 전에는 npm run preflight 한 줄로 코드 검사부터 배포본 시험, 접근성과 375px 모바일 폭 검사까지 한 번에 돌리고, 실패하면 어디를 확인할지 바로 알려 줍니다.",
    "검증"
  );
  const stats = [
    ["131개", "자동 회귀 시험", "기본 실행 104 · 접근성 12\n모바일 12 · 서버 검증 3"],
    ["0건", "접근성 위반", "axe critical·serious 기준 자동 검사"],
    ["15회차", "베타테스트", "회차마다 관점을 바꿔 완주, 수정 후 재검증"],
  ];
  const cw = (CW - 0.4 * 2) / 3;
  stats.forEach((st, i) => {
    const x = M + i * (cw + 0.4);
    const hi = i === 0;
    card(s, { x, y: 1.35, w: cw, h: 1.85, fill: hi ? C.surface : C.card, line: hi ? C.surface : C.border });
    s.addText(st[0], {
      x: x + 0.24, y: 1.55, w: cw - 0.48, h: 0.66, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 32, bold: true, color: hi ? C.ink : C.dark,
    });
    s.addText(st[1], {
      x: x + 0.24, y: 2.23, w: cw - 0.48, h: 0.3, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12.5, bold: true, color: hi ? C.ink : C.green,
    });
    s.addText(st[2], {
      x: x + 0.24, y: 2.57, w: cw - 0.48, h: 0.5, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10.5, color: hi ? C.ink : C.muted, lineSpacingMultiple: 1.2,
    });
  });
  bulletCard(s, {
    x: M, y: 3.45, w: CW, h: 1.5, title: "수업 전 점검",
    lines: [
      "npm run preflight 한 줄로 실행",
      "코드 검사 → 빌드 → 기상청 서버 키 → 배포본 회귀 시험 → 접근성 검사 → 375px 모바일 폭",
      "실패 항목은 확인할 곳과 함께 표시",
    ],
  });
}

// ───────────────────────────────────────────────────────────── 23 규모
{
  const s = sheet(
    "규모",
    "규모입니다. 앱과 서버 코드가 2만 7천 8백 줄 남짓, 회귀 시험 코드가 5천 6백 줄 남짓, 보드 펌웨어가 8백 줄 남짓입니다.\n화면 12개와 API 라우트 9개, 그리고 방마다 한 대씩 15대와 교탁 시연 보드 한 대가 앱 하나로 묶여 있습니다. 고장에 대비한 예비 보드도 한 대 더 있습니다.",
    "검증"
  );
  const stats = [
    ["27,874", "줄", "앱·서버 코드"],
    ["5,613", "줄", "자동 회귀 시험 코드"],
    ["825", "줄", "ESP32 보드 펌웨어"],
    ["15 + 1", "대", "방별 15대 + 교탁 1대\n(예비 1대 별도)"],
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
      fontFace: F, fontSize: 11, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  const parts = [
    ["화면 12개", "허브, STEP 1~4, 캡스톤,\n마무리 퀴즈, 교사 화면, 전자칠판,\n자리 코드표, 관리 화면, 테스트 모드"],
    ["API 라우트 9개", "날씨, 지역 이름, 보드 제어, 기록,\n대결 점수, 공통 시험, 자리 코드,\n초기화, 잠금 해제"],
    ["강사 자료 한 벌", "교안, 활동지, 슬라이드,\n사용설명서, 문제해결 카드"],
  ];
  const pw = (CW - 0.34 * 2) / 3;
  parts.forEach((p, i) => {
    const x = M + i * (pw + 0.34);
    card(s, { x, y: 3.2, w: pw, h: 1.3, fill: C.white });
    s.addText(p[0], {
      x: x + 0.24, y: 3.34, w: pw - 0.48, h: 0.32, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12, bold: true, color: C.green,
    });
    s.addText(p[1], {
      x: x + 0.24, y: 3.7, w: pw - 0.48, h: 0.74, align: "left", valign: "top", margin: 0,
      fontFace: F, fontSize: 10, color: C.muted, lineSpacingMultiple: 1.2,
    });
  });
  caption(s, "회귀 시험 수·코드 줄 수 기준: 2026-10-20 · 6e829c7 (줄 수는 app/·lib/ .ts·.tsx, e2e/, firmware/src·include)", 4.72, { size: 10 });
}

// ───────────────────────────────────────────────────────────── 24 한계와 다음
{
  const s = sheet(
    "한계와 다음 단계",
    "남은 과제입니다. 한계 세 가지와 각각의 다음 단계를 정리했습니다.\n보드 반응이 늦은 주된 원인은 폴링 주기보다 펌웨어에 있습니다. 보드 루프가 측정값을 보내는 동안 막히고, 요청마다 보안 연결을 새로 맺습니다.\n그래서 펌웨어를 논블로킹으로 바꾸고 연결을 재사용하는 것이 먼저이고, 실시간 구독은 그다음입니다.\n특히 캡스톤 점수에 붙인 자리 코드나 학생 인증을 보드 제어까지 넓히면, 앞에서 막지 못한다고 적은 방 사칭 문제를 구조적으로 막을 수 있습니다.",
    "검증"
  );
  const rows = [
    ["보드 제어·리더보드의 방 사칭", "캡스톤 점수의 자리 코드 또는 학생 인증 확대"],
    ["보드 루프가 전송 중 막혀 반응 5~16초", "펌웨어 논블로킹·연결 재사용, 이후 실시간 구독"],
    ["판정 대상이 딸기 한 작물", "같은 흐름으로 작물 추가"],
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
    const y = 1.72 + i * 1.0;
    card(s, { x: M, y, w: cw, h: 0.82, fill: C.white });
    s.addText(r[0], {
      x: M + 0.28, y, w: cw - 0.56, h: 0.82, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12, color: C.ink, lineSpacingMultiple: 1.15,
    });
    arrow(s, { x: M + cw + 0.07, y: y + 0.3, w: 0.26, h: 0.22 });
    card(s, { x: M + cw + 0.4, y, w: cw, h: 0.82, fill: C.card });
    s.addText(r[1], {
      x: M + cw + 0.68, y, w: cw - 0.56, h: 0.82, align: "left", valign: "middle", margin: 0,
      fontFace: F, fontSize: 12, bold: true, color: C.dark, lineSpacingMultiple: 1.15,
    });
  });
}

// ───────────────────────────────────────────────────────────── 25 마무리
{
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.card };
  s.addText("감사합니다", {
    x: 0.92, y: 1.7, w: 8.2, h: 0.9, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 44, bold: true, color: C.dark,
  });
  s.addShape(pres.ShapeType.roundRect, {
    x: 0.92, y: 2.78, w: 1.9, h: 0.066, rectRadius: 0.033, fill: { color: C.surface },
  });
  s.addText("공공데이터·AI·실물 보드를 한 수업에서 잇는 브라우저 실습실", {
    x: 0.92, y: 2.98, w: 8.2, h: 0.5, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 18, color: C.green,
  });
  s.addText("스마트팜 실습실", {
    x: 0.92, y: 4.62, w: 4, h: 0.3, align: "left", valign: "middle", margin: 0,
    fontFace: F, fontSize: 12, bold: true, color: C.dark,
  });
  s.addText("doctor-green-edu.vercel.app", {
    x: 4.9, y: 4.62, w: 4.2, h: 0.3, align: "right", valign: "middle", margin: 0,
    fontFace: MONO, fontSize: 11, color: C.muted,
  });
  s.addNotes("발표는 여기까지입니다. 질문 받겠습니다. 시연이 필요하면 배포 주소에서 바로 보여 드리겠습니다.");
}

// pptxgenjs 는 한 문단에 run 이 여럿이면(soft break·굵기 섞기) run 마다 <a:pPr> 를 다시 써서 OOXML 스키마에 어긋난다.
// PowerPoint 복구 창을 피하려고 문단마다 첫 pPr 만 남긴다.
const zip = await JSZip.loadAsync(await pres.write({ outputType: "nodebuffer" }));
const PPR = /<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/g;
for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
  const xml = await zip.file(name).async("string");
  zip.file(name, xml.replace(/<a:p>([\s\S]*?)<\/a:p>/g, (_, body) => {
    let seen = false;
    return `<a:p>${body.replace(PPR, (m) => (seen ? "" : ((seen = true), m)))}</a:p>`;
  }));
}
writeFileSync(OUT, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
console.log("wrote", OUT, "slides:", page);

// ── --pdf: LibreOffice 로 PDF. 문단마다 ParaIsCharacterDistance(아시아·비아시아 문자 사이 간격)를 끈다 ──
const LO_MACRO = `import os, traceback, uno
from com.sun.star.beans import PropertyValue

def _prop(n, v):
    p = PropertyValue(); p.Name = n; p.Value = v; return p

def _fix(text, n):
    en = text.createEnumeration()
    while en.hasMoreElements():
        para = en.nextElement()
        if para.getPropertySetInfo().hasPropertyByName("ParaIsCharacterDistance"):
            para.setPropertyValue("ParaIsCharacterDistance", False); n[0] += 1

def _walk(sh, n):
    names = sh.getSupportedServiceNames()
    if "com.sun.star.drawing.GroupShape" in names:
        for i in range(sh.getCount()): _walk(sh.getByIndex(i), n)
    elif "com.sun.star.drawing.TableShape" in names:
        m = sh.Model
        for r in range(m.Rows.getCount()):
            for c in range(m.Columns.getCount()): _fix(m.getCellByPosition(c, r).getText(), n)
    else:
        try: _fix(sh.getText(), n)
        except Exception: pass

def convert(*args):
    desktop = XSCRIPTCONTEXT.getDesktop(); msg = ""
    try:
        doc = desktop.loadComponentFromURL(uno.systemPathToFileUrl(os.environ["SFCAP_IN"]), "_blank", 0, (_prop("Hidden", True),))
        n = [0]; pages = doc.getDrawPages()
        for i in range(pages.getCount()):
            page = pages.getByIndex(i)
            for j in range(page.getCount()): _walk(page.getByIndex(j), n)
        doc.storeToURL(uno.systemPathToFileUrl(os.environ["SFCAP_OUT"]), (_prop("FilterName", "impress_pdf_Export"),))
        doc.close(True); msg = "paragraphs: %d" % n[0]
    except Exception:
        msg = traceback.format_exc()
    finally:
        with open(os.environ["SFCAP_OUT"] + ".log", "w", encoding="utf-8") as f: f.write(msg)
        desktop.terminate()
`;
if (process.argv.includes("--pdf")) {
  const pdf = path.resolve(OUT.replace(/\.pptx$/i, ".pdf"));
  const profile = mkdtempSync(path.join(os.tmpdir(), "capstone-lo-"));
  mkdirSync(path.join(profile, "user/Scripts/python"), { recursive: true });
  writeFileSync(path.join(profile, "user/Scripts/python/capstone_pdf.py"), LO_MACRO);
  const soffice = process.env.SOFFICE
    || (process.platform === "darwin" ? "/Applications/LibreOffice.app/Contents/MacOS/soffice" : "soffice");
  spawnSync(soffice, [
    `-env:UserInstallation=${pathToFileURL(profile).href}`, "--headless", "--norestore",
    "vnd.sun.star.script:capstone_pdf.py$convert?language=Python&location=user",
  ], { stdio: "inherit", env: { ...process.env, SFCAP_IN: path.resolve(OUT), SFCAP_OUT: pdf } });
  const log = (() => { try { return readFileSync(pdf + ".log", "utf8"); } catch { return "매크로가 실행되지 않음"; } })();
  rmSync(pdf + ".log", { force: true });
  rmSync(profile, { recursive: true, force: true });
  if (!log.startsWith("paragraphs:")) { console.error("PDF 실패:", log); process.exit(1); }
  console.log("wrote", pdf, log);
}
