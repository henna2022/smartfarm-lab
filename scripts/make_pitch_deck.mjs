// 2026 ICT·SW 여성 창업공모전 발표자료 생성기 (scripts/make_pitch_deck.mjs)
//
//   pptxgenjs 는 앱 런타임과 무관해 package.json 에 넣지 않는다 (문서 파이프라인 전용).
//   실행법:
//     npm i --no-save pptxgenjs
//     node scripts/make_pitch_deck.mjs docs/commercial/공모전_발표자료_스마트팜랩실.pptx
//
//   ▸ 디자인 정본: 캡스톤 덱(scripts/make_capstone_deck.mjs)과 동일 토큰.
//     팔레트 1B5E20 · 2E7D32 · 1E2B22 · 5B6B60 · F1F8F2 · D8E8DC · 66BB6A, 폰트 Paperlogy,
//     제목 좌측 알약 막대 · 하단 좌측 브랜드 · 하단 우측 쪽번호, 카드 그림자 blur 7 / offset 3 / 12%.
//   ▸ 카피 규칙: 한국어 문장에 하이픈 금지, 이모지 금지, 담백한 설명체.
//     공모전 서류의 아이템명 표기를 따라 「스마트팜 랩실」로 쓴다 (제품 저장소 표기는 「스마트팜 실습실」).
//   ▸ 공고 PPT 목차(사업 개요 · 사업 환경 분석 · 제품 및 서비스 소개 · 비즈니스 모델 · 기타)를
//     슬라이드 우상단 섹션 라벨로 명시한다. 10분 발표 기준 15장, 각 장 발표자 노트에 시간 큐.
//   ▸ 흐름은 2024 동 대회·2026 GH 수상 덱의 공식을 따른다: 문제를 현장 근거로 입증,
//     경쟁 유형 카드 비교 후 한 줄 종합, 시스템 데이터 흐름도, 단계별 마일스톤.
//   ▸ 제출 규정: PPT 20장 이내, 글꼴 포함 저장 또는 PDF 변환 제출.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  console.error("pptxgenjs 를 찾을 수 없습니다. `npm i --no-save pptxgenjs` 후 다시 실행하세요.");
  process.exit(1);
}
const pptxgen = loadPptxgen();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IMG = (p) => path.join(ROOT, "docs/manual/img", p);
const OUT = process.argv[2] || "pitch.pptx";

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
};
const F = "Paperlogy";

const W = 10;
const M = 0.65;
const CW = W - M * 2; // 8.7
const SHOT = 1.6; // 스크린샷 원본 비율 2880x1800

const pres = new pptxgen();
pres.layout = "LAYOUT_16x9";
pres.author = "MAKENEW 이주원";
pres.title = "스마트팜 랩실 · 2026 ICT·SW 여성 창업공모전 발표자료";

const shadow = () => ({ type: "outer", angle: 90, blur: 7, offset: 3, color: C.dark, opacity: 0.12 });

let page = 0;

function text(s, str, opts) {
  s.addText(str, { fontFace: F, margin: 0, isTextBox: true, ...opts });
}

/** 본문 슬라이드 한 장 (제목 막대 · 제목 · 섹션 라벨 · 하단 브랜드 · 쪽번호) */
function sheet(title, section, notes) {
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.white };
  s.addShape(pres.ShapeType.roundRect, {
    x: M, y: 0.47, w: 0.1, h: 0.5, rectRadius: 0.05, fill: { color: C.green },
  });
  text(s, title, {
    x: 0.91, y: 0.42, w: 6.9, h: 0.6, align: "left", valign: "middle",
    fontSize: 25, bold: true, color: C.dark,
  });
  if (section) {
    s.addShape(pres.ShapeType.roundRect, {
      x: 7.55, y: 0.5, w: 1.8, h: 0.34, rectRadius: 0.17, fill: { color: C.mint },
    });
    text(s, section, {
      x: 7.55, y: 0.5, w: 1.8, h: 0.34, align: "center", valign: "middle",
      fontSize: 10.5, bold: true, color: C.dark,
    });
  }
  text(s, "스마트팜 랩실", {
    x: M, y: 5.28, w: 3, h: 0.24, align: "left", valign: "middle",
    fontSize: 9, color: C.muted,
  });
  text(s, String(page), {
    x: 8.45, y: 5.28, w: 0.9, h: 0.24, align: "right", valign: "middle",
    fontSize: 9, color: C.muted,
  });
  if (notes) s.addNotes(notes);
  return s;
}

function card(s, { x, y, w, h, fill = C.card, line = C.border }) {
  s.addShape(pres.ShapeType.roundRect, {
    x, y, w, h, rectRadius: 0.08,
    fill: { color: fill },
    line: { color: line, width: 1 },
    shadow: shadow(),
  });
}

function numDot(s, { x, y, d = 0.42, n, fill = C.green, color = C.white }) {
  s.addShape(pres.ShapeType.ellipse, { x, y, w: d, h: d, fill: { color: fill } });
  text(s, String(n), {
    x, y, w: d, h: d, align: "center", valign: "middle",
    fontSize: 14, bold: true, color,
  });
}

function pill(s, { x, y, w, h = 0.32, text: t, fill = C.mint, color = C.dark, size = 11 }) {
  s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: h / 2, fill: { color: fill } });
  text(s, t, {
    x, y, w, h, align: "center", valign: "middle",
    fontSize: size, bold: true, color,
  });
}

function banner(s, t, y = 4.55) {
  s.addShape(pres.ShapeType.roundRect, {
    x: M, y, w: CW, h: 0.5, rectRadius: 0.09, fill: { color: C.green },
  });
  text(s, t, {
    x: M, y, w: CW, h: 0.5, align: "center", valign: "middle",
    fontSize: 13, bold: true, color: C.white,
  });
}

