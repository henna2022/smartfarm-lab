"use client";

// ━━━ 전자칠판 보기 — 캡스톤 대결·공통 시험 순위판 (/teacher/board?view=farm|exam) ━━━
//   교실 앞 전자칠판(1920×1080·3840×2160)을 교실 뒤 6~8 m 에서 읽는 화면. /teacher 는 본문 폭 1200px 에
//   다른 칸과 함께 길게 이어져 순위표가 몇 화면 아래에 있었다. 여기는 15개 방이 스크롤 없이
//   한 화면에 들어가고, 글자는 화면 높이에 맞춰 커진다. 대결은 두 단(8+7)으로 나눠 행 글자를
//   1080 에서 약 61px 로 키웠다(2026-10-20). 읽기만 한다(쓰기 경로 없음).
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
    growthRank: "생육 순위",
    room: "방",
    growth: "생육 대결 · 순수익",
    disease: "병해 대결",
    score: "점수",
    counts: "맞힘 · 보류 · 틀림",
    roomN: (n: number) => `${n}번`,
    roomCell: (n: number) => `${n}번`,
    rankN: (n: number) => `${n}위`,
    won: (v: number) => `${v.toLocaleString("ko-KR")}원`,
    pts: (v: number) => `${v}점`,
    mode: (m: string) => (m === "ripe" ? "익음" : "잎"),
    group: (m: string) => m === "ripe" ? "익음 모드" : "잎 모드",
    unposted: "아직 안 올린 방",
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
    photoStat: (ok: number, hold: number, wrong: number) => `맞힘 ${ok} · 보류 ${hold} · 틀림 ${wrong}`,
    photoAlt: (i: number) => `시험 사진 ${i}`,
  },
  en: {
    farm: "Automated farm battle",
    exam: "Common AI test",
    rank: "Rank",
    growthRank: "Growth rank",
    room: "Room",
    growth: "Growth · net profit",
    disease: "Disease",
    score: "Score",
    counts: "OK · hold · wrong",
    roomN: (n: number) => `Room ${n}`,
    roomCell: (n: number) => `${n}`, // 시험 표는 머리가 이미 Room. 좁은 칸에 「Room 10」이 넘쳤다
    rankN: (n: number) => `#${n}`,
    won: (v: number) => `₩${v.toLocaleString("en-US")}`,
    pts: (v: number) => `${v} pts`,
    mode: (m: string) => (m === "ripe" ? "ripeness" : "leaf"),
    group: (m: string) => m === "ripe" ? "Ripeness mode" : "Leaf mode",
    unposted: "Rooms not posted yet",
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
    photoStat: (ok: number, hold: number, wrong: number) => `OK ${ok} · hold ${hold} · wrong ${wrong}`, // 표 머리와 같은 낱말
    photoAlt: (i: number) => `Test photo ${i}`,
  },
} as const;
type C = (typeof COPY)[Lang];

const className = (mode: TaskKey, key: string, lang: Lang) => {
  const c = TASK_DEFS[mode].classes.find((x) => x.key === key);
  return c ? (lang === "en" ? c.nameEn : c.name) : key;
};

