// route.ts(API 핸들러)가 아니라 여기 두는 이유 — app/teacher/page.tsx는 "use client" 화면이라
//   route.ts에서 타입을 직접 임포트하면 화면이 서버 핸들러 파일에 의존하게 된다. 타입만
//   필요한 화면은 이 파일에서 받는다.

// 표시 문자열이 아니라 **코드**를 돌려준다 — 화면(app/teacher)이 ko/en 문구를 고른다.
//   예전에는 한국어 문장을 그대로 넣어, en 으로 수업하는 교사가 되돌릴 수 없는 조작의
//   결과(무엇이 지워졌고 무엇이 남았는지)를 읽을 수 없었다.
export type ResetTarget = "leaderboard" | "farm" | "challenge" | "readings" | "devices";
export type ResetCode =
  | "CLEARED"          // 지웠다
  | "SCORES_CLEARED"   // 점수만 비웠다(행은 남는다)
  | "NOTHING_TO_CLEAR" // 지울 것이 애초에 없었다
  | "UNREACHABLE"      // 서버에 닿지 못했다
  | "VERIFY_FAILED"    // 비운 뒤 확인 실패
  | "LEFT"             // 아직 남아 있다 (left 개)
  | "HTTP_ERROR";      // HTTP 실패 (status)
