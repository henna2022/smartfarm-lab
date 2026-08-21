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

  // ---- 페이지별 넘침(overflow) 검사 ----
  const overflowReport = await page.evaluate(() => {
    const pages = Array.from(document.querySelectorAll(".page"));
    return pages.map((p, i) => {
      const inner = p.querySelector(".page-inner");
      const target = inner || p;
      const chapter = p.getAttribute("data-chapter") || "";
      return {
        index: i + 1,
        chapter,
        scrollHeight: target.scrollHeight,
        clientHeight: target.clientHeight,
        overflow: target.scrollHeight - target.clientHeight,
      };
    });
  });

  const overflowing = overflowReport.filter((r) => r.overflow > 1);
  if (overflowing.length > 0) {
    console.warn("[make_manual] 넘치는 페이지 발견 (scrollHeight > clientHeight):");
    for (const r of overflowing) {
      console.warn(
        `  - page ${r.index} (${r.chapter || "no-chapter-id"}): +${r.overflow}px 초과`
      );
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
