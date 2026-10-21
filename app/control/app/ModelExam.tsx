"use client";

// ━━━ 캡스톤 ③ AI 공통 시험 ━━━
//   선생님이 /teacher 에서 낸 사진 4~10장을 STEP 2 에서 학습한 내 모델로 판정해 답안을 낸다.
//   ▸ 모델은 STEP 4 와 같은 방식으로 이 PC(IndexedDB)에서 불러온다. 판단보류·학습 범위 밖도 그대로.
//   ▸ 정답은 서버만 안다. 답안은 한 번만 내고, 점수와 정답은 선생님이 마감한 뒤에만 받는다
//     (내자마자 점수를 주면 다른 방 번호로 이것저것 내 보며 정답을 알아낼 수 있다).
//   ▸ 답안에는 자리 코드로 받은 방 토큰(lib/roomToken.ts)을 붙인다 — 코드를 넣기 전에는 시작하지 못한다.
//   ▸ 낸 판정·결과는 방별 localStorage(dg_exam:<방>)에 두어 새로 고쳐도 그대로 보인다.
import { useEffect, useMemo, useRef, useState } from "react";
import { TASK_DEFS, judgementLabel, type TaskKey } from "@/lib/leafModelConstants";
import { aiLabelText } from "../displayMaps";
import {
  eduConfigured, fetchChallengeMeta, fetchChallengePhotos, callChallengeApi, type ChallengeMeta,
} from "@/lib/eduSupabase";
// TEACHER_ROOM: 0번 방 없앤 뒤(2026-10-21, lib/sim isRoomId) 닿지 않는 분기, 무해해 남김
import { safeGet, safeRemove, safeSet, TEACHER_ROOM } from "@/lib/sim";
import { roomToken, setRoomToken, useRoomToken } from "@/lib/roomToken";
import { useLang, type Lang } from "@/lib/lang";
import { EXAM_POINTS, type ExamMark, type ExamPred } from "@/lib/examScore";
import { Circle, ClipboardCheck, Play, Send, Triangle, X } from "lucide-react";

const POLL_MS = 10_000;
const STEP_MS = 500; // 한 장씩 판정되는 게 보이게

// range: 익음 구간 판정(화면 이름만 ⑧ 진단과 같게 쓰고, 채점은 hold 그대로 판단보류)
type Judged = ExamPred & { conf: number; outOfScope: boolean; range?: [number, number] };
type Result = { score: number; correct: number; held: number; wrong: number; marks: ExamMark[]; answers: string[] };
type Saved = { id: number; judged: Judged[]; submitted: boolean; result: Result | null };
const storeKey = (room: string) => `dg_exam:${room}`;

function readSaved(room: string, id: number | undefined): Saved | null {
  if (id === undefined) return null;
  try {
    const s = JSON.parse(safeGet(storeKey(room)) ?? "null") as Saved | null;
    return s && s.id === id ? { ...s, submitted: s.submitted ?? !!s.result } : null;
  } catch {
    return null;
  }
}

// 내 모델의 판정 이름 — ⑧ 진단·STEP 4 와 같다(「병해 의심」, 구간 「반쯤 익음~다 익음 사이」, 신뢰도 상한 99.9%)
const judgedText = (mode: TaskKey, j: Judged, lang: Lang) => {
  const classes = TASK_DEFS[mode].classes;
  const idx = classes.findIndex((x) => x.key === j.cls);
  const names = classes.map((x) => x.name);
  const label = aiLabelText(
    judgementLabel({ classIdx: idx, className: names[idx] ?? j.cls, hold: j.hold, range: j.range, outOfScope: j.outOfScope }, mode === "ripeness", names),
    lang
  );
  return j.hold ? label : `${label} ${j.conf}%`;
};

const className = (mode: TaskKey, key: string, lang: Lang) => {
  const c = TASK_DEFS[mode].classes.find((x) => x.key === key);
  return c ? (lang === "en" ? c.nameEn : c.name) : key;
};

