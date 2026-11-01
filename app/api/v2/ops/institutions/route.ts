import { NextRequest } from "next/server";
import { CROPS } from "../../../../../lib/crops";
import { INSTITUTION_CODE, overLimit, rows } from "../../../../../lib/server/v2/db";
import { asInt, fail, guarded, json, precheck, readBody, staff, UUID } from "../../../../../lib/server/v2/http";

// O-01 기관 만들기·설정(FR-R3-11): 운영자만.
//   POST  { code, name, cropId?, roomCount?, tuneMinutes? } → 새 기관
//   PATCH { id, name?, cropId?, roomCount?, tuneMinutes? }  → 기관 코드는 못 바꾼다(키트 이름·입장 주소에 박힘)

export const dynamic = "force-dynamic";

const COLS = "id,code,name,crop_id,room_count,tune_minutes";

function settings(body: Record<string, unknown>): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 60) return "BAD_NAME";
    out.name = body.name.trim();
  }
  if (body.cropId !== undefined) {
    if (typeof body.cropId !== "string" || !CROPS.some((c) => c.id === body.cropId)) return "BAD_CROP";
    out.crop_id = body.cropId;
  }
  if (body.roomCount !== undefined) {
    const n = asInt(body.roomCount, 1, 40);
    if (n === null) return "BAD_ROOM_COUNT";
    out.room_count = n;
  }
  if (body.tuneMinutes !== undefined) {
    const n = asInt(body.tuneMinutes, 3, 15);
    if (n === null) return "BAD_MINUTES";
    out.tune_minutes = n;
  }
  return out;
}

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
    if (typeof body.code !== "string" || !INSTITUTION_CODE.test(body.code)) return fail("BAD_CODE", 400);
    if (typeof body.name !== "string") return fail("BAD_NAME", 400);
    const set = settings(body);
    if (typeof set === "string") return fail(set, 400);
    const [taken] = await rows(`institutions?code=eq.${body.code}&select=id`);
    if (taken) return fail("CODE_TAKEN", 409);
    const [row] = await rows(`institutions?select=${COLS}`, {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ code: body.code, ...set }),
    });
    return json(row, 201);
  });
}

export async function PATCH(req: NextRequest) {
  const bad = precheck(req, true);
  if (bad) return bad;
  const body = await readBody(req);
  return guarded(async () => {
    const s = await operator(req);
    if (s instanceof Response) return s;
    if (typeof body.id !== "string" || !UUID.test(body.id)) return fail("BAD_ID", 400);
    if (body.code !== undefined) return fail("CODE_IMMUTABLE", 400);
    const set = settings(body);
    if (typeof set === "string") return fail(set, 400);
    if (!Object.keys(set).length) return fail("NOTHING_TO_CHANGE", 400);
    if (typeof set.room_count === "number") {
      // 방 수를 줄이면 밖으로 나간 방의 키트가 남는다. 먼저 예비로 돌려야 줄일 수 있다
      const [outside] = await rows(`devices?institution_id=eq.${body.id}&room=gt.${set.room_count}&select=id`);
      if (outside) return fail("KITS_OUTSIDE", 409);
    }
    const [row] = await rows(`institutions?id=eq.${body.id}&select=${COLS}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(set),
    });
    return row ? json(row) : fail("NO_INSTITUTION", 404);
  });
}
