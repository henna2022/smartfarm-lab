"use client";

// ━━━ T-02 수업 현황의 학습 성장 조각(설계안 7절, D2): 자리별 변화 카드와 학급 요약 ━━━
//   그 기관 선생님·담당자·운영자 화면에만. 점수는 서버 채점, 시도·막힘·머문 시간은 학생 PC 기록 기준 참고값.
//   1단계는 규칙 판정만(AI 해석은 2단계). 학급은 학년·반 숫자만 고른다(자유 입력 없음).
import { useState } from "react";
import Link from "next/link";
import { ErrorNote, errorMessage, input, jsonBody, request, secondary, type Institution } from "./_ui";
import { teacherUrl, useTeacherPoll } from "./_overview";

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
// 막힘 코드(lib/v2/process.ts) → 선생님이 읽는 말
const CODE: Record<string, string> = {
  env_hangul: ".env 한/영 안 바꿈",
  env_semicolon: ".env 세미콜론",
  env_quote: ".env 따옴표",
  env_spacing: ".env 등호 양옆 공백",
  env_short: ".env 값이 짧음",
  env_case: ".env 이름 대소문자",
  env_equals: ".env 등호 없음",
  env_name: ".env 이름 틀림",
  env_other: ".env 기타",
  url_protocol: "주소 프로토콜",
  url_host: "주소 호스트",
  url_path: "주소 경로",
  url_query: "주소 쿼리",
  sql_empty: "SQL 빈 칸",
  sql_quote: "SQL 따옴표",
  sql_semicolon: "SQL 세미콜론",
  sql_comma: "SQL 콤마",
  sql_bracket: "SQL 괄호",
  sql_spacing: "SQL 띄어쓰기",
  sql_device: "SQL 내 보드 아님",
  sql_table: "SQL 표 이름",
  sql_where: "SQL WHERE",
  sql_keyword: "SQL 명령어",
  sql_column: "SQL 칸 이름",
  sql_value: "SQL 값",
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
      return `키트 점검: 명령 ${f.sent} 중 반영 ${f.ok}`;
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

export function GrowthCard({ institution }: { institution: Institution }) {
  const [date, setDate] = useState(todayKst);
  const [pick, setPick] = useState<number | null>(null);
  const [saveError, setSaveError] = useState("");
  const q = `institution=${encodeURIComponent(institution.id)}&date=${date}${pick ? `&run=${pick}` : ""}`;
  const { data, error, refresh } = useTeacherPoll<Growth>(`/api/v2/teacher/growth?${q}`, 30_000);
  const current = data && data.run === data.current && date === todayKst();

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
          <Link href={teacherUrl("report", institution.id)} className={secondary}>
            기관 보고
          </Link>
        </div>
      </div>
      <ErrorNote>{error || saveError}</ErrorNote>
      {!data ? (
        <p role="status" className="text-sm">
          {error ? "불러오지 못했습니다." : "불러오는 중입니다."}
        </p>
      ) : (
        <>
          {data.runs.length > 1 && (
            <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="회차">
              {data.runs.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={r === data.run}
                  className={`${secondary} ${r === data.run ? "border-inverse-bg" : ""}`}
                  onClick={() => setPick(r)}
                >
                  {r}회차
                </button>
              ))}
            </div>
          )}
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
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.seats.map((s) => (
                  <SeatCard key={s.room} s={s} />
                ))}
              </ul>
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
