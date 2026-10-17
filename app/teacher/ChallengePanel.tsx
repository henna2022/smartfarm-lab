"use client";

// ━━━ 선생님 화면 · 캡스톤 ③ AI 공통 시험 (내기 + 순위표) ━━━
//   사진 4~10장과 정답을 정해 시험을 내면(/api/challenge create, 초기화 PIN), 모든 방이
//   STEP 2 모델로 같은 사진을 판정해 답안을 낸다. 같은 사진이라 순위로 비교할 수 있다.
//   ▸ 사진은 올리는 순간 224×224 정사각형 JPEG 로 줄인다 — 모델이 보는 크기와 같고 한 장 15KB 안팎.
//   ▸ 정답은 서버만 안다. 이 PC에서 낸 시험이면 정답을 이 PC에만 적어 두고 사진 아래에 보여 준다.
import { useEffect, useState } from "react";
import { TASK_DEFS, type TaskKey } from "@/lib/leafModelConstants";
import {
  callChallengeApi, challengeAvailable, fetchChallengeMeta, fetchChallengePhotos, fetchChallengeResults,
  type ChallengeMeta, type ChallengeResultRow,
} from "@/lib/eduSupabase";
import { ROOMS, safeGet, safeSet } from "@/lib/sim";
import { fmtTime, useLang, type Lang } from "@/lib/lang";
import { EXAM_MAX_PHOTOS, EXAM_MIN_PHOTOS, EXAM_POINTS } from "@/lib/examScore";
import { ClipboardCheck, ImagePlus, X } from "lucide-react";

const POLL_MS = 10_000;
// 방 이름표(:<방>)가 없는 키라 방 초기화 스윕에 걸리지 않는다
const ANSWERS_KEY = "dg_exam_answers";

