"use client";

// test 주소에서만: 어느 화면에서든 시험 화면 목록(「/」)으로 돌아가는 작은 단추
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { areaOf } from "@/lib/site";

export function TestNav() {
  const path = usePathname();
  const test = useSyncExternalStore(() => () => {}, () => areaOf(window.location.host) === "test", () => false);
  // 전시 영상(/video)은 화면 전체가 영상이라 단추를 띄우지 않는다
  if (!test || path === "/" || path === "/test" || path === "/video") return null;
  return (
    <Link href="/" prefetch={false} className="fixed bottom-3 left-3 z-50 inline-flex min-h-10 items-center rounded-full border border-line bg-surface px-4 text-sm font-semibold text-label-normal shadow-sm print:hidden">
      시험 화면 목록
    </Link>
  );
}
