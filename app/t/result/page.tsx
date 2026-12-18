"use client";

// ━━━ 수업 결과: 수업이 끝난 뒤. 날짜·회차는 맨 위 한 줄에서 고르고 사전·사후 문항과 자리별 변화가 같이 바뀐다 ━━━
import { useState } from "react";
import Link from "next/link";
import { ErrorNote, input, InstitutionPage, PageTitle, primary, secondary, type Institution } from "../_ui";
import { teacherUrl } from "../_overview";
import { AssessmentCard, downloadAssessmentCsv, todayKst } from "../_assessment";
import { GrowthCard } from "../_growth";

function Result({ institution }: { institution: Institution }) {
  const [date, setDate] = useState(todayKst);
  const [pick, setPick] = useState<number | null>(null);
  const [runs, setRuns] = useState<{ runs: number[]; run: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [csvError, setCsvError] = useState("");
  return (
    <>
      <PageTitle title="수업 결과">
        <span className="text-sm text-label-neutral">수업이 끝난 뒤</span>
      </PageTitle>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-5">
        <label className="text-sm font-semibold">
          날짜
          <input
            type="date"
            value={date}
            max={todayKst()}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
              setPick(null);
            }}
            className={`${input} w-40`}
          />
        </label>
        {runs && runs.runs.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="회차">
            {runs.runs.map((r) => (
              <button key={r} type="button" aria-pressed={r === (pick ?? runs.run)} className={`${secondary} ${r === (pick ?? runs.run) ? "border-inverse-bg" : ""}`} onClick={() => setPick(r)}>
                {r}회차
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex flex-wrap gap-3">
          <button
            type="button"
            className={secondary}
            disabled={busy}
            aria-busy={busy}
            onClick={async () => {
              setBusy(true);
              setCsvError((await downloadAssessmentCsv(institution.id)) ? "" : "CSV를 내려받지 못했습니다.");
              setBusy(false);
            }}
          >
            집계 CSV
          </button>
          <Link href={teacherUrl("report", institution.id)} className={primary}>
            기관 보고
          </Link>
        </div>
      </div>
      {csvError && (
        <div className="mt-3">
          <ErrorNote>{csvError}</ErrorNote>
        </div>
      )}
      <AssessmentCard institution={institution} date={date} run={pick ?? runs?.run ?? null} />
      <GrowthCard institution={institution} date={date} run={pick} onRuns={setRuns} />
    </>
  );
}
export default function ResultPage() {
  return <InstitutionPage>{(i) => <Result institution={i} />}</InstitutionPage>;
}
