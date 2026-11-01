import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { asInt, fail, guarded, json, precheck, readBody, student } from "../../../../lib/server/v2/http";

// STEP 2 잎 모드 시험 정확도(FR-R3-07): { valAccPct: 0~100, samples } → 방 토큰의 방에만 쓴다.
//   구버전 /api/score 는 방 번호만 받아 아무 방에나 쓸 수 있었다. 최고 점수만 남기는 규칙은 DB 트리거(room_scores_guard).
//   테스트 모드(TC_08) PC 는 값 검사까지만 하고 쓰지 않는다 — 리허설 점수가 실습 순위에 섞이지 않게

export const dynamic = "force-dynamic";

const MAX_SAMPLES = 100_000;

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    const pct = typeof body.valAccPct === "number" && Number.isFinite(body.valAccPct) && body.valAccPct >= 0 && body.valAccPct <= 100 ? body.valAccPct : null;
    if (pct === null) return fail("BAD_ACCURACY", 400);
    const samples = asInt(body.samples, 0, MAX_SAMPLES);
    if (samples === null) return fail("BAD_SAMPLES", 400);
    if (ctx.test) return json({ posted: false, test: true });
    if (await overLimit(`score:${ctx.institution.id}:${ctx.room}`, 60, 20)) return fail("RATE_LIMITED", 429);

    const valAcc = pct / 100;
    const [stored] = await rows<{ val_acc: number | null; samples: number | null }>("room_scores?select=val_acc,samples", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify([{ institution_id: ctx.institution.id, room: ctx.room, val_acc: valAcc, samples }]),
    });
    // 트리거가 낮은 점수를 되돌리면 저장된 값은 예전 것이다. real 왕복 오차를 감안해 비교한다
    const posted = !!stored && stored.val_acc != null && Math.abs(stored.val_acc - valAcc) < 1e-4 && stored.samples === samples;
    return json({ posted });
  });
}
