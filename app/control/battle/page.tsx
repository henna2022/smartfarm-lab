"use client";

// ━━━ AI 성능 대결 (/control/battle) ━━━
//   STEP 1~4 를 마치면 열린다(테스트 모드 예외). 앱에 든 같은 시험지(잎 10장·딸기 9장,
//   학습 견본에 없는 사진)를 내 잎 모델·딸기 모델이 한 장씩 판정하고, 판정만 서버(/api/battle)로 보낸다.
//   서버가 채점(맞힘 10 · 판단보류 7 · 틀림 0)해 방마다 최고 점수를 순위표에 남긴다. 여러 번 도전할 수 있다.
//   ▸ 판정은 STEP 2 와 같은 함수(predictImage, 학습 범위 검사 포함). 판단보류 기준은 75%, 「내 AI 성능 검토하기」가 저장한 모델은 그 기준.
//   ▸ 정답은 서버만 안다: 채점 뒤에도 사진별 맞힘·보류·틀림 표시만 받는다.
//   ▸ 방 확인은 자리 코드(RoomCodeGate, /teacher/codes 에서 출력). 코드를 넣기 전에는 시작하지 못한다.
//   ▸ 교사용 방(0번)은 이 PC 가 테스트 모드일 때만 열린다(시연). 자리 코드 없이 시작하고, 서버는 테스트 모드
//     쿠키로 확인해 채점만 돌려준다: 순위표에는 남지 않는다(app/api/battle/route.ts).
import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useRoom, useRoomState, completedCount, TEACHER_ROOM } from "@/lib/sim";
import { useRequireRoom } from "../shared";
import { StationShell } from "../stationShell";
import { RoomCodeGate } from "./RoomCodeGate";
import { aiLabelText } from "../displayMaps";
import { setRoomToken, useRoomToken } from "@/lib/roomToken";
import { useTestMode } from "@/lib/testMode";
import { eduConfigured } from "@/lib/eduSupabase";
import { OUT_OF_SCOPE_NOTE, TASK_DEFS, judgementLabel } from "@/lib/leafModelConstants";
import { EXAM_POINTS, score100, type ExamMark, type ExamMode } from "@/lib/examScore";
import { useLang, type Lang } from "@/lib/lang";
import { BATTLE_OUT_OF_SCOPE, BATTLE_PHOTOS, fetchBattle, postBattle, rankOf, sortBattle, type BattleMax, type BattleResult, type BattleRow } from "./battleApi";
import { Circle, Play, RotateCcw, Swords, Triangle, Trophy, X } from "lucide-react";

const MODES: ExamMode[] = ["leaf", "ripeness"];
const STEP_MS = 350; // 한 장씩 판정이 뜨는 게 보이게(19장이면 7초쯤)
const POLL_MS = 10_000;

type Judged = { cls: string; hold: boolean; conf: number; outOfScope: boolean; range?: [number, number] };
type Sheets = Record<ExamMode, Judged[] | null>;