async function toSquareJpeg(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new window.Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 224;
    canvas
      .getContext("2d")!
      .drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 224, 224);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const COPY = {
  ko: {
    title: "AI 공통 시험",
    desc: `사진 ${EXAM_MIN_PHOTOS}~${EXAM_MAX_PHOTOS}장과 정답을 정해 시험을 내면, 모든 방이 STEP 2 모델로 같은 사진을 판정해요. 맞힘 ${EXAM_POINTS.ok}점 · 판단보류 ${EXAM_POINTS.hold}점 · 틀림 ${EXAM_POINTS.wrong}점이고 방마다 한 번만 낼 수 있어요. 새 시험을 내면 지금 시험은 닫혀요.`,
    mode: "모델 모드",
    leaf: "잎 모드",
    ripeness: "딸기 익음 모드",
    pick: `사진 고르기 (${EXAM_MIN_PHOTOS}~${EXAM_MAX_PHOTOS}장)`,
    answer: "정답",
    answerPick: "정답 고르기",
    remove: (i: number) => `사진 ${i} 빼기`,
    photoAlt: (i: number) => `시험 사진 ${i}`,
    pin: "비밀번호",
    create: "시험 내기",
    creating: "내는 중…",
    confirmReplace: "새 시험을 내면 지금 시험은 닫히고 결과는 순위표에서 내려가요. 진행할까요?",
    created: "시험을 냈어요. 학생 화면 ③에 「시험 시작」이 켜져요.",
    errors: {
      BAD_PIN: "비밀번호가 맞지 않아요.",
      RATE_LIMITED: "시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.",
      TABLE_MISSING: "공통 시험 표가 데이터베이스에 아직 없어요. migration-009-challenge.sql 을 실행해 주세요.",
      NO_SERVICE_KEY: "서버에 서비스 키(EDU_SUPABASE_SERVICE_KEY)가 없어 시험을 낼 수 없어요.",
      other: "시험을 내지 못했어요. 인터넷과 교육용 데이터베이스를 확인해 주세요.",
    } as Record<string, string>,
    photoReadFail: "읽지 못한 사진이 있어요. JPG·PNG 사진을 골라 주세요.",
    current: (n: number, mode: TaskKey, at: string) =>
      `지금 시험 · 사진 ${n}장 · ${mode === "leaf" ? "잎 모드" : "딸기 익음 모드"} · ${at}에 냄`,
    none: "아직 낸 시험이 없어요.",
    missing: "공통 시험 표(class_challenge)가 데이터베이스에 아직 없어요. migration-009-challenge.sql 을 실행하면 시험을 낼 수 있어요.",
    noResults: "아직 답안을 낸 방이 없어요.",
    thRank: "순위",
    thRoom: "방",
    thScore: "점수",
    thCounts: "맞힘 · 보류 · 틀림",
    thAt: "낸 시각",
    rank: (n: number) => `${n}위`,
    room: (n: number) => `${n}번 방`,
    score: (s: number, max: number) => `${s} / ${max}`,
    posted: (n: number, total: number) => `${total}개 방 중 ${n}개 방이 답안을 냈어요`,
    missingRooms: (r: string) => ` · 아직 없는 방 ${r}번`,
    photoStat: (ok: number, hold: number, wrong: number) => `맞힘 ${ok} · 보류 ${hold} · 틀림 ${wrong}`,
    answerIs: (a: string) => `정답 ${a}`,
  },
  en: {
    title: "Common AI test",
    desc: `Pick ${EXAM_MIN_PHOTOS}-${EXAM_MAX_PHOTOS} photos and their answers to set a test. Every room judges the same photos with its STEP 2 model. Correct ${EXAM_POINTS.ok} · hold ${EXAM_POINTS.hold} · wrong ${EXAM_POINTS.wrong}, one submission per room. Setting a new test closes the current one.`,
    mode: "Model mode",
    leaf: "Leaf mode",
    ripeness: "Ripeness mode",
    pick: `Choose photos (${EXAM_MIN_PHOTOS}-${EXAM_MAX_PHOTOS})`,
    answer: "Answer",
    answerPick: "Pick the answer",
    remove: (i: number) => `Remove photo ${i}`,
    photoAlt: (i: number) => `Test photo ${i}`,
    pin: "Password",
    create: "Set test",
    creating: "Setting…",
    confirmReplace: "Setting a new test closes the current one and removes its results from the ranking. Continue?",
    created: "Test set. Step 3 on student screens now shows Start test.",
    errors: {
      BAD_PIN: "Wrong password.",
      RATE_LIMITED: "Too many attempts. Try again in a minute.",
      TABLE_MISSING: "The common test tables aren't in the database yet. Run migration-009-challenge.sql.",
      NO_SERVICE_KEY: "The server has no service key (EDU_SUPABASE_SERVICE_KEY), so a test can't be set.",
      other: "Couldn't set the test. Check the internet and the practice database.",
    } as Record<string, string>,
    photoReadFail: "Some photos couldn't be read. Choose JPG or PNG photos.",
    current: (n: number, mode: TaskKey, at: string) =>
      `Current test · ${n} photos · ${mode === "leaf" ? "leaf mode" : "ripeness mode"} · set at ${at}`,
    none: "No test has been set yet.",
    missing: "The common test table (class_challenge) isn't in the database yet. Run migration-009-challenge.sql to set tests.",
    noResults: "No room has submitted yet.",
    thRank: "Rank",
    thRoom: "Room",
    thScore: "Score",
    thCounts: "Correct · hold · wrong",
    thAt: "Submitted",
    rank: (n: number) => `#${n}`,
    room: (n: number) => `Room ${n}`,
    score: (s: number, max: number) => `${s} / ${max}`,
    posted: (n: number, total: number) => `${n} of ${total} rooms have submitted`,
    missingRooms: (r: string) => ` · not yet: rooms ${r}`,
    photoStat: (ok: number, hold: number, wrong: number) => `correct ${ok} · hold ${hold} · wrong ${wrong}`,
    answerIs: (a: string) => `Answer: ${a}`,
  },
} as const;

