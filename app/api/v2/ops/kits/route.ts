import { NextRequest } from "next/server";
import { institutionById, overLimit, rows, rpc } from "../../../../../lib/server/v2/db";
import { asInt, fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";
import { newSecret, sha256 } from "../../../../../lib/server/v2/secret";

// O-02 키트 등록·보정(FR-R2-04, R5-01): 운영자만.
//   POST  { institution, spare?: 0~5 (기본 2) } → <기관코드>-01 ~ -<방 수> 를 방 1~N 에, 그 뒤 번호를 예비(방 없음)로 한 번에 만든다.
//          이미 있는 키트는 건드리지 않는다(여러 번 눌러도 같다)
//          새 키트는 잠긴 채로 생긴다(DB 트리거 devices_lock_new). 공개 키로는 보이지 않고, 아래 newKey 로 키를 발급해야 말한다
//   PATCH { id, room?: 1~방 수 | null, pumpRunMs?, soilDryRaw?, soilWetRaw?, newKey?: true }
//          방을 옮기면 그 방에 있던 키트는 예비(방 없음)로 돌린다 — 예비 키트 교체(R5 「5분 안에」).
//          옮기기는 DB 함수 assign_kit 한 번(한 트랜잭션)이라 중간에 실패해도 방이 비지 않고, 빠지는 키트의 자동화·명령은 꺼진다
//          newKey: 키트 비밀 키(P1)를 새로 만들어 응답 key 로 한 번만 보여 준다. DB 에는 해시만(kit_keys). 다시 만들면 옛 키는 바로 무효.
//          키가 생긴 키트는 공개 키 경로가 막히고 /api/v2/kit 로만 말한다(펌웨어에 키를 넣은 뒤 누른다)

export const dynamic = "force-dynamic";

const KIT_ID = /^[a-z0-9]{3,12}-[0-9]{2}$/;

async function operator(req: NextRequest) {
  const s = await staff(req);
  if (s instanceof Response) return s;
  if (!s.operator) return fail("FORBIDDEN", 403);
  return (await overLimit(`ops:${s.userId}`, 60, 60)) ? fail("RATE_LIMITED", 429) : s;
}

export async function POST(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const s = await operator(req);
    if (s instanceof Response) return s;
    const id = typeof body.institution === "string" && UUID.test(body.institution) ? body.institution : "";
    const inst = id ? await institutionById(id) : null;
    if (!inst) return fail("NO_INSTITUTION", 404);
    const spare = body.spare === undefined ? 2 : asInt(body.spare, 0, 5);
    if (spare === null || inst.room_count + spare > 99) return fail("BAD_SPARE", 400);
    const kits = Array.from({ length: inst.room_count + spare }, (_, i) => ({
      id: `${inst.code}-${String(i + 1).padStart(2, "0")}`,
      institution_id: inst.id,
      room: i < inst.room_count ? i + 1 : null,
    }));
    const made = await rows<{ id: string }>("devices?select=id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify(kits),
    });
    return json({ created: made.map((k) => k.id), total: kits.length }, 201);
  });
}

export async function PATCH(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const s = await operator(req);
    if (s instanceof Response) return s;
    if (typeof body.id !== "string" || !KIT_ID.test(body.id)) return fail("BAD_ID", 400);
    const [kit] = await rows<{ id: string; institution_id: string }>(`devices?id=eq.${body.id}&select=id,institution_id`);
    if (!kit) return fail("NO_KIT", 404);
    const set: Record<string, unknown> = {};
    for (const [k, col, min, max] of [["pumpRunMs", "pump_run_ms", 1000, 20000], ["soilDryRaw", "soil_dry_raw", 0, 4095], ["soilWetRaw", "soil_wet_raw", 0, 4095]] as const) {
      if (body[k] === undefined) continue;
      const n = asInt(body[k], min, max);
      if (n === null) return fail("BAD_CALIBRATION", 400, { field: k });
      set[col] = n;
    }
    let room: number | null | undefined;
    if (body.room !== undefined) {
      const inst = await institutionById(kit.institution_id);
      room = body.room === null ? null : asInt(body.room, 1, inst?.room_count ?? 0);
      if (body.room !== null && room === null) return fail("BAD_ROOM", 400);
    }
    if (body.newKey !== undefined && body.newKey !== true) return fail("BAD_NEW_KEY", 400);
    if (!Object.keys(set).length && room === undefined && !body.newKey) return fail("NOTHING_TO_CHANGE", 400);
    if (room !== undefined) await rpc("assign_kit", { p_kit: kit.id, p_room: room });
    let key: string | undefined;
    if (body.newKey) {
      key = newSecret();
      await rows("kit_keys", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ device_id: kit.id, key_hash: sha256(key), created_at: new Date().toISOString() }),
      });
    }
    if (!Object.keys(set).length) {
      const [row] = await rows(`devices?id=eq.${kit.id}&select=id,room,pump_run_ms,soil_dry_raw,soil_wet_raw`);
      return json(key ? { ...(row as object), key } : row);
    }
    const [row] = await rows(`devices?id=eq.${kit.id}&select=id,room,pump_run_ms,soil_dry_raw,soil_wet_raw`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(set),
    });
    return json(key ? { ...(row as object), key } : row);
  });
}
