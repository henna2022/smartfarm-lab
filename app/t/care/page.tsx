"use client";

// ━━━ T-05 시연 키트·방별 물 주기: 칸별 결과와 쿨다운 카운트 ━━━
import { useEffect, useRef, useState } from "react";
import { ApiError, ErrorNote, errorMessage, InstitutionPage, jsonBody, PageTitle, request, secondary, type Institution } from "../_ui";
function WaterCell({ institution, room }: { institution: string; room: number }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [until, setUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const inFlight = useRef(false);
  useEffect(() => {
    if (!until) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSeconds(left);
      if (!left) {
        setUntil(0);
        setMessage("다시 물을 줄 수 있습니다");
        setError(false);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [until]);
  async function water() {
    if (inFlight.current || seconds) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const d = await request<{ kit: string }>("/api/v2/teacher/water", jsonBody("POST", { institution, room }));
      setMessage(`물을 줬습니다 · ${d.kit}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "PUMP_COOLDOWN") {
        const wait = Math.max(0, Number(e.data.waitMs) || 0);
        setUntil(Date.now() + wait);
        setSeconds(Math.ceil(wait / 1000));
      } else {
        setError(true);
        setMessage(errorMessage(e, { BOARD_OFF: "키트가 꺼져 있어요", NO_KIT: "키트 없음" }));
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const result = seconds ? `${seconds}초 뒤 다시` : message;
  return (
    <li className="min-w-0 rounded-xl border border-brd bg-bg-card p-3">
      <h2 className="mb-2 text-sm font-bold">{room === 0 ? "시연 키트 (0번)" : `${room}번 방`}</h2>
      <button
        onClick={water}
        disabled={busy || seconds > 0}
        aria-busy={busy}
        aria-label={`${room === 0 ? "시연 키트" : `${room}번 방`} 물 주기`}
        className={`${secondary} w-full text-sm`}
      >
        물 주기
      </button>
      <p role={error ? "alert" : "status"} title={result || undefined} className={`mt-2 min-h-5 truncate text-xs ${error ? "text-red" : "text-txt2"}`}>
        {result}
      </p>
    </li>
  );
}
function Care({ institution }: { institution: Institution }) {
  return (
    <>
      <PageTitle title="물 주기" />
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
        {Array.from({ length: Math.min(40, institution.room_count) + 1 }, (_, room) => (
          <WaterCell key={room} institution={institution.id} room={room} />
        ))}
      </ul>
    </>
  );
}
export default function CarePage() {
  return (
    <InstitutionPage>
      {(i, me) =>
        me.operator ? (
          <>
            <PageTitle title="물 주기" />
            <ErrorNote>이 기관 권한이 없습니다.</ErrorNote>
          </>
        ) : (
          <Care institution={i} />
        )
      }
    </InstitutionPage>
  );
}
