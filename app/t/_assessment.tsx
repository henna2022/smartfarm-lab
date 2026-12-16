"use client";

// ━━━ T-02 수업 현황의 R4 조각: 사전·사후 문항 요약 카드(CSV), 첫 수업 준비시간 기록 요청 ━━━
//   짝(사전·사후 둘 다 낸 방)이 서버 기준(minPairs) 미만이면 평균·문항별을 비운다. 자리별 값은 아래 GrowthCard(_growth.tsx).
//   CSV 는 회차(학급)별 집계(학습 성장 D2, 이번 학년도). 응답 한 줄씩 원본은 내보내지 않는다.
import { useEffect, useState } from "react";
import Link from "next/link";
import { staffFetch } from "@/lib/v2/staffSession";
import { ErrorNote, errorMessage, input, request, secondary, type Institution } from "./_ui";
import { teacherUrl, useTeacherPoll } from "./_overview";

type Run = {
  run: number; pre: number; post: number; paired: number; preOnly: number; postOnly: number;
  preAvg: number | null; postAvg: number | null; gainPp: number | null; improved: number | null;
  items: { concept: string; pre: number | null; post: number | null }[];
};
type Summary = { date: string; minPairs: number; runs: Run[] };

const todayKst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const pct = (v: number | null) => (v === null ? "-" : `${Math.round(v)}%`);

export function AssessmentCard({ institution }: { institution: Institution }) {
  const [date, setDate] = useState(todayKst);
  const [pick, setPick] = useState<number | null>(null);
  const [csvError, setCsvError] = useState("");
  const [busy, setBusy] = useState(false);
  const { data, error } = useTeacherPoll<Summary>(`/api/v2/teacher/assessment?institution=${encodeURIComponent(institution.id)}&date=${date}`, 30_000);
  const runs = data?.runs ?? [];
  const run = runs.find((r) => r.run === pick) ?? runs.at(-1);

  async function download() {
    setBusy(true);
    setCsvError("");
    try {
      const r = await staffFetch(`/api/v2/teacher/assessment/csv?institution=${encodeURIComponent(institution.id)}`, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error();
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "assessment.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setCsvError("CSV를 내려받지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="assess-title" className="mt-8 rounded-xl border border-line bg-surface p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 id="assess-title" className="text-base font-bold">
          사전·사후 문항
        </h2>
        <div className="flex flex-wrap items-end gap-3">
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
          <button type="button" className={secondary} disabled={busy} aria-busy={busy} onClick={download}>
            집계 CSV
          </button>
        </div>
      </div>
      <ErrorNote>{error || csvError}</ErrorNote>
      {!data ? (
        <p role="status" className="text-sm">
          {error ? "요약을 불러오지 못했습니다." : "불러오는 중입니다."}
        </p>
      ) : !run ? (
        <p className="text-sm text-label-neutral">이 날 응답이 없습니다.</p>
      ) : (
        <>
          {runs.length > 1 && (
            <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="회차">
              {runs.map((r) => (
                <button key={r.run} type="button" aria-pressed={r.run === run.run} className={`${secondary} ${r.run === run.run ? "border-inverse-bg" : ""}`} onClick={() => setPick(r.run)}>
                  {r.run}회차
                </button>
              ))}
            </div>
          )}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["사전", run.pre],
              ["사후", run.post],
              ["짝", `${run.paired} / ${institution.room_count}`],
              ["오른 학생", pct(run.improved)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-fill-normal px-4 py-3">
                <dt className="text-sm text-label-neutral">{k}</dt>
                <dd className="mt-1 text-xl font-bold">{v}</dd>
              </div>
            ))}
          </dl>
          {run.preAvg === null ? (
            <p className="mt-4 text-sm text-label-neutral">짝이 {data.minPairs}명 이상이면 평균과 문항별 정답률이 보입니다.</p>
          ) : (
            <>
              <p className="mt-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-sm text-label-neutral">평균 정답률</span>
                <strong className="text-2xl">
                  {pct(run.preAvg)} → {pct(run.postAvg)}
                </strong>
                <strong className="text-lg text-primary-readable">
                  {run.gainPp! >= 0 ? "+" : ""}
                  {Math.round(run.gainPp!)}%p
                </strong>
              </p>
              <table className="mt-4 w-full text-sm">
                <thead>
                  <tr className="bg-fill-normal text-left text-label-neutral">
                    <th className="px-3 py-2 font-semibold">문항</th>
                    <th className="px-3 py-2 font-semibold">개념</th>
                    <th className="px-3 py-2 text-right font-semibold">사전</th>
                    <th className="px-3 py-2 text-right font-semibold">사후</th>
                  </tr>
                </thead>
                <tbody>
                  {run.items.map((it, i) => (
                    <tr key={it.concept} className="border-b border-line">
                      <td className="px-3 py-2">{i + 1}</td>
                      <td className="px-3 py-2">{it.concept}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{pct(it.pre)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{pct(it.post)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {(run.preOnly > 0 || run.postOnly > 0) && (
            <p className="mt-3 text-sm text-label-neutral">
              사전만 {run.preOnly} · 사후만 {run.postOnly} (평균에서 뺌)
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** 내 첫 수업 준비시간 기록이 없으면 수업 현황 맨 위에 한 줄. 운영자에게는 그리지 않는다(부르는 쪽) */
export function PrepReminder({ institution }: { institution: Institution }) {
  const [need, setNeed] = useState(false);
  useEffect(() => {
    let active = true;
    request<{ log: unknown }>(`/api/v2/teacher/prep?institution=${encodeURIComponent(institution.id)}`)
      .then((d) => active && setNeed(!d.log))
      .catch((e) => active && console.warn("prep:", errorMessage(e)));
    return () => {
      active = false;
    };
  }, [institution.id]);
  if (!need) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-sub-normal p-4 text-sm font-semibold">
      <p>첫 수업 준비시간을 적어 주세요.</p>
      <Link href={teacherUrl("prep", institution.id)} className={secondary}>
        기록하기
      </Link>
    </div>
  );
}