const COPY = {
  ko: {
    title: "③ AI 공통 시험",
    noDb: "공통 시험은 교육용 데이터베이스가 연결된 수업에서 열려요.",
    none: "선생님이 시험을 내면 여기서 열려요.",
    teacherRoom: "교사용 방에서는 답안을 내지 않아요.",
    info: (n: number, mode: TaskKey, short: boolean) =>
      `사진 ${n}장 · ${mode === "leaf" ? "잎 모드" : "딸기 익음 모드"} · 맞힘 ${EXAM_POINTS.ok}점 · 판단보류 ${EXAM_POINTS.hold}점 · 틀림 ${EXAM_POINTS.wrong}점` +
      (short ? "" : " · 답안은 한 번만 내고, 점수는 선생님이 마감하면 나와요."),
    start: "시험 시작",
    resend: "답안 다시 보내기",
    judging: (i: number, n: number) => `판정 중 ${i} / ${n}`,
    sending: "답안 보내는 중…",
    noModel: "STEP 2 모델이 없어요. STEP 2에서 학습과 평가를 마쳐요.",
    wrongMode: (exam: TaskKey) =>
      `이 시험은 ${exam === "leaf" ? "잎 모드" : "딸기 익음 모드"} 모델용이에요. 내 모델은 다른 모드예요.`,
    closed: "시험이 마감됐거나 새 시험이 나와 답안을 받지 않아요.",
    newExam: "새 시험이 나왔어요. 「시험 시작」을 다시 눌러요.",
    needCode: "위 「자리 코드」를 넣으면 시작할 수 있어요.",
    badToken: "자리 코드를 다시 넣어요.",
    pending: "답안을 냈어요. 선생님이 시험을 마감하면 점수와 정답이 나와요.",
    closedNoAnswer: "시험이 마감됐어요.",
    sendFail: "답안을 보내지 못했어요. 인터넷을 확인하고 다시 보내요.",
    photoLoadFail: "시험 사진을 불러오지 못했어요. 잠시 뒤 다시 눌러요.",
    score: (s: number, max: number) => `${s}점 / ${max}점`,
    counts: (a: number, b: number, c: number) => `맞힘 ${a} · 판단보류 ${b} · 틀림 ${c}`,
    photoAlt: (i: number) => `시험 사진 ${i}`,
    mark: { ok: "맞힘", hold: "판단보류", wrong: "틀림" } as Record<ExamMark, string>,
    answer: (a: string) => `정답 ${a}`,
  },
  en: {
    title: "3 Common AI test",
    noDb: "The common test opens in classes connected to the education database.",
    none: "It opens here once the teacher sets a test.",
    teacherRoom: "The teacher room doesn't submit answers.",
    info: (n: number, mode: TaskKey, short: boolean) =>
      `${n} photos · ${mode === "leaf" ? "leaf mode" : "ripeness mode"} · correct ${EXAM_POINTS.ok} · hold ${EXAM_POINTS.hold} · wrong ${EXAM_POINTS.wrong}` +
      (short ? "" : " · one submission; scores appear when the teacher closes the test."),
    start: "Start test",
    resend: "Send answers again",
    judging: (i: number, n: number) => `Judging ${i} / ${n}`,
    sending: "Sending answers…",
    noModel: "No STEP 2 model. Finish training and evaluation in STEP 2.",
    wrongMode: (exam: TaskKey) =>
      `This test is for ${exam === "leaf" ? "leaf-mode" : "ripeness-mode"} models. Your model is in the other mode.`,
    closed: "The test is closed or a new one was set, so answers aren't accepted.",
    newExam: "A new test was set. Press Start test again.",
    needCode: "Enter the seat code above to start.",
    badToken: "Enter the seat code again.",
    pending: "Answers sent. Your score and the answers appear when the teacher closes the test.",
    closedNoAnswer: "The test is closed.",
    sendFail: "Couldn't send your answers. Check the internet and send again.",
    photoLoadFail: "Couldn't load the test photos. Try again in a moment.",
    score: (s: number, max: number) => `${s} / ${max} pts`,
    counts: (a: number, b: number, c: number) => `correct ${a} · hold ${b} · wrong ${c}`,
    photoAlt: (i: number) => `Test photo ${i}`,
    mark: { ok: "Correct", hold: "Hold", wrong: "Wrong" } as Record<ExamMark, string>,
    answer: (a: string) => `Answer: ${a}`,
  },
} as const;

