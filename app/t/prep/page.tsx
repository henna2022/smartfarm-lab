"use client";

// ━━━ T-07 첫 수업 준비시간: 최근 기록을 불러와 저장·수정 ━━━
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ErrorNote, errorMessage, input, InstitutionPage, jsonBody, PageTitle, primary, request, secondary, type Institution } from "../_ui";
import { teacherUrl } from "../_overview";

type PrepRecord = { log: { logDate: string; minutes: number; note: string | null } | null };
function Prep({ institution }: { institution: Institution }) {
  const router = useRouter();
  const [minutes, setMinutes] = useState("");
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
        setMinutes(data.log ? String(data.log.minutes) : "");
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
  const valid = minutes !== "" && Number.isInteger(Number(minutes)) && Number(minutes) >= 0 && Number(minutes) <= 600 && note.length <= 500;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!loaded || !valid || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await request<PrepRecord>("/api/v2/teacher/prep", jsonBody("POST", { institution: institution.id, minutes: Number(minutes), note }));
      router.push(teacherUrl("class", institution.id));
    } catch (e) {
      setError(errorMessage(e, { BAD_MINUTES: "0~600분을 정수로 입력해 주세요.", BAD_NOTE: "메모는 500자까지 입력해 주세요." }));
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
            <div>
              <label htmlFor="prep-minutes" className="font-semibold">
                첫 수업 전 준비에 쓴 시간(분)
              </label>
              <input
                id="prep-minutes"
                type="number"
                min={0}
                max={600}
                step={1}
                required
                disabled={busy}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                className={input}
                aria-describedby="prep-range"
              />
              <p id="prep-range" className="mt-2 text-sm text-label-neutral">
                0~600분
              </p>
            </div>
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
