import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, sameOrigin } from "@/lib/rateLimit";
import { isToken, readBody, tokenHash } from "@/lib/tokenHash";
import {
  EXAM_CLASSES, EXAM_MAX_PHOTOS, EXAM_MIN_PHOTOS, scoreExam, type ExamMark, type ExamMode, type ExamPred,
} from "@/lib/examScore";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 ③ AI 공통 시험 (class_challenge · challenge_results, migration-009)
//   선생님(PIN): create 시험 내기 · close 마감하고 정답 공개 · clear_room 방 기록 비우기
//   학생      : submit 답안 내기 · mine 마감 뒤 내 점수와 정답
//   공용      : status 진행 중이면 답안 낸 방 번호만, 마감 뒤에는 순위·사진별 맞힘 수·정답
//   ▸ 점수·정답은 **마감 전에는 누구에게도 주지 않는다.** 답안을 내자마자 점수를 주면, 다른 방
//     번호로 이것저것 내 보며 정답을 거꾸로 알아낼 수 있다(전자칠판에 띄운 선생님 화면도 마찬가지).
//   ▸ 방 토큰: 그 방에 처음 답안을 낸 PC의 토큰만 그 방 답안으로 본다. 남이 먼저 낸 방은
//     선생님이 clear_room 으로 비운다. 정답과 방별 판정은 anon 이 못 읽는 칸이라 이 라우트만
//     서비스 키로 다룬다.
//   ▸ PIN 은 EDU_RESET_PIN 이 설정돼 있어야만 쓴다(기본값으로 열지 않는다).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;
const PIN = process.env.EDU_RESET_PIN?.trim() || null;

// 틀린 PIN 만 센다 (/api/reset 과 같은 이유 — 맞는 PIN 까지 세면 학생이 선생님을 막을 수 있다)
const pinLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });
// 15방이 공인 IP 하나를 나눠 쓰고 선생님 화면·학생 화면이 10초마다 상태를 묻는다 — 분당 300건
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 300, maxKeys: 500 });

// 224×224 JPEG 한 장은 15KB 안팎. 넉넉히 잡되 사진이 아닌 큰 덩어리는 거절한다
const MAX_PHOTO_CHARS = 120_000;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const isMissingTable = (status: number) => status === 404 || status === 400 || status === 406;
const isRoom = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 15;
const isId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

