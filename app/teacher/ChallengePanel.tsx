"use client";

// ━━━ 선생님 화면 · 캡스톤 ③ AI 공통 시험 ━━━
//   위: 전자칠판에 띄우는 현황 — 진행 중에는 답안 낸 방 번호와 사진만, 마감하면 순위·정답·사진별 맞힘 수.
//   아래: 「선생님 도구」(접힘) — 시험 내기 · 마감하고 정답 공개 · 방 기록 비우기. 모두 초기화 PIN.
//   ▸ 정답은 마감 전에는 이 화면에도 나오지 않는다. 출제한 PC를 그대로 칠판에 띄워도 안전하다
//     (예전에는 출제 PC에 정답을 적어 두고 사진 아래에 바로 보여 줬다).
//   ▸ 사진은 올리는 순간 224×224 정사각형 JPEG 로 줄인다 — 모델이 보는 크기와 같고 한 장 15KB 안팎.
import { useEffect, useRef, useState } from "react";
import { TASK_DEFS, type TaskKey } from "@/lib/leafModelConstants";
import {
  callChallengeApi, challengeAvailable, fetchChallengeMeta, fetchChallengePhotos, type ChallengeMeta,
} from "@/lib/eduSupabase";
import { ROOMS } from "@/lib/sim";
import { fmtTime, useLang, type Lang } from "@/lib/lang";
import { EXAM_MAX_PHOTOS, EXAM_MIN_PHOTOS, EXAM_POINTS } from "@/lib/examScore";
import { ClipboardCheck, ExternalLink, ImagePlus, X } from "lucide-react";

const POLL_MS = 10_000;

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

// 사진 4~10장: 모든 카드가 같은 폭, 덜 찬 마지막 줄은 ul 의 justify-center 로 가운데(전자칠판과 같은 규칙).
//   grow 를 쓰면 마지막 줄 카드만 남는 폭을 다 차지해 사진 한 장이 화면만큼 커졌다
const basisFor = (n: number) =>
  `basis-[calc((100%-0.75rem)/2)] ${n === 4 ? "sm:basis-[calc((100%-2.25rem)/4)]" : "sm:basis-[calc((100%-1.5rem)/3)]"} ${
    n <= 4 || n === 7 || n === 8 ? "lg:basis-[calc((100%-2.25rem)/4)]" : n === 6 ? "lg:basis-[calc((100%-1.5rem)/3)]" : "lg:basis-[calc((100%-3rem)/5)]"
  }`;

/** 새 탭으로 여는 링크 표시: 화살표 글자 대신 아이콘, 읽어 주는 이름은 글자로 */
export const NewTab = ({ lang }: { lang: Lang }) => (
  <>
    <ExternalLink aria-hidden="true" className="h-4 w-4 shrink-0" />
    <span className="sr-only">{lang === "en" ? " (new tab)" : " (새 탭)"}</span>
  </>
);

