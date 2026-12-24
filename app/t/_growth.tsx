"use client";

// ━━━ 수업 결과(/t/result)의 학습 성장 조각(설계안 7절, D2): 자리별 변화 카드와 학급 요약 ━━━
//   그 기관 선생님·담당자·운영자 화면에만. 점수는 서버 채점, 시도·막힘·머문 시간은 학생 PC 기록 기준 참고값.
//   1단계는 규칙 판정만(AI 해석은 2단계). 학급은 학년·반 숫자만 고른다(자유 입력 없음).
import { useEffect, useState } from "react";
import { ErrorNote, errorMessage, input, jsonBody, request, type Institution } from "./_ui";
import { useTeacherPoll } from "./_overview";

type Step = { tries: number; fails: Record<string, number>; hints?: number; hintOk?: number; sec: number; kitSent: number; kitOk: number; done: boolean };
type Flag =
  | { kind: "stuck"; step: string; code: string; n: number }
  | { kind: "slow"; step: string; sec: number; median: number }
  | { kind: "unfinished"; steps: string[] }
  | { kind: "kit"; sent: number; ok: number };
type Seat = {
  room: number;
  pre: number | null;
  post: number | null;
  level: "basic" | "mid" | "deep" | null;
  change: "big_up" | "up" | "kept_high" | "same" | "down" | "none";
  steps: Record<string, Step>;
  reported: boolean;
  flags: Flag[];
  reviews?: Record<string, { correct: number; total: number }>;
};
type Growth = {
  date: string;
  run: number;
  current: number;
  runs: number[];
  classRun: { grade: number | null; classNo: number | null; hours: number | null };
  seats: Seat[];
  summary: {
    levels: { basic: number; mid: number; deep: number };
    withPre: number;
    advice: string[];
    reported: number;
    done: Record<string, number>;
    stuck: { step: string; code: string; rooms: number }[];
    help?: { rooms: number; solved: number };
    review?: Record<string, { rooms: number; rate: number | null }>;
  };
};

const todayKst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
export const STEP_NAME: Record<string, string> = {
  weather: "STEP 1",
  ai: "STEP 2",
  sensor: "STEP 3",
  auto: "STEP 4",
  battle: "대결",
  quiz: "퀴즈",
};
const LEVEL = { basic: "기초", mid: "보통", deep: "심화" } as const;
const CHANGE: Record<Seat["change"], string> = {
  big_up: "크게 오름",
  up: "오름",
  kept_high: "높게 유지",
  same: "그대로",
  down: "내림",
  none: "판정 없음",
};
// 막힘 코드(lib/v2/process.ts) → 선생님이 읽는 말. 어디서 무엇이 틀렸는지(정리안 F4)
const CODE: Record<string, string> = {
  env_hangul: ".env 한글 자판으로 입력",
  env_semicolon: ".env 줄에 세미콜론",
  env_quote: ".env 값에 따옴표",
  env_spacing: ".env 줄에 띄어쓰기",
  env_short: ".env 값이 짧음(키 일부만)",
  env_case: ".env 이름 대소문자 틀림",
  env_equals: ".env 등호(=) 틀림",
  env_name: ".env 이름 틀림",
  env_other: ".env 기타",
  url_protocol: "주소 맨 앞(https://) 틀림",
  url_host: "주소 사이트 이름 틀림",
  url_path: "주소 경로 틀림",
  url_query: "주소 ? 뒤 값 틀림",
  sql_empty: "SQL 안 쓰고 확인",
  sql_quote: "SQL 따옴표 틀림",
  sql_semicolon: "SQL 세미콜론 틀림",
  sql_comma: "SQL 쉼표 틀림",
  sql_bracket: "SQL COUNT(*) 괄호 틀림",
  sql_spacing: "SQL 띄어쓰기 틀림",
  sql_device: "SQL 내 보드 번호 아님",
  sql_table: "SQL 표 이름 틀림",
  sql_where: "SQL WHERE 조건 틀림",
  sql_where_col: "SQL WHERE 뒤 칸 이름 틀림",
  sql_keyword: "SQL 명령어 순서·철자 틀림",
  sql_column: "SQL 칸 이름 틀림",
  sql_value: "SQL 값 틀림",
  sql_other: "SQL 기타",
};
export const codeName = (step: string, code: string) => CODE[code] ?? `${STEP_NAME[step] ?? step} ${code}`;
const minutes = (sec: number) => `${Math.round(sec / 60)}분`;

