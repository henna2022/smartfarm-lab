"use client";

// ━━━ 학생 주소 첫 화면(student.smartfarm-lab.com, 2026-11-15): 수업 코드 → /k/코드 → 방 → 자리 코드 ━━━
//   오늘 이 브라우저로 들어간 방이 있으면 그 기관 입장(/k/코드)으로 바로 보낸다.
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ClassCodeForm, useTodayClass } from "@/app/learn/ClassCodeEntry";
import { StudentFrame } from "./_ui";

export default function StudentHome() {
  const router = useRouter();
  const today = useTodayClass();
  useEffect(() => { if (today) router.replace(`/k/${encodeURIComponent(today.code)}`); }, [today, router]);
  return (
    <StudentFrame>
      <section className="mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center px-5 py-16 sm:px-10">
        <div className="flex min-h-[26rem] w-full flex-col items-center justify-center rounded-xl border border-line bg-surface px-5 py-14 text-center sm:px-12 sm:py-20">
          <p className="mb-4 text-lg font-semibold text-label-neutral">스마트팜 실습실</p>
          <h1 className="mb-12 text-3xl font-bold leading-snug sm:text-5xl">수업에 들어가기</h1>
          <ClassCodeForm />
        </div>
      </section>
    </StudentFrame>
  );
}
