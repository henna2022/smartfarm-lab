// 서버 전용 — 방 토큰(lib/roomToken.ts)을 그대로 DB에 두지 않고 SHA-256 으로만 남긴다.
export function isToken(v: unknown): v is string {
  return typeof v === "string" && v.length >= 16 && v.length <= 100;
}

export async function tokenHash(token: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 요청 본문 — 객체가 아니면(null·배열·숫자) 빈 객체로 본다(예외 대신 400 이 나가게) */
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const v: unknown = await req.json();
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