const COPY = {
  ko: {
    title: "AI 공통 시험",
    desc: `모든 방이 STEP 2 모델로 같은 사진을 판정해요. 맞힘 ${EXAM_POINTS.ok}점 · 판단보류 ${EXAM_POINTS.hold}점 · 틀림 ${EXAM_POINTS.wrong}점, 방마다 한 번만 내요. 점수와 정답은 마감하면 공개돼요.`,
    stateOpen: "진행 중",
    stateClosed: "마감 · 정답 공개",
    current: (n: number | null, mode: TaskKey, at: string) =>
      `${n ? `사진 ${n}장 · ` : ""}${mode === "leaf" ? "잎 모드" : "딸기 익음 모드"} · ${at}에 냄`,
    none: "아직 낸 시험이 없어요. 아래 「선생님 도구」에서 시험을 내요.",
    missing: "공통 시험 표(class_challenge)가 데이터베이스에 아직 없어요. migration-009-challenge.sql 을 실행하면 시험을 낼 수 있어요.",
    readFailed: "시험 현황을 읽지 못하고 있어요. 인터넷과 교육용 데이터베이스를 확인해 주세요. 아래는 마지막으로 받은 값이에요.",
    submitted: (n: number, total: number) => `답안 낸 방 ${n} / ${total}`,
    roomChip: (n: string, done: boolean) => `${n}번${done ? " ✓" : ""}`,
    noResults: "답안을 낸 방이 없어요.",
    thRank: "순위",
    thRoom: "방",
    thScore: "점수",
    thCounts: "맞힘 · 보류 · 틀림",
    thAt: "낸 시각",
    rank: (n: number) => `${n}위`,
    room: (n: number) => `${n}번 방`,
    score: (s: number, max: number) => `${s} / ${max}`,
    photoAlt: (i: number) => `시험 사진 ${i}`,
    photoStat: (ok: number, hold: number, wrong: number) => `맞힘 ${ok} · 보류 ${hold} · 틀림 ${wrong}`,
    answerIs: (a: string) => `정답 ${a}`,
    tools: "선생님 도구 · 시험 내기 · 마감 · 방 기록 비우기",
    board: "전자칠판 보기",
    codes: "자리 코드표",
    pin: "비밀번호",
    pinHelp: "비밀번호를 넣으면 시험 내기·마감·방 기록 비우기가 켜져요.",
    close: "시험 마감하고 정답 공개",
    confirmClose: "마감하면 더는 답안을 받지 않고, 순위와 정답이 이 화면과 학생 화면에 나와요. 마감할까요?",
    closedMsg: "마감했어요. 순위와 정답을 공개했어요.",
    newTitle: "새 시험 내기",
    mode: "모델 모드",
    leaf: "잎 모드",
    ripeness: "딸기 익음 모드",
    pick: `사진 고르기 (${EXAM_MIN_PHOTOS}~${EXAM_MAX_PHOTOS}장)`,
    answer: "정답",
    answerPick: "정답 고르기",
    remove: (i: number) => `사진 ${i} 빼기`,
    create: "시험 내기",
    creating: "내는 중…",
    notReady: "아직 낼 수 없어요: ",
    morePhotos: (n: number) => `사진 ${n}장 더`,
    unanswered: (n: number) => `정답 안 고른 사진 ${n}장`,
    // 앞 시험은 마감되지 않은 채 버려진다(마감은 최신 시험만 받는다): 낸 방의 답안은 점수를 받을 길이 없다
    // n 이 null 이면 시험 현황을 아직 못 받은 것 — 낸 방이 없다고 단정하지 않는다
    confirmReplace: (open: boolean, n: number | null) =>
      !open
        ? "새 시험을 내면 지금 시험의 순위표와 정답이 이 화면과 전자칠판에서 내려가고 다시 볼 수 없어요. 진행할까요?"
        : n === null
          ? "시험 현황을 읽지 못했어요. 이미 낸 방이 있으면 그 답안은 버려지고 점수도 공개되지 않아요. 진행할까요?"
          : n
          ? `지금 시험에 답안을 낸 ${n}개 방의 답안은 버려지고 점수도 공개되지 않아요. 그 방들은 새 시험을 다시 봐요. 진행할까요?`
          : "아직 답안을 낸 방이 없어요. 지금 시험을 버리고 새 시험을 낼까요?",
    created: "시험을 냈어요. 학생 화면 ③에 「시험 시작」이 켜져요.",
    clearTitle: "방 기록 비우기",
    clearHelp: "그 방의 시험 답안과 대결 점수를 지워요. 마감 전이면 그 방이 시험을 다시 낼 수 있어요. 마감 뒤에는 기록만 지워지고 다시 낼 수 없어요.",
    clearRoom: "비울 방",
    clearBtn: "이 방 시험 답안·대결 점수 비우기",
    confirmClear: (n: string, closed: boolean | null) =>
      `${n}번 방의 지금 시험 답안과 대결 점수를 지워요. ${closed === null ? "" : closed ? "시험이 마감돼 그 방은 다시 낼 수 없어요. " : "그 방은 시험을 다시 낼 수 있어요. "}진행할까요?`,
    cleared: (n: string) => `${n}번 방 기록을 비웠어요.`,
    photoReadFail: "읽지 못한 사진이 있어요. JPG·PNG 사진을 골라 주세요.",
    errors: {
      BAD_PIN: "비밀번호가 맞지 않아요.",
      NO_PIN: "서버에 비밀번호(EDU_RESET_PIN)가 설정되지 않아 쓸 수 없어요.",
      RATE_LIMITED: "시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.",
      TABLE_MISSING: "공통 시험 표가 데이터베이스에 아직 없어요. migration-009-challenge.sql 을 실행해 주세요.",
      NO_SERVICE_KEY: "서버에 서비스 키(EDU_SUPABASE_SERVICE_KEY)가 없어 쓸 수 없어요.",
      NOT_LATEST: "그 사이 새 시험이 나왔어요. 화면을 새로 고쳐 주세요.",
      other: "처리하지 못했어요. 인터넷과 교육용 데이터베이스를 확인해 주세요.",
    } as Record<string, string>,
  },
  en: {
    title: "Common AI test",
    desc: `Every room judges the same photos with its STEP 2 model. OK ${EXAM_POINTS.ok} · hold ${EXAM_POINTS.hold} · wrong ${EXAM_POINTS.wrong}, one submission per room. Scores and answers appear when you close the test.`,
    stateOpen: "Open",
    stateClosed: "Closed · answers shown",
    current: (n: number | null, mode: TaskKey, at: string) =>
      `${n ? `${n} photos · ` : ""}${mode === "leaf" ? "leaf mode" : "ripeness mode"} · set at ${at}`,
    none: "No test yet. Set one in Teacher tools below.",
    missing: "The common test table (class_challenge) isn't in the database yet. Run migration-009-challenge.sql to set tests.",
    readFailed: "Can't read the test status. Check the internet and the practice database. Below is the last snapshot.",
    submitted: (n: number, total: number) => `Rooms submitted ${n} / ${total}`,
    roomChip: (n: string, done: boolean) => `${n}${done ? " ✓" : ""}`,
    noResults: "No room submitted.",
    thRank: "Rank",
    thRoom: "Room",
    thScore: "Score",
    thCounts: "OK · hold · wrong",
    thAt: "Submitted",
    rank: (n: number) => `#${n}`,
    room: (n: number) => `Room ${n}`,
    score: (s: number, max: number) => `${s} / ${max}`,
    photoAlt: (i: number) => `Test photo ${i}`,
    photoStat: (ok: number, hold: number, wrong: number) => `OK ${ok} · hold ${hold} · wrong ${wrong}`,
    answerIs: (a: string) => `Answer: ${a}`,
    tools: "Teacher tools · set · close · clear a room",
    board: "Open board view",
    codes: "Seat codes",
    pin: "Password",
    pinHelp: "Enter the password to set, close, or clear.",
    close: "Close test and show answers",
    confirmClose: "Closing stops new submissions and shows the ranking and answers here and on student screens. Close now?",
    closedMsg: "Closed. The ranking and answers are now shown.",
    newTitle: "Set a new test",
    mode: "Model mode",
    leaf: "Leaf mode",
    ripeness: "Ripeness mode",
    pick: `Choose photos (${EXAM_MIN_PHOTOS}-${EXAM_MAX_PHOTOS})`,
    answer: "Answer",
    answerPick: "Pick the answer",
    remove: (i: number) => `Remove photo ${i}`,
    create: "Set test",
    creating: "Setting…",
    notReady: "Not ready yet: ",
    morePhotos: (n: number) => `${n} more photo(s)`,
    unanswered: (n: number) => `${n} photo(s) without an answer`,
    confirmReplace: (open: boolean, n: number | null) =>
      !open
        ? "Setting a new test takes the current ranking and answers off this screen and the board, and they can't be shown again. Continue?"
        : n === null
          ? "Couldn't read the test status. If any room already submitted, its answers are dropped and its score is never shown. Continue?"
          : n
          ? `The answers of the ${n} room(s) that already submitted are dropped and their scores are never shown. Those rooms take the new test again. Continue?`
          : "No room has submitted yet. Drop the current test and set a new one?",
    created: "Test set. Step 3 on student screens now shows Start test.",
    clearTitle: "Clear a room",
    clearHelp: "Deletes this room's test answer and battle score. Before the test closes, the room can submit again. After it closes, only the record is deleted and the room can't submit again.",
    clearRoom: "Room to clear",
    clearBtn: "Clear this room's test answer and battle score",
    confirmClear: (n: string, closed: boolean | null) =>
      `Delete room ${n}'s answer for the current test and its battle score. ${closed === null ? "" : closed ? "The test is closed, so the room can't submit again. " : "The room can submit the test again. "}Continue?`,
    cleared: (n: string) => `Room ${n} cleared.`,
    photoReadFail: "Some photos couldn't be read. Choose JPG or PNG photos.",
    errors: {
      BAD_PIN: "Wrong password.",
      NO_PIN: "The server has no password (EDU_RESET_PIN) set, so this is unavailable.",
      RATE_LIMITED: "Too many attempts. Try again in a minute.",
      TABLE_MISSING: "The common test tables aren't in the database yet. Run migration-009-challenge.sql.",
      NO_SERVICE_KEY: "The server has no service key (EDU_SUPABASE_SERVICE_KEY), so this is unavailable.",
      NOT_LATEST: "A newer test was set in the meantime. Refresh the page.",
      other: "Couldn't complete that. Check the internet and the practice database.",
    } as Record<string, string>,
  },
} as const;

