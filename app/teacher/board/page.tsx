"use client";

// ━━━ 전자칠판 보기 — AI 성능 대결 순위판 (/teacher/board) ━━━
//   교실 앞 전자칠판(1920×1080·3840×2160)을 교실 뒤 6~8 m 에서 읽는 화면. /teacher 는 본문 폭 1200px 에
//   다른 칸과 함께 길게 이어져 순위표가 몇 화면 아래에 있었다. 여기는 15개 방이 스크롤 없이
//   한 화면에 들어가고, 글자는 화면 높이에 맞춰 커진다. 읽기만 한다(쓰기 경로 없음).
//   ▸ 방별 최고 점수만(/api/battle GET). 정답은 어디에도 없다.
//   ▸ 예전 ?view=farm·exam(캡스톤 대결·공통 시험)은 2026-10-21 에 없앴다. ?view=battle 주소는 그대로 이 화면이다.
import { useEffect, useState } from "react";
import { eduConfigured } from "@/lib/eduSupabase";
import { ROOMS } from "@/lib/sim";
import { fmtTime, useLang, type Lang } from "@/lib/lang";
import { score100 } from "@/lib/examScore";
import { fetchBattle, rankOf, sortBattle, type BattleMax, type BattleRow } from "@/app/control/battle/battleApi";

const POLL_MS = 10_000;

const COPY = {
  ko: {
    battle: "AI 성능 대결",
    rank: "순위",
    room: "방",
    roomCell: (n: number) => `${n}번`,
    rankN: (n: number) => `${n}위`,
    updated: (t: string) => `마지막 갱신 ${t}`,
    failed: "갱신이 멈췄어요. 아래는 마지막으로 받은 값이에요.",
    notConfigured: "교육용 데이터베이스가 설정되지 않은 빌드예요.",
    battleMissing: "AI 성능 대결 표가 아직 없어요. migration-012-battle.sql 을 실행해 주세요.",
    battleTotal: "합계",
    battleLeaf: "잎",
    battleRipe: "딸기",
    battlePosted: (n: number) => `15개 방 중 ${n}개 방이 도전했어요`,
  },
  en: {
    battle: "AI performance battle",
    rank: "Rank",
    room: "Room",
    roomCell: (n: number) => `${n}`, // 머리가 이미 Room. 좁은 칸에 「Room 10」이 넘쳤다
    rankN: (n: number) => `#${n}`,
    updated: (t: string) => `Updated ${t}`,
    failed: "Updates stopped. Showing the last snapshot.",
    notConfigured: "This build has no education database configured.",
    battleMissing: "The AI battle table isn't there yet. Run migration-012-battle.sql.",
    battleTotal: "Total",
    battleLeaf: "Leaf",
    battleRipe: "Berry",
    battlePosted: (n: number) => `${n} of 15 rooms have tried`,
  },
} as const;
type C = (typeof COPY)[Lang];

// 화면 높이·폭에 비례해 확대한다(15행).
const T_ROW = "text-[min(3.6vh,2.025vw)]";
// 표 머리는 낱말 안에서 꺾지 않는다(globals 의 overflow-wrap:break-word 가 「Ran/k」로 끊었다).
const HEAD_WRAP = "[overflow-wrap:normal]";
const T_HEAD = { ko: "text-[min(3.6vh,2vw)]", en: "text-[min(3.6vh,1.45vw)]" } as const;
const T_UI = "text-[min(2.2vh,1.4vw)]";

function Banner({ text }: { text: string }) {
  return (
    <p role="status" className={`rounded-xl bg-warning-bg px-[1.5vw] py-[1.2vh] font-bold text-orange ${T_UI}`}>
      {text}
    </p>
  );
}

