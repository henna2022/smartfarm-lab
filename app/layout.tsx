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
  themeColor: "#1B1C1E", // 시안 Inverse/Background. 브라우저 UI도 실습실의 진한 바탕색을 사용한다.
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
