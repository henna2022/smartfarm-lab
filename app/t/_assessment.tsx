"use client";

// ━━━ 수업 결과(/t/result)의 R4 조각: 사전·사후 문항 요약 카드와 집계 CSV 내려받기 ━━━
//   사전·사후 둘 다 낸 방(짝)이 서버 기준(minPairs) 미만이면 평균·문항별을 비운다. 자리별 값은 아래 GrowthCard(_growth.tsx).
//   CSV 는 회차(학급)별 집계(학습 성장 D2, 이번 학년도). 응답 한 줄씩 원본은 내보내지 않는다.
import { staffFetch } from "@/lib/v2/staffSession";
import { ErrorNote, type Institution } from "./_ui";
import { useTeacherPoll } from "./_overview";

type Run = {
  run: number; pre: number; post: number; paired: number; preOnly: number; postOnly: number;
  preAvg: number | null; postAvg: number | null; gainPp: number | null; improved: number | null;
  items: { concept: string; pre: number | null; post: number | null }[];
};
type Summary = { date: string; minPairs: number; runs: Run[] };

export const todayKst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const pct = (v: number | null) => (v === null ? "-" : `${Math.round(v)}%`);

/** 회차(학급)별 집계 CSV. 실패하면 false */
export async function downloadAssessmentCsv(institution: string) {
  try {
    const r = await staffFetch(`/api/v2/teacher/assessment/csv?institution=${encodeURIComponent(institution)}`, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return false;
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "assessment.csv";
    a.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

/** date·run 은 수업 결과 맨 위 한 줄에서 고른다(자리별 변화와 같이 바뀜). run 이 없으면 그 날 마지막 회차 */
export function AssessmentCard({ institution, date, run: pick }: { institution: Institution; date: string; run: number | null }) {
  const { data, error } = useTeacherPoll<Summary>(`/api/v2/teacher/assessment?institution=${encodeURIComponent(institution.id)}&date=${date}`, 30_000);
  const runs = data?.runs ?? [];
  const run = pick === null ? runs.at(-1) : runs.find((r) => r.run === pick);

  return (
    <section aria-labelledby="assess-title" className="mt-8 rounded-xl border border-line bg-surface p-5">
      <h2 id="assess-title" className="mb-4 text-base font-bold">
        사전·사후 문항
      </h2>
      <ErrorNote>{error}</ErrorNote>
      {!data ? (
        <p role="status" className="text-sm">
          {error ? "요약을 불러오지 못했습니다." : "불러오는 중입니다."}
        </p>
      ) : !run ? (
        <p className="text-sm text-label-neutral">{runs.length ? "이 회차 응답이 없습니다." : "이 날 응답이 없습니다."}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["사전", run.pre],
              ["사후", run.post],
              ["사전·사후 둘 다 낸 학생", `${run.paired} / ${institution.room_count}`],
              ["사후에 더 맞힌 학생", pct(run.improved)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-fill-normal px-4 py-3">
                <dt className="text-sm text-label-neutral">{k}</dt>
                <dd className="mt-1 text-xl font-bold">{v}</dd>
              </div>
            ))}
          </dl>
          {run.preAvg === null ? (
            <p className="mt-4 text-sm text-label-neutral">사전·사후 둘 다 낸 학생이 {data.minPairs}명 이상이면 평균과 문항별 정답률이 보입니다.</p>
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
