"use client";

// ━━━ 기관 보고(학습 성장 설계안 8절, 그림 3): 기간 안 회차(학급)별 집계. 자리 번호 없음, 자리 5 미만 칸은 비움 ━━━
//   PDF 는 브라우저 인쇄로 저장(새 라이브러리 없음). 집계 CSV 는 같은 기간으로 내려받는다.
import { useState } from "react";
import { staffFetch } from "@/lib/v2/staffSession";
import { ErrorNote, input, InstitutionPage, PageTitle, primary, secondary, type Institution } from "../_ui";
import { useTeacherPoll } from "../_overview";
import { codeName, STEP_NAME } from "../_growth";

type Level = { rooms: number | null; gain: number | null };
type Run = {
  date: string;
  run: number;
  grade: number | null;
  classNo: number | null;
  hours: number | null;
  paired: number | null;
  preAvg: number | null;
  postAvg: number | null;
  gainPp: number | null;
  improved: number | null;
  items: { concept: string; pre: number | null; post: number | null }[];
  levels: { basic: Level; mid: Level; deep: Level };
  reported: number | null;
  done: Record<string, number | null>;
  review?: Record<string, number | null>; // STEP 별 복습 정답률(자리 5 미만이면 null)
  stuck: { key: string; rooms: number }[];
};
type Report = { institution: string; from: string; to: string; minRooms: number; runs: Run[] };

const todayKst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const yearStart = (d: string) => `${Number(d.slice(5, 7)) >= 3 ? d.slice(0, 4) : Number(d.slice(0, 4)) - 1}-03-01`;
const pct = (v: number | null) => (v === null ? "-" : `${Math.round(v)}%`);
const n = (v: number | null, min: number) => (v === null ? `${min} 미만` : String(v));
const LEVEL = { basic: "기초", mid: "보통", deep: "심화" } as const;

