import { NextRequest } from "next/server";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody, student } from "../../../../lib/server/v2/http";
import { BATTLE_MAX, scoreBattle } from "../../battle/check";

// AI 성능 대결(부록 5-1): 채점 규칙·정답은 구버전과 같다(battle/check.ts·answers.ts).
//   GET : 우리 기관 방별 최고 점수. 다른 기관 순위는 섞이지 않는다
//   POST: 판정만 받아 서버가 채점하고 방 토큰의 방에 쓴다. 방마다 분당 6회(정답을 하나씩 알아내는 것을 늦춘다)
//         테스트 모드(TC_08)는 채점 결과만 돌려주고 순위표에 쓰지 않는다

export const dynamic = "force-dynamic";

const COLS = "room,score,leaf_score,ripe_score,correct,held,wrong,updated_at";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    if (await overLimit(`battle-read:${ctx.institution.id}:${ctx.room}`, 60, 30)) return fail("RATE_LIMITED", 429);
    const list = await rows(`battle_scores?institution_id=eq.${ctx.institution.id}&select=${COLS}&order=room.asc`);
    return json({ rows: list, max: BATTLE_MAX });
  });
}

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const ctx = await student(req);
    if (ctx instanceof Response) return ctx;
    const checked = scoreBattle(body);
    if (!checked.ok) return fail(checked.error, checked.status);
    if (await overLimit(`battle:${ctx.institution.id}:${ctx.room}`, 60, 6)) return fail("RATE_LIMITED", 429);

    const result = { score: checked.row.score, max: BATTLE_MAX, leaf: checked.parts.leaf, ripeness: checked.parts.ripeness };
    if (ctx.test) return json({ ...result, saved: false, best: false, test: true });
    const key = { institution_id: ctx.institution.id, room: ctx.room };
    // 첫 판이면 넣고, 있으면 더 높을 때만 바꾼다. 같은 점수는 「최고 기록」이 아니다
    const ins = await rows("battle_scores?select=room", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify([{ ...key, ...checked.row }]),
    });
    const best =
      ins.length > 0 ||
      (await rows(`battle_scores?institution_id=eq.${key.institution_id}&room=eq.${key.room}&score=lt.${checked.row.score}&select=room`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(checked.row),
      })).length > 0;
    return json({ ...result, saved: true, best });
  });
}
