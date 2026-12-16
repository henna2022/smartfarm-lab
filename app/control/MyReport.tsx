"use client";

// ━━━ 학생 리포트(설계안 14-5): 사후 문항 바로 뒤, 골든벨 앞. 그 자리 것만, 다른 자리·평균·순위 없음 ━━━
//   숫자는 서버 채점 값 그대로(선생님 자리 카드·기관 집계와 같음). 문구는 사실만(「맞힌 문항이 3개에서 7개로」).
import { useEffect, useState } from "react";
import { ITEMS } from "@/lib/r4";
import { REVIEW_STEPS } from "@/lib/review";
import { labFetch } from "@/lib/v2/labMode";

type Side = { correct: number; total: number; marks: ("1" | "0" | "?")[] } | null;
type Report = { test?: boolean; pre: Side; post: Side; reviews: { step: string; correct: number; total: number }[] };

const btn = "min-h-12 min-w-36 rounded-lg px-6 py-3 font-semibold bg-primary-normal text-label-on-primary hover:bg-primary-strong";
const MARK = { "1": "맞음", "0": "틀림", "?": "모르겠어요" } as const;

export function changeText(pre: number, post: number) {
  if (post > pre) return `맞힌 문항이 ${pre}개에서 ${post}개로 늘었어요.`;
  if (post < pre) return `맞힌 문항이 ${pre}개에서 ${post}개로 줄었어요.`;
  return `맞힌 문항이 ${pre}개로 같아요.`;
}

export function MyReport({ onDone }: { onDone: () => void }) {
  const [data, setData] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    labFetch("/api/report", { signal: AbortSignal.timeout(5_000) })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as Report;
        if (d.test || (!d.pre && !d.post)) return onDone(); // 테스트 모드·기록 없음이면 바로 골든벨
        setData(d);
      })
      .catch(() => setFailed(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 화면에 들어올 때 한 번
  }, []);

  if (failed)
    return (
      <section className="mx-auto w-full max-w-3xl">
        <p role="alert" className="mb-4 font-bold">리포트를 불러오지 못했어요. 골든벨로 넘어가도 돼요.</p>
        <button type="button" onClick={onDone} className={btn}>골든벨로</button>
      </section>
    );
  if (!data) return <p role="status">리포트를 불러오는 중이에요.</p>;
  const { pre, post } = data;
  return (
    <section aria-labelledby="report-title" className="mx-auto w-full max-w-3xl" data-testid="my-report">
      <h2 id="report-title" className="text-lg font-bold text-g1">내 리포트</h2>
      <p className="mt-1 text-sm text-label-neutral">이 자리에서 오늘 푼 문항만 보여요. 다른 자리와 비교하지 않아요.</p>
      {pre && post ? (
        <p className="mt-5 text-2xl font-bold" data-testid="report-change">
          {changeText(pre.correct, post.correct)}
        </p>
      ) : (
        <p className="mt-5 text-lg font-bold">{pre ? "사후 문항 기록이 없어요." : "사전 문항 기록이 없어요."}</p>
      )}
      {pre && post && <p className="mt-1 text-sm text-label-neutral">{pre.total}문항이라 한두 문항 차이는 우연일 수도 있어요.</p>}
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[420px] text-sm">
          <thead>
            <tr className="border-b border-line text-left">
              <th className="px-2 py-2">문항</th>
              <th className="px-2 py-2">처음</th>
              <th className="px-2 py-2">마지막</th>
            </tr>
          </thead>
          <tbody>
            {ITEMS.map((it, i) => (
              <tr key={it.concept} className="border-b border-line">
                <td className="px-2 py-2">{i + 1}. {it.concept}</td>
                <td className="px-2 py-2">{pre ? MARK[pre.marks[i]] : "-"}</td>
                <td className="px-2 py-2 font-semibold">{post ? MARK[post.marks[i]] : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.reviews.length > 0 && (
        <>
          <h3 className="mt-6 font-bold">챕터 복습</h3>
          <ol className="mt-2 flex flex-wrap gap-2 text-sm">
            {REVIEW_STEPS.map((st, i) => {
              const r = data.reviews.find((x) => x.step === st);
              return (
                <li key={st} className="rounded-lg border border-line px-3 py-2 tabular-nums">
                  STEP {i + 1} {r ? `${r.correct}/${r.total}` : "안 풂"}
                </li>
              );
            })}
          </ol>
        </>
      )}
      <div className="mt-8 flex justify-end">
        <button type="button" onClick={onDone} className={btn}>골든벨로</button>
      </div>
    </section>
  );
}