function arrow(s, { x, y, w = 0.26, h = 0.24 }) {
  s.addShape(pres.ShapeType.rightArrow, { x, y, w, h, fill: { color: C.light } });
}

/** 가로 흐름도 */
function flow(s, { y, h, nodes, gap = 0.34, titleSize = 12, subSize = 9.5 }) {
  const n = nodes.length;
  const w = (CW - gap * (n - 1)) / n;
  nodes.forEach((node, i) => {
    const x = M + i * (w + gap);
    card(s, { x, y, w, h, fill: node.fill || C.card, line: node.line || C.border });
    text(s, node.title, {
      x: x + 0.12, y: y + 0.14, w: w - 0.24, h: 0.32, align: "center", valign: "middle",
      fontSize: titleSize, bold: true, color: node.color || C.dark,
    });
    text(s, node.sub, {
      x: x + 0.12, y: y + 0.5, w: w - 0.24, h: h - 0.62, align: "center", valign: "top",
      fontSize: subSize, color: node.subColor || C.muted, lineSpacingMultiple: 1.18,
    });
    if (i < n - 1) arrow(s, { x: x + w + (gap - 0.26) / 2, y: y + h / 2 - 0.12 });
  });
}

/** 스크린샷 (테두리 카드 위에 이미지) */
function shot(s, { x, y, w, img, cap }) {
  const h = w / SHOT;
  s.addShape(pres.ShapeType.roundRect, {
    x: x - 0.04, y: y - 0.04, w: w + 0.08, h: h + 0.08, rectRadius: 0.06,
    fill: { color: C.white }, line: { color: C.border, width: 1 }, shadow: shadow(),
  });
  s.addImage({ path: img, x, y, w, h });
  if (cap) {
    text(s, cap, {
      x: x - 0.2, y: y + h + 0.07, w: w + 0.4, h: 0.26, align: "center", valign: "top",
      fontSize: 9, color: C.muted,
    });
  }
  return h;
}

// ───────────────────────────────────────────────────────────── 01 표지
{
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.card };
  text(s, "2026 ICT·SW 여성 창업공모전 · 발표평가", {
    x: 0.92, y: 0.9, w: 8.4, h: 0.34, align: "left", valign: "middle",
    fontSize: 13, bold: true, color: C.muted,
  });
  text(s, "스마트팜 랩실", {
    x: 0.9, y: 1.35, w: 8.4, h: 0.99, align: "left", valign: "middle",
    fontSize: 44, bold: true, color: C.green,
  });
  s.addShape(pres.ShapeType.roundRect, {
    x: 0.92, y: 2.54, w: 1.9, h: 0.066, rectRadius: 0.033, fill: { color: C.light },
  });
  text(s, "공공데이터와 온디바이스 AI로 스마트팜을 직접 만들어보는", {
    x: 0.9, y: 2.73, w: 8.4, h: 0.42, align: "left", valign: "middle",
    fontSize: 19, color: C.dark,
  });
  text(s, "키트 · 소프트웨어 · 교안 일체형 수업 운영 시스템", {
    x: 0.9, y: 3.15, w: 8.4, h: 0.46, align: "left", valign: "middle",
    fontSize: 19, bold: true, color: C.dark,
  });
  text(s, "MAKENEW · 이주원", {
    x: 0.92, y: 4.5, w: 6.4, h: 0.34, align: "left", valign: "middle",
    fontSize: 14, bold: true, color: C.dark,
  });
  text(s, "개인 응모 · 예비창업자", {
    x: 0.92, y: 4.84, w: 6.4, h: 0.3, align: "left", valign: "middle",
    fontSize: 11, color: C.muted,
  });
  s.addNotes(
    "0:00~0:30 인사.\n안녕하십니까, 스마트팜 랩실을 준비하고 있는 이주원입니다. " +
    "코드 한 줄이 책상 위 식물의 조명과 물을 실제로 움직이는 수업, 그 수업을 어느 기관이든 상자 하나로 열 수 있게 만드는 사업을 소개하겠습니다.",
  );
}

// ───────────────────────────────────────────────────────────── 02 사업 개요
{
  const s = sheet("사업 개요", "사업 개요",
    "0:30~1:30 한 장 요약.\n문제와 해법, 현재 상태를 30초 안에 요약한다. " +
    "핵심 문장: 교구를 파는 사업이 아니라 수업 그 자체를 납품하는 사업이다. 이미 공공기관 두 곳에서 학생 수업으로 실증을 마쳤다.");
  card(s, { x: M, y: 1.22, w: CW, h: 0.86, fill: C.mint, line: C.border });
  text(s, "한 상자에 키트, 소프트웨어, 교안, 운영 도구를 모두 담아", {
    x: 0.95, y: 1.34, w: 8.1, h: 0.3, align: "center", valign: "middle",
    fontSize: 14, color: C.ink,
  });
  text(s, "어느 기관이든 상자를 열면 같은 품질의 AI·IoT 실습 수업이 시작됩니다", {
    x: 0.95, y: 1.64, w: 8.1, h: 0.34, align: "center", valign: "middle",
    fontSize: 15.5, bold: true, color: C.dark,
  });
  flow(s, {
    y: 2.4, h: 1.62, gap: 0.3, titleSize: 12.5, subSize: 9.5,
    nodes: [
      { title: "문제", sub: "AI·SW 교육이\n화면 속 코딩에 머묾\n실물 실습은 준비가 벅참" },
      { title: "해법", sub: "키트·SW·교안·운영도구\n일체형 패키지\n주소 접속만으로 시작" },
      { title: "검증", sub: "과학관·교육지원청\n공공기관 2곳에서\n학생 수업 실증 완료", fill: C.mint },
      { title: "목표", sub: "지역과 규모에 상관없이\n같은 품질의 실습 수업을\n전국 기관에 보급", fill: C.green, color: C.white, subColor: C.white },
    ],
  });
  banner(s, "교구 판매가 아니라 수업 그 자체를 납품합니다", 4.42);
}

