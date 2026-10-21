// ━━━ 서버 전용 · 자리 코드(방별 4자리)와 방 확인 표시(서명 토큰) ━━━
//   로그인이 없는 수업이라 「이 PC가 정말 n번 방인가」를 확인할 길이 없었다(남의 방 번호로 먼저
//   내면 그 방을 차지). 선생님이 /teacher/codes 에서 방별 4자리 코드표를 출력해 자리에 두고,
//   학생은 AI 성능 대결에서 한 번 넣는다. 맞으면 서버가 그 방·그날에만 통하는 서명 토큰을 준다.
//   ▸ 코드와 토큰은 비밀값 + 방 번호 + 오늘 날짜(한국 시각)로 만든다 — DB 표가 필요 없고,
//     날짜가 바뀌면 둘 다 바뀐다(지난 수업 코드표로는 오늘 못 낸다).
//   ▸ 비밀값: EDU_ROOM_SECRET → 없으면 서버 전용인 서비스 키에서 파생. 둘 다 없으면 쓰지 않는다.
import { createHmac, timingSafeEqual } from "crypto";

const SECRET = process.env.EDU_ROOM_SECRET?.trim() || (process.env.EDU_SUPABASE_SERVICE_KEY ? `dg-room:${process.env.EDU_SUPABASE_SERVICE_KEY}` : "");

export const roomCodeReady = () => !!SECRET;

/** 한국 시각 기준 오늘 날짜 YYYY-MM-DD */
export const today = (now = new Date()) => now.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

const mac = (msg: string) => createHmac("sha256", SECRET).update(msg).digest();

/** 그날 n번 방의 4자리 코드(0000~9999) */
export function roomCode(room: number, day = today()): string {
  return String(mac(`code|${room}|${day}`).readUInt32BE(0) % 10000).padStart(4, "0");
}

const sig = (room: number, day: string) => mac(`token|${room}|${day}`).toString("base64url").slice(0, 32);

/** 코드를 맞힌 PC에 주는 방 확인 표시 — 그 방·그날에만 통한다 */
export function signRoomToken(room: number, day = today()): string {
  return `v1.${room}.${day}.${sig(room, day)}`;
}

export function verifyRoomToken(token: unknown, room: number, day = today()): boolean {
  if (!SECRET || typeof token !== "string" || token.length > 100) return false;
  const [v, r, d, s] = token.split(".");
  if (v !== "v1" || r !== String(room) || d !== day || !s) return false;
  const want = Buffer.from(sig(room, day));
  const got = Buffer.from(s);
  return got.length === want.length && timingSafeEqual(got, want);
}
