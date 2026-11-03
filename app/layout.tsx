import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// 본문은 Pretendard 400·500·600·700, 코드 영역은 font-mono를 유지한다.
const pretendard = localFont({
  src: [
    { path: "./fonts/Pretendard-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Pretendard-Medium.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Pretendard-SemiBold.woff2", weight: "600", style: "normal" },
    { path: "./fonts/Pretendard-Bold.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-pretendard",
  display: "swap",
});

export const metadata: Metadata = {
  title: "스마트팜 실습실",
  description: "AI 비전·IoT 센서·공공데이터를 직접 연결해 스마트팜 앱을 완성하는 교육용 실습실",
};

export const viewport: Viewport = {
  themeColor: "#1B5E4B", // 파비콘(app/icon.svg)·global-error 인라인 스타일과 맞춘 고정 브랜드색 — CSS 변수(--color-g1)와는 별개로 관리
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={pretendard.variable}>
      <body>{children}</body>
    </html>
  );
}
