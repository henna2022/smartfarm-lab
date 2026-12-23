import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 수업 슬라이드 HTML 덱 — 앱과 무관한 정적 폴더. deck-stage.js·support.js 등은
    // 참고 덱에서 그대로 복사한 런타임(수정 금지 벤더 파일)이라 lint 대상이 아니다.
    "deck/**",
    // prebuild 가 deck/ 을 그대로 복사해 두는 곳(gitignore) — 같은 벤더 파일이다.
    "public/deck/**",
    // 셀프호스팅 Pyodide 배포 파일(수정 금지 벤더 파일)
    "public/pyodide/**",
  ]),
]);

export default eslintConfig;