// ───────────────────────────────────────────────────────────── 03 문제 정의
{
  const s = sheet("왜 이 사업인가", "사업 환경 분석",
    "1:30~2:30 문제 정의.\n세 가지 문제를 순서대로. 첫째, 코딩 교육이 화면 안에서 끝난다. 둘째, 실물 수업 하나를 열려면 장비와 교안과 운영 노하우가 한꺼번에 필요해 개별 교사가 감당하기 어렵다. " +
    "셋째, 그 준비를 갖춘 곳은 수도권 대형 기관에 몰려 있어 지역 학생에게는 기회 자체가 드물다. " +
    "그리고 이것이 짐작이 아니라는 것을 아래 현장 관찰로 증명한다. 과학관과 양평 수업을 직접 준비하며 몸으로 확인한 문제다.");
  const rows = [
    ["화면 속 코딩에 머무는 AI·SW 교육", "내가 쓴 코드로 실제 사물이 움직이는 경험까지 이어지는 수업이 드뭅니다"],
    ["수업 하나에 필요한 준비가 너무 많음", "장비, 교안, 운영 노하우가 한꺼번에 필요해 개별 교사가 감당하기 벅찹니다"],
    ["기회의 수도권 집중", "그 준비를 갖춘 곳은 대부분 수도권 대형 기관이라 지역 학생에게는 기회가 드뭅니다"],
  ];
  rows.forEach(([t, d], i) => {
    const y = 1.26 + i * 0.88;
    card(s, { x: M, y, w: CW, h: 0.76 });
    numDot(s, { x: 0.92, y: y + 0.17, n: i + 1 });
    text(s, t, {
      x: 1.55, y: y + 0.08, w: 7.5, h: 0.32, align: "left", valign: "middle",
      fontSize: 14, bold: true, color: C.dark,
    });
    text(s, d, {
      x: 1.55, y: y + 0.4, w: 7.5, h: 0.28, align: "left", valign: "middle",
      fontSize: 11, color: C.muted,
    });
  });
  card(s, { x: M, y: 3.94, w: CW, h: 1.14, fill: C.mint, line: C.light });
  pill(s, { x: 0.85, y: 4.1, w: 1.5, text: "현장 관찰", fill: C.green, color: C.white, size: 10.5 });
  text(s,
    "과학관과 양평 수업을 직접 준비하며 확인했습니다. 수업 1회를 여는 데 키트 조립·검수, 교안, 운영 도구 전부가 필요했고, " +
    "교사 1인은 학생 15명이 어디서 막혔는지 순회하며 화면을 봐야만 알 수 있었습니다. 이 준비를 대신해 주는 제품은 없었습니다.",
    {
      x: 2.55, y: 4.08, w: 6.55, h: 0.88, align: "left", valign: "middle",
      fontSize: 10.5, color: C.ink, lineSpacingMultiple: 1.3,
    });
}

// ───────────────────────────────────────────────────────────── 04 시장 매력도
{
  const s = sheet("시장은 제도가 끌어올리고 있습니다", "사업 환경 분석",
    "2:30~3:30 시장.\n네 개 숫자만 짚는다. 에듀테크 시장 약 10조 원 전망, 2022 개정 교육과정으로 정보 의무 시수 2배, 2026년 초3부터 도입된 연 50만 원 방과후 이용권으로 학생 1인당 구매 재원이 제도로 생겼고 상위 학년 확대가 검토 중이라는 점, " +
    "배경 산업인 스마트농업도 연평균 15.5퍼센트 성장 전망. 이어서 초기 목표 시장 네 곳을 말한다. 방과후·늘봄 운영업체가 1차 고객이다.");
  const stats = [
    ["약 10조 원", "국내 에듀테크 시장\n2025년 전망", "한국에듀테크산업협회\n세미나 발표(2022년 추정)"],
    ["2배", "정보(SW·AI) 의무 시수\n초 34시간 · 중 68시간 이상", "2022 개정 교육과정\n2027년 전 학년 적용 완료"],
    ["연 50만 원", "방과후 이용권\n2026년 초3부터 도입", "초4 이상 확대 검토 중\n교육부 2026.2. 발표"],
    ["15.5%", "국내 스마트농업 시장\n연평균 성장률", "2025년 4.9억 달러 전망\n농림축산식품부"],
  ];
  const gw = (CW - 0.3 * 3) / 4;
  stats.forEach(([num, label, src], i) => {
    const x = M + i * (gw + 0.3);
    card(s, { x, y: 1.3, w: gw, h: 1.95, fill: i === 2 ? C.mint : C.card });
    text(s, num, {
      x: x + 0.08, y: 1.48, w: gw - 0.16, h: 0.52, align: "center", valign: "middle",
      fontSize: 23, bold: true, color: C.green,
    });
    text(s, label, {
      x: x + 0.1, y: 2.06, w: gw - 0.2, h: 0.62, align: "center", valign: "top",
      fontSize: 10.5, bold: true, color: C.ink, lineSpacingMultiple: 1.18,
    });
    text(s, src, {
      x: x + 0.1, y: 2.72, w: gw - 0.2, h: 0.44, align: "center", valign: "top",
      fontSize: 8.5, color: C.muted, lineSpacingMultiple: 1.15,
    });
  });
  card(s, { x: M, y: 3.5, w: CW, h: 1.28, fill: C.card });
  text(s, "초기 목표 시장", {
    x: 0.95, y: 3.64, w: 7.9, h: 0.3, align: "left", valign: "middle",
    fontSize: 12.5, bold: true, color: C.dark,
  });
  text(s, "전국 방과후·늘봄 운영업체  ·  17개 시도교육청 진로체험 예산  ·  직업계고 스마트농업 계열 학과  ·  과학관·체험기관", {
    x: 0.95, y: 3.96, w: 8.1, h: 0.3, align: "left", valign: "middle",
    fontSize: 11.5, color: C.ink,
  });
  text(s, "키트 단위로 도입되는 제품 특성상 기관 1곳 확보가 곧 반복 매출 단위가 됩니다", {
    x: 0.95, y: 4.3, w: 8.1, h: 0.3, align: "left", valign: "middle",
    fontSize: 10.5, color: C.muted,
  });
}

