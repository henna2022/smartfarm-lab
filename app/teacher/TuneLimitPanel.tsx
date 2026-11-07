"use client";

// ━━━ 「내 AI 성능 검토하기」 제한 시간 고르기 (−·+ 1분 단위, 3~15분) ━━━
//   /teacher 「AI 성능 대결」 칸 안. 바꾸려면 「실습 데이터 초기화」와 같은 선생님 비밀번호(EDU_RESET_PIN)를 서버가 확인한다.
//   학생 PC는 검토 화면에 처음 들어온 때부터 이 시간을 잰다(app/control/battle/tuneLimit.ts). 표(migration-013)가 없으면 5분.
import { useEffect, useState } from "react";
import { useLang } from "@/lib/lang";
import { DEFAULT_TUNE_MINUTES, TUNE_MAX_MINUTES, TUNE_MIN_MINUTES, fetchTuneMinutes, postTuneMinutes } from "../control/battle/tuneLimit";
import { Timer } from "lucide-react";

const COPY = {
  ko: {
    title: "내 AI 성능 검토하기 제한 시간",
    desc: "3~15분, 1분 단위. 학생 PC가 검토 화면에 처음 들어온 때부터 재요. 이미 시작한 PC도 새 시간으로 다시 계산해요.",
    now: (m: number) => `지금 ${m}분`,
    minutes: (m: number) => `${m}분`,
    less: "1분 줄이기",
    more: "1분 늘리기",
    pin: "비밀번호",
    save: "저장",
    saving: "저장 중…",
    saved: (m: number) => `${m}분으로 저장했어요.`,
    BAD_PIN: "비밀번호가 맞지 않아요.",
    RATE_LIMITED: "시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.",
    TABLE_MISSING: "설정 표가 아직 없어요. Supabase SQL Editor에서 migration-013을 실행해 주세요. 그 전에는 5분이에요.",
    NO_SERVICE_KEY: "서버에 서비스 키(EDU_SUPABASE_SERVICE_KEY)가 없어 저장하지 못했어요.",
    fail: "저장하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.",
    missing: "설정 표가 아직 없어 5분으로 돌아요(migration-013).",
  },
  en: {
    title: "Review my AI time limit",
    desc: "3-15 min, in 1-minute steps. Counted from when a student PC first opens the review page. PCs that already started are recalculated with the new limit.",
    now: (m: number) => `Now ${m} min`,
    minutes: (m: number) => `${m} min`,
    less: "1 minute less",
    more: "1 minute more",
    pin: "Password",
    save: "Save",
    saving: "Saving…",
    saved: (m: number) => `Saved as ${m} min.`,
    BAD_PIN: "That password isn't right.",
    RATE_LIMITED: "Too many tries. Try again in a minute.",
    TABLE_MISSING: "The settings table isn't there yet. Run migration-013 in the Supabase SQL Editor. Until then it's 5 min.",
    NO_SERVICE_KEY: "The server has no service key (EDU_SUPABASE_SERVICE_KEY), so it couldn't save.",
    fail: "Couldn't save. Check the internet and try again.",
    missing: "The settings table isn't there yet, so it runs at 5 min (migration-013).",
  },
} as const;
type Code = "BAD_PIN" | "RATE_LIMITED" | "TABLE_MISSING" | "NO_SERVICE_KEY";

export function TuneLimitPanel() {
  const lang = useLang();
  const c = COPY[lang];
  const [current, setCurrent] = useState<number | null>(null);
  const [missing, setMissing] = useState(false);
  const [pick, setPick] = useState(DEFAULT_TUNE_MINUTES);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const step = (d: number) => {
    setPick((p) => Math.min(TUNE_MAX_MINUTES, Math.max(TUNE_MIN_MINUTES, p + d)));
    setMsg(null);
  };
  const stepBtn =
    "w-11 h-11 shrink-0 rounded-lg border border-line bg-surface text-xl font-bold text-label-neutral hover:border-inverse-bg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-inverse-bg disabled:cursor-not-allowed disabled:opacity-50";

  useEffect(() => {
    fetchTuneMinutes().then((r) => {
      if (!r) return;
      setCurrent(r.minutes);
      setPick(r.minutes);
      setMissing(r.tableMissing);
    });
  }, []);

  const save = async () => {
    if (busy || !pin.trim()) return;
    setBusy(true);
    setMsg(null);
    const r = await postTuneMinutes(pin, pick);
    setBusy(false);
    if (r === "OK") {
      setCurrent(pick);
      setMissing(false);
      setPin("");
      return setMsg({ ok: true, text: c.saved(pick) });
    }
    setMsg({ ok: false, text: r in c ? c[r as Code] : c.fail });
    if (r === "TABLE_MISSING") setMissing(true);
  };

  return (
    <div className="mt-5 min-w-0 break-keep rounded-xl bg-sub-normal p-3">
      <h3 className="flex flex-wrap items-center gap-2 text-balance text-base font-bold text-label-strong">
        <Timer className="h-4 w-4 shrink-0 text-label-alternative" />
        {c.title}
        {current != null && <span className="ml-1 rounded-lg bg-primary-normal px-2.5 py-1 text-xs font-semibold text-label-on-primary">{c.now(current)}</span>}
      </h3>
      <p className="mt-2 max-w-2xl text-pretty text-sm leading-relaxed text-label-neutral">{c.desc}</p>
      {missing && <p className="mt-1 text-sm font-bold text-orange">{c.missing}</p>}
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div role="group" aria-label={c.title} className="inline-flex items-center gap-2 rounded-lg bg-surface p-1 border border-line">
          <button type="button" onClick={() => step(-1)} disabled={pick <= TUNE_MIN_MINUTES} aria-label={c.less} className={stepBtn}>
            −
          </button>
          <output aria-live="polite" className="min-w-16 text-center text-lg font-bold tabular-nums text-inverse-bg">
            {c.minutes(pick)}
          </output>
          <button type="button" onClick={() => step(1)} disabled={pick >= TUNE_MAX_MINUTES} aria-label={c.more} className={stepBtn}>
            +
          </button>
        </div>
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-bold text-label-neutral">
          {c.pin}
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setMsg(null);
            }}
            className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-inverse-bg w-36 max-w-full rounded-lg border border-line bg-surface px-3 py-2 text-base"
          />
        </label>
        <button type="submit" disabled={busy || !pin.trim()} className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-inverse-bg rounded-lg bg-primary-normal px-5 py-2 text-sm font-semibold text-label-on-primary hover:bg-primary-strong disabled:cursor-not-allowed disabled:opacity-40">
          {busy ? c.saving : c.save}
        </button>
      </form>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm font-bold ${msg.ok ? "text-inverse-bg" : "text-red"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
