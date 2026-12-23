"use client";

// ━━━ 수업 준비의 수업 판 · 검토 제한 시간 · 실습 데이터 초기화(두 번 확인 + RESET) ━━━
import { useRef, useState, type FormEvent } from "react";
import { ErrorNote, errorMessage, input, jsonBody, primary, request, secondary, type Institution } from "./_ui";

export function Management({ institution, onReset }: { institution: Institution; onReset?: () => void }) {
  const [minutes, setMinutes] = useState(String(institution.tune_minutes ?? 5));
  const [hours, setHours] = useState(String(institution.class_hours ?? 3));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirm, setConfirm] = useState("");
  const [resetError, setResetError] = useState("");
  const firstDialog = useRef<HTMLDialogElement>(null);
  const finalDialog = useRef<HTMLDialogElement>(null);
  const resetInput = useRef<HTMLInputElement>(null);
  const resetButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const valid = minutes !== "" && Number.isInteger(Number(minutes)) && Number(minutes) >= 3 && Number(minutes) <= 15;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!valid || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await request("/api/v2/teacher/tune-limit", jsonBody("POST", { institution: institution.id, minutes: Number(minutes) }));
      setStatus("검토 제한 시간을 저장했습니다.");
    } catch (e) {
      setError(errorMessage(e, { BAD_MINUTES: "3~15분을 입력해 주세요." }));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function saveHours(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await request("/api/v2/teacher/class-hours", jsonBody("POST", { institution: institution.id, hours: Number(hours) }));
      setStatus("수업 판을 저장했습니다. 학생 화면은 STEP을 새로 열 때 바뀝니다.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function reset(e: FormEvent) {
    e.preventDefault();
    if (confirm !== "RESET" || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setResetError("");
    setStatus("");
    setError("");
    try {
      await request("/api/v2/teacher/reset", jsonBody("POST", { institution: institution.id, confirm: "RESET" }));
      finalDialog.current?.close();
      setStatus("실습 데이터를 초기화했습니다.");
      onReset?.();
    } catch (e) {
      setResetError(errorMessage(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const dialogClass = "fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-5 text-label-normal backdrop:bg-inverse-bg/30";
  return (
    <section aria-labelledby="management-title" className="mt-6 rounded-xl border border-line bg-surface p-5">
      <h2 id="management-title" className="mb-5 text-base font-bold">
        수업 판 · 검토 제한 시간 · 초기화
      </h2>
      <div className="grid items-end gap-6 md:grid-cols-2">
        <form onSubmit={saveHours} className="max-w-sm md:col-span-2">
          <label htmlFor="class-hours" className="text-sm font-semibold">
            수업 판
          </label>
          <div className="flex items-end gap-3">
            <select
              id="class-hours"
              value={hours}
              disabled={busy}
              aria-describedby="class-hours-help"
              onChange={(e) => {
                setHours(e.target.value);
                setStatus("");
              }}
              className={input}
            >
              <option value="2">2시간판</option>
              <option value="3">3시간판</option>
              <option value="4">4시간판</option>
            </select>
            <button type="submit" disabled={busy} aria-busy={busy} className={`${primary} shrink-0`}>
              저장
            </button>
          </div>
          <p id="class-hours-help" className="mt-2 text-sm text-label-neutral">
            {hours === "2"
              ? "STEP 2 잎 모델의 데이터 실험 · 판단보류 실험 · 진단 · 편향 찾기를 학생 화면에서 뺍니다. 시연할 PC는 테스트 모드를 켜고 노란 띠의 「빠진 단계 보기」를 누릅니다."
              : hours === "4"
              ? "STEP 1 요청 주소 해부와 STEP 2 파이썬 학습 단계가 더해집니다."
              : "모든 단계를 학생이 직접 합니다."}
          </p>
        </form>
        <form onSubmit={save} className="max-w-sm">
          <label htmlFor="tune-minutes" className="text-sm font-semibold">
            검토 제한 시간 (3~15분)
          </label>
          <div className="flex items-end gap-3">
            <input
              id="tune-minutes"
              type="number"
              min={3}
              max={15}
              step={1}
              required
              value={minutes}
              disabled={busy}
              onChange={(e) => {
                setMinutes(e.target.value);
                setStatus("");
              }}
              className={input}
            />
            <button type="submit" disabled={busy || !valid} aria-busy={busy} className={`${primary} shrink-0`}>
              저장
            </button>
          </div>
        </form>
        <div>
          <h3 className="mb-2 text-sm font-semibold">실습 데이터 초기화</h3>
          <button ref={resetButton} type="button" disabled={busy} className={secondary} onClick={() => firstDialog.current?.showModal()}>
            초기화
          </button>
        </div>
      </div>
      {error && (
        <div className="mt-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      <p role="status" className="mt-3 min-h-5 text-sm text-label-neutral">
        {status}
      </p>
      <dialog ref={firstDialog} aria-labelledby="reset-first-title" className={dialogClass}>
        <h2 id="reset-first-title" className="text-base font-bold">
          이 기관의 점수·대결·측정값을 모두 지울까요?
        </h2>
        <p className="mt-3 text-sm text-label-neutral">사전·사후 문항 응답은 지우지 않고 다음 회차로 넘어갑니다.</p>
        <div className="mt-7 flex justify-end gap-3">
          <button autoFocus type="button" className={secondary} onClick={() => firstDialog.current?.close()}>
            취소
          </button>
          <button
            type="button"
            className={primary}
            onClick={() => {
              setConfirm("");
              setResetError("");
              firstDialog.current?.close();
              finalDialog.current?.showModal();
              resetInput.current?.focus();
            }}
          >
            계속
          </button>
        </div>
      </dialog>
      <dialog
        ref={finalDialog}
        aria-labelledby="reset-final-title"
        className={dialogClass}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => resetButton.current?.focus()}
      >
        <h2 id="reset-final-title" className="text-base font-bold">
          실습 데이터 초기화 확인
        </h2>
        <p className="mt-3 text-sm text-label-neutral">지운 데이터는 되돌릴 수 없습니다.</p>
        <form onSubmit={reset} className="mt-5">
          <label htmlFor="reset-confirm" className="text-sm font-semibold">
            RESET을 직접 입력해 주세요.
          </label>
          <input
            ref={resetInput}
            id="reset-confirm"
            value={confirm}
            disabled={busy}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className={input}
          />
          {resetError && (
            <div className="mt-4">
              <ErrorNote>{resetError}</ErrorNote>
            </div>
          )}
          <div className="mt-7 flex justify-end gap-3">
            <button type="button" disabled={busy} className={secondary} onClick={() => finalDialog.current?.close()}>
              취소
            </button>
            <button type="submit" disabled={busy || confirm !== "RESET"} aria-busy={busy} className={primary}>
              확인
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