function db(path: string, init: RequestInit = {}) {
  return fetch(`${EDU_URL}/rest/v1/${path}`, {
    ...init,
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
    headers: {
      apikey: SERVICE_KEY!,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

class Missing extends Error {}
class ClosedNow extends Error {}
async function rows<T>(path: string, init?: RequestInit): Promise<T[]> {
  const res = await db(path, init);
  if (!res.ok) {
    // 마감된 시험에 답안을 넣으려 하면 DB 트리거(challenge_results_open)가 막는다 — 표 없음(400)과 구분
    const text = await res.text().catch(() => "");
    if (text.includes("challenge closed")) throw new ClosedNow();
    if (isMissingTable(res.status)) throw new Missing();
    throw new Error(`upstream ${res.status}`);
  }
  return res.status === 204 ? [] : ((await res.json()) as T[]);
}

type Challenge = { id: number; mode: ExamMode; answers: string[]; closed_at: string | null };
const latest = async () => (await rows<Challenge>("class_challenge?select=id,mode,answers,closed_at&order=id.desc&limit=1"))[0] ?? null;

type ResultRow = { room: number; score: number; correct: number; held: number; wrong: number; marks: ExamMark[]; token_hash: string | null; created_at: string };

export async function POST(req: NextRequest) {
  if (!EDU_URL) return json({ error: "NOT_CONFIGURED" }, 503);
  if (!SERVICE_KEY) return json({ error: "NO_SERVICE_KEY" }, 503);
  if (!sameOrigin(req)) return json({ error: "BAD_ORIGIN" }, 403);

  const body = await readBody(req);
  const ip = clientIp(req);
  const action = body.action;

  // ── 선생님 동작: PIN 먼저 ──
  if (action === "create" || action === "close" || action === "clear_room") {
    if (!PIN) return json({ error: "NO_PIN" }, 503);
    // 틀린 시도가 상한에 닿으면 그 창 동안은 맞는 PIN 도 거절한다 — 맞는 값만 통과시키면
    //   「429 = 틀림, 성공 = 맞음」으로 읽혀 제한이 무차별 대입을 막지 못한다.
    if (pinLimit.blocked(ip)) return json({ error: "RATE_LIMITED" }, 429);
    if (typeof body.pin !== "string" || body.pin !== PIN) {
      pinLimit.over(ip);
      return json({ error: "BAD_PIN" }, 403);
    }
  }
  if (ipLimit.over(ip)) return json({ error: "RATE_LIMITED" }, 429);

  try {
    if (action === "create") {
      const { mode, photos, answers } = body;
      if (mode !== "leaf" && mode !== "ripeness") return json({ error: "BAD_MODE" }, 400);
      if (
        !Array.isArray(photos) || photos.length < EXAM_MIN_PHOTOS || photos.length > EXAM_MAX_PHOTOS ||
        !photos.every((p) => typeof p === "string" && p.startsWith("data:image/jpeg;base64,") && p.length <= MAX_PHOTO_CHARS)
      )
        return json({ error: "BAD_PHOTOS" }, 400);
      if (
        !Array.isArray(answers) || answers.length !== photos.length ||
        !answers.every((a) => typeof a === "string" && EXAM_CLASSES[mode].includes(a))
      )
        return json({ error: "BAD_ANSWERS" }, 400);
      const [row] = await rows<{ id: number }>("class_challenge?select=id", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify([{ mode, photos, answers }]),
      });
      return json({ id: row.id });
    }

    if (action === "close") {
      const ch = await latest();
      if (!ch || ch.id !== body.challengeId) return json({ error: "NOT_LATEST" }, 409);
      if (!ch.closed_at)
        await rows(`class_challenge?id=eq.${ch.id}`, { method: "PATCH", body: JSON.stringify({ closed_at: new Date().toISOString() }) });
      return json({ closed: true });
    }

    if (action === "clear_room") {
      if (!isRoom(body.room)) return json({ error: "BAD_ROOM" }, 400);
      const ch = await latest();
      if (ch) await rows(`challenge_results?challenge_id=eq.${ch.id}&room=eq.${body.room}`, { method: "DELETE" });
      // 대결 순위 표(migration-008)가 없어도 시험 쪽은 비운다
      const farm = await db(`room_farm_scores?room=eq.${body.room}`, { method: "DELETE" });
      if (!farm.ok && !isMissingTable(farm.status)) return json({ error: "UPSTREAM_ERROR" }, 502);
      return json({ cleared: true });
    }

    if (action === "submit") {
      const { room, challengeId, token, preds } = body;
      if (!isRoom(room)) return json({ error: "BAD_ROOM" }, 400);
      if (!isId(challengeId)) return json({ error: "BAD_CHALLENGE" }, 400);
      if (!isToken(token)) return json({ error: "BAD_TOKEN" }, 400);
      const ch = await latest();
      // 새 시험이 나왔거나 마감됐으면 받지 않는다
      if (!ch || ch.id !== challengeId || ch.closed_at) return json({ error: "CLOSED" }, 409);
      if (
        !Array.isArray(preds) || preds.length !== ch.answers.length ||
        !preds.every(
          (p) => p && typeof p === "object" && typeof p.hold === "boolean" &&
            typeof p.cls === "string" && EXAM_CLASSES[ch.mode].includes(p.cls)
        )
      )
        return json({ error: "BAD_PREDS" }, 400);
      const clean: ExamPred[] = preds.map((p: ExamPred) => ({ cls: p.cls, hold: p.hold }));
      const r = scoreExam(ch.answers, clean);
      const hash = await tokenHash(token);
      // 첫 답안만 — 이미 있으면 아무것도 쓰지 않는다(ignore-duplicates)
      const ins = await rows<{ room: number }>("challenge_results?select=room", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify([
          { challenge_id: ch.id, room, preds: clean, marks: r.marks, score: r.score, correct: r.correct, held: r.held, wrong: r.wrong, token_hash: hash },
        ]),
      });
      if (ins.length > 0) return json({ submitted: true, already: false });
      const [prev] = await rows<{ token_hash: string | null }>(`challenge_results?select=token_hash&challenge_id=eq.${ch.id}&room=eq.${room}`);
      if (prev?.token_hash === hash) return json({ submitted: true, already: true });
      return json({ error: "ROOM_TAKEN" }, 409);
    }

    if (action === "mine") {
      const { room, challengeId, token } = body;
      if (!isRoom(room) || !isId(challengeId) || !isToken(token)) return json({ error: "BAD_REQUEST" }, 400);
      const [ch] = await rows<Challenge>(`class_challenge?select=id,mode,answers,closed_at&id=eq.${challengeId}`);
      if (!ch) return json({ error: "NOT_FOUND" }, 404);
      if (!ch.closed_at) return json({ error: "NOT_CLOSED" }, 409);
      const [row] = await rows<ResultRow>(`challenge_results?select=score,correct,held,wrong,marks,token_hash&challenge_id=eq.${ch.id}&room=eq.${room}`);
      if (!row) return json({ answers: ch.answers, none: true });
      if (row.token_hash !== (await tokenHash(token))) return json({ error: "ROOM_TAKEN" }, 403);
      const { score, correct, held, wrong, marks } = row;
      return json({ score, correct, held, wrong, marks, answers: ch.answers });
    }

    if (action === "status") {
      if (!isId(body.challengeId)) return json({ error: "BAD_CHALLENGE" }, 400);
      const [ch] = await rows<Challenge>(`class_challenge?select=id,mode,answers,closed_at&id=eq.${body.challengeId}`);
      if (!ch) return json({ error: "NOT_FOUND" }, 404);
      const res = await rows<ResultRow>(`challenge_results?select=room,score,correct,held,wrong,marks,created_at&challenge_id=eq.${ch.id}&order=room.asc`);
      if (!ch.closed_at) return json({ closed: false, rooms: res.map((x) => x.room) });
      return json({
        closed: true,
        rooms: res.map((x) => x.room),
        answers: ch.answers,
        results: res.map(({ room, score, correct, held, wrong, created_at }) => ({ room, score, correct, held, wrong, created_at })),
        photos: ch.answers.map((_, i) => ({
          ok: res.filter((x) => x.marks[i] === "ok").length,
          hold: res.filter((x) => x.marks[i] === "hold").length,
          wrong: res.filter((x) => x.marks[i] === "wrong").length,
        })),
      });
    }

    return json({ error: "BAD_ACTION" }, 400);
  } catch (e) {
    if (e instanceof ClosedNow) return json({ error: "CLOSED" }, 409);
    if (e instanceof Missing) return json({ tableMissing: true });
    return json({ error: "FETCH_FAILED" }, 502);
  }
}