// 화면 높이·폭에 비례해 확대한다. 시험은 15행, 대결은 두 단에 맞춘다.
const T_ROW = "text-[min(3.6vh,2.025vw)]";
const T_FARM = "text-[min(5.65vh,3.18vw)]";
const T_FARM_HEAD = "text-[min(3vh,1.69vw)]";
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
  // 병해 대결만 돌린 반은 병해 순위로 순위 칸을 채우고 생육 열을 뺀다. 섞이면 생육 순위
  const rk = g.size ? g : d;
  const heads = g.size ? [d.size ? c.growthRank : c.rank, c.room, c.growth, c.disease] : [c.rank, c.room, c.disease];
  const cols = g.size
    ? lang === "en" ? "grid-cols-[26%_16%_34%_24%]" : "grid-cols-[19%_20%_39%_22%]"
    : "grid-cols-[40%_30%_30%]";
  // 영어 4열만 머리를 85%로 줄여 한 줄을 확보하고, 행의 안쪽 여백까지 열 폭에 포함한다.
  const headSize = lang === "en" && g.size > 0 ? "text-[min(2.55vh,1.4365vw)]" : T_FARM_HEAD;
  const mixed = mixedModes(list);
  const missing = ROOMS.map(Number).filter((n) => !list.some((r) => r.room === n));
  const status = `${c.farmPosted(list.length)}${at ? ` · ${c.updated(fmtTime(at, lang))}` : ""}`;
  useEffect(() => onStatus(status), [status, onStatus]);

  type Slot = { kind: "group"; label: string } | { kind: "room"; room: number; r: FarmScoreRow | null };
  const slots: Slot[] = [];
  sorted.forEach((r, i) => {
    if (mixed && (i === 0 || modeOf(sorted[i - 1]) !== modeOf(r))) {
      slots.push({ kind: "group", label: c.group(modeOf(r)) });
    }
    slots.push({ kind: "room", room: r.room, r });
  });
  if (mixed && missing.length) slots.push({ kind: "group", label: c.unposted });
  missing.forEach((room) => slots.push({ kind: "room", room, r: null }));
  let split = Math.ceil(slots.length / 2);
  if (slots[split - 1]?.kind === "group") split -= 1;
  const columns = [slots.slice(0, split), slots.slice(split)];
  // 둘째 단이 그룹 중간에서 시작해도 해당 모드를 바로 읽을 수 있게 한다.
  if (mixed && columns[1][0]?.kind === "room") {
    const group = slots.slice(0, split).reverse().find((slot) => slot.kind === "group");
    if (group) columns[1].unshift(group);
  }
  const slotCount = Math.max(...columns.map((column) => column.length));

  if (failed && !rows) return <Banner text={farmScoresAvailable() ? c.failed : c.farmMissing} />;
  return (
    <div className="flex h-full min-h-0 flex-col gap-[1.2vh]">
      {failed && <Banner text={c.failed} />}
      <div role="table" className="grid min-h-0 flex-1 grid-cols-2 gap-[1.2vw]">
        {columns.map((column, columnIndex) => (
          <div
            key={columnIndex}
            role="rowgroup"
            className="grid min-h-0 min-w-0 overflow-hidden rounded-3xl border border-brd bg-bg-card"
            style={{ gridTemplateRows: `auto repeat(${slotCount}, minmax(0, 1fr))` }}
          >
            <div
              role={columnIndex === 0 ? "row" : undefined}
              aria-hidden={columnIndex === 1 ? true : undefined}
              className={`grid ${cols} items-center bg-bg-main font-bold leading-tight text-txt2 ${headSize}`}
            >
              {heads.map((h, i) => (
                <span key={h} role={columnIndex === 0 ? "columnheader" : undefined} className={`py-[1vh] ${i < 2 ? "px-[1vw] text-left" : "px-[0.6vw] text-right"}`}>
                  {h}
                </span>
              ))}
            </div>
            {column.map((slot, index) => {
              if (slot.kind === "group") return (
                <div key={`group-${columnIndex}-${index}`} aria-hidden="true" className={`flex items-center border-t-2 border-g2 bg-g5 px-[1vw] font-extrabold text-g1 ${T_FARM_HEAD}`}>
                  {slot.label}
                </div>
              );
              const { room, r } = slot;
              const first = r && rk.get(room) === 1;
              const cell = "flex min-w-0 items-center whitespace-nowrap px-[1vw]";
              return (
                <div role="row" key={room} className={`grid min-h-0 ${cols} border-t-2 border-brd leading-none tabular-nums ${lang === "en" ? T_ROW : T_FARM} ${first ? "bg-g5" : (index + (columnIndex ? split : 0)) % 2 === 1 ? "bg-bg-main" : "bg-bg-card"}`}>
                  <span role="cell" className={`${cell} font-extrabold ${first ? "bg-g1 text-bg-card" : "text-txt2"}`}>
                    {r && rk.has(room) ? c.rankN(rk.get(room)!) : "-"}
                  </span>
                  <span role="cell" className={`${cell} font-extrabold ${r ? "text-txt" : "text-txt3"}`}>
                    {c.roomCell(room)}
                    {mixed && <span className="sr-only"> {r ? c.mode(modeOf(r)) : c.unposted}</span>}
                  </span>
                  {g.size > 0 && <span role="cell" className={`${cell} px-[0.6vw]! justify-end font-mono font-extrabold ${r?.growth_score != null ? r.growth_score < 0 ? "text-red" : "text-g1" : "text-txt3"}`}>
                    {r?.growth_score != null ? c.won(r.growth_score) : "-"}
                  </span>}
                  <span role="cell" className={`${cell} px-[0.6vw]! justify-end font-mono font-extrabold ${r?.disease_score != null ? "text-txt" : "text-txt3"}`}>
                    {r?.disease_score != null ? c.pts(r.disease_score) : "-"}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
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
    ? `${meta.closed_at ? `${c.examClosed} · ${c.examSubmitted(submitted.size)}` : c.examOpen}${at ? ` · ${c.updated(fmtTime(at, lang))}` : ""}`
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
  // 분모는 정답 수로 — 사진 읽기만 실패하면 다음 폴링까지 「60 / 0」이 떴다
  const max = (st?.answers?.length ?? list?.length ?? 0) * EXAM_POINTS.ok;
  const rankOf = (r: ResultRow) => 1 + results.filter((o) => o.score > r.score).length;
  const sorted = [...results].sort((a, b) => b.score - a.score || a.wrong - b.wrong || a.room - b.room);
  const missing = ROOMS.map(Number).filter((n) => !results.some((r) => r.room === n));
  const photoCount = list?.length ?? 0;
  const compactPhotos = photoCount > 6;
  const photoColumns = photoCount <= 4 || compactPhotos ? 2 : 3;
  const photoRows = Math.max(1, Math.ceil(photoCount / photoColumns));
  // 마지막 줄이 덜 차면(5·7·9장) 그 줄 카드가 남는 폭을 나눠 가진다. 격자 한 칸을 lastRow 로 쪼갠다
  const lastRow = photoCount % photoColumns;
  const unit = lastRow || 1;
  const wide = (i: number) => lastRow > 0 && i >= photoCount - lastRow;
  // 사진 한 변은 목록 상자(ul) 기준으로 한 번만 정해 모든 카드가 같은 크기, 넓은 카드도 사진은 같고 글자가 옆으로
  const side = compactPhotos
    ? `calc((100cqh - ${photoRows - 1} * 0.8vw) / ${photoRows} - 1.2vw)`
    : `min(calc((100cqw - ${photoColumns - 1} * 0.8vw) / ${photoColumns} - 1.2vw), calc((100cqh - ${photoRows - 1} * 0.8vw) / ${photoRows} - 1.2vw - 8vh))`;
  return (
    <div
      className="grid h-full min-h-0 gap-[1.4vw]"
      style={{ gridTemplateColumns: photoCount <= 4 ? "minmax(0, 1fr) 37vw" : "minmax(0, 1fr) 53vw" }}
    >
      <div role="table" className="grid min-h-0 grid-cols-[18%_16%_33%_33%] grid-rows-[auto_repeat(15,minmax(0,1fr))] overflow-hidden rounded-3xl border border-brd bg-bg-card">
        <div role="row" className={`contents font-bold text-txt2 ${T_HEAD}`}>
          {[c.rank, c.room, c.score, c.counts].map((h, i) => (
            <span key={h} role="columnheader" className={`bg-bg-main py-[1vh] ${i < 2 ? "px-[1vw] text-left" : `px-[0.5vw] text-right ${i === 3 ? "border-l border-brd" : ""}`}`}>
              {h}
            </span>
          ))}
        </div>
        {[...sorted.map((r) => ({ room: r.room, r })), ...missing.map((room) => ({ room, r: null as ResultRow | null }))].map(({ room, r }, index) => {
          const first = r && rankOf(r) === 1;
          const cell = `flex items-center whitespace-nowrap border-t-2 border-brd px-[1vw] leading-none ${T_ROW} ${first ? "bg-g5" : index % 2 === 1 ? "bg-bg-main" : ""}`;
          return (
            <div role="row" key={room} className="contents">
              <span role="cell" className={`${cell} justify-start font-extrabold tabular-nums ${first ? "bg-g1! text-bg-card" : "text-txt2"}`}>{r ? c.rankN(rankOf(r)) : "-"}</span>
              <span role="cell" className={`${cell} justify-start font-extrabold tabular-nums ${r ? "text-txt" : "text-txt3"}`}>{c.roomCell(room)}</span>
              <span role="cell" className={`${cell} px-[0.5vw]! justify-end font-mono font-extrabold tabular-nums ${r ? "text-g1" : "text-txt3"}`}>
                {r ? `${r.score} / ${max}` : "-"}
              </span>
              <span role="cell" className={`${cell} border-l px-[0.5vw]! justify-end font-mono tabular-nums text-txt2`}>
                {r ? `${r.correct} · ${r.held} · ${r.wrong}` : "-"}
              </span>
            </div>
          );
        })}
      </div>
      {list && (
        <ul
          className="[container-type:size] grid min-h-0 min-w-0 gap-[0.8vw]"
          style={{
            gridTemplateColumns: `repeat(${compactPhotos ? 24 : photoColumns * unit}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${compactPhotos ? 3 : photoRows}, minmax(0, 1fr))`,
          }}
        >
          {list.map((src, i) => {
            const a = st?.answers?.[i];
            const n = st?.photos?.[i];
            // 7~10장은 세 줄로 나누고, 덜 찬 줄도 같은 폭의 카드를 가운데 둔다.
            const rows = photoCount === 7 ? [3, 2, 2] : photoCount === 10 ? [4, 3, 3] : [3, 3, photoCount - 6];
            const columns = photoCount === 10 ? 4 : 3;
            const span = 24 / columns;
            const rowIndex = i < rows[0] ? 0 : i < rows[0] + rows[1] ? 1 : 2;
            const inRow = i - rows.slice(0, rowIndex).reduce((sum, count) => sum + count, 0);
            const start = (24 - rows[rowIndex] * span) / 2 + inRow * span + 1;
            // 10장은 집계 두 줄, 7~9장은 한 줄 높이를 확보하고 나머지를 사진에 쓴다.
            const photoSide = compactPhotos
              ? `min(calc((100cqw - ${columns - 1} * 0.8vw) / ${columns} - 1.2vw - 2px), calc((100cqh - 1.6vw) / 3 - 1.9vw - ${photoCount === 10 ? 9.8 : 7}vh - 2px))`
              : side;
            return (
              <li
                key={i}
                style={{
                  gridColumn: compactPhotos ? `${start} / span ${span}` : photoCount === 5 ? `${i < 3 ? i * 2 + 1 : i === 3 ? 2 : 4} / span 2` : `span ${wide(i) ? photoColumns : unit}`,
                  gridRow: compactPhotos ? rowIndex + 1 : undefined,
                }}
                className={`flex min-h-0 min-w-0 flex-col gap-[0.7vw] rounded-2xl border border-brd bg-bg-card p-[0.6vw] ${compactPhotos ? "items-center" : "items-start"}`}
              >
                <div className="aspect-square shrink-0" style={{ width: photoSide }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={c.photoAlt(i + 1)} className="h-full w-full rounded-xl object-contain" />
                </div>
                <div className={`min-w-0 w-full ${compactPhotos ? "text-center" : ""}`}>
                  {a && <p className={`flex flex-wrap gap-x-[0.3em] font-extrabold leading-tight text-txt ${compactPhotos ? (photoCount === 10 ? "justify-center text-[min(2.8vh,1.575vw)]" : "justify-center text-[min(3vh,1.6875vw)]") : "text-[min(2.6vh,1.4625vw)]"}`}>
                    {c.answer(className(meta.mode, a, lang)).split(/ (.*)/).filter(Boolean).map((part, index) => (
                      <span key={index} className="whitespace-nowrap">{index > 0 ? " " : ""}{part}</span>
                    ))}
                  </p>}
                  {n && <p className={`mt-[0.5vh] flex flex-wrap gap-x-[0.3em] font-bold leading-tight tabular-nums text-txt2 ${compactPhotos ? (photoCount === 10 ? "justify-center text-[min(2.3vh,1.29375vw)]" : "justify-center text-[min(2.45vh,1.378125vw)]") : "text-left text-[min(2.2vh,1.2375vw)]"}`}>
                    {/* 꺾이면 「·」 는 앞 줄 끝에 남는다(다음 줄이 「·」 로 시작하지 않게) */}
                    {c.photoStat(n.ok, n.hold, n.wrong).split(" · ").map((part, index, all) => (
                      <span key={index} className="whitespace-nowrap">{index > 0 ? " " : ""}{part}{index < all.length - 1 ? " ·" : ""}</span>
                    ))}
                  </p>}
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
          <p className={`mt-[0.5vh] font-bold text-txt2 text-[min(2.8vh,1.575vw)]`}>{statusLine}</p>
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
