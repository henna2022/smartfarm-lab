import { NextRequest } from "next/server";
import { institutionById, overLimit, rows, rpc } from "../../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, staff, UUID } from "../../../../../lib/server/v2/http";
import { today } from "../../../../../lib/server/v2/roomAuth";
import { canAct } from "../../../../../lib/server/v2/teacher";
import { assessRun } from "../../../../../lib/server/v2/assessment";

// 수업 현황(FR-R1-05·06, T-02·T-03): 그 기관 선생님·담당자·운영자, 기관마다 분당 60회.
//   0번부터 방 수까지 모두 돌려주고 진행은 오늘 KST 날짜·지금 회차만(초기화 뒤 다음 반이 앞 반 진행을 이어받지 않게), 시연 방의 진행·점수는 null.
//   끊김·체험·막힘 판정은 화면이 now·lastAt·atSince 로 계산한다. assess 는 오늘·이번 회차에 사전·사후를 냈는지(R4).

export const dynamic = "force-dynamic";

type Reading = { device_id: string; temp: number | null; hum: number | null; soil: number | null; light: number | null; created_at: string };
type Progress = {
  room: number; session_date: string; weather: boolean; ai: boolean; sensor: boolean; auto: boolean;
  at: string; at_since: string; trial: string | null; updated_at: string; help_step?: string | null; help_at?: string | null;
};
type Battle = { room: number; score: number; leaf_score: number | null; ripe_score: number | null };

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const id = req.nextUrl.searchParams.get("institution") ?? "";
    if (!UUID.test(id)) return fail("BAD_INSTITUTION", 400);
    if (!canAct(s, id, ["admin", "teacher"], true)) return fail("FORBIDDEN", 403);
    if (await overLimit(`overview:${id}`, 60, 60)) return fail("RATE_LIMITED", 429);
    const inst = await institutionById(id);
    if (!inst) return fail("BAD_INSTITUTION", 400);
    const now = new Date();
    const day = today(now);
    const run = await assessRun(id);
    const [devices, readings, progress, scores, battles, assess] = await Promise.all([
      rows<{ id: string; room: number }>(`devices?institution_id=eq.${id}&room=not.is.null&select=id,room`),
      rpc<Reading[]>("latest_readings", { p_institution: id }),
      rows<Progress>(`room_progress?institution_id=eq.${id}&session_date=eq.${day}&run=eq.${run}&select=room,session_date,weather,ai,sensor,auto,at,at_since,trial,updated_at,help_step,help_at`),
      rows<{ room: number; val_acc: number | null }>(`room_scores?institution_id=eq.${id}&select=room,val_acc`),
      rows<Battle>(`battle_scores?institution_id=eq.${id}&select=room,score,leaf_score,ripe_score`),
      rows<{ room: number; phase: string }>(`assessments?institution_id=eq.${id}&session_date=eq.${day}&run=eq.${run}&select=room,phase`),
    ]);
    const rooms = Array.from({ length: inst.room_count + 1 }, (_, room) => {
      const kit = devices.find((d) => d.room === room)?.id ?? null;
      const reading = readings.find((r) => r.device_id === kit);
      const p = room === 0 ? undefined : progress.find((p) => p.room === room && p.session_date === day);
      const b = room === 0 ? undefined : battles.find((b) => b.room === room);
      return {
        room, kit, lastAt: reading?.created_at ?? null,
        latest: reading ? { temp: reading.temp, hum: reading.hum, soil: reading.soil, light: reading.light } : null,
        progress: p ? { weather: p.weather, ai: p.ai, sensor: p.sensor, auto: p.auto, at: p.at, atSince: p.at_since, trial: p.trial, updatedAt: p.updated_at, help: p.help_step && p.help_at ? { step: p.help_step, at: p.help_at } : null } : null,
        valAcc: room === 0 ? null : scores.find((r) => r.room === room)?.val_acc ?? null,
        battle: b ? { score: b.score, leaf: b.leaf_score, ripe: b.ripe_score } : null,
        assess: room === 0 ? null : {
          pre: assess.some((a) => a.room === room && a.phase === "pre"),
          post: assess.some((a) => a.room === room && a.phase === "post"),
        },
      };
    });
    return json({ now: now.toISOString(), rooms });
  });
}