function Body({ institution }: { institution: Institution }) {
  const [to, setTo] = useState(todayKst);
  const [from, setFrom] = useState(() => yearStart(todayKst()));
  const [busy, setBusy] = useState(false);
  const [csvError, setCsvError] = useState("");
  const q = `institution=${encodeURIComponent(institution.id)}&from=${from}&to=${to}`;
  const { data, error } = useTeacherPoll<Report>(`/api/v2/teacher/growth/report?${q}`, 300_000);

  async function download() {
    setBusy(true);
    setCsvError("");
    try {
      const r = await staffFetch(`/api/v2/teacher/assessment/csv?${q}`, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error();
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "report.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setCsvError("CSV를 내려받지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const runs = data?.runs ?? [];
  const min = data?.minRooms ?? 5;
  return (
    <>
      <PageTitle title="기관 보고">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-semibold">
            시작
            <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className={`${input} w-40`} />
          </label>
          <label className="text-sm font-semibold">
            끝
            <input type="date" value={to} min={from} max={todayKst()} onChange={(e) => e.target.value && setTo(e.target.value)} className={`${input} w-40`} />
          </label>
          <button type="button" className={secondary} disabled={busy} aria-busy={busy} onClick={download}>
            집계 CSV
          </button>
          <button type="button" className={primary} onClick={() => window.print()}>
            인쇄·PDF
          </button>
        </div>
      </PageTitle>
      <ErrorNote>{error || csvError}</ErrorNote>
      <h2 className="mb-1 text-xl font-bold">{data?.institution ?? institution.name} 학습 성장 보고</h2>
      <p className="mb-5 text-sm text-label-neutral">
        {from} ~ {to} · 회차(학급) {runs.length}개 · 자리 {min} 미만인 칸과 거기서 거꾸로 셀 수 있는 칸은 숨김 · 지금 진행 중인 회차는 초기화 뒤에 들어감 · 이름·학번·자리 번호 없음
      </p>
      {!data ? (
        <p role="status">{error ? "불러오지 못했습니다." : "불러오는 중입니다."}</p>
      ) : runs.length === 0 ? (
        <p className="text-sm text-label-neutral">이 기간 기록이 없습니다.</p>
      ) : (
        <div className="space-y-6">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="bg-fill-normal text-left text-label-neutral">
                  {[
                    "날짜",
                    "학급",
                    "수업판",
                    "둘 다 낸 학생",
                    "사전",
                    "사후",
                    "변화",
                    "사후에 더 맞힌 학생",
                    ...["weather", "ai", "sensor", "auto"].map((s) => `${STEP_NAME[s]} 완료`),
                  ].map((h) => (
                    <th key={h} className="px-2 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={`${r.date}-${r.run}`} className="border-b border-line tabular-nums">
                    <td className="px-2 py-2">{r.date}</td>
                    <td className="px-2 py-2">{r.grade ? `${r.grade}학년 ${r.classNo ?? "-"}반` : `${r.run}회차`}</td>
                    <td className="px-2 py-2">{r.hours ? `${r.hours}시간` : "-"}</td>
                    <td className="px-2 py-2">{n(r.paired, min)}</td>
                    <td className="px-2 py-2">{pct(r.preAvg)}</td>
                    <td className="px-2 py-2">{pct(r.postAvg)}</td>
                    <td className="px-2 py-2 font-semibold">{r.gainPp === null ? "-" : `${r.gainPp >= 0 ? "+" : ""}${Math.round(r.gainPp)}%p`}</td>
                    <td className="px-2 py-2">{pct(r.improved)}</td>
                    {["weather", "ai", "sensor", "auto"].map((s) => (
                      <td key={s} className="px-2 py-2">
                        {pct(r.done[s])}
                        {r.review?.[s] != null && <div className="text-xs text-label-neutral">복습 {pct(r.review[s])}</div>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {runs.map((r) => (
            <section key={`${r.date}-${r.run}-d`} className="break-inside-avoid rounded-lg border border-line p-4 text-sm">
              <h3 className="mb-2 font-bold">
                {r.date} {r.grade ? `${r.grade}학년 ${r.classNo ?? "-"}반` : `${r.run}회차`}
              </h3>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <p className="mb-1 font-semibold">시작 수준별 평균 변화(맞힌 수)</p>
                  {(["basic", "mid", "deep"] as const).map((lv) => (
                    <p key={lv} className="flex justify-between border-t border-dashed border-line py-1">
                      <span>
                        {LEVEL[lv]}에서 시작 · {r.levels[lv].rooms === null ? "비공개" : `${r.levels[lv].rooms}자리`}
                      </span>
                      <span className="tabular-nums">{r.levels[lv].gain === null ? "-" : `${r.levels[lv].gain! >= 0 ? "+" : ""}${r.levels[lv].gain}`}</span>
                    </p>
                  ))}
                </div>
                <div>
                  <p className="mb-1 font-semibold">단계별 막힘(자리 {min} 이상, 상위 5)</p>
                  {r.stuck.length === 0 ? (
                    <p className="text-label-neutral">해당 없음</p>
                  ) : (
                    r.stuck.map((s) => {
                      const [step, code] = s.key.split(":");
                      return (
                        <p key={s.key} className="flex justify-between border-t border-dashed border-line py-1">
                          <span>
                            {STEP_NAME[step]} {codeName(step, code)}
                          </span>
                          <span className="tabular-nums">{s.rooms}자리</span>
                        </p>
                      );
                    })
                  )}
                </div>
              </div>
              {r.preAvg !== null && (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[560px] text-center text-xs tabular-nums">
                    <thead>
                      <tr className="bg-fill-normal">
                        <th className="px-1 py-1">문항</th>
                        {r.items.map((it) => (
                          <th key={it.concept} className="px-1 py-1">
                            {it.concept}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="px-1 py-1">사전</td>
                        {r.items.map((it) => (
                          <td key={it.concept} className="px-1 py-1">
                            {pct(it.pre)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="px-1 py-1">사후</td>
                        {r.items.map((it) => (
                          <td key={it.concept} className="px-1 py-1">
                            {pct(it.post)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
          <p className="text-xs text-label-neutral">
            점수는 사전·사후 문항 서버 채점(8문항), 완료율은 진행 보고 기준입니다. 시도·막힘은 학생 PC 기록 기준 참고값입니다.
          </p>
        </div>
      )}
    </>
  );
}

export default function ReportPage() {
  return <InstitutionPage>{(i) => <Body institution={i} />}</InstitutionPage>;
}
