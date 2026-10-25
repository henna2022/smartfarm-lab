"use client"; // useLang(하이드레이션 안전 언어 훅)을 쓰려면 클라이언트 컴포넌트여야 함

import Link from "next/link";
import { Sprout } from "lucide-react";
import { useLang } from "@/lib/lang";

const COPY = {
  ko: {
    title: "페이지를 찾을 수 없어요",
    desc: (
      <>
        주소가 잘못 입력됐거나 이동된 페이지예요.
        <br />
        아래 버튼으로 실습실로 돌아가면 계속 진행할 수 있어요.
      </>
    ),
    back: "실습실(/control)로 돌아가기",
  },
  en: {
    title: "Page not found",
    desc: (
      <>
        The address is wrong or the page has moved.
        <br />
        Use the button below to go back to the lab and keep going.
      </>
    ),
    back: "Back to the lab (/control)",
  },
} as const;

export default function NotFound() {
  const lang = useLang();
  const c = COPY[lang];
  return (
    <main className="min-h-screen bg-bg-main flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-bg-card border border-brd rounded-3xl p-8 text-center shadow-sm">
        <div className="w-16 h-16 mx-auto mb-5 rounded-full bg-g5 border border-g4 flex items-center justify-center">
          <Sprout className="w-8 h-8 text-g1" />
        </div>
        <h1 className="text-xl font-extrabold text-g1 mb-3">{c.title}</h1>
        <p className="text-sm text-txt2 leading-relaxed mb-6">{c.desc}</p>
        <Link
          href="/control"
          className="inline-flex items-center justify-center gap-2 bg-g1 text-white text-base font-bold rounded-full px-6 py-3 hover:bg-g2 transition-colors"
        >
          {c.back}
        </Link>
      </div>
    </main>
  );
}
