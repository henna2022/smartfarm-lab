import { NextRequest } from "next/server";
import { database, errorResponse, hashSecret, json, PersonalError, readBody } from "@/lib/personal/server";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    const token = request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const deviceId = request.headers.get("x-device-id");
    if (!token || !deviceId || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(deviceId)) throw new PersonalError(401, "기기 인증을 확인해 주세요.");
    const body = await readBody(request);
    if (body.firmware !== "personal-1") throw new PersonalError(400, "개인용 펌웨어 버전을 확인해 주세요.");
    for (const [name, min, max] of [["temperature", -40, 85], ["humidity", 0, 100], ["soil", 0, 100], ["light", 0, 100]] as const) {
      const n = body[name];
      if (n !== null && (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max)) throw new PersonalError(400, "센서 값을 확인해 주세요.");
    }
    const ok = await database<boolean>("rpc/personal_heartbeat", { p_device_id: deviceId, p_token_hash: hashSecret(token), p_telemetry: { firmware: body.firmware, temperature: body.temperature, humidity: body.humidity, soil: body.soil, light: body.light } });
    if (!ok) throw new PersonalError(401, "기기 인증을 확인해 주세요.");
    return json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
