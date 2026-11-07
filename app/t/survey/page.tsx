"use client";

// ━━━ A-02 학기 말 설문: 이번 학기 응답 불러오기·제출·수정 ━━━
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ErrorNote, errorMessage, input, InstitutionPage, jsonBody, PageTitle, primary, request, secondary, type Institution } from "../_ui";

type SurveyRecord = { term: string; survey: { intent: 1 | 2 | 3 | 4; reason: string | null; createdAt: string } | null };
const choices = ["이어서 쓰겠음", "아마 쓰겠음", "잘 모르겠음", "쓰지 않겠음"];
function Survey({ institution }: { institution: Institution }) {
  const [intent, setIntent] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [existing, setExisting] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const inFlight = useRef(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 이번 학기 응답 재조회 때 이전 오류를 지운다
    setError("");
    let active = true;
    async function load() {
      try {
        const data = await request<SurveyRecord>(`/api/v2/teacher/survey?institution=${encodeURIComponent(institution.id)}`);
        if (!active) return;
        setIntent(data.survey?.intent ?? null);
        setReason(data.survey?.reason ?? "");
        setExisting(!!data.survey);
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
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!loaded || intent === null || reason.length > 1000 || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await request<SurveyRecord>("/api/v2/teacher/survey", jsonBody("POST", { institution: institution.id, intent, reason }));
      setExisting(true);
      setStatus("저장했습니다.");
    } catch (e) {
      setError(errorMessage(e, { BAD_INTENT: "응답을 골라 주세요.", BAD_REASON: "이유는 1000자까지 입력해 주세요." }));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle title="학기 말 설문" />
      <ErrorNote>{error}</ErrorNote>
      {!loaded ? (
        <div className="py-5">
          <p role="status">{error ? "응답을 불러오지 못했습니다." : "불러오는 중입니다."}</p>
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
          {existing && <p className="mb-5 text-sm text-label-neutral">이번 학기 응답을 고칩니다.</p>}
          <fieldset disabled={busy} className="min-w-0">
            <legend className="text-base font-bold">다음 학기에도 이 실습실을 쓰시겠어요?</legend>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {choices.map((choice, index) => (
                <label
                  key={choice}
                  className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border p-3 font-semibold ${intent === index + 1 ? "border-inverse-bg bg-sub-normal text-label-normal" : "border-line text-label-neutral"}`}
                >
                  <input
                    type="radio"
                    name="intent"
                    value={index + 1}
                    checked={intent === index + 1}
                    required
                    onChange={() => {
                      setIntent(index + 1);
                      setStatus("");
                    }}
                    className="h-5 w-5 shrink-0 accent-primary-readable"
                  />
                  <span>{choice}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor="survey-reason" className="mt-6 block font-semibold">
            이유 (선택)
          </label>
          <textarea
            id="survey-reason"
            rows={5}
            maxLength={1000}
            disabled={busy}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setStatus("");
            }}
            className={`${input} resize-y py-3`}
            aria-describedby="survey-count"
          />
          <p id="survey-count" className="mt-2 text-right text-sm text-label-neutral">
            {reason.length}/1000자
          </p>
          <button type="submit" disabled={busy || intent === null || reason.length > 1000} aria-busy={busy} className={`${primary} mt-5`}>
            제출
          </button>
          <p role="status" className="mt-3 min-h-5 text-sm text-label-neutral">
            {status}
          </p>
        </form>
      )}
    </>
  );
}
export default function SurveyPage() {
  return (
    <InstitutionPage>
      {(i, me) =>
        me.operator ? (
          <>
            <PageTitle title="학기 말 설문" />
            <p>선생님·담당자만 응답합니다.</p>
          </>
        ) : (
          <Survey institution={i} />
        )
      }
    </InstitutionPage>
  );
}
