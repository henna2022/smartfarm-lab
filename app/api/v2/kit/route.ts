import { NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";
import { overLimit, rows } from "../../../../lib/server/v2/db";
import { fail, guarded, json, precheck, readBody } from "../../../../lib/server/v2/http";
import { SECRET_FORMAT, sha256 } from "../../../../lib/server/v2/secret";

// 키트 인증 API(P1, PRD 9장 「키트별 비밀 키, 측정값 서명, 명령 ID·만료·ACK」). 키트는 브라우저가 아니라 출처 검사 대신 키로 확인한다.
//   머리글  Authorization: Kit <키트 이름>.<비밀 키 43자>   비밀 키는 O-02(PATCH /api/v2/ops/kits {newKey:true})가 한 번만 보여 준다.
//           서버는 kit_keys.key_hash(SHA-256)와 견준다. 키트 이름이 기관 코드를 품고(<기관코드>-NN) 키트 행이 기관에 묶여 있어,
//           키 하나로는 그 기관의 그 키트 행 하나만 읽고 쓴다(남의 키트·남의 기관 행을 고를 길이 없음).
//   측정값 서명: 키를 해시로만 두므로 서버가 HMAC 서명을 검증할 원문 키가 없다. 대신 HTTPS 위에서 요청마다 키를 확인해 측정값의
//           출처를 보증한다(가짜 측정값 차단이라는 목적은 같다). 요청 본문 서명이 꼭 필요해지면 원문 키를 서버 비밀로 감싸 저장해야 한다.
//   GET   → 명령 상태. cmd 는 명령 ID(cmd_at), cmdExpiresAt 은 그 명령의 만료(2분). 만료된 펌프·탐구 명령은 꺼진 것으로 내려 준다
//           — pg_cron 정리가 늦어도 오래된 펌프 명령으로 물이 나가지 않게(PRD 위험 「오래된 펌프 명령으로 물이 넘침」)
//   POST  { temp, hum, soil, light, led_on, fan_on, pump_ran } → 측정값 한 행(시각·기관·1초 중복은 DB 트리거)
//   PATCH { cmd, pump_on?: false, probe_pin?: null } → 수행 확인(ACK). cmd 가 지금 명령 ID 와 같을 때만 끈다.
//           그 사이 새 명령이 왔으면 acked:false — 키트는 다시 읽는다(새 급수 명령을 옛 ACK 가 지우지 않게)
//   요청 제한: 키트마다 분당 120(측정 2초 30 + 명령 확인 3초 20 + ACK, 넉넉히)

export const dynamic = "force-dynamic";

const AUTH = /^Kit ([a-z0-9]{3,12}-[0-9]{2})\.([A-Za-z0-9_-]+)$/;
const CMD_TTL_MS = 120_000; // expire_device_commands 와 같은 2분
const STATE = "led_on,fan_on,pump_on,window_open,lcd_name,probe_pin,auto_on,light_th,hum_th,soil_th,pump_run_ms,soil_dry_raw,soil_wet_raw,cmd_at";

type Kit = { device_id: string; key_hash: string };

/** 키가 맞는 키트 이름, 아니면 401 응답 */
async function kit(req: NextRequest): Promise<string | Response> {
  const m = AUTH.exec(req.headers.get("authorization") ?? "");
  if (!m || !SECRET_FORMAT.test(m[2])) return fail("BAD_KIT_KEY", 401);
  const [row] = await rows<Kit>(`kit_keys?device_id=eq.${m[1]}&select=device_id,key_hash`);
  const want = Buffer.from(row?.key_hash ?? "0".repeat(64));
  const ok = timingSafeEqual(Buffer.from(sha256(m[2])), want) && !!row;
  if (!ok) return fail("BAD_KIT_KEY", 401);
  return (await overLimit(`kit:${m[1]}`, 60, 120)) ? fail("RATE_LIMITED", 429) : m[1];
}

const num = (v: unknown, min: number, max: number, int = false) =>
  v === undefined || v === null || (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max && (!int || Number.isInteger(v)));
const bool = (v: unknown) => v === undefined || v === null || typeof v === "boolean";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  return guarded(async () => {
    const id = await kit(req);
    if (id instanceof Response) return id;
    const [d] = await rows<Record<string, unknown> & { cmd_at: string | null }>(`devices?id=eq.${id}&select=${STATE}`);
    if (!d) return fail("NO_KIT", 404);
    const { cmd_at, ...state } = d;
    const expires = cmd_at ? Date.parse(cmd_at) + CMD_TTL_MS : null;
    if (expires !== null && expires <= Date.now()) Object.assign(state, { pump_on: false, probe_pin: null });
    return json({ ...state, cmd: cmd_at, cmdExpiresAt: expires === null ? null : new Date(expires).toISOString() });
  });
}

export async function POST(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  const b = await readBody(req);
  return guarded(async () => {
    const id = await kit(req);
    if (id instanceof Response) return id;
    if (!num(b.temp, -50, 100) || !num(b.hum, 0, 100) || !num(b.soil, 0, 100, true) || !num(b.light, 0, 100, true) ||
        !bool(b.led_on) || !bool(b.fan_on) || !bool(b.pump_ran)) return fail("BAD_READING", 400);
    const pick = ["temp", "hum", "soil", "light", "led_on", "fan_on", "pump_ran"] as const;
    await rows("sensor_readings", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ device_id: id, ...Object.fromEntries(pick.filter((k) => b[k] !== undefined).map((k) => [k, b[k]])) }),
    });
    return json({ ok: true }, 201);
  });
}

export async function PATCH(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return bad;
  const b = await readBody(req);
  return guarded(async () => {
    const id = await kit(req);
    if (id instanceof Response) return id;
    if (typeof b.cmd !== "string" || b.cmd.length > 40 || Number.isNaN(Date.parse(b.cmd))) return fail("BAD_CMD", 400);
    const set: Record<string, unknown> = {};
    if (b.pump_on === false) set.pump_on = false;
    if (b.probe_pin === null) set.probe_pin = null;
    if (!Object.keys(set).length || Object.keys(b).some((k) => !["cmd", "pump_on", "probe_pin"].includes(k))) return fail("BAD_ACK", 400);
    const done = await rows(`devices?id=eq.${id}&cmd_at=eq.${encodeURIComponent(b.cmd)}&select=id`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(set),
    });
    return json({ acked: done.length > 0 });
  });
}
