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
    <main className="min-h-screen min-w-0 break-keep bg-bg-alt flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-surface border border-line rounded-xl p-5 text-center">
        <div className="w-16 h-16 mx-auto mb-5 rounded-full bg-primary-deep border border-primary-deep flex items-center justify-center">
          <Sprout className="w-8 h-8 text-dark-accent-light" />
        </div>
        <h1 className="text-2xl font-bold text-label-strong mb-3">{c.title}</h1>
        <p className="text-sm text-label-neutral leading-relaxed mb-6">{c.desc}</p>
        <Link
          href="/control"
          className="inline-flex items-center justify-center gap-2 min-h-10 bg-primary-normal text-label-on-primary text-sm font-semibold rounded-lg px-4 py-2.5 hover:bg-primary-strong transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-readable"
        >
          {c.back}
        </Link>
      </div>
    </main>
  );
}
