/** 서버 전용 · 요청 본문 — 객체가 아니면(null·배열·숫자) 빈 객체로 본다(예외 대신 400 이 나가게) */
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const v: unknown = await req.json();
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
