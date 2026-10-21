"use client";

// ━━━ 테스트 모드 (/teacher/test) — /teacher 「이 PC 정리」 안의 스위치를 따로 연 페이지 ━━━
//   리허설·화면 점검 때 이 주소 하나로 켜고 끈다(2026-10-20 본인 요청). /teacher 의 칸은 그대로 둔다.
//   켜기·끄기·상태는 lib/testMode.ts 그대로 — 서버 서명 쿠키(12시간), 이 PC 의 이 브라우저에만 걸린다.
import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { useLang } from "@/lib/lang";
import { turnOffTestMode, unlockTestMode, useTestMode, type UnlockFail } from "@/lib/testMode";

const COPY = {
  ko: {
    title: "테스트 모드",
    desc: "이 PC의 단계 잠금과 캡스톤 4/4 잠금을 풉니다. 리허설과 화면 점검용입니다.",
    on: "이 PC는 테스트 모드가 켜져 있습니다.",
    off: "이 PC는 테스트 모드가 꺼져 있습니다.",
    pin: "테스트 모드 비밀번호",
    turnOn: "테스트 모드 켜기",
    turnOff: "테스트 모드 끄기",
    back: "선생님 화면으로",
    changesTitle: "켜면 달라지는 것",
    changes: [
      "모든 STEP의 세부 단계 잠금이 풀립니다.",
      "4/4 전에도 캡스톤 입구가 열립니다.",
      "교사용 방(보드 esp32-00)에 명령을 보낼 수 있습니다.",
      "학생 화면 위 노란 띠에 「정답 채우기」와 「테스트 모드 끄기」가 나옵니다.",
    ],
    notesTitle: "알아 둘 것",
    notes: [
      "이 PC의 이 브라우저에만 켜집니다. PC마다 따로 켭니다.",
      "12시간 뒤 저절로 꺼집니다. 수업 당일에 켭니다.",
      "학생 PC에서는 켜지 않습니다.",
      "서버에 EDU_TEST_SECRET이 등록돼 있어야 켜집니다.",
    ],
    err: {
      WRONG_PIN: "비밀번호가 맞지 않습니다.",
      RATE_LIMITED: "여러 번 틀렸습니다. 1분 뒤 다시 넣어 주세요.",
      LOCKED_HOUR: "이 네트워크는 틀린 시도가 많아 최대 한 시간 막혔습니다. 휴대폰 데이터 등 다른 망으로 켜 주세요.",
      NO_SECRET: "서버에 EDU_TEST_SECRET(테스트 모드 서명 비밀)이 등록되지 않아 켤 수 없습니다.",
      NETWORK: "확인 중 문제가 생겼습니다. 인터넷을 확인해 주세요.",
      HTTP: (s: number) => `확인에 실패했습니다. (HTTP ${s})`,
    },
  },
  en: {
    title: "Test mode",
    desc: "Unlocks the step locks and the capstone 4/4 lock on this PC. For rehearsals and screen checks.",
    on: "Test mode is on for this PC.",
    off: "Test mode is off for this PC.",
    pin: "Test mode password",
    turnOn: "Turn test mode on",
    turnOff: "Turn test mode off",
    back: "Back to the teacher page",
    changesTitle: "What changes when it is on",
    changes: [
      "All step locks in every STEP open.",
      "The capstone entrance opens before 4/4.",
      "Commands can be sent to the teacher room board (esp32-00).",
      "The yellow bar on student pages shows Fill in answers and Turn test mode off.",
    ],
    notesTitle: "Good to know",
    notes: [
      "It applies only to this browser on this PC. Turn it on on each PC.",
      "It turns off by itself after 12 hours. Turn it on on the day of class.",
      "Do not turn it on on student PCs.",
      "The server needs EDU_TEST_SECRET registered.",
    ],
    err: {
      WRONG_PIN: "That password isn't right.",
      RATE_LIMITED: "Too many attempts. Please try again in a minute.",
      LOCKED_HOUR: "This network is blocked for up to an hour after too many wrong attempts. Turn it on from another network, such as mobile data.",
      NO_SECRET: "The server has no EDU_TEST_SECRET (test mode signing secret), so it can't be turned on.",
      NETWORK: "Something went wrong while checking. Check your internet connection.",
      HTTP: (s: number) => `The check failed. (HTTP ${s})`,
    },
  },
};

export default function TestModePage() {
  const lang = useLang();
  const c = COPY[lang];
  const on = useTestMode();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const failMsg = (f: UnlockFail) => (f.code === "HTTP" ? c.err.HTTP(f.status) : c.err[f.code]);

  return (
    <main className="mx-auto max-w-6xl break-keep px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          <FlaskConical className="h-6 w-6 shrink-0 text-g1" />
          {c.title}
        </h1>
        <a href="/teacher" className="text-sm font-bold text-g1 underline underline-offset-4">
          {c.back}
        </a>
      </div>
      <p className="mt-2 text-base leading-relaxed text-txt2">{c.desc}</p>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl bg-bg-card p-6 shadow-sm">
          <p role="status" className={`text-lg font-extrabold ${on ? "text-g1" : "text-txt2"}`}>
            {on ? c.on : c.off}
          </p>
          {on ? (
            <button
              type="button"
              onClick={() => {
                setMsg(null);
                void turnOffTestMode();
              }}
              className="mt-5 min-h-11 rounded-xl border-2 border-g1 px-5 py-2 text-sm font-extrabold text-g1 hover:bg-g5"
            >
              {c.turnOff}
            </button>
          ) : (
            <form
              className="mt-5 flex flex-wrap items-end gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!pin.trim() || busy) return;
                setBusy(true);
                setMsg(null);
                const fail = await unlockTestMode(pin.trim());
                setBusy(false);
                if (fail) setMsg(failMsg(fail));
                else setPin("");
              }}
            >
              <label htmlFor="test-pin" className="block text-sm font-bold text-txt2">
                {c.pin}
                <input
                  id="test-pin"
                  type="password"
                  autoComplete="off"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className="mt-1 block min-h-11 w-52 max-w-full rounded-xl border border-brd bg-white px-3 py-2 text-sm"
                />
              </label>
              <button
                type="submit"
                disabled={busy || !pin.trim()}
                className="min-h-11 rounded-xl bg-g1 px-5 py-2.5 text-sm font-extrabold text-bg-card disabled:cursor-not-allowed disabled:opacity-40"
              >
                {c.turnOn}
              </button>
            </form>
          )}
          {msg && (
            <p role="alert" className="mt-3 text-sm font-bold text-red">
              {msg}
            </p>
          )}
        </section>

        <section className="grid gap-5 rounded-2xl bg-bg-card p-6 shadow-sm">
          {[
            [c.changesTitle, c.changes],
            [c.notesTitle, c.notes],
          ].map(([title, lines]) => (
            <div key={title as string}>
              <h2 className="text-base font-extrabold">{title as string}</h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-txt2">
                {(lines as string[]).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
