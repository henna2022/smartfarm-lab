"use client";

// ━━━ T-04 자리 코드표 (/t/codes?institution=<ID>) — 오늘 날짜, 방 수만큼 4자리, 학생 입장 주소. A4 인쇄 ━━━
//   R3 기능 확인용 임시 화면. 로그인한 그 기관 선생님만 받는다(/api/v2/teacher/codes).
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { staffFetch } from "@/lib/v2/staffSession";

type Sheet = { day: string; code: string; name: string; codes: { room: number; code: string }[] };

const ERR: Record<string, string> = {
  NOT_SIGNED_IN: "로그인이 끝났습니다. 다시 로그인해 주세요.",
  FORBIDDEN: "이 기관의 코드표를 볼 수 없습니다.",
  other: "코드표를 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
};

function CodesBody() {
  const id = useSearchParams().get("institution") ?? "";
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    staffFetch(`/api/v2/teacher/codes?institution=${encodeURIComponent(id)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (r.ok) setSheet(d as Sheet);
        else setErr(ERR[d.error] ?? ERR.other);
      })
      .catch(() => setErr(ERR.other));
  }, [id]);

  const entry = typeof window === "undefined" || !sheet ? "" : `${window.location.host}/k/${sheet.code}`;

  return (
    <main lang="ko" className="mx-auto flex min-h-svh w-full max-w-6xl flex-col gap-6 break-keep px-4 py-10 sm:px-8 print:max-w-none print:p-0">
      <header className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <Link href="/t" className="text-sm font-bold text-txt2 underline">
            우리 기관
          </Link>
          <h1 className="mt-1 text-3xl font-extrabold">자리 코드표</h1>
        </div>
        {sheet && (
          <button type="button" onClick={() => window.print()} className="min-h-11 rounded-xl bg-g1 px-5 font-extrabold text-bg-card">
            인쇄
          </button>
        )}
      </header>
      {err && (
        <p role="alert" className="text-base font-bold text-red">
          {err}
        </p>
      )}
      {sheet && (
        <>
          <p className="text-base font-bold">
            {sheet.name} · {sheet.day} 수업용 · 학생 입장 주소 {entry}
          </p>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 print:grid-cols-5">
            {sheet.codes.map((c) => (
              <li key={c.room} className="flex flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-brd p-4 text-center">
                <span className="text-sm font-bold text-txt2">{c.room}번 방</span>
                <span className="text-3xl font-extrabold tracking-[0.2em]">{c.code}</span>
                <span className="text-xs text-txt2">{entry}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

export default function CodesPage() {
  return (
    <Suspense>
      <CodesBody />
    </Suspense>
  );
}