// ───────────────────────────────────────────────────────────── 05 경쟁 분석
{
  const s = sheet("경쟁 단위는 키트가 아니라 수업입니다", "사업 환경 분석",
    "3:30~4:15 경쟁.\n시장을 세 유형으로 나눠 본다. 키트 단품 업체는 부품과 조립 매뉴얼에서 끝나고, 교구와 교안을 묶어 파는 코딩교육 기업도 학생 개별 접속이나 교사 모니터링, 고장 대응 같은 수업 운영 도구는 주지 않는다. " +
    "화면 속 코딩 플랫폼은 실물 경험 자체가 없다. 세 유형 모두 수업 운영의 빈자리를 남기고, 스마트팜 랩실은 그 빈자리 전체를 제품으로 만들었다. 그래서 경쟁 단위가 다르다.");
  const colW = (CW - 0.6) / 3;
  const rivals = [
    ["키트 단품 업체", "수만 원대 부품과\n조립 매뉴얼 판매에서 종료\n\n접속 환경, 교안, 고장 대응은\n전부 교사 몫", "남는 빈자리: 수업 운영 전부"],
    ["교구·교안 패키지 기업", "교안과 강사 연수까지는 제공\n\n학생 개별 접속, 실시간\n모니터링, 진단 절차 같은\n운영 도구는 없음", "남는 빈자리: 운영 도구"],
    ["화면 속 코딩 플랫폼", "설치 없이 시작은 쉽지만\n실물 연결이 없음\n\n내 코드가 사물을 움직이는\n경험은 주지 못함", "남는 빈자리: 실물 경험"],
  ];
  rivals.forEach(([t, d, gap], i) => {
    const x = M + i * (colW + 0.3);
    card(s, { x, y: 1.3, w: colW, h: 2.72 });
    pill(s, { x: x + (colW - 2.2) / 2, y: 1.48, w: 2.2, text: t, fill: C.border, color: C.muted, size: 10.5 });
    text(s, d, {
      x: x + 0.2, y: 1.98, w: colW - 0.4, h: 1.5, align: "left", valign: "top",
      fontSize: 9.5, color: C.ink, lineSpacingMultiple: 1.3,
    });
    text(s, gap, {
      x: x + 0.2, y: 3.6, w: colW - 0.4, h: 0.3, align: "left", valign: "middle",
      fontSize: 10, bold: true, color: C.green,
    });
  });
  banner(s, "그 빈자리 전체를 제품으로 만들었습니다. 경쟁 단위는 수업 그 자체입니다", 4.4);
}

// ───────────────────────────────────────────────────────────── 06 제품 개요
{
  const s = sheet("한 상자에 담긴 수업", "제품·서비스 소개",
    "4:15~5:00 제품 구성.\n상자 안 네 가지를 하나씩. 키트는 학생 1인 1대, 소프트웨어는 설치 없이 브라우저 접속, 교안은 실제 수업으로 다듬은 완성본, 운영 도구는 교사 모니터링과 진단 펌웨어. " +
    "오른쪽은 실제 학생용 웹 화면이다.");
  const items = [
    ["키트", "ESP32 · 온습도·토양수분 센서 · LED 조명 · 환기팬 · 워터펌프 · LCD, 학생 1인 1대"],
    ["소프트웨어", "설치 없이 주소 접속, 실시간 그래프, 브라우저 안에서 AI 학습까지"],
    ["교안", "수업 가이드라인 · 활동지 · 답지 · 슬라이드 · 사용설명서 일체"],
    ["운영 도구", "교사 모니터링 화면, 진단 펌웨어 2종, 조립·점검 절차서"],
  ];
  items.forEach(([t, d], i) => {
    const y = 1.3 + i * 0.92;
    card(s, { x: M, y, w: 5.15, h: 0.8 });
    pill(s, { x: 0.85, y: y + 0.24, w: 1.15, text: t, fill: C.green, color: C.white, size: 10.5 });
    text(s, d, {
      x: 2.15, y: y + 0.1, w: 3.05, h: 0.62, align: "left", valign: "middle",
      fontSize: 10.5, color: C.ink, lineSpacingMultiple: 1.25,
    });
  });
  shot(s, { x: 6.1, y: 1.55, w: 3.25, img: IMG("01-hub.png"), cap: "학생용 웹 허브 실제 화면" });
  text(s, "기관명·로고·배포 주소는 설정 파일 하나로 교체되어 기관별 맞춤 납품이 즉시 가능합니다", {
    x: 6.0, y: 3.95, w: 3.45, h: 0.9, align: "left", valign: "top",
    fontSize: 10, color: C.muted, lineSpacingMultiple: 1.3,
  });
}