const MARK_TONE: Record<ExamMark, string> = { ok: "text-g1", hold: "text-orange", wrong: "text-red" };

const MARK_ICON = { ok: Circle, hold: Triangle, wrong: X };

export function ModelExam({ room }: { room: string }) {
  const lang = useLang();
  const c = COPY[lang];
  const configured = eduConfigured() && room !== TEACHER_ROOM; // 교사용 방은 시험 표를 읽지도 않는다
  const [meta, setMeta] = useState<ChallengeMeta | null | undefined>(undefined);
  const [photos, setPhotos] = useState<{ id: number; list: string[] } | null>(null);
  const [version, setVersion] = useState(0); // localStorage 저장분을 다시 읽게 하는 신호
  const [judging, setJudging] = useState<Judged[] | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = useRoomToken(room);
  const metaKey = useRef<string | undefined>(undefined);
  const photosId = useRef<number | null>(null);
  const refresh = useRef<(() => Promise<void>) | null>(null); // 폴링을 기다리지 않고 시험 정보를 바로 다시 읽는다

  const persist = (s: Saved) => {
    safeSet(storeKey(room), JSON.stringify(s));
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    if (!configured) return;
    let alive = true;
    const tick = async () => {
      const m = await fetchChallengeMeta();
      if (!alive || m === undefined) return;
      const key = m ? `${m.id}:${m.closed_at ?? ""}` : "";
      if (key !== metaKey.current) {
        if (m?.id !== Number(metaKey.current?.split(":")[0])) setError(null); // 새 시험이면 앞 시험 안내를 걷는다
        metaKey.current = key;
        setMeta(m);
      }
      if (!m) return;
      // 사진은 시험이 바뀌었을 때, 그리고 받기에 실패했으면 다음 폴링에 다시(시작 버튼이 막힌 채 남지 않게)
      if (photosId.current !== m.id) {
        const list = await fetchChallengePhotos(m.id);
        if (alive && list) {
          photosId.current = m.id;
          setPhotos({ id: m.id, list });
        }
      }
      // 마감됐고 이 PC가 낸 답안이 있으면 점수와 정답을 받아 온다
      const s = readSaved(room, m.id);
      const tok = roomToken(room);
      // 마감 전인데 서버 답안 목록에 이 방이 없으면 선생님이 「방 기록 비우기」로 지운 것이다 —
      //   이 PC 기록도 지워 다시 응시하게 한다(status 는 마감 전에는 방 번호만 준다).
      if (!m.closed_at && s?.submitted) {
        const r = await callChallengeApi<{ closed: boolean; rooms: number[] }>({ action: "status", challengeId: m.id });
        if (!alive) return;
        if (r.ok && !r.data.closed && !r.data.rooms.includes(Number(room))) {
          safeRemove(storeKey(room));
          setVersion((v) => v + 1);
        }
      }
      if (m.closed_at && s?.submitted && !s.result && tok) {
        const r = await callChallengeApi<Result & { none?: boolean }>({
          action: "mine", room: Number(room), challengeId: m.id, token: tok,
        });
        if (!alive) return;
        if (r.ok && !r.data.none) {
          safeSet(storeKey(room), JSON.stringify({ ...s, result: r.data }));
          setVersion((v) => v + 1);
        } else if (r.ok) {
          // 마감 뒤 「방 기록 비우기」로 지워진 답안: 이 PC 기록도 지운다. 남기면 「마감하면 나와요」를 띄운 채 10초마다 다시 묻는다
          safeRemove(storeKey(room));
          setVersion((v) => v + 1);
        } else if (!r.ok && r.error === "BAD_TOKEN") {
          setRoomToken(room, null);
          setError(c.badToken);
        }
      }
    };
    refresh.current = tick;
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      refresh.current = null;
      clearInterval(id);
    };
  }, [configured, room, c.badToken, token]);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- version 은 저장분을 다시 읽으라는 신호다
  const saved = useMemo(() => readSaved(room, meta?.id), [room, meta?.id, version]);
  const list = photos && meta && photos.id === meta.id ? photos.list : null;

  const send = async (id: number, judged: Judged[]) => {
    if (!token) return setError(c.badToken);
    setSending(true);
    const r = await callChallengeApi<{ submitted: boolean }>({
      action: "submit",
      room: Number(room),
      challengeId: id,
      token,
      preds: judged.map(({ cls, hold }) => ({ cls, hold })),
    });
    setSending(false);
    if (!r.ok && r.error === "BAD_TOKEN") setRoomToken(room, null);
    if (!r.ok && r.error === "CLOSED") {
      // 판정하는 사이 선생님이 새 시험을 냈으면 바로 갈아탄다: 옛 시험으로 다시 보내도 계속 거절돼 「다시 보내기」를 남기지 않는다
      await refresh.current?.();
      const now = Number(metaKey.current?.split(":")[0]);
      return setError(now && now !== id ? c.newExam : c.closed);
    }
    if (!r.ok) return setError(r.error === "BAD_TOKEN" ? c.badToken : c.sendFail);
    persist({ id, judged, submitted: true, result: null });
  };

  const start = async () => {
    if (!meta || !list) return;
    setError(null);
    const t = await import("@/lib/trainer");
    const loaded = await t.loadHead(room);
    if (!loaded) return setError(c.noModel);
    if ((loaded.meta.task ?? "leaf") !== meta.mode) return setError(c.wrongMode(meta.mode));
    const classes = TASK_DEFS[meta.mode].classes;
    const out: Judged[] = [];
    setJudging(out);
    try {
      for (const url of list) {
        const canvas = t.snapshotToCanvas(await t.loadImageEl(url));
        const p = await t.predictImage(loaded.head, canvas, loaded.meta.classNames);
        out.push({ cls: classes[p.classIdx].key, hold: p.hold, conf: p.confidence, outOfScope: !!p.outOfScope, ...(p.range && { range: p.range }) });
        setJudging([...out]);
        await new Promise((r) => setTimeout(r, STEP_MS));
      }
    } catch {
      setJudging(null);
      return setError(c.photoLoadFail);
    }
    persist({ id: meta.id, judged: out, submitted: false, result: null });
    setJudging(null);
    await send(meta.id, out);
  };

  const judged = judging ?? saved?.judged ?? null;
  const result = saved?.result ?? null;
  const submitted = !!saved?.submitted;
  const closed = !!meta?.closed_at;
  const busy = judging !== null || sending;
  const mode = meta?.mode ?? "leaf";

  return (
    <section className="mt-8 min-w-0 break-keep rounded-3xl bg-bg-card p-5 shadow-sm sm:p-8">
      <h2 className="mb-1.5 flex items-center gap-2 text-xl font-extrabold">
        <ClipboardCheck className="h-5 w-5 text-g1" /> {c.title}
      </h2>
      {!configured ? (
        <p className="text-sm text-txt2 leading-relaxed">{room === TEACHER_ROOM && eduConfigured() ? c.teacherRoom : c.noDb}</p>
      ) : !meta ? (
        <p className="text-sm text-txt2 leading-relaxed">{c.none}</p>
      ) : (
        <>
          <div className="mt-5 rounded-2xl border border-brd bg-bg-main p-4 sm:p-5">
            {/* 사진을 받기 전에는 그리지 않는다: 「사진 0장」이 시험 사진이 없다는 뜻으로 읽힌다. 답안을 낸 뒤·마감 뒤에는 뒷부분을 뺀다(아래 상자·「시험이 마감됐어요」와 겹친다) */}
            {list && <p className="text-base text-txt2 leading-relaxed">{c.info(list.length, mode, !!result || submitted || closed)}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3 empty:hidden">
              {!judged && !closed && (
                <button
                  type="button"
                  onClick={start}
                  disabled={!list || busy || !token}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-g1 px-5 py-2.5 text-base font-extrabold text-bg-card transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Play className="h-4 w-4" /> {c.start}
                </button>
              )}
              {judged && !judging && !submitted && !closed && (
                <button
                  type="button"
                  onClick={() => meta && send(meta.id, judged)}
                  disabled={sending || !token}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-g1 px-5 py-2.5 text-base font-extrabold text-bg-card transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send className="h-4 w-4" /> {c.resend}
                </button>
              )}
              {judging && list && <p className="text-base font-extrabold text-g1">{c.judging(judging.length, list.length)}</p>}
              {sending && <p className="text-sm font-bold text-txt2">{c.sending}</p>}
              {closed && !submitted && <p className="text-base font-bold text-txt2">{c.closedNoAnswer}</p>}
              {!token && !closed && !submitted && !busy && <p className="text-sm font-bold text-orange">{c.needCode}</p>}
            </div>
          </div>
          {error && !(token && error === c.badToken) && (
            <p role="alert" className="mt-3 text-sm font-bold text-red">
              {error}
            </p>
          )}
          {submitted && !result && !error && (
            <p role="status" className="mt-6 rounded-2xl bg-g5 p-5 text-base font-bold text-g1 sm:p-6">
              {c.pending}
            </p>
          )}
          {result && list && (
            <div role="status" className="mt-6 flex flex-wrap items-baseline gap-x-6 gap-y-3 rounded-2xl bg-g5 p-5 sm:p-7">
              <span className="font-mono text-[clamp(1.5rem,7.5vw,2.25rem)] font-extrabold tracking-tight text-g1 sm:text-6xl">{c.score(result.score, list.length * EXAM_POINTS.ok)}</span>
              <span className="text-base font-bold text-g1">{c.counts(result.correct, result.held, result.wrong)}</span>
            </div>
          )}
          {list && (
            <ul className="mt-6 flex flex-wrap justify-center gap-3 sm:gap-4">
              {list.map((src, i) => {
                const j = judged?.[i];
                const mark = result?.marks[i];
                const MarkIcon = mark ? MARK_ICON[mark] : null;
                return (
                  // 카드는 같은 폭(grow 없음): 덜 찬 마지막 줄은 가운데에 모인다(전자칠판과 같은 규칙). 4장은 sm 에서 2+2
                  <li key={i} className={`flex min-w-0 basis-[calc((100%-0.75rem)/2)] flex-col rounded-2xl border border-brd bg-bg-main p-2 sm:p-3 ${list.length === 4 ? "sm:basis-[calc((100%-1rem)/2)]" : "sm:basis-[calc((100%-2rem)/3)]"} ${list.length <= 4 || list.length === 7 || list.length === 8 ? "lg:basis-[calc((100%-3rem)/4)]" : list.length === 6 ? "lg:basis-[calc((100%-2rem)/3)]" : "lg:basis-[calc((100%-4rem)/5)]"}`}>
                    {/* data URL 이라 next/image 최적화가 필요 없다 */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={c.photoAlt(i + 1)} className="aspect-square w-full rounded-lg object-cover" />
                    <p className="mt-3 text-sm font-medium leading-relaxed text-txt2">
                      {j ? judgedText(mode, j, lang) : " "}
                    </p>
                    {mark && result && (
                      <p className="mt-3 order-1 border-t border-brd pt-3 leading-relaxed">
                        <span className={`flex items-center gap-1.5 text-lg font-extrabold break-keep ${MARK_TONE[mark]}`}>
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                            {MarkIcon && <MarkIcon className="h-5 w-5" />}
                          </span>
                          {c.mark[mark]}
                        </span>
                        <span className="mt-1 block text-sm text-txt2">{c.answer(className(mode, result.answers[i], lang))}</span>
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
