// scripts/make_manual.mjs
//
// 스마트팜 실습실 「수업 진행·사용 설명서」를 A4 PDF로 렌더링한다.
//
// 실행법 (저장소 루트에서):
//   node scripts/make_manual.mjs
//   node scripts/make_manual.mjs <입력.html> <출력.pdf>   (같은 약속을 지킨 다른 HTML, 예: 꾸러미 10 「바뀐 점 한눈에」)
//   약속: 쪽마다 .page > .page-inner, 준비되면 <html data-manual-ready="true">, 쪽 크기는 CSS @page
//
// 동작:
//   1. docs/manual/사용설명서.html 을 Playwright chromium으로 연다 (file:// 로컬 로드).
//   2. 폰트 로딩과 페이지 번호 매기기 스크립트(<script> in HTML)가 끝나길 기다린다.
//   3. 각 .page-inner 의 scrollHeight vs clientHeight 를 비교해 A4 한 장을 넘치는
//      페이지가 있으면 콘솔에 경고로 나열한다 (PDF 생성은 계속 진행).
//   4. printBackground: true, margin 0 (여백은 CSS 안에서 처리) 로 A4 PDF를 저장한다.
//      출력: docs/스마트팜실습실_사용설명서.pdf
//
// 의존성: 저장소 node_modules 의 playwright 패키지를 그대로 사용한다.
// (playwright 브라우저 바이너리가 설치되어 있지 않다면 `npx playwright install chromium` 필요)

import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.SMARTFARM_NODE_MODULES ? `${process.env.SMARTFARM_NODE_MODULES}/playwright` : "playwright");
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const [argIn, argOut] = process.argv.slice(2);
if (argIn && !argOut) throw new Error("사용법: node scripts/make_manual.mjs [<입력.html> <출력.pdf>]");
const htmlPath = argIn ? path.resolve(argIn) : path.join(repoRoot, "docs", "manual", "사용설명서.html");
const pdfPath = argOut ? path.resolve(argOut) : path.join(repoRoot, "docs", "스마트팜실습실_사용설명서.pdf");