// ───────────────────────────────────────────────────────────── 07 학생 경험
{
  const s = sheet("센서에서 제어까지, 전 과정을 학생이 직접", "제품·서비스 소개",
    "5:00~5:35 학생 경험.\n학생은 관찰이 아니라 조작을 한다. 자기 키트의 센서값을 그래프로 보고, 자기가 찍은 사진으로 브라우저에서 AI 모델을 학습시키고, 그 모델로 자기 스마트팜을 움직인다. " +
    "각자 조작하고 각자 실패해 보는 수업이라는 문장으로 마무리.");
  flow(s, {
    y: 1.25, h: 1.1, gap: 0.3, titleSize: 12, subSize: 9,
    nodes: [
      { title: "센서", sub: "내 키트 배정\n온습도·토양수분 측정" },
      { title: "데이터", sub: "실시간 그래프 관찰\n데이터 리터러시" },
      { title: "AI", sub: "내가 찍은 사진으로\n브라우저에서 모델 학습" },
      { title: "제어", sub: "내가 만든 모델로\n조명·팬·펌프 작동", fill: C.mint },
    ],
  });
  shot(s, { x: M, y: 2.62, w: 2.8, img: IMG("03-sensor.png"), cap: "센서 대시보드" });
  shot(s, { x: M + 2.95, y: 2.62, w: 2.8, img: IMG("06-yolo.png"), cap: "브라우저 AI 학습" });
  shot(s, { x: M + 5.9, y: 2.62, w: 2.8, img: IMG("04-app.png"), cap: "제어 앱" });
  text(s, "관찰과 시연에 그치는 기존 수업과 달리, 각자 조작하고 각자 실패해 볼 수 있습니다", {
    x: M, y: 4.72, w: CW, h: 0.3, align: "center", valign: "middle",
    fontSize: 11.5, bold: true, color: C.dark,
  });
}

// ───────────────────────────────────────────────────────────── 08 시스템 구성
{
  const s = sheet("데이터는 이렇게 흐릅니다", "제품·서비스 소개",
    "5:35~6:05 시스템 구성.\n키트의 센서 수치는 비식별 상태로 클라우드에 쌓이고, 학생과 교사는 브라우저로 그것을 본다. " +
    "반대로 학생이 찍는 사진과 AI 학습은 브라우저 안에서 끝나 밖으로 나가지 않는다. 밖으로 내보내는 데이터와 기기 안에 두는 데이터를 설계 단계에서 갈라 둔 것이 " +
    "기관 방화벽과 개인정보 검토를 통과하는 열쇠라는 점을 강조.");
  flow(s, {
    y: 1.3, h: 1.5, gap: 0.3, titleSize: 11.5, subSize: 9,
    nodes: [
      { title: "스마트팜 키트", sub: "ESP32 기반\n센서 측정과\n조명·팬·펌프 구동" },
      { title: "클라우드 DB", sub: "비식별 센서 수치만\n실시간 축적" },
      { title: "학생 브라우저", sub: "그래프 관찰과 제어\n사진 촬영과 AI 학습은\n브라우저 안에서 완결", fill: C.mint },
      { title: "교사 화면", sub: "전체 학생 진행 상황\n실시간 모니터링", fill: C.green, color: C.white, subColor: C.white },
    ],
  });
  const half = (CW - 0.3) / 2;
  card(s, { x: M, y: 3.1, w: half, h: 1.3, fill: C.card });
  text(s, "기기 안에 두는 것", {
    x: 0.85, y: 3.24, w: half - 0.4, h: 0.28, align: "left", valign: "middle",
    fontSize: 11.5, bold: true, color: C.green,
  });
  text(s, "학생이 찍은 사진, AI 학습과 추론. 외부 전송이 없어 개인정보 이슈가 없고 기관 방화벽 안에서도 동작합니다", {
    x: 0.85, y: 3.54, w: half - 0.4, h: 0.75, align: "left", valign: "top",
    fontSize: 10, color: C.ink, lineSpacingMultiple: 1.3,
  });
  card(s, { x: M + half + 0.3, y: 3.1, w: half, h: 1.3, fill: C.card });
  text(s, "클라우드로 보내는 것", {
    x: M + half + 0.5, y: 3.24, w: half - 0.4, h: 0.28, align: "left", valign: "middle",
    fontSize: 11.5, bold: true, color: C.green,
  });
  text(s, "온습도·토양수분 같은 비식별 센서 수치뿐. 기관 보안 검토에 바로 답할 수 있는 구조입니다", {
    x: M + half + 0.5, y: 3.54, w: half - 0.4, h: 0.75, align: "left", valign: "top",
    fontSize: 10, color: C.ink, lineSpacingMultiple: 1.3,
  });
  text(s, "학교 전산 환경의 제약을 설계 단계에서 반영했습니다", {
    x: M, y: 4.62, w: CW, h: 0.3, align: "center", valign: "middle",
    fontSize: 11.5, bold: true, color: C.dark,
  });
}

