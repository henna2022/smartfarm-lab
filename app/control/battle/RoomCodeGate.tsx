"use client";

// ━━━ 자리 코드 — AI 성능 대결 점수를 올리기 전에 한 번 넣는다 ━━━
//   선생님이 /teacher/codes 에서 출력한 방별 4자리 코드를 맞히면 이 PC에 방 확인 표시가 남는다
//   (lib/roomToken.ts). 코드는 날마다 바뀐다.
import { getLabCode } from "@/lib/v2/labMode";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { setRoomToken, useRoomToken } from "@/lib/roomToken";
import { useLang } from "@/lib/lang";
import { safeGet, safeSet } from "@/lib/sim";

// 브라우저마다 임의 id — 서버가 틀린 시도를 방 전체가 아니라 이 브라우저 단위로 센다(app/api/room-code).
//   safeGet/safeSet 은 저장이 막힌 PC에서도 던지지 않는다(메모리 폴백).
const CLIENT_KEY = "dg_seat_client";
function seatClientId(): string {
  let id = safeGet(CLIENT_KEY);
  if (!id || !/^[0-9a-f]{24}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
    safeSet(CLIENT_KEY, id);
  }
  return id;
}

const COPY = {
  ko: {
    title: "자리 코드",
    ask: "자리에 놓인 4자리 코드를 넣어요. 대결 점수를 올릴 때 필요해요.",
    label: (room: string) => `${room}번 방 코드`,
    submit: "코드 확인",
    ok: (room: string) => `${room}번 방으로 확인됐어요.`,
    err: {
      BAD_CODE: "코드가 맞지 않아요. 자리에 놓인 4자리를 다시 넣어요.",
      RATE_LIMITED: "여러 번 틀렸어요. 1분 뒤 다시 넣어요.",
      other: "확인하지 못했어요. 잠시 뒤 다시 넣어요.",
    } as Record<string, string>,
  },
  en: {
    title: "Seat code",
    ask: "Enter the 4-digit code at your seat. You need it to post battle scores.",
    label: (room: string) => `Room ${room} code`,
    submit: "Check code",
    ok: (room: string) => `Confirmed as room ${room}.`,
    err: {
      BAD_CODE: "That code doesn't match. Enter the 4-digit code at your seat again.",
      RATE_LIMITED: "Too many wrong tries. Try again in a minute.",
      other: "Couldn't check. Try again in a moment.",
    } as Record<string, string>,
  },
} as const;

export function RoomCodeGate({ room }: { room: string }) {
  const c = COPY[useLang()];
  const token = useRoomToken(room);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (getLabCode()) return null;

  if (token) {
    return (
      <p role="status" className="mt-8 flex items-center gap-2 rounded-xl bg-g5 px-5 py-3 text-sm font-bold text-g1 break-keep">
        <KeyRound className="h-4 w-4 shrink-0" /> {c.ok(room)}
      </p>
    );
  }

  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/room-code", {
        method: "POST",
        signal: AbortSignal.timeout(12_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", room: Number(room), code, client: seatClientId() }),
      });
      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (res.ok && typeof data.token === "string") setRoomToken(room, data.token);
      else setError(c.err[data.error ?? ""] ?? c.err.other);
    } catch {
      setError(c.err.other);
    }
    setBusy(false);
  };

  return (
    <section
      id="cap-code"
      className="mt-8 flex min-w-0 flex-col gap-4 break-keep rounded-xl bg-surface p-5 sm:p-5 md:flex-row md:items-end md:justify-between md:gap-8"
    >
      <div className="min-w-0">
        <h2 className="mb-1.5 flex items-center gap-2 text-base font-bold">
          <KeyRound className="h-5 w-5 text-g1" /> {c.title}
        </h2>
        <p className="font-medium text-xs leading-[1.4] text-txt2">{c.ask}</p>
        {error && (
          <p role="alert" className="mt-3 text-sm font-bold text-red">
            {error}
          </p>
        )}
      </div>
      <form onSubmit={check} className="flex shrink-0 flex-wrap items-end gap-3">
        <label className="block text-sm font-bold text-txt2">
          {c.label(room)}
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
            inputMode="numeric"
            autoComplete="off"
            className="mt-1 block min-h-11 w-32 rounded-xl border border-brd bg-bg-main px-3 py-2 text-center text-lg font-bold tracking-[0.3em]"
          />
        </label>
        <button
          type="submit"
          disabled={busy || code.length !== 4}
          className="inline-flex min-h-10 items-center rounded-lg bg-primary-normal px-5 py-2 text-sm font-semibold text-label-on-primary transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {c.submit}
        </button>
      </form>
    </section>
  );
}