async function main() {
  const browser = await chromium.launch(process.env.SMARTFARM_CHROMIUM ? { executablePath: process.env.SMARTFARM_CHROMIUM } : {});
  const page = await browser.newPage();

  const fileUrl = pathToFileURL(htmlPath).href;
  console.log(`[make_manual] opening ${fileUrl}`);
  await page.goto(fileUrl, { waitUntil: "networkidle" });

  // 폰트 로딩과 body 안의 페이지 번호 매기기 스크립트가 끝날 때까지 대기
  await page.waitForFunction(
    () => document.documentElement.getAttribute("data-manual-ready") === "true"
  );
  await page.evaluate(() => document.fonts && document.fonts.ready);
  // 그림이 다 들어온 뒤에 잰다. 늦게 들어온 그림이 레이아웃을 바꾸면 잰 모양과 PDF 에 찍힌
  // 모양이 달라져, 검사는 통과하는데 PDF 에서는 캡션이 잘리는 일이 생겼다(빌드마다 위치도 달랐다).
  await page.evaluate(async () => {
    const imgs = Array.from(document.images);
    await Promise.all(imgs.map((img) => (img.complete ? null
      : new Promise((res) => { img.onload = res; img.onerror = res; }))));
  });

  // ---- 꼬리 줄 끌어올리기 (교안·활동지와 같은 공통 조판 규칙) ----
  // 문단 끝 서너 글자가 꽉 찬 앞 줄을 아주 조금 넘쳐 다음 줄에 혼자 떨어지면, 그 문단만 자간을
  // 조금(최대 0.06em) 좁혀 앞 줄로 끌어올린다. 줄 수가 실제로 줄 때만 남기고, 안 줄면 되돌린다.
  // 줄이 줄면 쪽 여유도 생기므로 넘침 검사보다 먼저 한다.
  const tightened = await page.evaluate(({ maxTailEm, capEm, stepEm }) => {
    const blockish = (el) => !/^(inline|contents|none)$/.test(getComputedStyle(el).display);
    const rowsOf = (el) => {
      const rg = document.createRange(); rg.selectNodeContents(el);
      const rows = [];
      for (const x of rg.getClientRects()) {
        if (x.width < 0.5 || x.height < 0.5) continue;
        const r = rows.find((w) => Math.abs(w.top - x.top) < x.height * 0.5);
        if (r) { r.l = Math.min(r.l, x.left); r.r = Math.max(r.r, x.right); }
        else rows.push({ top: x.top, l: x.left, r: x.right });
      }
      return rows.sort((a, b) => a.top - b.top);
    };
    let n = 0;
    for (const el of document.querySelectorAll(".page-inner p, .page-inner li, .page-inner td, .page-inner div, .page-inner span")) {
      if (el.closest("pre, code, .chip-code, svg")) continue;                       // 코드는 손대지 않는다
      if (!blockish(el) || [...el.children].some(blockish)) continue;               // 안에 블록이 없는 문단 덩어리만
      if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
      const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize);
      const right = el.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
      const rows = rowsOf(el);
      // 꼬리 = 짧은 줄인데, 그 앞 줄이 오른쪽 끝까지 차서 넘어온(=<br> 이 아닌) 줄
      const hasTail = rows.some((r, i) => i > 0 && (r.r - r.l) <= maxTailEm * fs
        && rows[i - 1].r >= right - (r.r - r.l) - fs * 0.6);
      if (!hasTail) continue;
      const before = el.style.letterSpacing;
      const baseEm = (parseFloat(cs.letterSpacing) || 0) / fs;                     // 원래 자간(normal → 0)
      let ok = false;
      for (let e = stepEm; e <= capEm + 1e-9; e += stepEm) {
        el.style.letterSpacing = `${(baseEm - e).toFixed(3)}em`;
        if (rowsOf(el).length < rows.length) { ok = true; break; }
      }
      if (ok) n++; else el.style.letterSpacing = before;
    }
    return n;
  }, { maxTailEm: 6, capEm: 0.06, stepEm: 0.01 });
  console.log(`[make_manual] 꼬리 줄 끌어올림 ${tightened}곳`);

  // ---- 페이지별 넘침(overflow) 검사 ----
  // .page-inner 는 flex + overflow:hidden 이라, 넘친 내용이 .page-inner 의 scrollHeight 로
  // 드러나지 않고 안쪽 카드가 조용히 짜부라져 잘린다. 그래서 .page-inner 자신에 더해,
  // 안쪽에서 자기 내용을 잘라 먹는(overflow:hidden 이면서 scrollHeight > clientHeight) 요소도 찾는다.
  const overflowReport = await page.evaluate(() => {
    const pages = Array.from(document.querySelectorAll(".page"));
    return pages.map((p, i) => {
      const inner = p.querySelector(".page-inner");
      const target = inner || p;
      const chapter = p.getAttribute("data-chapter") || "";
      const clipped = [];
      target.querySelectorAll("*").forEach((el) => {
        if (el.classList.contains("cap-crop")) return; // 캡처 자르기 상자는 일부러 그림을 잘라 보인다
        const cs = getComputedStyle(el);
        if ((cs.overflowY === "hidden" || cs.overflow === "hidden") && el.scrollHeight - el.clientHeight > 1) {
          clipped.push(`${el.className || el.tagName}: "${el.textContent.trim().slice(0, 40)}" (+${el.scrollHeight - el.clientHeight}px)`);
        }
      });
      return {
        index: i + 1,
        chapter,
        overflow: target.scrollHeight - target.clientHeight,
        clipped,
      };
    });
  });

  const overflowing = overflowReport.filter((r) => r.overflow > 1 || r.clipped.length > 0);
  if (overflowing.length > 0) {
    console.warn("[make_manual] 넘치거나 잘리는 페이지 발견:");
    for (const r of overflowing) {
      if (r.overflow > 1) console.warn(`  - page ${r.index} (${r.chapter || "no-chapter-id"}): +${r.overflow}px 초과`);
      for (const c of r.clipped) console.warn(`  - page ${r.index} (${r.chapter || "no-chapter-id"}): 안쪽이 잘림 ${c}`);
    }
  } else {
    console.log("[make_manual] 넘침 검사 통과 — 모든 .page-inner 가 A4 한 장 안에 들어갑니다.");
  }

  // ---- PDF 생성 ----
  await page.pdf({
    path: pdfPath,
    format: "A4",
    printBackground: true,
    preferCSSPageSize: true,
    tagged: true,
    outline: true,
    margin: { top: "0mm", bottom: "0mm", left: "0mm", right: "0mm" },
  });

  console.log(`[make_manual] PDF 저장 완료: ${pdfPath}`);

  await browser.close();

  if (overflowing.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[make_manual] 실패:", err);
  process.exitCode = 1;
});
