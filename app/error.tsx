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
        Don&apos;t worry: your progress is saved.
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
    <main className="min-h-screen min-w-0 break-keep bg-bg-alt flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-surface border border-line rounded-xl p-5 text-center">
        <div className="w-16 h-16 mx-auto mb-5 rounded-full bg-primary-deep border border-primary-deep flex items-center justify-center">
          <Sprout className="w-8 h-8 text-dark-accent-light" />
        </div>
        <h1 className="text-2xl font-bold text-label-strong mb-3">{c.title}</h1>
        <p className="text-sm text-label-neutral leading-relaxed mb-6">{c.desc}</p>
        <div className="flex flex-col gap-2.5">
          <button
            onClick={() => retry()}
            className="inline-flex items-center justify-center gap-2 min-h-10 bg-primary-normal text-label-on-primary text-sm font-semibold rounded-lg px-4 py-2.5 hover:bg-primary-strong transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-readable"
          >
            <RotateCcw className="w-4 h-4" />
            {c.retry}
          </button>
          <Link
            href="/control"
            className="inline-flex min-h-10 items-center justify-center text-sm font-semibold text-label-normal bg-surface border border-line rounded-lg px-4 py-2.5 hover:bg-fill-normal transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-readable"
          >
            {c.back}
          </Link>
        </div>
        {error.digest && (
          <p className="mt-5 text-xs text-label-alternative font-mono">
            {c.code}: {error.digest}
          </p>
        )}
      </div>
    </main>
  );
}
