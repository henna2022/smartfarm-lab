"use client";

// ━━━ 전자칠판 보기 — 캡스톤 대결·공통 시험 순위판 (/teacher/board?view=farm|exam) ━━━
//   교실 앞 전자칠판(1920×1080·3840×2160)에 4~6 m 떨어져 읽는 화면. /teacher 는 본문 폭 1200px 에
//   다른 칸과 함께 길게 이어져 순위표가 몇 화면 아래에 있었다. 여기는 15개 방이 스크롤 없이
//   한 화면에 들어가고, 글자는 화면 높이에 맞춰 커진다. 읽기만 한다(쓰기 경로 없음).
//   ▸ 공통 시험은 마감 전에는 답안 낸 방 번호만, 마감하면 순위와 정답(/api/challenge status).
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  callChallengeApi, challengeAvailable, eduConfigured, farmScoresAvailable, fetchChallengeMeta, fetchChallengePhotos,
  fetchFarmScores, type ChallengeMeta, type FarmScoreRow,
} from "@/lib/eduSupabase";
import { TASK_DEFS, type TaskKey } from "@/lib/leafModelConstants";
import { ROOMS } from "@/lib/sim";
import { fmtTime, useLang, type Lang } from "@/lib/lang";
import { EXAM_POINTS } from "@/lib/examScore";
import { mixedModes, modeOf, sortFarm } from "../farmRanking";

const POLL_MS = 10_000;

const COPY = {
  ko: {
    farm: "자동 스마트팜 대결",
    exam: "AI 공통 시험",
    rank: "순위",
    room: "방",
    growth: "생육 대결 · 순수익",
    disease: "병해 대결",
    score: "점수",
    counts: "맞힘 · 보류 · 틀림",
    roomN: (n: number) => `${n}번`,
    rankN: (n: number) => `${n}위`,
    won: (v: number) => `${v.toLocaleString("ko-KR")}원`,
    pts: (v: number) => `${v}점`,
    mode: (m: string) => (m === "ripe" ? "익음" : "잎"),
    farmPosted: (n: number) => `15개 방 중 ${n}개 방이 점수를 올렸어요`,
    examOpen: "진행 중",
    examClosed: "마감 · 정답 공개",
    examSubmitted: (n: number) => `답안 낸 방 ${n} / 15`,
    examNone: "아직 낸 시험이 없어요.",
    updated: (t: string) => `마지막 갱신 ${t}`,
    failed: "갱신이 멈췄어요. 아래는 마지막으로 받은 값이에요.",
    notConfigured: "교육용 데이터베이스가 설정되지 않은 빌드예요.",
    farmMissing: "대결 순위표가 아직 없어요. migration-008-farm-scores.sql 을 실행해 주세요.",
    examMissing: "공통 시험 표가 아직 없어요. migration-009-challenge.sql 을 실행해 주세요.",
    answer: (a: string) => `정답 ${a}`,
    photoStat: (ok: number, hold: number, wrong: number) => `○ ${ok} · △ ${hold} · × ${wrong}`,
    photoAlt: (i: number) => `시험 사진 ${i}`,
  },
  en: {
    farm: "Automated farm battle",
    exam: "Common AI test",
    rank: "Rank",
    room: "Room",
    growth: "Growth · net profit",
    disease: "Disease",
    score: "Score",
    counts: "Correct · hold · wrong",
    roomN: (n: number) => `Room ${n}`,
    rankN: (n: number) => `#${n}`,
    won: (v: number) => `₩${v.toLocaleString("en-US")}`,
    pts: (v: number) => `${v} pts`,
    mode: (m: string) => (m === "ripe" ? "ripeness" : "leaf"),
    farmPosted: (n: number) => `${n} of 15 rooms have posted`,
    examOpen: "Open",
    examClosed: "Closed · answers shown",
    examSubmitted: (n: number) => `Rooms submitted ${n} / 15`,
    examNone: "No test has been set yet.",
    updated: (t: string) => `Updated ${t}`,
    failed: "Updates stopped. Showing the last snapshot.",
    notConfigured: "This build has no education database configured.",
    farmMissing: "The battle table isn't there yet. Run migration-008-farm-scores.sql.",
    examMissing: "The common test table isn't there yet. Run migration-009-challenge.sql.",
    answer: (a: string) => `Answer: ${a}`,
    photoStat: (ok: number, hold: number, wrong: number) => `○ ${ok} · △ ${hold} · × ${wrong}`,
    photoAlt: (i: number) => `Test photo ${i}`,
  },
} as const;
type C = (typeof COPY)[Lang];

