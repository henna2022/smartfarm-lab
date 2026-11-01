// ━━━ 서버 전용 · 선생님·담당자·운영자 확인(FR-R3-02·03·05) ━━━
//   화면은 Supabase Auth 로그인(이메일 링크)으로 받은 access token 을 Authorization: Bearer 로 보낸다.
//   서버는 그 토큰을 Supabase(/auth/v1/user)에 물어 사용자를 확인하고, 소속(memberships)·운영자 여부를 서비스 키로 읽는다.
//   구버전의 공용 비밀번호(EDU_RESET_PIN·EDU_TEST_PIN)는 신버전 API 에서 쓰지 않는다.
import { db, rows } from "./db";

export type Role = "admin" | "teacher";

export interface Staff {
  userId: string;
  email: string;
  operator: boolean;
  memberships: { institution_id: string; role: Role }[];
}

const BEARER = /^Bearer ([A-Za-z0-9._-]{20,4096})$/;

/** 로그인한 사람이면 Staff, 아니면 null. DB 가 응답하지 않으면 DbError 를 던진다(부르는 쪽이 502) */
export async function staffFromRequest(req: Request): Promise<Staff | null> {
  const m = BEARER.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const res = await db("/auth/v1/user", { headers: { Authorization: `Bearer ${m[1]}` } }, 5000);
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new Error(`auth ${res.status}`);
  const user = (await res.json()) as { id?: string; email?: string };
  if (!user.id) return null;
  const id = encodeURIComponent(user.id);
  const [memberships, ops] = await Promise.all([
    rows<{ institution_id: string; role: Role }>(`memberships?user_id=eq.${id}&select=institution_id,role`),
    rows<{ user_id: string }>(`operators?user_id=eq.${id}&select=user_id`),
  ]);
  return { userId: user.id, email: user.email ?? "", operator: ops.length > 0, memberships };
}

/** 이 기관에서 roles 중 하나인가. 운영자는 allowOperator 일 때만 통과(권한 표 부록 2-2: 물 주기·초기화는 운영자 ×) */
export function canAct(s: Staff, institutionId: string, roles: Role[] = ["admin", "teacher"], allowOperator = false): boolean {
  if (allowOperator && s.operator) return true;
  return s.memberships.some((m) => m.institution_id === institutionId && roles.includes(m.role));
}
