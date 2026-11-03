import { NextRequest } from "next/server";
import { institutionById, overLimit, rows, rpc } from "../../../../../lib/server/v2/db";
import { fail, guardedForScreens as guarded, json, precheck, staff, UUID } from "../../../../../lib/server/v2/http";
import { canAct } from "../../../../../lib/server/v2/teacher";

// 흙 수분 흐름(FR-R3, T-05): 그 기관 선생님·담당자·운영자, 기관마다 분당 20회.
//   24h 는 30분, 7d 는 180분 평균. 키트를 현재 방에 연결하고 급수가 있었던 구간도 따로 보낸다.
//   시연 방(0)부터 방 수까지, 키트·측정값이 없어도 빈 series·watered 를 돌려준다.

export const dynamic = "force-dynamic";

type Bucket = { device_id: string; bucket: string; soil: number | null; temp: number | null; hum: number | null; pump_ran: boolean | null };

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const s = await staff(req);
    if (s instanceof Response) return s;
    const id = req.nextUrl.searchParams.get("institution") ?? "";
    if (!UUID.test(id)) return fail("BAD_INSTITUTION", 400);
    if (!canAct(s, id, ["admin", "teacher"], true)) return fail("FORBIDDEN", 403);
    const range = req.nextUrl.searchParams.get("range");
    if (range !== "24h" && range !== "7d") return fail("BAD_RANGE", 400);
    if (await overLimit(`care:${id}`, 60, 20)) return fail("RATE_LIMITED", 429);
    const inst = await institutionById(id);
    if (!inst) return fail("BAD_INSTITUTION", 400);
    const bucketMinutes = range === "24h" ? 30 : 180;
    const since = new Date(Date.now() - (range === "24h" ? 1 : 7) * 24 * 60 * 60 * 1000).toISOString();
    const [devices, buckets] = await Promise.all([
      rows<{ id: string; room: number }>(`devices?institution_id=eq.${id}&room=not.is.null&select=id,room`),
      rpc<Bucket[]>("reading_series", { p_institution: id, p_since: since, p_bucket_seconds: bucketMinutes * 60 }),
    ]);
    const rooms = Array.from({ length: inst.room_count + 1 }, (_, room) => {
      const kit = devices.find((d) => d.room === room)?.id ?? null;
      const series = buckets.filter((b) => b.device_id === kit).sort((a, b) => Date.parse(a.bucket) - Date.parse(b.bucket));
      return {
        room, kit,
        series: series.map((b) => ({ t: b.bucket, soil: b.soil, temp: b.temp, hum: b.hum })),
        watered: series.filter((b) => b.pump_ran).map((b) => b.bucket),
      };
    });
    return json({ range, bucketMinutes, rooms });
  });
}
