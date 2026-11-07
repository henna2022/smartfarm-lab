"use client";

// ━━━ 자리 코드표 (/teacher/codes) — AI 성능 대결용 방별 4자리 코드 ━━━
//   초기화 비밀번호를 넣으면 오늘의 15개 방 코드가 뜬다(/api/room-code sheet). 인쇄해 잘라 자리에 둔다.
//   학생은 AI 성능 대결에서 자기 방 코드를 한 번 넣는다(app/control/battle/RoomCodeGate.tsx). 코드는 날마다 바뀐다.
import { useState } from "react";
import { Printer } from "lucide-react";
import { useLang } from "@/lib/lang";

const COPY = {
  ko: {
    title: "자리 코드표",
    desc: "방마다 4자리 코드를 잘라 자리에 둬요. 학생은 AI 성능 대결 전에 자기 방 코드를 한 번 넣어요. 코드는 날마다 바뀌어요.",
    pin: "비밀번호",
    show: "코드표 보기",
    print: "인쇄",
    day: (d: string) => `${d} 수업용`,
    room: (n: number) => `${n}번 방`,
    only: "오늘만 써요",
    err: {
      BAD_PIN: "비밀번호가 맞지 않아요.",
      RATE_LIMITED: "여러 번 틀렸어요. 1분 뒤 다시 넣어요.",
      NO_PIN: "서버에 비밀번호(EDU_RESET_PIN)가 설정되지 않아 쓸 수 없어요.",
      NO_SECRET: "서버에 비밀값(EDU_ROOM_SECRET 또는 서비스 키)이 없어 쓸 수 없어요.",
      other: "코드표를 받지 못했어요. 잠시 뒤 다시 눌러요.",
    } as Record<string, string>,
  },
  en: {
    title: "Seat codes",
    desc: "Cut out each room's 4-digit code and place it at the seat. Students enter their room code once before the AI performance battle. Codes change every day.",
    pin: "Password",
    show: "Show codes",
    print: "Print",
    day: (d: string) => `For class on ${d}`,
    room: (n: number) => `Room ${n}`,
    only: "Today only",
    err: {
      BAD_PIN: "Wrong password.",
      RATE_LIMITED: "Too many wrong tries. Try again in a minute.",
      NO_PIN: "The server has no password (EDU_RESET_PIN) set, so this is unavailable.",
      NO_SECRET: "The server has no secret (EDU_ROOM_SECRET or service key), so this is unavailable.",
      other: "Couldn't get the codes. Try again in a moment.",
    } as Record<string, string>,
  },
} as const;

type Sheet = { day: string; codes: { room: number; code: string }[] };

export default function RoomCodesPage() {
  const c = COPY[useLang()];
  const [pin, setPin] = useState("");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/room-code", {
        method: "POST",
        signal: AbortSignal.timeout(12_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sheet", pin }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<Sheet> & { error?: string };
      if (res.ok && data.day && Array.isArray(data.codes)) setSheet({ day: data.day, codes: data.codes });
      else setError(c.err[data.error ?? ""] ?? c.err.other);
    } catch {
      setError(c.err.other);
    }
    setBusy(false);
  };

  return (
    <main className="mx-auto max-w-5xl break-keep px-4 py-8 sm:px-6 print:max-w-none print:p-0">
      <h1 className="text-2xl font-bold text-label-strong">{c.title}</h1>
      <p className="mt-2 text-xs font-medium leading-relaxed text-label-neutral print:hidden">{c.desc}</p>

      <form onSubmit={load} className="mt-5 flex flex-wrap items-end gap-3 print:hidden">
        <label className="block text-sm font-bold text-label-neutral">
          {c.pin}
          <input
            type="password"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="mt-1 block min-h-11 w-44 max-w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !pin.trim()}
          className="min-h-11 rounded-lg bg-primary-normal px-5 py-2.5 text-sm font-semibold text-label-on-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          {c.show}
        </button>
        {sheet && (
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-surface px-5 py-2 text-sm font-semibold text-label-normal hover:border-inverse-bg hover:bg-fill-normal"
          >
            <Printer className="h-4 w-4" /> {c.print}
          </button>
        )}
      </form>
      {error && (
        <p role="alert" className="mt-3 text-sm font-bold text-red print:hidden">
          {error}
        </p>
      )}

      {sheet && (
        <>
          <p className="mt-6 text-base font-bold text-label-neutral print:mt-2">{c.day(sheet.day)}</p>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3 print:gap-0">
            {sheet.codes.map(({ room, code }) => (
              <li
                key={room}
                className="flex flex-col items-center min-w-0 rounded-xl border border-dashed border-line bg-surface p-5 print:border-label-alternative print:break-inside-avoid print:rounded-none print:py-6"
              >
                <span className="text-base font-bold text-label-normal">{c.room(room)}</span>
                <span className="mt-1 font-mono text-3xl sm:text-5xl font-bold tracking-[0.15em] text-inverse-bg">{code}</span>
                <span className="mt-2 text-xs text-label-alternative">
                  {sheet.day} · {c.only}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
