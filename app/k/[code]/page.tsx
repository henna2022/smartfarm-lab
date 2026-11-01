"use client";

// ━━━ S-01·S-02 학생 입장 (/k/[기관코드]) — R3 기능 확인용 임시 화면, 디자인은 R1 에서 새로 그린다 ━━━
//   실습 허브(S-04)로 가는 길은 R1 에서 붙인다. 구버전 /control 은 구버전 방 저장소를 써서 이 토큰을 모른다.
//   기관 이름 → 방 고르기(방 수만큼 5열) → 자리 코드 4자리 → 방 토큰(lib/v2/roomSession). 오늘 토큰이 있으면 바로 끝 화면.
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getRoomSession, setRoomSession, type RoomSession } from "@/lib/v2/roomSession";

type Inst = { code: string; name: string; roomCount: number };

const ERR: Record<string, string> = {
  BAD_CODE: "코드가 맞지 않습니다.",
  RATE_LIMITED: "여러 번 틀렸습니다. 1분 뒤 다시 넣어 주세요.",
  NO_INSTITUTION: "기관 주소를 다시 확인해 주세요.",
  other: "연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
};

export default function EnterPage() {
  const code = String(useParams<{ code: string }>().code ?? "").toLowerCase();
  const [inst, setInst] = useState<Inst | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [session, setSession] = useState<RoomSession | null>(null);
  const [room, setRoom] = useState<number | null>(null);
  const [seat, setSeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 저장소의 방 토큰은 하이드레이션 뒤에만 읽을 수 있다
    setSession(getRoomSession(code));
    fetch(`/api/v2/institution?code=${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(10_000) })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (r.ok) setInst(d as Inst);
        else setLoadErr(ERR[d.error] ?? ERR.other);
      })
      .catch(() => setLoadErr(ERR.other));
  }, [code]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (room === null) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/v2/enter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, room, seat }),
        signal: AbortSignal.timeout(12_000),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && typeof d.token === "string") {
        const s = { room, token: d.token as string };
        setRoomSession(code, s);
        setSession(s);
      } else setErr(ERR[d.error] ?? ERR.other);
    } catch {
      setErr(ERR.other);
    }
    setBusy(false);
  };

  return (
    <main lang="ko" className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-8 break-keep px-4 py-10 sm:px-8">
      <header>
        <p className="text-sm font-bold text-txt2">스마트팜 실습실</p>
        <h1 className="mt-1 text-3xl font-extrabold">{inst?.name ?? (loadErr ? "입장할 수 없습니다" : "불러오는 중")}</h1>
      </header>

      {loadErr && (
        <p role="alert" className="text-base font-bold text-red">
          {loadErr}
        </p>
      )}

      {inst && session && (
        <section className="flex flex-col gap-4 rounded-3xl bg-bg-card p-6 shadow-sm sm:p-8">
          <p role="status" className="text-2xl font-extrabold">
            {session.room}번 방으로 들어왔습니다.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setRoomSession(code, null);
                setSession(null);
                setRoom(null);
                setSeat("");
              }}
              className="inline-flex min-h-11 items-center rounded-xl border border-brd px-5 py-2.5 font-bold"
            >
              다른 방 고르기
            </button>
          </div>
        </section>
      )}

      {inst && !session && (
        <section className="grid gap-8 lg:grid-cols-[1fr_20rem]">
          <div>
            <h2 className="mb-3 text-lg font-extrabold">방 번호를 고르세요</h2>
            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {Array.from({ length: inst.roomCount }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={room === n}
                  onClick={() => {
                    setRoom(n);
                    setErr(null);
                  }}
                  className={`min-h-14 rounded-2xl border text-xl font-extrabold transition ${
                    room === n ? "border-g1 bg-g1 text-bg-card" : "border-brd bg-bg-card"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <form onSubmit={submit} className="flex flex-col gap-3 self-start rounded-3xl bg-bg-card p-6 shadow-sm">
            <label className="text-base font-extrabold">
              {room ? `${room}번 방 자리 코드` : "자리 코드"}
              <input
                value={seat}
                onChange={(e) => setSeat(e.target.value.replace(/\D/g, "").slice(0, 4))}
                inputMode="numeric"
                autoComplete="off"
                disabled={room === null}
                className="mt-2 block min-h-12 w-full rounded-xl border border-brd bg-bg-main px-3 text-center text-2xl font-extrabold tracking-[0.4em] disabled:opacity-40"
              />
            </label>
            {err && (
              <p role="alert" className="text-[14px] font-bold text-red">
                {err}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || room === null || seat.length !== 4}
              className="min-h-12 rounded-xl bg-g1 px-5 font-extrabold text-bg-card disabled:cursor-not-allowed disabled:opacity-40"
            >
              들어가기
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
