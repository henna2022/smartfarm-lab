"use client";

// ━━━ S-03 사전 문항: 허브보다 먼저. 제출하면 허브로, 기관 수업이 아니면 바로 허브로 ━━━
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { inLab } from "@/lib/v2/assessment";
import { AssessmentForm } from "../AssessmentForm";

export default function PrePage() {
  const router = useRouter();
  useEffect(() => {
    if (!inLab()) router.replace("/control");
  }, [router]);
  return (
    <main lang="ko" className="flex min-h-svh flex-col break-keep bg-bg-alt px-5 py-12 text-label-normal sm:px-10 sm:py-16">
      <AssessmentForm phase="pre" onDone={() => router.replace("/control")} />
    </main>
  );
}
