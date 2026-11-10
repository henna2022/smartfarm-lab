// ━━━ 서버 전용 · 자리 코드와 방 토큰(FR-R3-06·08), 테스트 모드 쿠키(TC_08) ━━━
//   구버전 lib/roomCode.ts 와 같은 방식(DB 표 없이 HMAC)에 기관 ID 를 더했다. 다른 기관의 같은 방 번호와 겹치지 않는다.
//     자리 코드: HMAC(code|기관|방|날짜) 의 4자리
//     방 토큰  : v2.<기관 ID>.<방>.<날짜>.<서명> — 그날 자정(KST)에 끝난다
//     테스트 모드: tm.<기관 ID>.<사용자 ID>.<만료 ms>.<서명> — 12시간(부록 12-1), 앞머리가 달라 방 토큰과 섞이지 않는다
//   비밀값 SFL_ROOM_SECRET(32자 이상)이 없으면 아무 토큰도 만들거나 통과시키지 않는다. 구버전처럼 다른 키에서 파생하지 않는다.
import { createHmac, timingSafeEqual } from "crypto";

const secret = () => {
  const s = process.env.SFL_ROOM_SECRET?.trim() || "";
  return s.length >= 32 ? s : "";
};

export const roomAuthReady = () => !!secret();

/** 한국 시각 기준 오늘 날짜 YYYY-MM-DD */
export const today = (now = new Date()) => now.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

const mac = (msg: string) => createHmac("sha256", secret()).update(msg).digest();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function seatCode(institutionId: string, room: number, day = today()): string {
  return String(mac(`code|${institutionId}|${room}|${day}`).readUInt32BE(0) % 10000).padStart(4, "0");
}

const sig = (institutionId: string, room: number, day: string) =>
  mac(`token|${institutionId}|${room}|${day}`).toString("base64url").slice(0, 32);

export function signRoomToken(institutionId: string, room: number, day = today()): string {
  return `v2.${institutionId}.${room}.${day}.${sig(institutionId, room, day)}`;
}

export interface RoomClaim {
  institutionId: string;
  room: number;
}

/** 서명이 맞고 오늘 날짜인 토큰이면 기관·방을 돌려준다. 방 수 안인지는 부르는 쪽이 기관 설정으로 본다 */
export function readRoomToken(token: unknown, day = today()): RoomClaim | null {
  if (!secret() || typeof token !== "string" || token.length > 120) return null;
  const [v, inst, r, d, s, extra] = token.split(".");
  if (v !== "v2" || extra !== undefined || !UUID.test(inst ?? "") || d !== day || !s || !/^(?:[1-9]|[1-3][0-9]|40)$/.test(r ?? "")) return null;
  const room = Number(r);
  const want = Buffer.from(sig(inst, room, day));
  const got = Buffer.from(s);
  return got.length === want.length && timingSafeEqual(got, want) ? { institutionId: inst, room } : null;
}

/** R4 CSV 짝 번호: 같은 기관·날짜·회차·방의 사전·사후만 잇는다. 비밀값으로 섞어 방 번호 40개를 대입해도 거꾸로 못 푼다 */
export const pairId = (institutionId: string, day: string, run: number, room: number) =>
  mac(`pair|${institutionId}|${day}|${run}|${room}`).toString("hex").slice(0, 8);

/** 학생 요청의 방 토큰: x-room-token 머리글 */
export const roomFromRequest = (req: Request) => readRoomToken(req.headers.get("x-room-token"));

export const TEST_COOKIE = "sfl_tm";
export const TEST_MODE_MS = 12 * 60 * 60 * 1000;

const tmSig = (institutionId: string, userId: string, exp: number) =>
  mac(`tm|${institutionId}|${userId}|${exp}`).toString("base64url").slice(0, 32);

export function signTestMode(institutionId: string, userId: string, exp = Date.now() + TEST_MODE_MS): string {
  return `tm.${institutionId}.${userId}.${exp}.${tmSig(institutionId, userId, exp)}`;
}

export interface TestModeClaim {
  institutionId: string;
  userId: string;
  exp: number;
}

/** 서명이 맞고 안 끝난 테스트 모드 쿠키면 기관·켠 사람을 돌려준다. 그 사람이 아직 그 기관 소속인지는 부르는 쪽이 본다 */
export function readTestMode(value: unknown, now = Date.now()): TestModeClaim | null {
  if (!secret() || typeof value !== "string" || value.length > 160) return null;
  const [v, inst, user, e, s, extra] = value.split(".");
  if (v !== "tm" || extra !== undefined || !UUID.test(inst ?? "") || !UUID.test(user ?? "") || !/^\d{13}$/.test(e ?? "") || !s) return null;
  const exp = Number(e);
  if (exp <= now || exp > now + TEST_MODE_MS) return null;
  const want = Buffer.from(tmSig(inst, user, exp));
  const got = Buffer.from(s);
  return got.length === want.length && timingSafeEqual(got, want) ? { institutionId: inst, userId: user, exp } : null;
}

export const testModeFromRequest = (req: Request) =>
  readTestMode(new RegExp(`(?:^|;\\s*)${TEST_COOKIE}=([^;]+)`).exec(req.headers.get("cookie") ?? "")?.[1]);