const className = (mode: TaskKey, key: string, lang: Lang) => {
  const c = TASK_DEFS[mode].classes.find((x) => x.key === key);
  return c ? (lang === "en" ? c.nameEn : c.name) : key;
};

// 화면 높이·폭에 맞춰 커지는 글자 — 1080 에서 행 글자 약 36px, 2160 에서 약 72px
const T_ROW = "text-[min(3.4vh,2.1vw)]";
const T_HEAD = "text-[min(2.2vh,1.4vw)]";

function Banner({ text }: { text: string }) {
  return (
    <p role="status" className={`rounded-2xl bg-[#FFF8E7] px-[1.5vw] py-[1.2vh] font-bold text-[#B45309] ${T_HEAD}`}>
      {text}
    </p>
  );
}

function FarmView({ c, lang, onStatus }: { c: C; lang: Lang; onStatus: (s: string) => void }) {
  const [rows, setRows] = useState<FarmScoreRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const r = await fetchFarmScores();
      if (!alive) return;
      if (r) {
        setRows(r);
        setAt(new Date().toISOString());
        setFailed(false);
      } else setFailed(true);
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  const list = (rows ?? []).filter((r) => r.growth_score != null || r.disease_score != null);
  const { sorted, g, d } = sortFarm(list);
  const mixed = mixedModes(list);
  const missing = ROOMS.map(Number).filter((n) => !list.some((r) => r.room === n));
  const status = `${c.farmPosted(list.length)}${at ? ` · ${c.updated(fmtTime(at, lang))}` : ""}`;
  useEffect(() => onStatus(status), [status, onStatus]);

  if (failed && !rows) return <Banner text={farmScoresAvailable() ? c.failed : c.farmMissing} />;
  return (
    <div className="flex h-full min-h-0 flex-col gap-[1.2vh]">
      {failed && <Banner text={c.failed} />}
      <div role="table" className="grid min-h-0 flex-1 grid-cols-[0.85fr_1.15fr_1.45fr_1.3fr] grid-rows-[auto_repeat(15,minmax(0,1fr))] overflow-hidden rounded-3xl border border-brd bg-bg-card">
        <div role="row" className={`contents font-bold text-txt2 ${T_HEAD}`}>
          {[c.rank, c.room, c.growth, c.disease].map((h) => (
            <span key={h} role="columnheader" className="bg-bg-main px-[2vw] py-[1vh] text-right">
              {h}
            </span>
          ))}
        </div>
        {[...sorted.map((r) => ({ room: r.room, r })), ...missing.map((room) => ({ room, r: null }))].map(({ room, r }) => {
          const first = r && g.get(room) === 1;
          const cell = `flex items-center whitespace-nowrap border-t border-brd px-[2vw] ${T_ROW} ${first ? "bg-g5" : ""}`;
          return (
            <div role="row" key={room} className="contents">
              <span role="cell" className={`${cell} justify-end font-extrabold tabular-nums ${first ? "bg-g1! text-bg-card" : "text-txt2"}`}>
                {r && g.has(room) ? c.rankN(g.get(room)!) : "-"}
              </span>
              <span role="cell" className={`${cell} justify-end font-extrabold tabular-nums ${r ? "text-txt" : "text-txt3"}`}>
                {c.roomN(room)}
                {mixed && r && <span className={`ml-[0.6vw] font-bold text-txt3 ${T_HEAD}`}>{c.mode(modeOf(r))}</span>}
              </span>
              <span role="cell" className={`${cell} justify-end font-mono font-extrabold tabular-nums ${r?.growth_score != null ? "text-g1" : "text-txt3"}`}>
                {r?.growth_score != null ? c.won(r.growth_score) : "-"}
              </span>
              <span role="cell" className={`${cell} justify-end gap-[0.8vw] font-mono tabular-nums ${r?.disease_score != null ? "text-txt" : "text-txt3"}`}>
                {r?.disease_score != null ? (
                  <>
                    <span className="font-extrabold">{c.pts(r.disease_score)}</span>
                    <span className={`font-bold text-txt3 ${T_HEAD}`}>{c.rankN(d.get(room)!)}</span>
                  </>
                ) : (
                  "-"
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type Count = { ok: number; hold: number; wrong: number };
type ResultRow = { room: number; score: number; correct: number; held: number; wrong: number };
type Status = { closed: boolean; rooms: number[]; answers?: string[]; results?: ResultRow[]; photos?: Count[] };

function ExamView({ c, lang, onStatus }: { c: C; lang: Lang; onStatus: (s: string) => void }) {
  const [meta, setMeta] = useState<ChallengeMeta | null | undefined>(undefined);
  const [photos, setPhotos] = useState<{ id: number; list: string[] } | null>(null);
  const [status, setStatus] = useState<{ id: number; s: Status } | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  const photosId = useRef<number | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const m = await fetchChallengeMeta();
      if (!alive) return;
      if (m === undefined) return setFailed(true); // 마지막 값은 그대로 둔다
      setMeta((prev) => (prev && m && prev.id === m.id && prev.closed_at === m.closed_at ? prev : m));
      if (!m) return setFailed(false);
      if (photosId.current !== m.id) {
        const list = await fetchChallengePhotos(m.id);
        if (alive && list) {
          photosId.current = m.id;
          setPhotos({ id: m.id, list });
        }
      }
      const r = await callChallengeApi<Status>({ action: "status", challengeId: m.id });
      if (!alive) return;
      setFailed(!r.ok);
      if (r.ok) {
        setStatus({ id: m.id, s: r.data });
        setAt(new Date().toISOString());
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const list = photos && meta && photos.id === meta.id ? photos.list : null;
  const st = status && meta && status.id === meta.id ? status.s : null;
  const closed = !!meta?.closed_at && !!st?.closed;
  const submitted = new Set(st?.rooms ?? []);
  const statusLine = meta
    ? `${meta.closed_at ? c.examClosed : c.examOpen} · ${c.examSubmitted(submitted.size)}${at ? ` · ${c.updated(fmtTime(at, lang))}` : ""}`
    : "";
  useEffect(() => onStatus(statusLine), [statusLine, onStatus]);

  if (!meta) {
    if (meta === undefined && failed) return <Banner text={challengeAvailable() ? c.failed : c.examMissing} />;
    return <p className={`py-[10vh] text-center font-bold text-txt3 ${T_ROW}`}>{meta === null ? c.examNone : ""}</p>;
  }

  if (!closed) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-[2vh]">
        {failed && <Banner text={c.failed} />}
        <p className="text-[min(6.5vh,4vw)] font-extrabold leading-none text-g1 tabular-nums">{c.examSubmitted(submitted.size)}</p>
        <ul className="grid min-h-0 flex-1 grid-cols-5 grid-rows-3 gap-[1.2vw]">
          {ROOMS.map((n) => {
            const done = submitted.has(Number(n));
            return (
              <li
                key={n}
                className={`flex items-center justify-center rounded-3xl border-[0.3vh] font-extrabold text-[min(6vh,3.6vw)] ${
                  done ? "border-g1 bg-g1 text-bg-card" : "border-brd bg-bg-card text-txt3"
                }`}
              >
                {c.roomN(Number(n))}
                {done ? " ✓" : ""}
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  const results = st?.results ?? [];
  const max = (list?.length ?? 0) * EXAM_POINTS.ok;
  const rankOf = (r: ResultRow) => 1 + results.filter((o) => o.score > r.score).length;
  const sorted = [...results].sort((a, b) => b.score - a.score || a.wrong - b.wrong || a.room - b.room);
  const missing = ROOMS.map(Number).filter((n) => !results.some((r) => r.room === n));
  const photoRows = Math.ceil((list?.length ?? 0) / 2);
  const compactPhotos = (list?.length ?? 0) > 6;
  return (
    <div className="grid h-full min-h-0 grid-cols-[1.2fr_1fr] gap-[1.4vw]">
      <div role="table" className="grid min-h-0 grid-cols-[0.75fr_0.85fr_1.5fr_1.5fr] grid-rows-[auto_repeat(15,minmax(0,1fr))] overflow-hidden rounded-3xl border border-brd bg-bg-card">
        <div role="row" className={`contents font-bold text-txt2 ${T_HEAD}`}>
          {[c.rank, c.room, c.score, c.counts].map((h) => (
            <span key={h} role="columnheader" className="bg-bg-main px-[0.8vw] py-[1vh] text-right">
              {h}
            </span>
          ))}
        </div>
        {[...sorted.map((r) => ({ room: r.room, r })), ...missing.map((room) => ({ room, r: null as ResultRow | null }))].map(({ room, r }) => {
          const first = r && rankOf(r) === 1;
          const cell = `flex items-center whitespace-nowrap border-t border-brd px-[0.8vw] ${T_ROW} ${first ? "bg-g5" : ""}`;
          return (
            <div role="row" key={room} className="contents">
              <span role="cell" className={`${cell} justify-end font-extrabold tabular-nums ${first ? "bg-g1! text-bg-card" : "text-txt2"}`}>{r ? c.rankN(rankOf(r)) : "-"}</span>
              <span role="cell" className={`${cell} justify-end font-extrabold tabular-nums ${r ? "text-txt" : "text-txt3"}`}>{c.roomN(room)}</span>
              <span role="cell" className={`${cell} justify-end font-mono font-extrabold tabular-nums ${r ? "text-g1" : "text-txt3"}`}>
                {r ? `${r.score} / ${max}` : "-"}
              </span>
              <span role="cell" className={`${cell} justify-end font-mono tabular-nums text-txt2`}>
                {r ? `${r.correct} · ${r.held} · ${r.wrong}` : "-"}
              </span>
            </div>
          );
        })}
      </div>
      {list && (
        <ul
          className="grid min-h-0 grid-cols-2 gap-[0.8vw]"
          style={{ gridTemplateRows: `repeat(${photoRows}, minmax(0, 1fr))` }}
        >
          {list.map((src, i) => {
            const a = st?.answers?.[i];
            const n = st?.photos?.[i];
            return (
              <li
                key={i}
                className={`flex min-h-0 min-w-0 items-center justify-center gap-[0.7vw] rounded-2xl border border-brd bg-bg-card p-[0.6vw] ${
                  list.length % 2 === 1 && i === list.length - 1 ? "col-span-2" : ""
                } ${compactPhotos ? "" : "flex-col"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={c.photoAlt(i + 1)} className={`aspect-square shrink-0 rounded-xl object-cover ${compactPhotos ? "h-[min(10vh,5.6vw)]" : list.length <= 4 ? "h-[min(20vh,11vw)]" : "h-[min(14vh,8vw)]"}`} />
                <div className="min-w-0">
                  {a && <p className={`whitespace-nowrap font-extrabold text-txt ${T_HEAD}`}>{c.answer(className(meta.mode, a, lang))}</p>}
                  {n && <p className={`mt-[0.5vh] whitespace-nowrap text-right font-mono font-bold tabular-nums text-txt2 ${T_HEAD}`}>{c.photoStat(n.ok, n.hold, n.wrong)}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Board() {
  const lang = useLang();
  const c = COPY[lang];
  const params = useSearchParams();
  const view = params.get("view") === "exam" ? "exam" : "farm";
  const [statusLine, setStatusLine] = useState("");
  return (
    <main className="flex h-screen flex-col overflow-hidden bg-bg-main px-[2.5vw] py-[2.5vh] break-keep">
      <header className="mb-[2vh] flex items-center justify-between gap-[2vw]">
        <div className="min-w-0">
          <h1 className="text-[min(4.8vh,3vw)] font-extrabold leading-tight text-g1">{view === "exam" ? c.exam : c.farm}</h1>
          <p className={`mt-[0.5vh] font-bold text-txt2 ${T_HEAD}`}>{statusLine}</p>
        </div>
        <nav className="flex shrink-0 gap-[0.8vw]">
          {(["farm", "exam"] as const).map((v) => (
            <a
              key={v}
              href={`/teacher/board?view=${v}`}
              aria-current={view === v ? "page" : undefined}
              className={`rounded-2xl border-2 px-[1.2vw] py-[0.8vh] font-extrabold ${T_HEAD} ${
                view === v ? "border-g1 bg-g1 text-bg-card" : "border-brd bg-bg-card text-txt2"
              }`}
            >
              {v === "farm" ? c.farm : c.exam}
            </a>
          ))}
        </nav>
      </header>
      <section className="min-h-0 flex-1">
        {!eduConfigured() ? (
          <Banner text={c.notConfigured} />
        ) : view === "exam" ? (
          <ExamView c={c} lang={lang} onStatus={setStatusLine} />
        ) : (
          <FarmView c={c} lang={lang} onStatus={setStatusLine} />
        )}
      </section>
    </main>
  );
}

export default function BoardPage() {
  return (
    <Suspense fallback={null}>
      <Board />
    </Suspense>
  );
}
