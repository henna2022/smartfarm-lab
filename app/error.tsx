"use client"; // 에러 바운더리는 클라이언트 컴포넌트여야 함

import { useEffect } from "react";
import Link from "next/link";
import { Sprout, RotateCcw } from "lucide-react";
import { useLang } from "@/lib/lang";

const COPY = {
  ko: {
    title: "앗, 화면에 문제가 생겼어요",
    desc: (
      <>
        아래 버튼을 누르거나 새로고침(F5)하면 대부분 해결돼요.
        <br />
        진행 기록은 저장되어 있으니 걱정하지 마세요.
      </>
    ),
    retry: "다시 시도",
    back: "실습실(/control)로 돌아가기",
    code: "오류 코드",
  },
  en: {
    title: "Oops, something went wrong",
    desc: (
      <>
        Pressing the button below or refreshing (F5) usually fixes it.
        <br />
        Don&apos;t worry — your progress is saved.
      </>
    ),
    retry: "Try again",
    back: "Back to the lab (/control)",
    code: "Error code",
  },
} as const;

export default function Error({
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
    console.error("[스마트팜 실습실] 화면 오류:", error);
  }, [error]);

  const retry = unstable_retry ?? reset;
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
        <div className="flex flex-col gap-2.5">
          <button
            onClick={() => retry()}
            className="inline-flex items-center justify-center gap-2 bg-g1 text-white text-base font-bold rounded-full px-6 py-3 hover:bg-g2 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            {c.retry}
          </button>
          <Link
            href="/control"
            className="inline-flex items-center justify-center text-base font-bold text-g1 bg-white border-2 border-g1 rounded-full px-6 py-2.5 hover:bg-g5 transition-colors"
          >
            {c.back}
          </Link>
        </div>
        {error.digest && (
          <p className="mt-5 text-xs text-txt3 font-mono">
            {c.code}: {error.digest}
          </p>
        )}
      </div>
    </main>
  );
}