function BattleView({ c, lang, onStatus }: { c: C; lang: Lang; onStatus: (s: string) => void }) {
  const [data, setData] = useState<{ rows: BattleRow[]; max: BattleMax; missing: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const r = await fetchBattle();
      if (!alive) return;
      setFailed(!r);
      if (r) {
        setData(r);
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
  const rows = data?.rows ?? [];
  const status = `${c.battlePosted(rows.length)}${at ? ` · ${c.updated(fmtTime(at, lang))}` : ""}`;
  useEffect(() => onStatus(status), [status, onStatus]);

  if (data?.missing) return <Banner text={c.battleMissing} />;
  if (failed && !data) return <Banner text={c.failed} />;
  const max = data?.max;
  const missing = ROOMS.map(Number).filter((n) => !rows.some((r) => r.room === n));
  const list = [...sortBattle(rows).map((r) => ({ room: r.room, r })), ...missing.map((room) => ({ room, r: null as BattleRow | null }))];
  const heads = [c.rank, c.room, c.battleTotal, c.battleLeaf, c.battleRipe];
  return (
    <div className="flex h-full min-h-0 flex-col gap-[1.2vh]">
      {failed && <Banner text={c.failed} />}
      <div role="table" className="grid min-h-0 flex-1 grid-cols-[14%_14%_28%_22%_22%] grid-rows-[auto_repeat(15,minmax(0,1fr))] overflow-hidden rounded-xl border border-line bg-surface">
        <div role="row" className={`contents font-bold text-label-neutral ${HEAD_WRAP} ${T_HEAD[lang]}`}>
          {heads.map((h, i) => (
            <span key={h} role="columnheader" className={`bg-fill-normal py-[1vh] ${i < 2 ? "px-[1vw] text-left" : "px-[1vw] text-right"}`}>
              {h}
            </span>
          ))}
        </div>
        {list.map(({ room, r }, index) => {
          const first = r && rankOf(rows, r.score) === 1;
          const cell = `flex items-center whitespace-nowrap border-t border-line px-[1vw] leading-none ${T_ROW} ${first ? "bg-sub-normal" : index % 2 === 1 ? "bg-surface" : ""}`;
          const num = `${cell} justify-end font-mono font-bold tabular-nums`;
          return (
            <div role="row" key={room} className="contents">
              <span role="cell" className={`${cell} font-bold tabular-nums ${first ? "text-label-strong" : "text-label-neutral"}`}>{r ? c.rankN(rankOf(rows, r.score)) : "-"}</span>
              <span role="cell" className={`${cell} font-bold tabular-nums ${r ? "text-label-normal" : "text-label-alternative"}`}>{c.roomCell(room)}</span>
              <span role="cell" className={`${num} ${r ? "text-inverse-bg" : "text-label-alternative"}`}>{r && max ? `${score100(r.score, max.leaf + max.ripeness)} / 100` : "-"}</span>
              <span role="cell" className={`${num} ${r?.leaf_score != null ? "text-label-normal" : "text-label-alternative"}`}>{r?.leaf_score != null && max ? score100(r.leaf_score, max.leaf) : "-"}</span>
              <span role="cell" className={`${num} ${r?.ripe_score != null ? "text-label-normal" : "text-label-alternative"}`}>{r?.ripe_score != null && max ? score100(r.ripe_score, max.ripeness) : "-"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function BoardPage() {
  const lang = useLang();
  const c = COPY[lang];
  const [statusLine, setStatusLine] = useState("");
  return (
    <main className="flex h-screen flex-col overflow-hidden bg-bg-alt px-[2.5vw] py-[2.5vh] break-keep">
      <header className="mb-[2vh] min-w-0">
        <h1 className="text-[min(4.8vh,3vw)] font-bold leading-tight text-label-strong">{c.battle}</h1>
        <p className={`mt-[0.5vh] font-bold text-label-neutral text-[min(2.8vh,1.575vw)]`}>{statusLine}</p>
      </header>
      <section className="min-h-0 flex-1">
        {!eduConfigured() ? <Banner text={c.notConfigured} /> : <BattleView c={c} lang={lang} onStatus={setStatusLine} />}
      </section>
    </main>
  );
}
