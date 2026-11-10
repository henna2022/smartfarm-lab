import "server-only";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const COOKIE = "personal_kit_session";
export const hashSecret = (value: string) => createHash("sha256").update(value).digest("hex");
export class PersonalError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function personalConfig() {
  const url = process.env.PERSONAL_SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.PERSONAL_SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new PersonalError(503, "개인 키트 연결 서비스를 준비 중이에요. 잠시 후 다시 시도해 주세요.");
  const parsed = new URL(url);
  const school = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".supabase.co") || parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.username || parsed.password || (school && new URL(school).hostname === parsed.hostname)) {
    throw new PersonalError(503, "개인용 연결 설정을 확인해야 해요.");
  }
  return { url, key };
}
export function configured() { try { personalConfig(); return true; } catch { return false; } }
export async function database<T>(path: string, body?: unknown, method = "POST"): Promise<T> {
  const { url, key } = personalConfig();
  const response = await fetch(`${url}/rest/v1/${path}`, {
    method, headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new PersonalError(503, "키트 연결 서비스에 응답이 없어요. 잠시 후 다시 시도해 주세요.");
  if (response.status === 204) return undefined as T;
  return response.json();
}
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store, private", "Vary": "Cookie", "Referrer-Policy": "no-referrer" } });
}
export function errorResponse(error: unknown) {
  return json({ error: error instanceof PersonalError ? error.message : "연결을 완료하지 못했어요. 잠시 후 다시 시도해 주세요." }, error instanceof PersonalError ? error.status : 503);
}
export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  // Next dev may normalize nextUrl's hostname to localhost. Use the actual
  // request Host only for loopback development; public deployments must set origin.
  const host = request.headers.get("host") || "";
  const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ? `http://${host}` : null;
  const expected = process.env.PERSONAL_APP_ORIGIN || local;
  if (!expected || origin !== expected || request.headers.get("sec-fetch-site") === "cross-site") throw new PersonalError(403, "이 화면에서 다시 연결해 주세요.");
}
export async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new PersonalError(415, "요청 형식을 확인해 주세요.");
  // Bound actual streamed bytes; Content-Length alone is not trustworthy.
  const reader = request.body?.getReader();
  if (!reader) throw new PersonalError(400, "입력 내용을 확인해 주세요.");
  const chunks: Uint8Array[] = []; let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      total += value.length;
      if (total > 2048) { await reader.cancel(); throw new PersonalError(413, "입력 내용이 너무 길어요."); }
      chunks.push(value);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data;
  } catch (error) {
    if (error instanceof PersonalError) throw error;
    throw new PersonalError(400, "입력 내용을 확인해 주세요.");
  } finally { reader.releaseLock(); }
}