const className = (mode: TaskKey, key: string, lang: Lang) => {
  const c = TASK_DEFS[mode].classes.find((x) => x.key === key);
  return c ? (lang === "en" ? c.nameEn : c.name) : key;
};

type Draft = { src: string; answer: string };
type Count = { ok: number; hold: number; wrong: number };
type ResultRow = { room: number; score: number; correct: number; held: number; wrong: number; created_at: string };
type Status = { closed: boolean; rooms: number[]; answers?: string[]; results?: ResultRow[]; photos?: Count[] };

export function ChallengePanel() {
  const lang = useLang();
  const c = COPY[lang];
  const [mode, setMode] = useState<TaskKey>("leaf");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  // 결과 문구는 누른 버튼 바로 밑에 — 한 자리에 모으면 「시험을 냈어요」가 비우기 칸 아래에 붙었다
  const [msg, setMsg] = useState<{ ok: boolean; text: string; at: "pick" | "create" | "close" | "clear" } | null>(null);
  const [clearRoom, setClearRoom] = useState(ROOMS[0]);
  const [meta, setMeta] = useState<ChallengeMeta | null | undefined>(undefined);
  const [photos, setPhotos] = useState<{ id: number; list: string[] } | null>(null);
  const [status, setStatus] = useState<{ id: number; s: Status } | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [tick, setTick] = useState(0); // 내 동작(내기·마감·비우기) 직후 바로 다시 읽게 하는 신호
  const photosId = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const m = await fetchChallengeMeta();
      if (!alive) return;
      // 읽기 실패: 마지막으로 받은 시험·현황은 그대로 두고 경고 띠만 띄운다(「시험 없음」으로 깜빡이지 않게)
      if (m === undefined) return setReadFailed(true);
      // 같은 시험·같은 마감 상태면 같은 객체를 둔다
      setMeta((prev) => (prev && m && prev.id === m.id && prev.closed_at === m.closed_at ? prev : m));
      if (!m) {
        setReadFailed(false);
        return;
      }
      // 사진은 시험이 바뀌었을 때, 그리고 받기에 실패했으면 다음 폴링에 다시
      if (photosId.current !== m.id) {
        const list = await fetchChallengePhotos(m.id);
        if (alive && list) {
          photosId.current = m.id;
          setPhotos({ id: m.id, list });
        }
      }
      const r = await callChallengeApi<Status>({ action: "status", challengeId: m.id });
      if (!alive) return;
      setReadFailed(!r.ok);
      if (r.ok) setStatus({ id: m.id, s: r.data });
    };
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [tick]);

  const teacherCall = async <T,>(at: "create" | "close" | "clear", body: Record<string, unknown>, okText: string): Promise<T | null> => {
    setBusy(true);
    setMsg(null);
    const r = await callChallengeApi<T>({ ...body, pin });
    setBusy(false);
    if (!r.ok) {
      setMsg({ ok: false, text: c.errors[r.error] ?? c.errors.other, at });
      return null;
    }
    setMsg({ ok: true, text: okText, at });
    setTick((t) => t + 1);
    return r.data;
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setMsg(null);
    const room = EXAM_MAX_PHOTOS - drafts.length;
    const picked = [...files].slice(0, Math.max(0, room));
    const read = await Promise.allSettled(picked.map(toSquareJpeg));
    const ok = read.flatMap((r) => (r.status === "fulfilled" ? [{ src: r.value, answer: "" }] : []));
    if (ok.length < picked.length) setMsg({ ok: false, text: c.photoReadFail, at: "pick" }); // 고른 자리 바로 밑에
    setDrafts((d) => [...d, ...ok].slice(0, EXAM_MAX_PHOTOS));
  };

  // 지금 시험의 값만 쓴다 — 시험이 바뀌었는데 앞 시험 결과가 남아 보이지 않게
  const list = photos && meta && photos.id === meta.id ? photos.list : null;
  const st = status && meta && status.id === meta.id ? status.s : null;
  const closed = !!meta?.closed_at && !!st?.closed;
  const results = st?.results ?? [];
  // 사진 수는 정답 수로 — 사진 읽기만 실패하면 「60 / 0」이 떴다
  const photoCount = st?.answers?.length ?? list?.length ?? null;
  const max = (photoCount ?? 0) * EXAM_POINTS.ok;
  const rankOf = (r: ResultRow) => 1 + results.filter((o) => o.score > r.score).length;
  const sorted = [...results].sort((a, b) => b.score - a.score || a.wrong - b.wrong || a.room - b.room);
  const submitted = new Set(st?.rooms ?? []);

  const canCreate =
    drafts.length >= EXAM_MIN_PHOTOS && drafts.length <= EXAM_MAX_PHOTOS && drafts.every((d) => d.answer) && !!pin.trim() && !busy &&
    challengeAvailable();

  const unanswered = drafts.filter((d) => !d.answer).length;
  const missingRequirements = [
    drafts.length < EXAM_MIN_PHOTOS ? c.morePhotos(EXAM_MIN_PHOTOS - drafts.length) : null,
    unanswered ? c.unanswered(unanswered) : null,
    !pin.trim() ? (lang === "en" ? "password" : c.pin) : null,
  ].filter(Boolean);
  // 방금 냈으면 사진 칸이 비어 「아직 낼 수 없어요」가 실패처럼 보인다 — 다음 사진을 고를 때까지 숨긴다
  const showCreateHelp = !busy && challengeAvailable() && missingRequirements.length > 0 && !(msg?.at === "create" && msg.ok);

  const create = async () => {
    if (!canCreate) return;
    if (meta && !window.confirm(c.confirmReplace(!meta.closed_at, st ? submitted.size : null))) return;
    const done = await teacherCall<{ id: number }>(
      "create",
      { action: "create", mode, photos: drafts.map((d) => d.src), answers: drafts.map((d) => d.answer) },
      c.created
    );
    if (done) setDrafts([]);
  };

  const close = async () => {
    if (!meta || !pin.trim() || !window.confirm(c.confirmClose)) return;
    await teacherCall("close", { action: "close", challengeId: meta.id }, c.closedMsg);
  };

  const clear = async () => {
    if (!pin.trim() || !window.confirm(c.confirmClear(clearRoom, meta ? !!meta.closed_at : null))) return;
    await teacherCall("clear", { action: "clear_room", room: Number(clearRoom) }, c.cleared(clearRoom));
  };

  const note = (at: "pick" | "create" | "close" | "clear") =>
    msg?.at === at && (
      <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm font-bold ${msg.ok ? "text-g1" : "text-red"}`}>
        {msg.text}
      </p>
    );

  return (
    <section className="mt-6 min-w-0 rounded-2xl bg-bg-card p-5 shadow-sm sm:p-6 break-keep">
      <h2 className="flex items-center gap-2 text-xl font-extrabold">
        <ClipboardCheck className="h-5 w-5 shrink-0 text-g1" />
        {c.title}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-txt2">{c.desc}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href="/teacher/board?view=exam"
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-g1 px-4 py-2 text-sm font-extrabold text-g1 hover:bg-g5"
        >
          {c.board}
          <NewTab lang={lang} />
        </a>
        <a
          href="/teacher/codes"
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-g1 px-4 py-2 text-sm font-extrabold text-g1 hover:bg-g5"
        >
          {c.codes}
          <NewTab lang={lang} />
        </a>
      </div>

      {/* ── 현황 (전자칠판) ── */}
      {!meta && !challengeAvailable() ? (
        <p role="status" className="mt-6 rounded-xl bg-[#FFF8E7] px-4 py-3 text-sm font-bold leading-relaxed text-orange">
          {c.missing}
        </p>
      ) : !meta ? (
        <p className="py-6 text-center text-sm text-txt3">{readFailed ? c.readFailed : c.none}</p>
      ) : (
        <div className="mt-6">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base font-extrabold leading-relaxed text-g1">
            <span className={`rounded-full px-3 py-1 text-sm ${meta.closed_at ? "bg-g1 text-bg-card" : "bg-[#FFF8E7] text-[#B45309]"}`}>
              {meta.closed_at ? c.stateClosed : c.stateOpen}
            </span>
            {c.current(photoCount, meta.mode, fmtTime(meta.created_at, lang))}
          </p>
          {readFailed && (
            <p role="status" className="mt-3 rounded-xl bg-[#FFF8E7] px-4 py-3 text-sm font-bold text-orange">
              {c.readFailed}
            </p>
          )}

          {!closed ? (
            <>
              <p className="mt-5 text-2xl font-extrabold text-txt lg:text-3xl">{c.submitted(submitted.size, ROOMS.length)}</p>
              <ul className="mt-3 grid grid-cols-5 gap-2">
                {ROOMS.map((n) => {
                  const done = submitted.has(Number(n));
                  return (
                    <li
                      key={n}
                      className={`rounded-xl border-2 px-2 py-2 text-center text-base font-extrabold lg:text-xl ${done ? "border-g1 bg-g1 text-bg-card" : "border-brd text-txt3"}`}
                    >
                      {c.roomChip(n, done)}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : sorted.length === 0 ? (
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

          {list && (
            <ul className="mt-6 flex flex-wrap justify-center gap-3 border-t border-brd pt-6">
              {list.map((src, i) => {
                const n = st?.photos?.[i];
                const a = closed ? st?.answers?.[i] : undefined;
                return (
                  <li key={i} className={`min-w-0 rounded-2xl border border-brd bg-bg-main p-3 ${basisFor(list.length)}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={c.photoAlt(i + 1)} className="aspect-square w-full rounded-lg object-cover" />
                    {a && <p className="mt-2 text-base font-extrabold text-txt">{c.answerIs(className(meta.mode, a, lang))}</p>}
                    {closed && n && <p className="mt-1 text-sm leading-relaxed text-txt2">{c.photoStat(n.ok, n.hold, n.wrong)}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* ── 선생님 도구 (접힘 — 칠판에 띄울 때는 닫아 둔다) ── */}
      <details className="mt-8 rounded-2xl border border-brd bg-bg-main">
        <summary className="cursor-pointer select-none rounded-2xl px-4 py-3 text-sm font-extrabold text-txt2 hover:text-txt sm:px-5">
          {c.tools}
        </summary>
        <div className="space-y-6 border-t border-brd p-4 sm:p-5">
          {/* 표가 없는 DB 에서는 사진·정답·비밀번호를 다 넣은 뒤에야 오류가 나지 않게 먼저 막는다 */}
          {!challengeAvailable() && (
            <p role="status" className="rounded-xl bg-[#FFF8E7] px-4 py-3 text-sm font-bold leading-relaxed text-orange">
              {c.missing}
            </p>
          )}
          <div>
            <label className="block text-sm font-bold text-txt2">
              {c.pin}
              <input
                type="password"
                autoComplete="off"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                className="mt-1 block min-h-11 w-44 max-w-full rounded-xl border border-brd bg-bg-card px-3 py-2 text-sm"
              />
            </label>
            {/* 꺼진 마감·비우기 버튼이 왜 꺼졌는지 — 두 버튼이 이 줄을 설명으로 잇는다 */}
            {!pin.trim() && (
              <p id="challenge-pin-help" className="mt-2 text-sm leading-relaxed text-txt2">
                {c.pinHelp}
              </p>
            )}
          </div>

          {((meta && !meta.closed_at) || msg?.at === "close") && (
            <div>
              {meta && !meta.closed_at && (
                <button
                  type="button"
                  onClick={close}
                  disabled={busy || !pin.trim()}
                  aria-describedby={!pin.trim() ? "challenge-pin-help" : undefined}
                  className="rounded-xl bg-g1 px-5 py-2.5 text-sm font-extrabold text-bg-card disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {c.close}
                </button>
              )}
              {note("close")}
            </div>
          )}

          <div>
            <h3 className="text-sm font-extrabold text-txt">{c.newTitle}</h3>
            <fieldset className="mt-3 flex flex-wrap items-center gap-2">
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

            <label className="mt-4 inline-flex cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-g1 items-center gap-2 rounded-xl border-2 border-dashed border-brd bg-bg-card px-4 py-2.5 text-sm font-bold text-g1 hover:border-g3">
              <ImagePlus className="h-4 w-4" />
              {c.pick}
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                disabled={drafts.length >= EXAM_MAX_PHOTOS || !challengeAvailable()}
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            {note("pick")}

            {drafts.length > 0 && (
              <ul className="mt-4 flex flex-wrap justify-center gap-3">
                {drafts.map((d, i) => (
                  <li key={i} className={`relative min-w-0 rounded-xl border border-brd bg-bg-card p-2 ${basisFor(drafts.length)}`}>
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

            <button
              type="button"
              onClick={create}
              disabled={!canCreate}
              aria-describedby={showCreateHelp ? "challenge-create-help" : undefined}
              className="mt-4 rounded-xl bg-g1 px-5 py-2.5 text-sm font-extrabold text-bg-card disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? c.creating : c.create}
            </button>
            {showCreateHelp && (
              <p id="challenge-create-help" className="mt-2 text-sm leading-relaxed text-txt2">
                {c.notReady}{missingRequirements.join("\u00a0· ")}
              </p>
            )}
            {note("create")}
          </div>

          <div className="border-t border-brd pt-5">
            <h3 className="text-sm font-extrabold text-txt">{c.clearTitle}</h3>
            <p className="mt-1 text-sm leading-relaxed text-txt2">{c.clearHelp}</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="text-sm font-bold text-txt2">
                {c.clearRoom}
                <select
                  value={clearRoom}
                  onChange={(e) => setClearRoom(e.target.value)}
                  className="mt-1 block min-h-11 rounded-lg border border-brd bg-bg-card px-3 py-1.5 text-sm font-bold text-txt"
                >
                  {ROOMS.map((n) => (
                    <option key={n} value={n}>
                      {c.roomChip(n, false)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={clear}
                disabled={busy || !pin.trim()}
                aria-describedby={!pin.trim() ? "challenge-pin-help" : undefined}
                className="rounded-xl border-2 border-red px-4 py-2 text-sm font-extrabold text-red disabled:cursor-not-allowed disabled:opacity-40"
              >
                {c.clearBtn}
              </button>
            </div>
            {note("clear")}
          </div>
        </div>
      </details>
    </section>
  );
}