function flagText(f: Flag) {
  switch (f.kind) {
    case "stuck":
      return `막힘: ${codeName(f.step, f.code)} ${f.n}번`;
    case "slow":
      return `${STEP_NAME[f.step]} 오래 머묾 ${minutes(f.sec)}(학급 중앙값 ${minutes(f.median)})`;
    case "unfinished":
      return `미완료: ${f.steps.map((s) => STEP_NAME[s]).join("·")}`;
    case "kit":
      return `키트가 명령 ${f.sent}번 중 ${f.ok}번 따름. 전원·와이파이 확인`;
  }
}

function SeatCard({ s }: { s: Seat }) {
  const delta = s.pre !== null && s.post !== null ? s.post - s.pre : null;
  const rows = Object.entries(s.steps)
    .filter(([, v]) => v.tries || v.sec || v.kitSent)
    .sort(([a], [b]) => Object.keys(STEP_NAME).indexOf(a) - Object.keys(STEP_NAME).indexOf(b));
  return (
    <li className="rounded-lg border border-line p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-bold">{s.room}번 자리</h4>
        {s.level && <span className="rounded-full bg-fill-normal px-2 py-0.5 text-xs font-semibold">사전 수준: {LEVEL[s.level]}</span>}
      </div>
      <p className="mt-2 text-sm">
        사전 <strong className="text-lg tabular-nums">{s.pre ?? "-"}</strong>/8 → 사후 <strong className="text-lg tabular-nums">{s.post ?? "-"}</strong>/8{" "}
        <strong className={delta !== null && delta > 0 ? "text-primary-readable" : ""}>
          {delta !== null && `${delta > 0 ? "+" : ""}${delta} `}
          {CHANGE[s.change]}
        </strong>
      </p>
      {rows.length > 0 && (
        <dl className="mt-2 text-sm">
          {rows.map(([step, v]) => (
            <div key={step} className="flex justify-between gap-3 border-t border-dashed border-line py-1">
              <dt>{STEP_NAME[step] ?? step}</dt>
              <dd className="text-right tabular-nums">
                {[v.tries ? `시도 ${v.tries}` : "", v.hints ? `도움 ${v.hints}번 · 뒤 해결 ${v.hintOk ?? 0}` : "", v.sec ? `머묾 ${minutes(v.sec)}` : "", v.kitSent ? `키트 ${v.kitOk}/${v.kitSent}` : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {!!s.reviews && Object.keys(s.reviews).length > 0 && (
        <p className="mt-2 text-sm tabular-nums">
          복습{" "}
          {Object.keys(STEP_NAME)
            .filter((st) => s.reviews![st])
            .map((st) => `${STEP_NAME[st]} ${s.reviews![st].correct}/${s.reviews![st].total}`)
            .join(" · ")}
        </p>
      )}
      {s.flags.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm font-semibold text-red">
          {s.flags.map((f, i) => (
            <li key={i}>{flagText(f)}</li>
          ))}
        </ul>
      )}
      {!s.reported && <p className="mt-2 text-xs text-label-neutral">과정 기록 없음(「-」은 0이 아니라 기록이 없다는 뜻)</p>}
    </li>
  );
}

/** date·run 은 수업 결과 맨 위 한 줄에서 고른다. 서버가 정한 회차와 회차 목록은 onRuns 로 올려 보낸다 */
export function GrowthCard({ institution, date, run: pick, onRuns }: { institution: Institution; date: string; run: number | null; onRuns: (r: { runs: number[]; run: number } | null) => void }) {
  const [saveError, setSaveError] = useState("");
  const q = `institution=${encodeURIComponent(institution.id)}&date=${date}${pick ? `&run=${pick}` : ""}`;
  const { data, error, refresh } = useTeacherPoll<Growth>(`/api/v2/teacher/growth?${q}`, 30_000);
  const current = data && data.run === data.current && date === todayKst();
  const runsKey = data ? `${data.run}:${data.runs.join(",")}` : "";
  useEffect(() => {
    onRuns(data ? { runs: data.runs, run: data.run } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 회차가 바뀔 때만 올린다
  }, [runsKey]);

  async function saveClass(grade: number | null, classNo: number | null) {
    setSaveError("");
    try {
      await request("/api/v2/teacher/class-run", jsonBody("POST", { institution: institution.id, grade, classNo }));
      refresh();
    } catch (e) {
      setSaveError(errorMessage(e));
    }
  }
  const cr = data?.classRun;
  const className = cr?.grade && cr.classNo ? `${cr.grade}학년 ${cr.classNo}반` : cr?.grade ? `${cr.grade}학년` : "";
  const sum = data?.summary;
  const flagged = data?.seats.filter((s) => s.flags.length) ?? [];
  const calm = data?.seats.filter((s) => !s.flags.length) ?? [];
  const pctOf = (n: number) => (sum?.withPre ? `${Math.round((n / sum.withPre) * 100)}%` : "-");

  return (
    <section aria-labelledby="growth-title" className="mt-8 rounded-xl border border-line bg-surface p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 id="growth-title" className="text-base font-bold">
          자리별 변화{data && ` (${[className, `${data.run}회차`].filter(Boolean).join(", ")})`}
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          {current && (
            <>
              <label className="text-sm font-semibold">
                학년
                <select
                  className={`${input} w-24`}
                  value={cr?.grade ?? ""}
                  onChange={(e) => saveClass(e.target.value ? Number(e.target.value) : null, cr?.classNo ?? null)}
                >
                  <option value="">-</option>
                  {[1, 2, 3].map((g) => (
                    <option key={g} value={g}>
                      {g}학년
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-semibold">
                반
                <select
                  className={`${input} w-24`}
                  value={cr?.classNo ?? ""}
                  onChange={(e) => saveClass(cr?.grade ?? null, e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">-</option>
                  {Array.from({ length: 20 }, (_, i) => i + 1).map((c) => (
                    <option key={c} value={c}>
                      {c}반
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
      </div>
      <ErrorNote>{error || saveError}</ErrorNote>
      {!data ? (
        <p role="status" className="text-sm">
          {error ? "불러오지 못했습니다." : "불러오는 중입니다."}
        </p>
      ) : (
        <>
          {data.seats.length === 0 ? (
            <p className="text-sm text-label-neutral">이 회차 기록이 없습니다.</p>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-lg bg-fill-normal p-4 text-sm">
                  <h3 className="mb-2 font-bold">사전 수준 분포</h3>
                  {(["basic", "mid", "deep"] as const).map((lv) => (
                    <p key={lv} className="flex justify-between border-t border-dashed border-line py-1">
                      <span>
                        {LEVEL[lv]}({lv === "basic" ? "0~3" : lv === "mid" ? "4~5" : "6~8"})
                      </span>
                      <span className="tabular-nums">
                        {sum!.levels[lv]}자리 · {pctOf(sum!.levels[lv])}
                      </span>
                    </p>
                  ))}
                  {sum!.advice.map((a) => (
                    <p key={a} className="mt-2 font-semibold">
                      권하는 말: {a}
                    </p>
                  ))}
                </div>
                <div className="rounded-lg bg-fill-normal p-4 text-sm">
                  <h3 className="mb-2 font-bold">STEP 완료와 막힘(자리 수)</h3>
                  {Object.entries(sum!.done).map(([k, v]) => (
                    <p key={k} className="flex justify-between border-t border-dashed border-line py-1">
                      <span>{STEP_NAME[k]} 완료</span>
                      <span className="tabular-nums">
                        {v} / {sum!.reported}자리
                        {sum!.review?.[k]?.rooms ? ` · 복습 정답 ${sum!.review[k].rate}%` : ""}
                      </span>
                    </p>
                  ))}
                  {!!sum!.help?.rooms && (
                    <p className="flex justify-between border-t border-dashed border-line py-1">
                      <span>도움 받기 뒤 해결</span>
                      <span className="tabular-nums">
                        {sum!.help.solved} / {sum!.help.rooms}자리
                      </span>
                    </p>
                  )}
                  {sum!.stuck.map((s) => (
                    <p key={`${s.step}${s.code}`} className="flex justify-between border-t border-dashed border-line py-1">
                      <span>
                        {STEP_NAME[s.step]} {codeName(s.step, s.code)}
                      </span>
                      <span className="tabular-nums">{s.rooms}</span>
                    </p>
                  ))}
                </div>
              </div>
              {flagged.length > 0 && (
                <>
                  <h3 className="mt-5 mb-2 font-bold">손볼 자리 {flagged.length}개</h3>
                  <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {flagged.map((s) => (
                      <SeatCard key={s.room} s={s} />
                    ))}
                  </ul>
                </>
              )}
              {calm.length > 0 && (
                <details className="mt-4">
                  <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-bold">
                    문제 없는 자리 {calm.length}개 <span className="text-sm font-normal text-label-neutral">눌러서 펼치기</span>
                  </summary>
                  <ul className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {calm.map((s) => (
                      <SeatCard key={s.room} s={s} />
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          <p className="mt-4 text-xs text-label-neutral">
            점수는 서버 채점, 시도·머문 시간·막힘은 학생 PC 기록 기준 참고값입니다. 이름·학번은 저장하지 않으며, 자리별 값은 이 화면에만 보입니다.
          </p>
        </>
      )}
    </section>
  );
}
