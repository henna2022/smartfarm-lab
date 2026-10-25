// 실행법 (저장소 루트에서): node scripts/make_ripe_sheet.mjs
// 사진을 바꾸려면 docs/print/딸기익음_사진.html의 img src를 원하는 사진의 상대 경로로 바꾼다.
import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const htmlPath = path.join(repoRoot, "docs", "print", "딸기익음_사진.html");
const pdfPath = path.join(repoRoot, "docs", "스마트팜실습실_딸기익음_사진.pdf");

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.emulateMedia({ media: "print" });
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (const weight of [400, 700, 800]) {
        const loaded = await document.fonts.load(`${weight} 12px Paperlogy`);
        if (!loaded.length) throw new Error(`Paperlogy ${weight} 글꼴 로딩 실패`);
      }
      await Promise.all(Array.from(document.images, async (img) => {
        await img.decode();
        if (!img.naturalWidth) throw new Error(`사진 로딩 실패: ${img.src}`);
      }));
    });

    // 고정 높이나 잘라내기 없이 실제 콘텐츠 높이와 내부 여백을 함께 검사한다.
    const report = await page.evaluate(() => {
      const sheet = document.querySelector(".sheet");
      const rect = sheet.getBoundingClientRect();
      const bottom = Math.max(rect.bottom, ...Array.from(sheet.querySelectorAll("*"),
        (el) => el.getBoundingClientRect().bottom));
      return { height: bottom - rect.top, limit: 297 * 96 / 25.4 };
    });
    if (report.height > report.limit + 0.1) {
      console.warn(`[make_ripe_sheet] 경고: 내용이 A4 한 장(297mm)을 넘습니다 (${(report.height * 25.4 / 96).toFixed(2)}mm).`);
      process.exitCode = 1;
    } else {
      console.log("[make_ripe_sheet] A4 한 장 높이 검사 통과");
    }

    await page.pdf({
      path: pdfPath,
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: "0mm", bottom: "0mm", left: "0mm", right: "0mm" },
    });
    console.log(`[make_ripe_sheet] PDF 저장 완료: ${pdfPath}`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error("[make_ripe_sheet] 실패:", error);
  process.exitCode = 1;
});
