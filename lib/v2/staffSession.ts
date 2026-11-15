"use client";

// ━━━ 신버전 선생님 로그인(브라우저) — Supabase Auth REST, supabase-js 없이 ━━━
//   ▸ 이메일 링크(FR-R3-03): /auth/v1/otp 에 create_user:false 로 보낸다. 초대받아 계정이 있는 이메일만 링크가 간다.
//     링크를 누르면 로그인 화면 주소 # 뒤에 access_token·refresh_token 이 붙어 돌아온다.
//   ▸ 학교 메일이 링크를 막으면 이메일+비밀번호(/auth/v1/token?grant_type=password).
//   ▸ 세션은 이 브라우저 localStorage 에만 둔다(supabase-js 기본과 같은 자리). 만료 1분 전에 refresh_token 으로 바꾼다.
//   환경변수: NEXT_PUBLIC_SFL_SUPABASE_URL, NEXT_PUBLIC_SFL_SUPABASE_ANON_KEY(공개 키)
import { safeGet, safeSet } from "../sim";

const URL_ = process.env.NEXT_PUBLIC_SFL_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SFL_SUPABASE_ANON_KEY;
const KEY = "sfl_staff_session";

export const authConfigured = () => !!(URL_ && ANON);

interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number; // 초
}

const save = (s: Session | null) => safeSet(KEY, JSON.stringify(s));
const load = (): Session | null => {
  try {
    const s = JSON.parse(safeGet(KEY) ?? "null") as Session | null;
    return s && typeof s.access_token === "string" && typeof s.refresh_token === "string" ? s : null;
  } catch {
    return null;
  }
};

const auth = (path: string, body: unknown) =>
  fetch(`${URL_}/auth/v1/${path}`, {
    method: "POST",
    headers: { apikey: ANON!, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });

const fromTokenResponse = (t: { access_token?: string; refresh_token?: string; expires_in?: number }): Session | null =>
  t.access_token && t.refresh_token
    ? { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (t.expires_in ?? 3600) }
    : null;

/** 로그인 링크 보내기. 계정이 없는 이메일도 같은 결과로 보인다(어떤 이메일이 있는지 알려 주지 않게) */
export async function sendLoginLink(email: string, returnTo: string): Promise<boolean> {
  const res = await fetch(`${URL_}/auth/v1/otp?redirect_to=${encodeURIComponent(returnTo)}`, {
    method: "POST",
    headers: { apikey: ANON!, "Content-Type": "application/json" },
    body: JSON.stringify({ email, create_user: false }),
    signal: AbortSignal.timeout(10_000),
  });
  return res.ok || res.status === 400 || res.status === 422; // 없는 계정: 400/422 → 화면은 똑같이 「메일을 보냈어요」
}

export async function signInWithPassword(email: string, password: string): Promise<boolean> {
  const res = await auth("token?grant_type=password", { email, password });
  const s = res.ok ? fromTokenResponse(await res.json()) : null;
  save(s);
  return !!s;
}

/** 서버가 대신 로그인해 받은 토큰을 이 브라우저 세션으로 둔다(test 주소 자동 입장, app/api/test-pass) */
export function saveTokens(t: { access_token?: string; refresh_token?: string; expires_in?: number }): boolean {
  const s = fromTokenResponse(t);
  save(s);
  return !!s;
}

/** 이메일 링크로 돌아온 주소(# 뒤)에 토큰이 있으면 저장하고 주소에서 지운다 */
export function takeSessionFromUrl(): boolean {
  const h = new URLSearchParams(window.location.hash.slice(1));
  const s = fromTokenResponse({
    access_token: h.get("access_token") ?? undefined,
    refresh_token: h.get("refresh_token") ?? undefined,
    expires_in: Number(h.get("expires_in")) || undefined,
  });
  if (!s) return false;
  save(s);
  history.replaceState(null, "", window.location.pathname + window.location.search);
  return true;
}

export async function accessToken(): Promise<string | null> {
  const s = load();
  if (!s) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  const res = await auth("token?grant_type=refresh_token", { refresh_token: s.refresh_token }).catch(() => null);
  const next = res?.ok ? fromTokenResponse(await res.json()) : null;
  save(next);
  return next?.access_token ?? null;
}

export function signOut() {
  const s = load();
  save(null);
  if (s) fetch(`${URL_}/auth/v1/logout`, { method: "POST", headers: { apikey: ANON!, Authorization: `Bearer ${s.access_token}` } }).catch(() => {});
}

/** 로그인 토큰을 붙여 신버전 선생님 API 를 부른다 */
export async function staffFetch(path: string, init: RequestInit = {}) {
  const t = await accessToken();
  return fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(init.headers ?? {}) },
  });
}
