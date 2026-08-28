// scripts/rebrand.mjs
//
// 저장소 출하 시 기본값(서울로봇인공지능과학관 / doctor-green-edu.vercel.app)을
// branding.config.json 에 적어 둔 새 기관 값으로 일괄 치환한다.
//
// 실행법 (저장소 루트에서):
//   node scripts/rebrand.mjs --dry   ← 치환 없이 파일별 건수만 확인
//   node scripts/rebrand.mjs         ← 실제로 파일을 덮어쓴다
//
// 동작:
//   1. branding.config.json 을 읽는다 (institutionName·deployUrl).
//   2. 아래 TARGET_FILES 각각에서 DEFAULTS 의 두 값을 config 의 새 값으로 문자열
//      치환한다. 새 값이 기본값과 같으면 치환 0건으로 자연스럽게 넘어간다.
//   3. 대상 파일이 없으면 경고만 남기고 계속 진행한다 (실패시키지 않는다).
//   4. 끝나면 이 스크립트가 손대지 않는 "수동 후속 작업" 목록을 항상 출력한다.
//
// ━━━ 이 스크립트의 한계 — 반드시 읽을 것 ━━━
//   "출하 기본값 → 새 값" 1회 치환용이다. 이미 한 번 리브랜딩한 저장소에 대고
//   다시 실행하면(예: 기관을 다시 바꾸거나 실수를 되돌리려는 경우) 파일에는 이제
//   옛 기본값이 없으므로 치환이 전혀 일어나지 않는다. 그런 경우에는 먼저
//   `git checkout -- <대상 파일들>` 등으로 기본값 상태를 복원한 뒤 이 스크립트를
//   다시 실행해야 한다. 자세한 절차는 docs/commercial/REBRANDING.md 참고.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const DEFAULTS = {
  institutionName: "서울로봇인공지능과학관",
  deployUrl: "doctor-green-edu.vercel.app",
};

const TARGET_FILES = [
  "README.md",
  "package.json",
  "docs/delivery/00_먼저 읽어주세요.md",
  "docs/instructor-guide.md",
  "docs/manual/사용설명서.html",
  "docs/스마트팜실습실_수업대본.md",
  "docs/beta-test-checklist.md",
  "deck/slides.dc.html",
  "deck/_sections/01-intro.html",
];

const dryRun = process.argv.includes("--dry");

function loadConfig() {
  const configPath = path.join(repoRoot, "branding.config.json");
  const raw = readFileSync(configPath, "utf8");
  return JSON.parse(raw);
}

function replaceAll(text, from, to) {
  if (from === to) return { text, count: 0 };
  const count = text.split(from).length - 1;
  return { text: text.split(from).join(to), count };
}

function main() {
  const config = loadConfig();
  const replacements = [
    [DEFAULTS.institutionName, config.institutionName],
    [DEFAULTS.deployUrl, config.deployUrl],
  ];

  console.log(
    `[rebrand] ${dryRun ? "미리보기(--dry)" : "실제 치환"} — ` +
      `"${DEFAULTS.institutionName}" → "${config.institutionName}", ` +
      `"${DEFAULTS.deployUrl}" → "${config.deployUrl}"`
  );

  for (const rel of TARGET_FILES) {
    const filePath = path.join(repoRoot, rel);
    if (!existsSync(filePath)) {
      console.warn(`[rebrand] 경고: 대상 파일 없음 — ${rel} (건너뜀)`);
      continue;
    }

    let text = readFileSync(filePath, "utf8");
    let total = 0;
    for (const [from, to] of replacements) {
      const result = replaceAll(text, from, to);
      text = result.text;
      total += result.count;
    }

    console.log(`[rebrand] ${rel} — ${total}건`);
    if (!dryRun && total > 0) {
      writeFileSync(filePath, text, "utf8");
    }
  }

  console.log("");
  console.log("[rebrand] 수동 후속 작업 (이 스크립트가 처리하지 않음):");
  console.log("  ① 로고 파일 교체 2곳 — public/<appLogo.src>, deck/assets/img/museum-logo.png");
  console.log("     + branding.config.json 의 appLogo width/height 를 새 로고 원본 크기로 갱신");
  console.log("  ② QR 인쇄물 재생성 — docs/스마트팜실습실_QR*.{png,pdf}");
  console.log("  ③ 이진 배부물(docx·pptx·pdf) 재생성");
  console.log("  ④ 펌웨어 LCD_TITLE — firmware/include/config_edu.h");
  console.log("  ⑤ e2e 허용 목록의 기관명 — e2e/smoke.spec.ts 에서 기존 기관명 검색 후 교체");
  console.log("  ⑥ docs/reports·docs/design 은 과거 기록이라 치환 대상이 아님");
}

main();
