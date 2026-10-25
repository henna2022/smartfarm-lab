// 서버 전용 · 테스트 모드 켜짐 쿠키(dg_tm)의 서명 — /api/test-mode 가 굽고 확인하며,
// /api/device 는 교탁 보드(esp32-00) 명령을 이 쿠키가 있는 PC에서만 받는다.
//   서명 비밀은 EDU_TEST_SECRET 뿐이다. 없으면 아무 쿠키도 통과하지 않는다(테스트 모드를 켤 수 없음).
//   예전에는 비밀번호에서 만들었는데, 그러면 비밀번호를 아는 사람이 서명을 직접 계산해
//   POST 없이(분당 8회 제한도 거치지 않고) 쿠키를 만들 수 있었다.
import { createHmac, timingSafeEqual } from "crypto";

export const TEST_COOKIE = "dg_tm";
const SECRET = process.env.EDU_TEST_SECRET?.trim() || null;

export const testSecretReady = () => !!SECRET;

const sign = (secret: string, exp: string) => createHmac("sha256", secret).update(exp).digest("hex");

/** 만료 시각(ms)까지 유효한 쿠키 값 — testSecretReady() 일 때만 부른다 */
export function signTestCookie(exp: string): string {
  if (!SECRET) throw new Error("EDU_TEST_SECRET 없음");
  return `${exp}.${sign(SECRET, exp)}`;
}

/** 서명·만료가 모두 성립하는 쿠키인가 (형식이 조금이라도 어긋나면 false) */
export function validTestCookie(raw: string | undefined): boolean {
  if (!raw || !SECRET) return false;
  const [exp, sig] = raw.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Date.now()) return false;
  const expected = sign(SECRET, exp);
  // 길이가 다르면 timingSafeEqual 이 던진다 — 먼저 확인하고 같은 길이일 때만 비교
  if (sig.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
