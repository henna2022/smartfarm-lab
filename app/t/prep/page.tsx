"use client";

// ━━━ T-07 첫 수업 준비시간: 항목별 분(R4)을 적으면 합계가 기록. 최근 기록을 불러와 저장·수정 ━━━
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ErrorNote, errorMessage, input, InstitutionPage, jsonBody, PageTitle, primary, request, secondary, type Institution } from "../_ui";
import { teacherUrl } from "../_overview";
import { PREP_PARTS, type PrepPart } from "@/lib/r4";

type PrepRecord = { log: { logDate: string; minutes: number; note: string | null; parts: Record<PrepPart, number> | null } | null };
const empty = () => Object.fromEntries(PREP_PARTS.map((p) => [p.key, ""])) as Record<PrepPart, string>;
const okNumber = (v: string) => v === "" || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 600);
function Prep({ institution }: { institution: Institution }) {
  const router = useRouter();
  const [parts, setParts] = useState(empty);
  const [note, setNote] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 기록 재조회 때 이전 오류를 지우고 새 응답을 기다린다
    setError("");
    let active = true;
    async function load() {
      try {
        const data = await request<PrepRecord>(`/api/v2/teacher/prep?institution=${encodeURIComponent(institution.id)}`);
        if (!active) return;
        // 항목 없이 합계만 적힌 옛 기록은 「기타」에 넣어 합계가 같게
        const next = empty();
        if (data.log?.parts) for (const p of PREP_PARTS) next[p.key] = String(data.log.parts[p.key] ?? 0);
        else if (data.log) next.other = String(data.log.minutes);
        setParts(next);
        setNote(data.log?.note ?? "");
        setLoaded(true);
        setError("");
      } catch (e) {
        if (active) setError(errorMessage(e));
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [institution.id, revision]);
  const values = Object.values(parts);
  const total = values.reduce((a, v) => a + (Number(v) || 0), 0);
  const valid = values.every(okNumber) && values.some((v) => v !== "") && total <= 600 && note.length <= 500;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!loaded || !valid || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const body = Object.fromEntries(PREP_PARTS.map((p) => [p.key, Number(parts[p.key]) || 0]));
      await request<PrepRecord>("/api/v2/teacher/prep", jsonBody("POST", { institution: institution.id, parts: body, note }));
      router.push(teacherUrl("class", institution.id));
    } catch (e) {
      setError(errorMessage(e, { BAD_PARTS: "항목마다 0~600분 정수, 합계는 600분까지입니다.", BAD_NOTE: "메모는 500자까지 입력해 주세요." }));
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle title="준비시간" />
      <ErrorNote>{error}</ErrorNote>
      {!loaded ? (
        <div className="py-5">
          <p role="status">{error ? "기록을 불러오지 못했습니다." : "불러오는 중입니다."}</p>
          {error && (
            <button
              type="button"
              className={`${secondary} mt-4`}
              onClick={() => {
                setError("");
                setRevision((v) => v + 1);
              }}
            >
              다시 불러오기
            </button>
          )}
        </div>
      ) : (
        <form onSubmit={save} className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-6 md:grid-cols-3">
            <fieldset aria-describedby="prep-total">
              <legend className="font-semibold">첫 수업 전 준비에 쓴 시간(분)</legend>
              <div className="mt-2 space-y-2">
                {PREP_PARTS.map((p) => (
                  <label key={p.key} className="flex items-center justify-between gap-3 text-sm whitespace-nowrap">
                    <span>{p.name}</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={600}
                      step={1}
                      disabled={busy}
                      value={parts[p.key]}
                      onChange={(e) => setParts((v) => ({ ...v, [p.key]: e.target.value }))}
                      className={`${input.replace("mt-2 ", "").replace(" w-full", "")} w-24 shrink-0 text-right`}
                    />
                  </label>
                ))}
              </div>
              <p id="prep-total" className={`mt-3 flex justify-between border-t border-line pt-3 font-semibold ${total > 600 ? "text-red" : ""}`}>
                <span>합계</span>
                <span>{total}분</span>
              </p>
            </fieldset>
            <div className="md:col-span-2">
              <label htmlFor="prep-note" className="font-semibold">
                메모 (선택)
              </label>
              <textarea
                id="prep-note"
                rows={4}
                maxLength={500}
                value={note}
                disabled={busy}
                onChange={(e) => setNote(e.target.value)}
                className={`${input} resize-y py-3`}
                aria-describedby="prep-count"
              />
              <p id="prep-count" className="mt-2 text-right text-sm text-label-neutral">
                {note.length}/500자
              </p>
            </div>
          </div>
          <button type="submit" disabled={busy || !valid} aria-busy={busy} className={`${primary} mt-6`}>
            {busy ? "저장 중" : "저장"}
          </button>
        </form>
      )}
    </>
  );
}
export default function PrepPage() {
  return (
    <InstitutionPage>
      {(i, me) =>
        me.operator ? (
          <>
            <PageTitle title="준비시간" />
            <p>선생님·담당자만 기록합니다.</p>
          </>
        ) : (
          <Prep institution={i} />
        )
      }
    </InstitutionPage>
  );
}
