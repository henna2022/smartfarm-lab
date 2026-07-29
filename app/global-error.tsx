"use client"; // 에러 바운더리는 클라이언트 컴포넌트여야 함

import { useEffect } from "react";
// 이 화면은 루트 레이아웃 자체가 깨졌을 때도 떠야 해서 최소 의존을 유지한다 —
// useLang 훅(useSyncExternalStore + 마운트 게이트) 대신 getLang() 1회 읽기만 쓴다.
import { getLang } from "@/lib/lang";

const COPY = {
  ko: {
    title: "앗, 화면에 문제가 생겼어요",
    line1: "아래 버튼을 누르거나 새로고침(F5)하면 대부분 해결돼요.",
    line2: "진행 기록은 저장되어 있으니 걱정하지 마세요.",
    retry: "다시 시도",
    back: "실습실(/control)로 돌아가기",
  },
  en: {
    title: "Oops, something went wrong",
    line1: "Pressing the button below or refreshing (F5) usually fixes it.",
    line2: "Don't worry — your progress is saved.",
    retry: "Try again",
    back: "Back to the lab (/control)",
  },
} as const;

// global-error는 루트 레이아웃을 대체하므로 html/body를 직접 포함해야 함
// (레이아웃·전역 CSS 없이 렌더될 수 있어 최소한의 인라인 스타일만 사용)
export default function GlobalError({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  useEffect(() => {
    // 교사가 개발자도구(F12) 콘솔에서 원인을 확인할 수 있게 남김
    console.error("[스마트팜 실습실] 전역 오류:", error);
  }, [error]);

  const retry = unstable_retry ?? reset;
  const lang = getLang();
  const c = COPY[lang];

  return (
    <html lang={lang}>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#FAFAF7",
          color: "#1A1A1A",
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif',
          padding: 24,
        }}
      >
        <div
          style={{
            maxWidth: 420,
            width: "100%",
            background: "#FFFFFF",
            border: "1px solid #E5E5E5",
            borderRadius: 24,
            padding: 32,
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: 20, fontWeight: 800, color: "#1B5E4B", margin: "0 0 12px" }}>
            {c.title}
          </h1>
          <p style={{ fontSize: 14, color: "#555555", lineHeight: 1.7, margin: "0 0 24px" }}>
            {c.line1}
            <br />
            {c.line2}
          </p>
          <button
            onClick={() => retry()}
            style={{
              display: "block",
              width: "100%",
              background: "#1B5E4B",
              color: "#FFFFFF",
              fontSize: 16,
              fontWeight: 700,
              border: "none",
              borderRadius: 999,
              padding: "12px 24px",
              cursor: "pointer",
              marginBottom: 10,
            }}
          >
            {c.retry}
          </button>
          <a
            href="/control"
            style={{
              display: "block",
              color: "#1B5E4B",
              background: "#FFFFFF",
              fontSize: 16,
              fontWeight: 700,
              border: "2px solid #1B5E4B",
              borderRadius: 999,
              padding: "10px 24px",
              textDecoration: "none",
            }}
          >
            {c.back}
          </a>
        </div>
      </body>
    </html>
  );
}
