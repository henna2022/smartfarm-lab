"use client";

// ━━━ T-04 오늘 자리 코드표: 학생 주소와 A4 한 장의 절취용 코드 ━━━
import { useEffect, useState } from "react";
import { studentHost } from "@/lib/site";
import { ErrorNote, errorMessage, InstitutionPage, PageTitle, primary, request, type Institution } from "../_ui";
type Sheet = { day: string; code: string; name: string; codes: { room: number; code: string }[] };
function Codes({ institution }: { institution: Institution }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let active = true;
    request<Sheet>(`/api/v2/teacher/codes?institution=${encodeURIComponent(institution.id)}`)
      .then((d) => {
        if (active) setSheet(d);
      })
      .catch((e) => {
        if (active) setErr(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [institution.id]);
  const entry = typeof window !== "undefined" ? `${studentHost(window.location.host)}/k/${sheet?.code ?? institution.code}` : "";
  return (
    <>
      <PageTitle title="자리 코드표">
        <button className={primary} disabled={!sheet} onClick={() => window.print()}>
          인쇄
        </button>
      </PageTitle>
      <ErrorNote>{err}</ErrorNote>
      {!sheet && !err && <p role="status">불러오는 중입니다.</p>}
      {sheet && (
        <div className="code-sheet">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4 rounded-xl border border-line bg-surface p-5 print:mb-3 print:rounded-none print:border-0 print:p-0">
            <div>
              <h2 className="text-base font-bold">{sheet.name}</h2>
              <p className="mt-1 text-sm text-label-neutral">
                <time dateTime={sheet.day}>{sheet.day}</time> 자리 코드
              </p>
            </div>
            <div className="min-w-0 text-sm">
              <p className="text-label-neutral">학생 입장 주소</p>
              <p className="font-semibold [overflow-wrap:anywhere]">{entry}</p>
            </div>
          </div>
          <ul className="code-grid grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-5">
            {sheet.codes.slice(0, 40).map((c) => (
              <li
                key={c.room}
                className="code-cell flex min-w-0 flex-col items-center rounded-xl border border-dashed border-line bg-surface p-5 text-center"
              >
                <span className="text-sm font-semibold text-label-neutral">{c.room}번 방</span>
                <span className="my-1 text-3xl font-bold tracking-[0.15em]">{c.code}</span>
                <span className="w-full text-xs text-label-neutral [overflow-wrap:anywhere]">{entry}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <style>{`@media print {
      @page { size: A4 portrait; margin: 10mm; }
      html, body { background: var(--color-surface); }
      main { min-height: 0 !important; }
      .code-sheet { width: 100%; color: var(--color-label-normal); }
      .code-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0; }
      .code-cell { height: 30mm; padding: 2mm; border-radius: 0; border-color: var(--color-label-alternative); break-inside: avoid; }
      .code-cell > span:first-child { font-size: 10pt; }
      .code-cell > span:nth-child(2) { font-size: 22pt; line-height: 1.2; }
      .code-cell > span:last-child { font-size: 7pt; line-height: 1.25; }
    }`}</style>
    </>
  );
}
export default function CodesPage() {
  return <InstitutionPage>{(i) => <Codes institution={i} />}</InstitutionPage>;
}