const COPY = {
  ko: {
    title: "AI 성능 대결",
    info: `잎 시험지 ${BATTLE_PHOTOS.leaf.length}장 · 딸기 시험지 ${BATTLE_PHOTOS.ripeness.length}장(시험지마다 잎·딸기가 아닌 사진 ${BATTLE_OUT_OF_SCOPE}장) · 채점: 맞힘 ${EXAM_POINTS.ok}점 · 판단보류 ${EXAM_POINTS.hold}점 · 틀림 ${EXAM_POINTS.wrong}점 · 100점 만점으로 환산`,
    model: { leaf: "잎 모델", ripeness: "딸기 모델" } as Record<ExamMode, string>,
    ready: "준비됨",
    none: "없음",
    sheet: { leaf: "잎 시험지", ripeness: "딸기 시험지" } as Record<ExamMode, string>,
    start: "대결 시작",
    again: "다시 도전",
    judging: (i: number, n: number) => `판정 중 ${i} / ${n}`,
    sending: "채점 중…",
    score: (s: number, max: number) => `${score100(s, max)}점 / 100점`,
    part: (mode: ExamMode, s: number | null, max: number) => `${mode === "leaf" ? "잎" : "딸기"} ${s == null ? "-" : score100(s, max)} / 100`,
    best: "최고 점수 갱신",
    myBest: (s: number, max: number, rank: number) => `우리 방 최고 ${score100(s, max)}점 · ${rank}위`,
    notSaved: "순위표가 아직 없어 점수만 보여요.",
    teacherNotSaved: "교사용 방 점수는 순위표에 남지 않아요.",
    noModel: "STEP 2에서 잎 모델이나 딸기 모델을 학습해요.",
    needCode: "위 「자리 코드」를 넣으면 시작할 수 있어요.",
    badToken: "자리 코드를 다시 넣어요.",
    rateLimited: "잠시 뒤 다시 도전해요.",
    teacherOnly: "테스트 모드가 꺼져 있어 채점하지 못했어요. /teacher에서 테스트 모드를 다시 켜 주세요.",
    sendFail: "채점하지 못했어요. 인터넷을 확인하고 다시 도전해요.",
    serverFail: "채점 서버에 닿지 못했어요. 선생님께 알려요.",
    photoLoadFail: "시험 사진을 불러오지 못했어요. 잠시 뒤 다시 눌러요.",
    ranking: "방별 순위",
    rankingEmpty: "아직 점수를 올린 방이 없어요.",
    rankingFail: "순위를 불러오지 못했어요.",
    rank: (n: number) => `${n}위`,
    room: (n: number) => `${n}번 방`,
    photoAlt: (mode: ExamMode, i: number) => `${mode === "leaf" ? "잎" : "딸기"} 시험 사진 ${i}`,
    mark: { ok: "맞힘", hold: "판단보류", wrong: "틀림" } as Record<ExamMark, string>,
    noDb: "AI 성능 대결은 교육용 데이터베이스가 연결된 수업에서 열려요.",
    teacherRoom: "교사용 방에서는 대결하지 않아요. 테스트 모드를 켜면 시연할 수 있어요.",
    lockedTitle: "AI 성능 대결은 아직 잠겨 있어요",
    lockedBody: (done: number) => `STEP 1~4를 모두 마치면 열려요. 지금 ${done}/4`,
    lockedLink: "허브로 돌아가기 →",
    loading: "불러오는 중…",
  },
  en: {
    title: "AI performance battle",
    info: `Leaf sheet ${BATTLE_PHOTOS.leaf.length} · strawberry sheet ${BATTLE_PHOTOS.ripeness.length} (each has ${BATTLE_OUT_OF_SCOPE} photo that is neither a leaf nor a strawberry) · Scoring: correct ${EXAM_POINTS.ok} · hold ${EXAM_POINTS.hold} · wrong ${EXAM_POINTS.wrong} · scaled to 100`,
    model: { leaf: "Leaf model", ripeness: "Ripeness model" } as Record<ExamMode, string>,
    ready: "ready",
    none: "none",
    sheet: { leaf: "Leaf sheet", ripeness: "Strawberry sheet" } as Record<ExamMode, string>,
    start: "Start battle",
    again: "Try again",
    judging: (i: number, n: number) => `Judging ${i} / ${n}`,
    sending: "Scoring…",
    score: (s: number, max: number) => `${score100(s, max)} / 100 pts`,
    part: (mode: ExamMode, s: number | null, max: number) => `${mode === "leaf" ? "Leaf" : "Strawberry"} ${s == null ? "-" : score100(s, max)} / 100`,
    best: "New best",
    myBest: (s: number, max: number, rank: number) => `Our best ${score100(s, max)} pts · #${rank}`,
    notSaved: "The ranking table isn't there yet, so only your score is shown.",
    teacherNotSaved: "Teacher-room scores don't go on the ranking.",
    noModel: "Train a leaf or ripeness model in STEP 2.",
    needCode: "Enter the seat code above to start.",
    badToken: "Enter the seat code again.",
    rateLimited: "Try again in a moment.",
    teacherOnly: "Test mode is off, so it wasn't scored. Turn test mode on again in /teacher.",
    sendFail: "Couldn't score. Check the internet and try again.",
    serverFail: "Couldn't reach the scoring server. Tell your teacher.",
    photoLoadFail: "Couldn't load the test photos. Try again in a moment.",
    ranking: "Room ranking",
    rankingEmpty: "No room has posted a score yet.",
    rankingFail: "Couldn't load the ranking.",
    rank: (n: number) => `#${n}`,
    room: (n: number) => `Room ${n}`,
    photoAlt: (mode: ExamMode, i: number) => `${mode === "leaf" ? "Leaf" : "Strawberry"} test photo ${i}`,
    mark: { ok: "Correct", hold: "Hold", wrong: "Wrong" } as Record<ExamMark, string>,
    noDb: "The AI battle opens in classes connected to the education database.",
    teacherRoom: "The teacher room doesn't battle. Turn test mode on to demo it.",
    lockedTitle: "The AI battle is still locked",
    lockedBody: (done: number) => `It opens after STEP 1-4. Now ${done}/4`,
    lockedLink: "Back to the hub →",
    loading: "Loading…",
  },
} as const;
type C = (typeof COPY)[Lang];
// 오류는 문구 대신 키로 둔다 — 도중에 언어를 바꿔도 지금 언어로 보인다(태윤 L7)
type ErrKey = "badToken" | "rateLimited" | "teacherOnly" | "sendFail" | "serverFail" | "photoLoadFail" | "noModel";

