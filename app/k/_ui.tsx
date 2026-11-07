"use client";

// ━━━ S-01·S-02 공통: 기관 정보와 이 PC의 테스트 모드 ━━━
import { useEffect, useState, type ReactNode } from "react";

export const primary =
  "inline-flex min-h-12 items-center justify-center rounded-lg bg-primary-normal px-6 py-3 font-semibold text-label-on-primary transition-colors hover:bg-primary-strong disabled:cursor-not-allowed disabled:bg-fill-normal disabled:text-label-neutral focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-readable";
export const secondary =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-surface px-5 py-2 font-semibold text-label-normal transition-colors hover:bg-fill-normal focus-visible:outline-2 focus-visible:outline-primary-readable";
type Institution = { code: string; name: string; roomCount: number };

export function useInstitution(code: string) {
  const [state, setState] = useState<{ inst: Institution | null; error: string }>({ inst: null, error: "" });
  useEffect(() => {
    let active = true;
    fetch(`/api/v2/institution?code=${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(10_000) })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const inst = (await r.json()) as Institution;
        if (active) setState({ inst, error: "" });
      })
      .catch(() => {
        if (active) setState({ inst: null, error: "기관 주소를 다시 확인해 주세요." });
      });
    return () => {
      active = false;
    };
  }, [code]);
  return state;
}

export function StudentFrame({ children }: { children: ReactNode }) {
  const [test, setTest] = useState(false);
  useEffect(() => {
    let active = true;
    const check = () =>
      fetch("/api/v2/teacher/test-mode", { signal: AbortSignal.timeout(10_000) })
        .then(async (r) => {
          if (r.ok) {
            const d = await r.json();
            if (active) setTest(d.on === true);
          }
        })
        .catch(() => {});
    void check();
    window.addEventListener("focus", check);
    return () => {
      active = false;
      window.removeEventListener("focus", check);
    };
  }, []);
  return (
    <main lang="ko" className="flex min-h-svh min-w-0 flex-col break-keep bg-bg-alt text-label-normal">
      {test && (
        <div role="status" className="bg-sub-normal px-4 py-1 text-center text-sm font-semibold text-label-normal">
          테스트 모드
        </div>
      )}
      {children}
    </main>
  );
}