const className = (mode: TaskKey, key: string, lang: Lang) => {
  const c = TASK_DEFS[mode].classes.find((x) => x.key === key);
  return c ? (lang === "en" ? c.nameEn : c.name) : key;
};

type Draft = { src: string; answer: string };
type Stats = { rooms: number; photos: { ok: number; hold: number; wrong: number }[] };

export function ChallengePanel() {
  const lang = useLang();
  const c = COPY[lang];
  const [mode, setMode] = useState<TaskKey>("leaf");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [meta, setMeta] = useState<ChallengeMeta | null | undefined>(undefined);
  const [photos, setPhotos] = useState<{ id: number; list: string[] } | null>(null);
  const [results, setResults] = useState<ChallengeResultRow[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [tick, setTick] = useState(0); // 시험을 낸 직후 바로 다시 읽게 하는 신호

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const m = await fetchChallengeMeta();
      if (!alive) return;
      // 같은 시험이면 같은 객체를 둔다 — 바뀌면 사진(최대 10장)을 다시 받는다
      setMeta((prev) => (prev && m && prev.id === m.id ? prev : m));
      if (!m) return;
      const [r, s] = await Promise.all([
        fetchChallengeResults(m.id),
        callChallengeApi<Stats>({ action: "stats", challengeId: m.id }),
      ]);
      if (!alive) return;
      if (r) setResults(r);
      if (s.ok) setStats(s.data);
    };
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [tick]);

  useEffect(() => {
    if (!meta) return;
    let alive = true;
    fetchChallengePhotos(meta.id).then((list) => {
      if (alive && list) setPhotos({ id: meta.id, list });
    });
    return () => {
      alive = false;
    };
  }, [meta]);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setMsg(null);
    const room = EXAM_MAX_PHOTOS - drafts.length;
    const picked = [...files].slice(0, Math.max(0, room));
    const read = await Promise.allSettled(picked.map(toSquareJpeg));
    const ok = read.flatMap((r) => (r.status === "fulfilled" ? [{ src: r.value, answer: "" }] : []));
    if (ok.length < picked.length) setMsg({ ok: false, text: c.photoReadFail });
    setDrafts((d) => [...d, ...ok].slice(0, EXAM_MAX_PHOTOS));
  };

  const canCreate =
    drafts.length >= EXAM_MIN_PHOTOS && drafts.length <= EXAM_MAX_PHOTOS && drafts.every((d) => d.answer) && pin.trim() && !busy;

  const create = async () => {
    if (!canCreate) return;
    if (meta && !window.confirm(c.confirmReplace)) return;
    setBusy(true);
    setMsg(null);
    const r = await callChallengeApi<{ id: number }>({
      action: "create",
      pin,
      mode,
      photos: drafts.map((d) => d.src),
      answers: drafts.map((d) => d.answer),
    });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: c.errors[r.error] ?? c.errors.other });
    safeSet(ANSWERS_KEY, JSON.stringify({ id: r.data.id, answers: drafts.map((d) => d.answer) }));
    setDrafts([]);
    setPin("");
    setMsg({ ok: true, text: c.created });
    setTick((t) => t + 1);
  };

  const list = photos && meta && photos.id === meta.id ? photos.list : null;
  const myAnswers = (() => {
    try {
      const s = JSON.parse(safeGet(ANSWERS_KEY) ?? "null") as { id: number; answers: string[] } | null;
      return s && meta && s.id === meta.id ? s.answers : null;
    } catch {
      return null;
    }
  })();
  const max = (list?.length ?? 0) * EXAM_POINTS.ok;
  const rankOf = (r: ChallengeResultRow) => 1 + results.filter((o) => o.score > r.score).length;
  const sorted = [...results].sort((a, b) => b.score - a.score || a.wrong - b.wrong || a.room - b.room);
  const posted = new Set(results.map((r) => r.room));
  const missingRooms = ROOMS.filter((n) => !posted.has(Number(n)));

  return (
    <section className="mt-6 min-w-0 rounded-3xl bg-bg-card p-5 shadow-sm sm:p-8 break-keep">
      <h2 className="flex items-center gap-2 text-xl font-extrabold">
        <ClipboardCheck className="h-5 w-5 shrink-0 text-g1" />
        {c.title}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-txt2">{c.desc}</p>

      {/* ── 시험 내기 ── */}
      <div className="mt-6 rounded-2xl border border-brd bg-bg-main p-4 sm:p-5">
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="mb-2 text-sm font-bold text-txt2">{c.mode}</legend>
          {(["leaf", "ripeness"] as const).map((m) => (
            <label key={m} className={`cursor-pointer rounded-xl border-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-g1 px-3.5 py-2 text-sm font-bold ${mode === m ? "border-g1 bg-g5 text-g1" : "border-brd text-txt2"}`}>
              <input
                type="radio"
                name="exam-mode"
                className="sr-only"
                checked={mode === m}
                onChange={() => {
                  setMode(m);
                  setDrafts((d) => d.map((x) => ({ ...x, answer: "" })));
                }}
              />
              {c[m]}
            </label>
          ))}
        </fieldset>

        <label className="mt-5 inline-flex cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-g1 items-center gap-2 rounded-xl border-2 border-dashed border-brd bg-bg-card px-4 py-2.5 text-sm font-bold text-g1 hover:border-g3">
          <ImagePlus className="h-4 w-4" />
          {c.pick}
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            disabled={drafts.length >= EXAM_MAX_PHOTOS}
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>

        {drafts.length > 0 && (
          <ul className="mt-5 flex flex-wrap gap-3">
            {drafts.map((d, i) => (
              <li key={i} className={`relative min-w-0 grow basis-[calc((100%-0.75rem)/2)] rounded-xl border border-brd bg-bg-card p-2 sm:basis-[calc((100%-1.5rem)/3)] ${drafts.length <= 4 || drafts.length === 7 || drafts.length === 8 ? "lg:basis-[calc((100%-2.25rem)/4)]" : drafts.length === 6 ? "lg:basis-[calc((100%-1.5rem)/3)]" : "lg:basis-[calc((100%-3rem)/5)]"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={d.src} alt={c.photoAlt(i + 1)} className="aspect-square w-full rounded-lg object-cover" />
                <button
                  type="button"
                  aria-label={c.remove(i + 1)}
                  onClick={() => setDrafts((all) => all.filter((_, j) => j !== i))}
                  className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-bg-card/90 text-txt2 hover:text-red"
                >
                  <X className="h-4 w-4" />
                </button>
                <label className="mt-3 block text-sm font-bold text-txt2">
                  {c.answer} {i + 1}
                  <select
                    value={d.answer}
                    onChange={(e) => setDrafts((all) => all.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))}
                    className="mt-1 min-h-11 min-w-0 w-full rounded-lg border border-brd bg-bg-card px-2 py-1.5 text-sm font-bold text-txt"
                  >
                    <option value="">{c.answerPick}</option>
                    {TASK_DEFS[mode].classes.map((k) => (
                      <option key={k.key} value={k.key}>
                        {lang === "en" ? k.nameEn : k.name}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        )}

        <form
          className="mt-5 flex flex-wrap items-end gap-3 border-t border-brd pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <label className="text-sm font-bold text-txt2">
            {c.pin}
            <input
              type="password"
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="mt-1 block min-h-11 w-44 max-w-full rounded-xl border border-brd bg-bg-card px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={!canCreate}
            className="rounded-xl bg-g1 px-5 py-2.5 text-sm font-extrabold text-bg-card disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? c.creating : c.create}
          </button>
        </form>
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={`mt-3 text-sm font-bold ${msg.ok ? "text-g1" : "text-red"}`}>
            {msg.text}
          </p>
        )}
      </div>

      {/* ── 지금 시험의 순위 ── */}
      {meta === undefined && !challengeAvailable() ? (
        <p className="py-6 text-center text-sm text-txt3">{c.missing}</p>
      ) : !meta ? (
        <p className="py-6 text-center text-sm text-txt3">{c.none}</p>
      ) : (
        <div className="mt-10 border-t-2 border-g1 pt-6">
          <p className="text-base font-extrabold leading-relaxed text-g1">{c.current(list?.length ?? 0, meta.mode, fmtTime(meta.created_at, lang))}</p>
          {sorted.length === 0 ? (
            <p className="py-6 text-center text-sm text-txt3">{c.noResults}</p>
          ) : (
            <div className="mt-5 overflow-hidden rounded-2xl border border-brd">
              <table className="w-full text-base lg:text-xl">
                <thead className="block sm:table-header-group">
                  <tr className="grid grid-cols-6 bg-bg-main text-sm text-txt2 sm:table-row">
                    <th className="col-span-2 px-2 py-3 sm:px-4 sm:py-4 text-left font-bold">{c.thRank}</th>
                    <th className="col-span-2 px-2 py-3 sm:px-4 sm:py-4 text-left font-bold">{c.thRoom}</th>
                    <th className="col-span-2 px-2 py-3 sm:px-4 sm:py-4 text-left font-bold">{c.thScore}</th>
                    <th className="col-span-3 px-2 pb-3 text-left font-bold sm:px-4 sm:py-4">{c.thCounts}</th>
                    <th className="col-span-3 px-2 pb-3 text-left font-bold sm:px-4 sm:py-4">{c.thAt}</th>
                  </tr>
                </thead>
                <tbody className="block sm:table-row-group">
                  {sorted.map((r) => (
                    <tr key={r.room} className={`grid grid-cols-6 border-t border-brd sm:table-row ${rankOf(r) === 1 ? "bg-g5" : ""}`}>
                      <td className="col-span-2 px-2 py-3 sm:px-4 sm:py-4 font-extrabold text-g1">{c.rank(rankOf(r))}</td>
                      <td className="col-span-2 px-2 py-3 sm:px-4 sm:py-4 font-extrabold text-txt2">{c.room(r.room)}</td>
                      <td className="col-span-2 whitespace-nowrap px-2 py-3 sm:px-4 sm:py-4 font-mono text-base font-extrabold tracking-tight text-g1 sm:text-xl lg:text-3xl">{c.score(r.score, max)}</td>
                      <td className="col-span-3 px-2 pb-3 font-mono text-base text-txt2 sm:px-4 sm:py-4">{`${r.correct} · ${r.held} · ${r.wrong}`}</td>
                      <td className="col-span-3 px-2 pb-3 font-mono text-sm text-txt3 sm:px-4 sm:py-4">{fmtTime(r.created_at, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-sm leading-relaxed text-txt3">
            {c.posted(results.length, ROOMS.length)}
            {missingRooms.length > 0 && c.missingRooms(missingRooms.join("·​"))}
          </p>
          {list && (
            <ul className="mt-6 flex flex-wrap gap-4 border-t border-brd pt-6">
              {list.map((src, i) => {
                const s = stats?.photos[i];
                return (
                  <li key={i} className="min-w-0 grow basis-full rounded-2xl border border-brd bg-bg-main p-4 sm:basis-[calc((100%-1rem)/2)] xl:basis-[calc((100%-2rem)/3)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={c.photoAlt(i + 1)} className="aspect-square w-full rounded-lg object-cover" />
                    {myAnswers && <p className="mt-2 text-sm font-bold text-txt">{c.answerIs(className(meta.mode, myAnswers[i], lang))}</p>}
                    <p className="mt-2 text-base leading-relaxed text-txt2">{s ? c.photoStat(s.ok, s.hold, s.wrong) : c.photoStat(0, 0, 0)}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
