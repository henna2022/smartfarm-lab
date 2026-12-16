"use client";

// ━━━ T-02 수업 현황: 급한 일, 방별 진행, 대결, 수업 관리 ━━━
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ErrorNote, errorMessage, input, InstitutionPage, jsonBody, PageTitle, primary, request, secondary, type Institution } from "../_ui";
import { BattleTable, elapsed, overviewUrl, rankedRooms, teacherUrl, useTeacherPoll, type Overview, type Room } from "../_overview";
import { AssessmentCard, PrepReminder } from "../_assessment";
import { GrowthCard } from "../_growth";

const steps = [
  { key: "weather", name: "날씨" },
  { key: "ai", name: "AI" },
  { key: "sensor", name: "센서" },
  { key: "auto", name: "자동화" },
] as const;
const stageNames: Record<string, string> = {
  hub: "실습실",
  weather: "날씨",
  ai: "AI",
  sensor: "센서",
  auto: "자동화",
  battle: "대결",
  tune: "검토",
  quiz: "퀴즈",
};
const trialNames: Record<string, string> = { internet: "인터넷", kit: "키트 응답 없음", choice: "학생 선택" };
const disconnected = (room: Room, now: string) => room.kit !== null && elapsed(now, room.lastAt) > 50_000;

function Management({ institution, onReset }: { institution: Institution; onReset: () => void }) {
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
      onReset();
    } catch (e) {
      setResetError(errorMessage(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const dialogClass = "fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-5 text-label-normal backdrop:bg-inverse-bg/30";
  return (
    <section aria-labelledby="management-title" className="mt-8 rounded-xl border border-line bg-surface p-5">
      <h2 id="management-title" className="mb-5 text-base font-bold">
        관리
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

function Classroom({ institution, operator }: { institution: Institution; operator: boolean }) {
  const { data, error, refresh } = useTeacherPoll<Overview>(overviewUrl(institution.id), 10_000);
  const [highlight, setHighlight] = useState<number | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    },
    [],
  );
  const rooms = data?.rooms.filter((r) => r.room > 0) ?? [];
  const urgent = rooms.flatMap((r) => {
    const items: { key: string; room: number; text: string }[] = [];
    if (disconnected(r, data!.now)) items.push({ key: `${r.room}-kit`, room: r.room, text: "키트 끊김" });
    if (r.progress?.help) {
      items.push({
        key: `${r.room}-help`,
        room: r.room,
        text: `도움 요청 · ${stageNames[r.progress.help.step] ?? r.progress.help.step} · ${Math.floor(elapsed(data!.now, r.progress.help.at) / 60_000)}분째`,
      });
    }
    if (r.progress?.trial) items.push({ key: `${r.room}-trial`, room: r.room, text: `체험 · ${trialNames[r.progress.trial] ?? r.progress.trial}` });
    if (r.progress && r.progress.at !== "hub" && elapsed(data!.now, r.progress.atSince) > 600_000) {
      items.push({
        key: `${r.room}-stuck`,
        room: r.room,
        text: `${stageNames[r.progress.at] ?? r.progress.at} · ${Math.floor(elapsed(data!.now, r.progress.atSince) / 60_000)}분째`,
      });
    }
    return items;
  });
  function focusRoom(room: number) {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    setHighlight(room);
    const target = document.getElementById(`room-${room}`);
    target?.scrollIntoView({ behavior: "instant", block: "center" });
    target?.focus({ preventScroll: true });
    highlightTimer.current = setTimeout(() => setHighlight(null), 3000);
  }
  return (
    <>
      <PageTitle title="수업 현황">
        <span className="text-sm text-label-neutral">10초마다 갱신</span>
      </PageTitle>
      {!operator && <PrepReminder institution={institution} />}
      <ErrorNote>{error ? `${error}${data ? " 마지막으로 받은 현황입니다." : ""}` : ""}</ErrorNote>
      {!data ? (
        <p role="status" className="py-5">
          {error ? "현황을 불러오지 못했습니다." : "불러오는 중입니다."}
        </p>
      ) : (
        <>
          <section aria-labelledby="urgent-title" className="mb-6 rounded-xl border border-line bg-surface p-5">
            <h2 id="urgent-title" className="text-base font-bold">
              급한 일 <span className="text-label-neutral">{urgent.length}</span>
            </h2>
            {urgent.length ? (
              <ul className="mt-2 grid max-h-40 gap-x-4 overflow-y-auto sm:grid-cols-2 xl:grid-cols-4">
                {urgent.map((item) => (
                  <li key={item.key}>
                    <a
                      href={`#room-${item.room}`}
                      onClick={(e) => {
                        e.preventDefault();
                        history.replaceState(null, "", `#room-${item.room}`);
                        focusRoom(item.room);
                      }}
                      className="flex min-h-11 flex-wrap items-center gap-x-2 rounded px-1 text-sm font-semibold text-orange underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary-readable"
                    >
                      <span>{item.room}번 방</span>
                      <span>{item.text}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-label-neutral">지금 손댈 일 없음</p>
            )}
          </section>
          <section aria-labelledby="rooms-title">
            <h2 id="rooms-title" className="mb-3 text-base font-bold">
              방별 진행 <span className="text-base font-normal text-label-neutral">{rooms.length}개 방</span>
            </h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
              {rooms.map((r) => {
                const status = r.progress?.trial ? "체험" : r.kit === null ? "키트 없음" : disconnected(r, data.now) ? "끊김" : "연결";
                return (
                  <li
                    key={r.room}
                    id={`room-${r.room}`}
                    tabIndex={-1}
                    className={`min-w-0 scroll-mt-5 rounded-xl border bg-surface p-5 focus-visible:outline-2 focus-visible:outline-primary-readable ${highlight === r.room ? "border-inverse-bg outline-2 outline-primary-readable" : "border-line"}`}
                  >
                    <h3 className="text-base font-bold">{r.room}번 방</h3>
                    <div
                      className="my-2 grid grid-cols-2 gap-1"
                      role="img"
                      aria-label={steps.map((s) => `${s.name} ${r.progress?.[s.key] ? "완료" : "미완료"}`).join(", ")}
                    >
                      {steps.map((s) => (
                        <span
                          key={s.key}
                          aria-hidden="true"
                          className={`whitespace-nowrap rounded py-1 text-center text-xs font-semibold ${r.progress?.[s.key] ? "bg-sub-normal text-primary-readable" : "bg-fill-normal text-label-neutral"}`}
                        >
                          {s.name}
                        </span>
                      ))}
                    </div>
                    {r.assess && (
                      <div className="mb-2 grid grid-cols-2 gap-1" role="img" aria-label={`사전 ${r.assess.pre ? "냄" : "안 냄"}, 사후 ${r.assess.post ? "냄" : "안 냄"}`}>
                        {(["pre", "post"] as const).map((k) => (
                          <span
                            key={k}
                            aria-hidden="true"
                            className={`whitespace-nowrap rounded py-1 text-center text-xs font-semibold ${r.assess![k] ? "bg-sub-normal text-primary-readable" : "bg-fill-normal text-label-neutral"}`}
                          >
                            {k === "pre" ? "사전" : "사후"}
                          </span>
                        ))}
                      </div>
                    )}
                    <p className={`text-xs font-semibold ${status === "끊김" || status === "체험" ? "text-orange" : "text-label-neutral"}`}>키트 · {status}</p>
                    <p className="mt-1 flex flex-wrap items-baseline justify-between gap-x-1 text-xs text-label-neutral">
                      <span>STEP 2 정확도</span>
                      <strong className="text-sm text-label-normal">{r.valAcc == null ? "-" : `${Math.round(r.valAcc * 100)}%`}</strong>
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
          <section aria-labelledby="battle-title" className="mt-8">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="battle-title" className="text-base font-bold">
                대결
              </h2>
              <Link href={teacherUrl("board", institution.id)} className={secondary}>
                전자칠판 열기
              </Link>
            </div>
            <BattleTable rows={rankedRooms(rooms)} />
          </section>
          <AssessmentCard institution={institution} />
          <GrowthCard institution={institution} />
        </>
      )}
      {!operator && <Management institution={institution} onReset={refresh} />}
    </>
  );
}
export default function ClassPage() {
  return <InstitutionPage>{(i, me) => <Classroom institution={i} operator={me.operator} />}</InstitutionPage>;
}
