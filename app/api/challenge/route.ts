import { NextRequest, NextResponse } from "next/server";
import { clientIp, createRateLimiter, pinFromEnv, sameOrigin } from "@/lib/rateLimit";
import {
  EXAM_CLASSES, EXAM_MAX_PHOTOS, EXAM_MIN_PHOTOS, scoreExam, type ExamMark, type ExamMode, type ExamPred,
} from "@/lib/examScore";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 캡스톤 ③ AI 공통 시험 (class_challenge · challenge_results, migration-009)
//   action 셋:
//     create — 선생님이 사진·정답으로 시험을 낸다. 초기화와 같은 PIN(EDU_RESET_PIN).
//     submit — 학생 방이 자기 모델 판정을 낸다. 서버가 정답과 맞춰 채점하고, 그 방에만
//              정답을 돌려준다. 가장 최근 시험에만, 방마다 첫 답안만 인정한다.
//     stats  — 사진마다 맞힘·보류·틀림 방 수(방별 판정은 주지 않는다. 판정과 맞고 틀림을
//              함께 보이면 아직 안 낸 방이 정답을 거꾸로 알아낸다).
//   정답과 방별 판정은 anon 이 못 읽는 칸이라, 이 라우트만 서비스 키로 다룬다.
//   인증이 없는 수업용 구조라 방 사칭은 못 막는다(/api/score 와 같은 한계).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const EDU_URL = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
const SERVICE_KEY = process.env.EDU_SUPABASE_SERVICE_KEY;
const RESET_PIN = pinFromEnv(process.env.EDU_RESET_PIN, "4300");

// 틀린 PIN 만 센다 (/api/reset 과 같은 이유 — 맞는 PIN 까지 세면 학생이 선생님을 막을 수 있다)
const pinLimit = createRateLimiter({ windowMs: 60_000, max: 8, maxKeys: 500 });
const ipLimit = createRateLimiter({ windowMs: 60_000, max: 120, maxKeys: 500 });

// 224×224 JPEG 한 장은 15KB 안팎. 넉넉히 잡되 사진이 아닌 큰 덩어리는 거절한다
const MAX_PHOTO_CHARS = 120_000;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const isMissingTable = (status: number) => status === 404 || status === 400 || status === 406;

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

type Challenge = { id: number; mode: ExamMode; answers: string[] };
async function latestChallenge(): Promise<Challenge | null | "missing"> {
  const res = await db("class_challenge?select=id,mode,answers&order=id.desc&limit=1");
  if (!res.ok) {
    if (isMissingTable(res.status)) return "missing";
    throw new Error(`upstream ${res.status}`);
  }
  return ((await res.json()) as Challenge[])[0] ?? null;
}

export async function POST(req: NextRequest) {
  if (!EDU_URL) return json({ error: "NOT_CONFIGURED" }, 503);
  if (!SERVICE_KEY) return json({ error: "NO_SERVICE_KEY" }, 503);
  if (!sameOrigin(req)) return json({ error: "BAD_ORIGIN" }, 403);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const ip = clientIp(req);

  try {
    if (body.action === "create") {
      if (typeof body.pin !== "string" || body.pin !== RESET_PIN) {
        if (pinLimit.over(ip)) return json({ error: "RATE_LIMITED" }, 429);
        return json({ error: "BAD_PIN" }, 403);
      }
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
      const res = await db("class_challenge?select=id", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify([{ mode, photos, answers }]),
      });
      if (!res.ok) return isMissingTable(res.status) ? json({ tableMissing: true }) : json({ error: "UPSTREAM_ERROR" }, 502);
      const [row] = (await res.json()) as { id: number }[];
      return json({ id: row.id });
    }

    if (ipLimit.over(ip)) return json({ error: "RATE_LIMITED" }, 429);

    if (body.action === "submit") {
      const { room, challengeId, preds } = body;
      if (typeof room !== "number" || !Number.isInteger(room) || room < 1 || room > 15) return json({ error: "BAD_ROOM" }, 400);
      if (typeof challengeId !== "number" || !Number.isInteger(challengeId)) return json({ error: "BAD_CHALLENGE" }, 400);
      const ch = await latestChallenge();
      if (ch === "missing") return json({ tableMissing: true });
      // 새 시험이 나오면 앞 시험은 닫힌다
      if (!ch || ch.id !== challengeId) return json({ error: "CLOSED" }, 409);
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
      // 첫 답안만 — 이미 있으면 아무것도 쓰지 않고(ignore-duplicates) 저장된 것을 돌려준다
      const ins = await db("challenge_results?select=score,correct,held,wrong,marks", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify([
          { challenge_id: ch.id, room, preds: clean, marks: r.marks, score: r.score, correct: r.correct, held: r.held, wrong: r.wrong },
        ]),
      });
      if (!ins.ok) return isMissingTable(ins.status) ? json({ tableMissing: true }) : json({ error: "UPSTREAM_ERROR" }, 502);
      let saved = ((await ins.json()) as (typeof r)[])[0];
      const already = !saved;
      if (already) {
        const prev = await db(`challenge_results?select=score,correct,held,wrong,marks&challenge_id=eq.${ch.id}&room=eq.${room}`);
        saved = ((await prev.json()) as (typeof r)[])[0];
      }
      return json({ ...saved, answers: ch.answers, already });
    }

    if (body.action === "stats") {
      const { challengeId } = body;
      if (typeof challengeId !== "number" || !Number.isInteger(challengeId)) return json({ error: "BAD_CHALLENGE" }, 400);
      const res = await db(`challenge_results?select=marks&challenge_id=eq.${challengeId}`);
      if (!res.ok) return isMissingTable(res.status) ? json({ tableMissing: true }) : json({ error: "UPSTREAM_ERROR" }, 502);
      const rows = (await res.json()) as { marks: ExamMark[] }[];
      const n = Math.max(0, ...rows.map((x) => x.marks.length));
      const photos = Array.from({ length: n }, (_, i) => ({
        ok: rows.filter((x) => x.marks[i] === "ok").length,
        hold: rows.filter((x) => x.marks[i] === "hold").length,
        wrong: rows.filter((x) => x.marks[i] === "wrong").length,
      }));
      return json({ rooms: rows.length, photos });
    }

    return json({ error: "BAD_ACTION" }, 400);
  } catch {
    return json({ error: "FETCH_FAILED" }, 502);
  }
}