// ───────────────────────────────────────────────────────────── 09 차별화 강점
{
  const s = sheet("교육기관 환경에 맞춘 차별화", "제품·서비스 소개",
    "6:05~6:40 차별점 네 가지.\n첫째 온디바이스 AI. 학습과 추론이 브라우저 안에서 끝나 데이터가 밖으로 안 나간다. 기관 방화벽에서도 돌고 개인정보 이슈가 없다. " +
    "둘째 공공데이터. 학생이 기상청 API 인증키를 직접 발급받아 호출한다. 셋째 교사 운영 도구. 넷째 설치 없는 시작. 학교 전산 환경의 제약을 전부 설계에 반영했다.");
  const feats = [
    ["온디바이스 AI", "학습·추론이 브라우저 안에서 완결, 기관 방화벽에서도 동작하고 개인정보 이슈가 없습니다"],
    ["공공데이터 실습", "학생이 기상청 API 인증키를 직접 발급받아 실황 데이터를 호출합니다"],
    ["교사 운영 도구", "전체 진행 상황을 실시간 모니터링, 진단 펌웨어로 수업 중 즉시 조치합니다"],
    ["설치 없는 시작", "학교 PC와 태블릿 어디서든 주소 접속만으로 수업이 시작됩니다"],
  ];
  feats.forEach(([t, d], i) => {
    const x = M + (i % 2) * 2.78;
    const y = 1.3 + Math.floor(i / 2) * 1.78;
    card(s, { x, y, w: 2.62, h: 1.62 });
    text(s, t, {
      x: x + 0.18, y: y + 0.14, w: 2.26, h: 0.32, align: "left", valign: "middle",
      fontSize: 12.5, bold: true, color: C.green,
    });
    text(s, d, {
      x: x + 0.18, y: y + 0.5, w: 2.26, h: 1.0, align: "left", valign: "top",
      fontSize: 10, color: C.ink, lineSpacingMultiple: 1.3,
    });
  });
  shot(s, { x: 6.35, y: 1.32, w: 2.96, img: IMG("02-weather.png"), cap: "공공데이터 실습 화면" });
  shot(s, { x: 6.35, y: 3.42, w: 2.96, img: IMG("08-teacher.png"), cap: "교사 모니터링 화면" });
}

// ───────────────────────────────────────────────────────────── 10 실증
{
  const s = sheet("아이디어가 아니라 운영 검증 단계입니다", "제품·서비스 소개",
    "6:40~7:15 실증.\n2024년 이 공모전에서 식물 질병 진단 앱으로 우수상을 받았고, 거기서 얻은 문제의식이 출발점이 되어 지금의 아이템으로 이어졌다. " +
    "다만 두 아이템은 다르다. 그때는 진단 앱 단품이었고, 지금은 키트와 소프트웨어와 교안과 운영 도구를 묶은 수업 운영 시스템이며 고객도 개인에서 기관으로 바뀌었다. " +
    "서울로봇인공지능과학관 수업 운영과 검증 사이클, 그리고 양평교육지원청과 함께한 시범수업까지, 공공기관 2곳에서 실제 학생 수업으로 실증을 마쳤다. 10월에는 15명 본수업이 잡혀 있고, 유상 파일럿은 공모 이후 계획이다.");
  flow(s, {
    y: 1.35, h: 1.72, gap: 0.3, titleSize: 11.5, subSize: 9,
    nodes: [
      { title: "2024", sub: "동 공모전 우수상\n식물 질병 진단 앱\n문제의식의 출발점" },
      { title: "2025", sub: "서울로봇인공지능과학관\n수업 운영\n검증 사이클로 교안 개선" },
      { title: "2026년 8월", sub: "양평교육지원청 시범수업\n고교생 5명 완료\n서버·웹앱·교안 단독 개발", fill: C.mint },
      { title: "2026년 10월", sub: "본수업 15명 예정\n공모 이후\n유상 파일럿 검증 계획", fill: C.green, color: C.white, subColor: C.white },
    ],
  });
  card(s, { x: M, y: 3.35, w: CW, h: 1.0, fill: C.card });
  text(s, "실증이 남긴 것", {
    x: 0.95, y: 3.47, w: 7.9, h: 0.28, align: "left", valign: "middle",
    fontSize: 11.5, bold: true, color: C.dark,
  });
  text(s, "베타테스트 리포트와 개선 이력  ·  실제 수업으로 다듬은 교안 일체  ·  서울과 양평에서 같은 시스템으로 같은 수업이 열린다는 증명", {
    x: 0.95, y: 3.77, w: 8.1, h: 0.3, align: "left", valign: "middle",
    fontSize: 11, color: C.ink,
  });
  banner(s, "공공기관 2곳과 실제 학생 수업으로 실증을 마쳤습니다", 4.55);
}

// ───────────────────────────────────────────────────────────── 11 비즈니스 모델
{
  const s = sheet("수익 구조", "비즈니스 모델",
    "7:15~8:00 비즈니스 모델.\n고객은 기관이다. 수익은 초기 도입비에 연 단위 라이선스가 쌓이는 구조. 소프트웨어는 한 번 개발로 전 기관에 재사용되어 한계비용이 낮고, " +
    "기관명과 로고를 설정 파일 하나로 바꾸는 리브랜딩 자동화로 납품 원가를 더 낮췄다. 기관 1곳이 곧 반복 매출 단위다.");
  const colW = (CW - 0.6) / 3;
  const cols = [
    ["고객", "방과후·늘봄 운영업체\n시도교육청 진로체험\n직업계고 스마트농업 학과\n과학관·체험기관", C.card, C.ink],
    ["수익원", "기관 초기 도입비\n키트 세트, 구축, 교사 연수\n연 단위 SW·교안 라이선스\n출강·운영 지원 패키지", C.mint, C.dark],
    ["원가 우위", "SW는 전 기관 재사용\n한계비용이 낮음\n리브랜딩 자동화로\n납품 준비 비용 절감", C.card, C.ink],
  ];
  cols.forEach(([t, d, fill, color], i) => {
    const x = M + i * (colW + 0.3);
    card(s, { x, y: 1.3, w: colW, h: 2.5, fill });
    pill(s, { x: x + (colW - 1.3) / 2, y: 1.5, w: 1.3, text: t, fill: i === 1 ? C.green : C.border, color: i === 1 ? C.white : C.muted });
    text(s, d, {
      x: x + 0.2, y: 1.98, w: colW - 0.4, h: 1.7, align: "left", valign: "top",
      fontSize: 10.5, color, lineSpacingMultiple: 1.45,
    });
  });
  card(s, { x: M, y: 4.0, w: CW, h: 0.95, fill: C.card });
  text(s, "비용 구조", {
    x: 0.95, y: 4.1, w: 7.9, h: 0.28, align: "left", valign: "middle",
    fontSize: 11.5, bold: true, color: C.dark,
  });
  text(s, "키트 조달(원청 B2B 공급 확인)과 검수  ·  클라우드 운영비(기관당 소액)  ·  교안 개정 인건비", {
    x: 0.95, y: 4.4, w: 8.1, h: 0.28, align: "left", valign: "middle",
    fontSize: 11, color: C.ink,
  });
}

