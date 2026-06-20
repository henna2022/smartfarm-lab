import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "닥터 그린 · 가상 실습실",
  description: "AI 비전·IoT 센서·공공데이터를 직접 연결해 스마트팜 앱을 완성하는 가상 실습 (교육용)",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