const MARK_TONE: Record<ExamMark, string> = { ok: "text-g1", hold: "text-orange", wrong: "text-red" };
const MARK_CARD: Record<ExamMark, string> = {
  ok: "border-g1/25 bg-g5/70",
  hold: "border-orange/30 bg-orange/5",
  wrong: "border-red/25 bg-red/5",
};
const MARK_ICON = { ok: Circle, hold: Triangle, wrong: X };

// 판정 이름은 공통 시험·⑧ 진단과 같다(「병해 의심」, 구간 「반쯤 익음~다 익음 사이」, 신뢰도 상한 99.9%)
const judgedText = (mode: ExamMode, j: Judged, lang: Lang) => {
  const names = TASK_DEFS[mode].classes.map((x) => x.name);
  const idx = TASK_DEFS[mode].classes.findIndex((x) => x.key === j.cls);
  const label = aiLabelText(
    judgementLabel({ classIdx: idx, className: names[idx] ?? j.cls, hold: j.hold, range: j.range, outOfScope: j.outOfScope }, mode === "ripeness", names),
    lang
  );
  return j.hold ? label : `${label} ${j.conf}%`;
};

function Battle({ room, c, lang }: { room: string; c: C; lang: Lang }) {
  const token = useRoomToken(room);
  const teacher = room === TEACHER_ROOM; // 자리 코드 없이 시작한다(테스트 모드일 때만 이 화면이 열린다)
  const canStart = teacher || !!token;
  const [models, setModels] = useState<Record<ExamMode, boolean> | null>(null);
  const [sheets, setSheets] = useState<Sheets | null>(null);
  const [running, setRunning] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<BattleResult | null>(null);
  const [error, setError] = useState<ErrKey | null>(null);
  const [board, setBoard] = useState<{ rows: BattleRow[]; max: BattleMax; missing: boolean } | null>(null);
  const [boardFail, setBoardFail] = useState(false); // 아직 한 번도 순위를 못 읽었다(읽은 뒤의 실패는 지난 순위를 그대로 둔다)

  useEffect(() => {
    let alive = true;
    import("@/lib/trainer")
      .then((t) => {
        if (alive) setModels({ leaf: !!t.getMeta(room, "leaf"), ripeness: !!t.getMeta(room, "ripeness") });
        t.loadExtractor().catch(() => undefined); // 시작을 누르기 전에 특징 추출기를 받아 둔다
      })
      .catch(() => alive && setModels({ leaf: false, ripeness: false }));
    return () => {
      alive = false;
    };
  }, [room]);

  // 순위표는 10초마다, 그리고 채점이 끝나면 바로(poke) 다시 읽는다
  const [poke, setPoke] = useState(0);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const b = await fetchBattle();
      if (!alive) return;
      if (b) setBoard(b);
      setBoardFail(!b);
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [poke]);

  const send = async (out: Sheets, tok: string | null) => {
    setSending(true);
    const strip = (list: Judged[] | null) => list?.map(({ cls, hold }) => ({ cls, hold })) ?? null;
    const r = await postBattle({ room: Number(room), token: tok, leaf: strip(out.leaf), ripeness: strip(out.ripeness) });
    setSending(false);
    if (!r.ok) {
      if (r.error === "BAD_TOKEN") setRoomToken(room, null);
      // 학생 쪽 인터넷이 끊긴 것(요청 자체 실패)만 인터넷을 확인하라고 하고, 서버가 답한 실패(5xx 등)는 선생님께 알리게 한다
      const net = r.error === "NETWORK" || !navigator.onLine;
      return setError(
        r.error === "BAD_TOKEN" ? "badToken" : r.error === "RATE_LIMITED" ? "rateLimited" : r.error === "TEACHER_ONLY" ? "teacherOnly" : net ? "sendFail" : "serverFail"
      );
    }
    setResult(r.data);
    setPoke((n) => n + 1);
  };

  const run = async () => {
    if (!canStart) return;
    setError(null);
    setResult(null);
    setRunning(true);
    const out: Sheets = { leaf: null, ripeness: null };
    setSheets({ ...out });
    try {
      const t = await import("@/lib/trainer");
      for (const mode of MODES) {
        const loaded = await t.loadHead(room, mode);
        if (!loaded) continue;
        const classes = TASK_DEFS[mode].classes;
        const list: Judged[] = (out[mode] = []);
        for (const url of BATTLE_PHOTOS[mode]) {
          const p = await t.predictImage(loaded.head, t.snapshotToCanvas(await t.loadImageEl(url)), loaded.meta.classNames);
          list.push({ cls: classes[p.classIdx].key, hold: p.hold, conf: p.confidence, outOfScope: !!p.outOfScope, ...(p.range && { range: p.range }) });
          setSheets({ ...out, [mode]: [...list] });
          await new Promise((r) => setTimeout(r, STEP_MS));
        }
      }
    } catch {
      setRunning(false);
      setSheets(null);
      return setError("photoLoadFail");
    }
    setRunning(false);
    if (!out.leaf && !out.ripeness) {
      setSheets(null);
      setModels({ leaf: false, ripeness: false });
      return setError("noModel");
    }
    await send(out, token);
  };

  const hasModel = !!models && (models.leaf || models.ripeness);
  const busy = running || sending;
  const total = MODES.reduce((s, m) => s + (models?.[m] ? BATTLE_PHOTOS[m].length : 0), 0);
  const done = MODES.reduce((s, m) => s + (sheets?.[m]?.length ?? 0), 0);
  const rows = board?.rows ?? [];
  const mine = rows.find((r) => r.room === Number(room));
  const max = result?.max ?? board?.max;
  const maxSum = max ? max.leaf + max.ripeness : 0; // 190점 만점: 화면은 100점으로 환산해 보인다
  const activeMode = running ? MODES.find((m) => models?.[m] && (sheets?.[m]?.length ?? 0) < BATTLE_PHOTOS[m].length) : undefined;
  const scoreText = result ? c.score(result.score, maxSum).split("/") : [];

  return (
    <>
      <section className="mt-8 min-w-0 break-keep rounded-3xl bg-bg-card p-5 shadow-sm sm:p-8">
        <div className="flex flex-col gap-5 rounded-2xl border border-brd bg-bg-main p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            {MODES.map((m) => (
              <span
                key={m}
                className={`rounded-full px-3.5 py-1.5 text-sm font-extrabold ${models?.[m] ? "bg-g5 text-g1" : "bg-bg-main text-txt3"}`}
              >
                {c.model[m]} · {models ? (models[m] ? c.ready : c.none) : "…"}
              </span>
            ))}
          </div>
          <div className="flex min-w-0 flex-col gap-3 sm:items-end">
            <button
              type="button"
              onClick={run}
              disabled={!canStart || !hasModel || busy}
              className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-g1 px-8 py-3.5 text-lg font-extrabold text-bg-card hover:bg-g2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 motion-safe:transition motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
            >
              {result ? <RotateCcw className="h-4 w-4" /> : <Play className="h-4 w-4" />} {result ? c.again : c.start}
            </button>
            {running && (
              <div className="w-full min-w-0 sm:w-52">
                <p className="text-base font-extrabold tabular-nums text-g1">{c.judging(done, total)}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-g1/10">
                  <div className="h-full rounded-full bg-g2 motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
                </div>
              </div>
            )}
            {sending && <p className="text-sm font-bold text-txt2">{c.sending}</p>}
            {!canStart && !busy && <p className="text-sm font-bold text-orange">{c.needCode}</p>}
            {models && !hasModel && <p className="text-sm font-bold text-orange">{c.noModel}</p>}
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm font-bold text-red">
            {c[error]}
          </p>
        )}
        {result && (
          <div role="status" className="mt-6 rounded-2xl border border-g1/15 bg-g5 p-5 text-center sm:p-7">
            <div className="font-mono font-extrabold tabular-nums tracking-tight text-g1">
              <span className="text-[clamp(2.5rem,10vw,5.5rem)] leading-tight">{scoreText[0]}</span>
              <span className="whitespace-nowrap text-xl text-g1/60 sm:text-3xl">/{scoreText[1]}</span>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-3 border-t border-g1/15 pt-4">
              <span className="text-base font-bold text-g1">
                {/* 점수 하나는 꺾지 않고 「·」 뒤에서만 줄을 바꾼다(375px 에서 「100」만 홀로 내려가지 않게) */}
                {MODES.map((m, i) => (
                  <Fragment key={m}>
                    {i > 0 && " · "}
                    <span className="whitespace-nowrap">{c.part(m, result[m]?.score ?? null, result.max[m])}</span>
                  </Fragment>
                ))}
              </span>
              {result.best && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-g1 px-3 py-1 text-sm font-extrabold text-bg-card">
                  <Trophy className="h-4 w-4" /> {c.best}
                </span>
              )}
              {mine && <span className="text-base font-bold text-txt2">{c.myBest(mine.score, maxSum, rankOf(rows, mine.score))}</span>}
              {!result.saved && <span className="text-sm font-bold text-txt2">{teacher ? c.teacherNotSaved : c.notSaved}</span>}
            </div>
          </div>
        )}
        {MODES.map((mode) => (
          <div key={mode} className="mt-8">
            <h2 className="text-lg font-extrabold">{c.sheet[mode]}</h2>
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {BATTLE_PHOTOS[mode].map((src, i) => {
                const j = sheets?.[mode]?.[i];
                const mark = result?.[mode]?.marks[i];
                const MarkIcon = mark ? MARK_ICON[mark] : null;
                const active = activeMode === mode && i === (sheets?.[mode]?.length ?? 0);
                return (
                  <li key={src} className={`relative flex min-w-0 flex-col rounded-2xl border p-2 motion-safe:transition-colors motion-safe:duration-300 sm:p-3 ${active ? "border-g2 bg-g5 ring-2 ring-g2/30" : mark ? MARK_CARD[mark] : "border-brd bg-bg-main"}`}>
                    {active && <span className="pointer-events-none absolute -inset-px rounded-2xl border-2 border-g2/60 motion-safe:animate-pulse" />}
                    {/* 224px 정적 사진이라 next/image 최적화가 필요 없다 */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={c.photoAlt(mode, i + 1)} className={`aspect-square w-full rounded-lg object-cover motion-safe:transition-opacity motion-safe:duration-300 ${j ? "opacity-100" : "opacity-60"}`} />
                    <p className="mt-3 min-h-[1.5em] text-sm font-medium leading-relaxed text-txt2">
                      {j ? <span className="block motion-safe:animate-[fadeIn_220ms_ease-out]">{judgedText(mode, j, lang)}</span> : " "}
                      {j?.outOfScope && <span className="mt-1 block text-xs text-txt3">{OUT_OF_SCOPE_NOTE[lang]}</span>}
                    </p>
                    {mark && MarkIcon && (
                      <p className={`mt-2 flex items-center gap-1.5 border-t border-current/15 pt-2 text-base font-extrabold motion-safe:animate-[fadeIn_220ms_ease-out] ${MARK_TONE[mark]}`}>
                        <MarkIcon className="h-5 w-5 shrink-0" /> {c.mark[mark]}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      <section className="mt-8 min-w-0 break-keep rounded-3xl bg-bg-card p-5 shadow-sm sm:p-8">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-extrabold">
          <Trophy className="h-5 w-5 text-g1" /> {c.ranking}
        </h2>
        {rows.length === 0 ? (
          <p className="text-sm text-txt2">{board ? c.rankingEmpty : boardFail ? c.rankingFail : c.loading}</p>
        ) : (
          <ol className="grid gap-2">
            {sortBattle(rows).map((r) => {
              const me = r.room === Number(room);
              const rank = rankOf(rows, r.score);
              return (
                <li
                  key={r.room}
                  className={`grid grid-cols-[max-content_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl border px-3 py-3.5 text-sm font-extrabold tabular-nums sm:gap-x-5 sm:px-4 sm:text-base ${me ? "border-g1 bg-g1 text-bg-card" : rank === 1 ? "border-g2/40 bg-g5 text-g1" : "border-transparent bg-bg-main text-txt"}`}
                >
                  <span className="min-w-8 whitespace-nowrap sm:min-w-12">{c.rank(rank)}</span>
                  <span>{c.room(r.room)}</span>
                  <span className="whitespace-nowrap font-mono text-xs sm:text-base">{max ? c.score(r.score, maxSum) : r.score}</span>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </>
  );
}

export default function BattlePage() {
  const lang = useLang();
  const c = COPY[lang];
  const [room] = useRoom();
  useRequireRoom(); // 방 미배정이면 진입 화면(/control)으로
  const state = useRoomState(room);
  const done = completedCount(state);
  const testMode = useTestMode();
  // 하이드레이션 첫 커밋은 저장된 진행 대신 빈 상태(0/4)일 수 있어 마운트 뒤에만 잠금을 판단한다
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 하이드레이션 완료 후에만 저장된 진행 상태를 믿을 수 있다
  useEffect(() => setMounted(true), []);
  const locked = mounted && !testMode && done < 4;
  const open = eduConfigured() && (room !== TEACHER_ROOM || testMode);

  return (
    <StationShell room={room} state={state}>
      {!mounted || !room ? (
        <p role="status" className="py-10 text-center text-txt3">{c.loading}</p>
      ) : locked ? (
        <div className="rounded-3xl bg-bg-card p-7 shadow-sm">
          <h1 className="mb-1.5 text-2xl font-extrabold">{c.lockedTitle}</h1>
          <p className="mb-4 text-sm leading-relaxed text-txt2">{c.lockedBody(done)}</p>
          <Link href="/control" className="inline-flex items-center rounded-xl bg-g1 px-4 py-2 text-sm font-extrabold text-white">
            {c.lockedLink}
          </Link>
        </div>
      ) : (
        <>
          <div className="rounded-3xl bg-bg-card p-7 shadow-sm">
            <h1 className="mb-1.5 flex items-center gap-2 text-2xl font-extrabold">
              <Swords className="h-6 w-6 text-g1" /> {c.title}
            </h1>
            <p className="text-sm leading-relaxed text-txt2">{open ? c.info : room === TEACHER_ROOM && eduConfigured() ? c.teacherRoom : c.noDb}</p>
          </div>
          {open && (
            <>
              {room !== TEACHER_ROOM && <RoomCodeGate room={room} />}
              <Battle room={room} c={c} lang={lang} />
            </>
          )}
        </>
      )}
    </StationShell>
  );
}