// ───────────────────────────────────────────────────────────── 12 로드맵·자금
{
  const s = sheet("사업화 로드맵과 자금 조달", "비즈니스 모델",
    "8:00~8:45 로드맵.\n현재는 미출시 실증 단계이며 유상 전환은 공모 이후 계획이다. 1단계는 유상 파일럿 1곳으로 가격과 운영 모델을 검증하고 키트 원청과 B2B 원가를 확정한다. 2단계에 사업자를 등록하고 상품 2종을 출시해 방과후·늘봄과 교육청 채널로 영업한다. " +
    "3단계는 연 단위 구독으로 반복 매출 구조 전환. 자금은 자기 자본으로 개발을 마쳤고, 공모전 상금과 예비창업패키지, 이후 정책자금으로 지분 희석 없이 확장한다.");
  flow(s, {
    y: 1.3, h: 1.85, gap: 0.34, titleSize: 12, subSize: 9.5,
    nodes: [
      { title: "1단계 · 공모 후 6개월", sub: "유상 파일럿 1곳 검증\n가격·운영 모델 확립\n키트 원청 B2B 원가 확정" },
      { title: "2단계 · ~1년", sub: "사업자 등록, 상품 2종 출시\n라이선스형 · 출강형\n방과후·늘봄, 교육청 영업", fill: C.mint },
      { title: "3단계 · 1~3년", sub: "연 단위 구독 전환\n반복 매출 구조\n자체 브랜드 생산(OEM)", fill: C.green, color: C.white, subColor: C.white },
    ],
  });
  const fw = (CW - 0.6) / 3;
  const funds = [
    ["과거", "자기 자본과 교내 창업동아리 자금으로 개발 완료"],
    ["현재~1년", "공모전 상금 · 예비창업패키지 등 정부 지원사업 · 파일럿 수익"],
    ["1~5년", "매출 기반 성장 · 양산 시점에 정책자금 · 지분 희석 없는 확장"],
  ];
  funds.forEach(([t, d], i) => {
    const x = M + i * (fw + 0.3);
    card(s, { x, y: 3.45, w: fw, h: 1.42, fill: C.card });
    text(s, t, {
      x: x + 0.18, y: 3.57, w: fw - 0.36, h: 0.3, align: "left", valign: "middle",
      fontSize: 11.5, bold: true, color: C.green,
    });
    text(s, d, {
      x: x + 0.18, y: 3.9, w: fw - 0.36, h: 0.85, align: "left", valign: "top",
      fontSize: 10, color: C.ink, lineSpacingMultiple: 1.3,
    });
  });
}

// ───────────────────────────────────────────────────────────── 13 창업자
{
  const s = sheet("만들고, 가르치고, 검증받았습니다", "기타",
    "8:45~9:30 창업자 역량.\n식물생명과 소프트웨어를 복수전공해 농업 도메인과 개발을 모두 안다. 현재 서울로봇인공지능과학관에서 개발자로 재직 중이다. " +
    "양평 프로그램은 서버부터 교안까지 전체를 단독 개발했고, 과학관 전시장에서 두 달 운영한 AI Art Lab은 월 이미지 생성이 3천 건에서 8천 건으로 늘었다. " +
    "교육 현장 강의 경력이 있어 현장에서 발견한 문제를 제품으로 만드는 순환을 혼자서도 빠르게 돌린다.");
  card(s, { x: M, y: 1.3, w: 2.9, h: 3.55, fill: C.mint });
  text(s, "이주원", {
    x: 0.9, y: 1.55, w: 2.4, h: 0.44, align: "left", valign: "middle",
    fontSize: 19, bold: true, color: C.dark,
  });
  text(s, "MAKENEW 대표 · 개인 응모", {
    x: 0.9, y: 2.0, w: 2.4, h: 0.28, align: "left", valign: "middle",
    fontSize: 10, color: C.muted,
  });
  text(s,
    "한경국립대학교\n식물생명환경 농학사 +\n소프트웨어융합 공학사\n복수전공, 2027년 졸업 예정\n\n서울로봇인공지능과학관\n교육연구개발 부서 개발자 재직",
    {
      x: 0.9, y: 2.4, w: 2.45, h: 2.3, align: "left", valign: "top",
      fontSize: 10.5, color: C.ink, lineSpacingMultiple: 1.35,
    });
  const rows = [
    ["만든 것", "양평교육청 스마트팜 프로그램 전체 단독 개발 · AI Art Lab 두 달 운영, 월 이미지 생성 3,049건에서 8,000건 · ATO 돌봄로봇 · 직원 20명이 매일 쓰는 운영 도구"],
    ["가르친 것", "KB LA School 대학생 멘토 3년차 · LS 드림사이언스클래스 메인강사 · KT와 서울시 AI Future Camp 100명 수업 · SW동행 해커톤 코칭멘토"],
    ["검증받은 것", "2024 동 공모전 우수상(본 아이템의 출발점) · 2026 GH 청춘 빌드업 창업 공모전 수상(복약 관리 앱 약모아) · 과학관 AI 해커톤 2위 등 수상 5건"],
  ];
  rows.forEach(([t, d], i) => {
    const y = 1.3 + i * 1.22;
    card(s, { x: 3.8, y, w: 5.55, h: 1.08 });
    text(s, t, {
      x: 3.98, y: y + 0.1, w: 5.2, h: 0.28, align: "left", valign: "middle",
      fontSize: 11.5, bold: true, color: C.green,
    });
    text(s, d, {
      x: 3.98, y: y + 0.4, w: 5.2, h: 0.6, align: "left", valign: "top",
      fontSize: 9.5, color: C.ink, lineSpacingMultiple: 1.3,
    });
  });
  text(s, "현장에서 발견한 문제를 제품으로 만드는 순환을 혼자서도 빠르게 돌립니다", {
    x: M, y: 4.98, w: CW, h: 0.28, align: "center", valign: "middle",
    fontSize: 11, bold: true, color: C.dark,
  });
}

