import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// 실제 UI에서 사용하는 weight만 로드 (400 본문 기본 / 600 font-semibold / 700 font-bold / 800 font-extrabold)
// 나머지 TTF는 app/fonts/에 보관만 하고 로드하지 않음 — 폰트 전송량 약 11.3MB → 5.0MB
const paperlogy = localFont({
  src: [
    { path: "./fonts/Paperlogy-4Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/Paperlogy-6SemiBold.ttf", weight: "600", style: "normal" },
    { path: "./fonts/Paperlogy-7Bold.ttf", weight: "700", style: "normal" },
    { path: "./fonts/Paperlogy-8ExtraBold.ttf", weight: "800", style: "normal" },
  ],
  variable: "--font-paperlogy",
  display: "swap",
});

export const metadata: Metadata = {
  title: "닥터 그린 · 가상 실습실",
  description: "AI 비전·IoT 센서·공공데이터를 직접 연결해 스마트팜 앱을 완성하는 가상 실습 (교육용)",
};

export const viewport: Viewport = {
  themeColor: "#1B5E4B", // 브랜드 그린(--color-g1)
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={paperlogy.variable}>
      <body>{children}</body>
    </html>
  );
}
