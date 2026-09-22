// scripts/make_manual.mjs
//
// 스마트팜 실습실 「수업 진행·사용 설명서」를 A4 PDF로 렌더링한다.
//
// 실행법 (저장소 루트에서):
//   node scripts/make_manual.mjs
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

import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const htmlPath = path.join(repoRoot, "docs", "manual", "사용설명서.html");
const pdfPath = path.join(repoRoot, "docs", "스마트팜실습실_사용설명서.pdf");

async function main() {
  const browser = await chromium.launch();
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
