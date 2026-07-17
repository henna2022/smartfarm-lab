import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const paperlogy = localFont({
  src: [
    { path: "./fonts/Paperlogy-1Thin.ttf", weight: "100", style: "normal" },
    { path: "./fonts/Paperlogy-2ExtraLight.ttf", weight: "200", style: "normal" },
    { path: "./fonts/Paperlogy-3Light.ttf", weight: "300", style: "normal" },
    { path: "./fonts/Paperlogy-4Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/Paperlogy-5Medium.ttf", weight: "500", style: "normal" },
    { path: "./fonts/Paperlogy-6SemiBold.ttf", weight: "600", style: "normal" },
    { path: "./fonts/Paperlogy-7Bold.ttf", weight: "700", style: "normal" },
    { path: "./fonts/Paperlogy-8ExtraBold.ttf", weight: "800", style: "normal" },
    { path: "./fonts/Paperlogy-9Black.ttf", weight: "900", style: "normal" },
  ],
  variable: "--font-paperlogy",
  display: "swap",
});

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
    <html lang="ko" className={paperlogy.variable}>
      <body>{children}</body>
    </html>
  );
}