// ───────────────────────────────────────────────────────────── 14 파급효과
{
  const s = sheet("이 사업이 넓히는 것", "기타",
    "9:30~10:00 파급효과와 마무리.\n서울 과학관과 양평 지역이 같은 시스템으로 같은 수업을 연 것처럼, 지역과 규모에 상관없이 같은 품질의 실물 연계 AI 교육을 보급한다. " +
    "학생이 공공데이터 API를 직접 다루는 경험을 정규 수업으로 만들고, 스마트농업 진로의 접점을 만들고, 교육 현장에서 출발한 여성 기술창업의 사례가 되고자 한다.");
  const feats = [
    ["교육 격차 완화", "서울 과학관과 양평 지역이 같은 시스템으로 같은 수업을 운영한 것처럼, 지역과 규모에 상관없이 같은 품질의 AI 교육을 보급합니다"],
    ["공공데이터 인재 저변", "학생이 공공데이터 API를 직접 발급받고 호출하는 경험을 정규 수업으로 만듭니다"],
    ["스마트농업 인재 양성", "농업 인구 고령화 속에서 청소년이 센서·자동제어·AI를 조기에 체험하는 진로 접점을 만듭니다"],
    ["여성 기술창업 사례", "교육 현장 경험에서 출발한 여성 1인 기술창업으로, ICT·SW 분야 여성 창업의 실증 사례가 되고자 합니다"],
  ];
  feats.forEach(([t, d], i) => {
    const x = M + (i % 2) * 4.42;
    const y = 1.3 + Math.floor(i / 2) * 1.62;
    card(s, { x, y, w: 4.28, h: 1.48 });
    text(s, t, {
      x: x + 0.22, y: y + 0.14, w: 3.9, h: 0.32, align: "left", valign: "middle",
      fontSize: 13, bold: true, color: C.green,
    });
    text(s, d, {
      x: x + 0.22, y: y + 0.5, w: 3.86, h: 0.9, align: "left", valign: "top",
      fontSize: 10, color: C.ink, lineSpacingMultiple: 1.3,
    });
  });
  banner(s, "실습 주제를 바꿔 다는 구조라 스마트팜 너머의 실물 연계 수업으로 확장됩니다", 4.72);
}

// ───────────────────────────────────────────────────────────── 15 마무리
{
  page += 1;
  const s = pres.addSlide();
  s.background = { color: C.card };
  text(s, "어느 기관이든, 상자를 열면", {
    x: 0.9, y: 1.7, w: 8.4, h: 0.6, align: "center", valign: "middle",
    fontSize: 28, bold: true, color: C.dark,
  });
  text(s, "같은 품질의 수업이 시작됩니다", {
    x: 0.9, y: 2.3, w: 8.4, h: 0.6, align: "center", valign: "middle",
    fontSize: 28, bold: true, color: C.green,
  });
  text(s, "스마트팜 랩실  ·  MAKENEW  이주원", {
    x: 0.9, y: 3.4, w: 8.4, h: 0.36, align: "center", valign: "middle",
    fontSize: 14, bold: true, color: C.ink,
  });
  text(s, "경청해 주셔서 감사합니다", {
    x: 0.9, y: 3.8, w: 8.4, h: 0.3, align: "center", valign: "middle",
    fontSize: 12, color: C.muted,
  });
  s.addNotes(
    "마무리 인사 후 질의응답. 예상 질문 대비.\n" +
    "상용화 여부: 아직 판매 이력 없음, 공공기관 실증만 완료. 유상 전환은 공모 이후 계획.\n" +
    "2024 수상작과의 차이: 진단 앱 단품에서 키트·SW·교안·운영 도구 일체형 수업 운영 시스템으로 확장. 고객도 개인에서 기관으로.\n" +
    "타 대회 수상 이력: GH 청춘 빌드업 수상작은 복약 관리 앱 약모아로 본 아이템과 무관한 별개 프로젝트.\n" +
    "가격: 파일럿에서 검증 예정. 학생 1인당 환산 비용이 늘봄 이용권(연 50만 원)을 넘지 않는 선을 상한 앵커로 설계.\n" +
    "경쟁 대응: 교구·교안 패키지 기업과의 차이는 수업 운영 도구(개별 접속·모니터링·진단 절차)와 농업 도메인 결합.",
  );
}

await pres.writeFile({ fileName: OUT });
console.log(`저장: ${OUT} (${page}장)`);
