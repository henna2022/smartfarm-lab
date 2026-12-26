"use client";

// ━━━ S-02 방 선택과 자리 코드: 오늘의 방 토큰을 저장하고 입장 ━━━
import { useRef, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { startLab } from "@/lib/v2/labMode";
import { setRoomSession } from "@/lib/v2/roomSession";
import { primary, StudentFrame, useInstitution } from "../../_ui";

const errors: Record<string, string> = {
  BAD_CODE: "코드가 맞지 않습니다.",
  RATE_LIMITED: "여러 번 틀렸습니다. 1분 뒤 다시 넣어 주세요.",
  LOCKED: "시도가 너무 많아 잠겼습니다. 선생님께 알려 주세요.",
  BAD_ROOM: "방 번호를 다시 골라 주세요.",
};
export default function RoomPage() {
  const code = String(useParams<{ code: string }>().code).toLowerCase();
  const router = useRouter();
  const { inst, error } = useInstitution(code);
  const [room, setRoom] = useState<number | null>(null);
  const [seat, setSeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const inFlight = useRef(false);
  async function enter(e: FormEvent) {
    e.preventDefault();
    if (!inst || room === null || seat.length !== 4 || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/v2/enter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, room, seat }),
        signal: AbortSignal.timeout(12_000),
      });
      const d = await r.json();
      if (r.ok && typeof d.token === "string") {
        setRoomSession(code, { room, token: d.token });
        startLab(code);
        router.replace(`/k/${encodeURIComponent(code)}`);
      } else setErr(errors[d.error] ?? "연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } catch {
      setErr("연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <StudentFrame>
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-5 py-10 sm:px-10 sm:py-14">
        <header className="mb-8 sm:mb-12">
          {inst && <p className="mb-3 font-semibold text-label-neutral">{inst.name}</p>}
          <h1 className="text-3xl font-bold sm:text-5xl">방에 들어가기</h1>
        </header>
        {error && (
          <p role="alert" className="text-red">
            {error}
          </p>
        )}
        {!inst && !error && <p role="status">불러오는 중</p>}
        {inst && (
          <form onSubmit={enter} className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-16">
            <fieldset disabled={busy} className="min-w-0">
              <legend className="mb-4 text-lg font-bold">방 번호를 골라 주세요.</legend>
              <div className="grid grid-cols-5 gap-2 sm:gap-3">
                {Array.from({ length: Math.min(40, inst.roomCount) }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={room === n}
                    onClick={() => {
                      setRoom(n);
                      setErr("");
                    }}
                    className={`min-h-14 rounded-lg border-2 text-xl font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-readable sm:min-h-16 sm:text-2xl ${room === n ? "border-primary-normal bg-primary-normal text-label-on-primary" : "border-line bg-surface hover:bg-fill-normal"}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="rounded-xl border border-line bg-surface p-5 lg:mt-11">
              <label htmlFor="seat" className="text-lg font-bold">
                {room ? `${room}번 방 자리 코드` : "자리 코드"}
              </label>
              <input
                id="seat"
                value={seat}
                onChange={(e) => {
                  setSeat(e.target.value.replace(/\D/g, "").slice(0, 4));
                  setErr("");
                }}
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                autoComplete="off"
                aria-describedby={err ? "entry-error" : undefined}
                aria-invalid={!!err}
                disabled={busy}
                className="mt-4 min-h-20 w-full min-w-0 rounded-lg border border-line bg-surface px-4 text-center text-3xl font-bold tracking-[0.4em] focus-visible:outline-2 focus-visible:outline-primary-readable"
              />
              {err && (
                <p id="entry-error" role="alert" className="mt-4 text-sm text-red">
                  {err}
                </p>
              )}
              <button type="submit" disabled={busy || room === null || seat.length !== 4} aria-busy={busy} className={`${primary} mt-6 w-full`}>
                들어가기
              </button>
            </div>
          </form>
        )}
      </div>
    </StudentFrame>
  );
}
