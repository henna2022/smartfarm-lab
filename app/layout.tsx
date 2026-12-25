import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { TestNav } from "./test/TestNav";
import { LangParam } from "./LangParam";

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

const jetbrains = localFont({
  src: [
    { path: "./fonts/JetBrainsMono-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/JetBrainsMono-500.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "스마트팜 실습실",
  description: "AI 비전·IoT 센서·공공데이터를 직접 연결해 스마트팜 앱을 완성하는 교육용 실습실",
};

export const viewport: Viewport = {
  themeColor: "#0C3A45", // Primary / Deep
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={`${pretendard.variable} ${jetbrains.variable}`}>
      <body>
        {children}
        <TestNav />
        <LangParam />
      </body>
    </html>
  );
}
