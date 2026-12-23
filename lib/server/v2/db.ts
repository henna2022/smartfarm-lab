// ━━━ 서버 전용 · 신버전 DB(supabase/v2/schema.sql) 호출 ━━━
//   ▸ 구버전 교육용 DB(NEXT_PUBLIC_EDU_*·EDU_SUPABASE_SERVICE_KEY)와 섞이지 않게 환경변수 이름을 SFL_ 로 따로 둔다.
//       SFL_SUPABASE_URL           https://<ref>.supabase.co
//       SFL_SUPABASE_SERVICE_KEY   service_role 키(서버 전용)
//   ▸ supabase-js 없이 PostgREST REST 만 쓴다(구버전과 같은 이유: 학교망 웹소켓 차단, 번들 크기).
//   ▸ 환경변수는 요청마다 읽는다. 시험이 값을 바꿔 가며 같은 모듈을 부른다.

export class DbError extends Error {
  constructor(public status: number) {
    super(`db ${status}`);
  }
}

const env = () => ({ url: process.env.SFL_SUPABASE_URL?.trim() || "", key: process.env.SFL_SUPABASE_SERVICE_KEY?.trim() || "" });

export const dbReady = () => {
  const { url, key } = env();
  return !!(url && key);
};

export async function db(path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const { url, key } = env();
  return fetch(`${url}${path}`, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}

/** PostgREST 표 요청. 행 배열을 돌려주고, 실패하면 DbError */
export async function rows<T>(path: string, init?: RequestInit): Promise<T[]> {
  const res = await db(`/rest/v1/${path}`, init);
  if (!res.ok) throw new DbError(res.status);
  const text = await res.text(); // 쓰기의 기본값(return=minimal)은 201 이어도 본문이 비어 온다
  return text ? (JSON.parse(text) as T[]) : [];
}

export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const res = await db(`/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
  if (!res.ok) throw new DbError(res.status);
  const text = await res.text(); // void 함수는 빈 본문(204)으로 온다
  return (text ? JSON.parse(text) : null) as T;
}

/** 공용 요청 제한(rate_limits 표). 이번 요청을 세고, 창 안에서 max 를 넘었으면 true */
export const overLimit = (key: string, windowSeconds: number, max: number) =>
  rpc<boolean>("rate_limit", { p_key: key, p_window_seconds: windowSeconds, p_max: max });

export interface Institution {
  id: string;
  code: string;
  name: string;
  crop_id: string;
  room_count: number;
  tune_minutes: number;
}

export const INSTITUTION_CODE = /^[a-z0-9]{3,12}$/;

export async function institutionByCode(code: string): Promise<Institution | null> {
  if (!INSTITUTION_CODE.test(code)) return null;
  const [row] = await rows<Institution>(`institutions?code=eq.${code}&select=id,code,name,crop_id,room_count,tune_minutes`);
  return row ?? null;
}

export async function institutionById(id: string): Promise<Institution | null> {
  const [row] = await rows<Institution>(`institutions?id=eq.${encodeURIComponent(id)}&select=id,code,name,crop_id,room_count,tune_minutes`);
  return row ?? null;
}
