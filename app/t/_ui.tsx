"use client";

// ━━━ T·A 공통: 로그인 확인, 기관 머리, 권한별 메뉴와 API 오류 ━━━
import { Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { accessToken, signOut, staffFetch, takeSessionFromUrl } from "@/lib/v2/staffSession";
import { areaOf } from "@/lib/site";

export type Institution = { id: string; code: string; name: string; room_count: number; role: string; tune_minutes?: number; class_hours?: number };
export type Me = { email: string; operator: boolean; institutions: Institution[] };
export const primary =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-primary-normal px-4 py-2.5 text-sm font-semibold text-label-on-primary transition-colors hover:bg-primary-strong disabled:cursor-not-allowed disabled:bg-fill-normal disabled:text-label-neutral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-readable";
export const secondary =
  "inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-surface px-4 py-2 text-sm font-semibold text-label-normal transition-colors hover:bg-fill-normal disabled:cursor-not-allowed disabled:text-label-alternative focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-readable";
export const input =
  "mt-2 block min-h-10 w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm text-label-normal focus-visible:outline-2 focus-visible:outline-primary-readable";
export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    public data: Record<string, unknown>,
  ) {
    super(code);
  }
}
export function errorMessage(error: unknown, specific: Record<string, string> = {}) {
  if (!(error instanceof ApiError)) return "서버에 연결하지 못했습니다.";
  if (error.status === 401) return "다시 로그인해 주세요.";
  if (specific[error.code]) return specific[error.code];
  if (error.status === 502 || error.status === 503) return "서버에 연결하지 못했습니다.";
  if (error.code === "FORBIDDEN") return "이 기관 권한이 없습니다.";
  return "다시 시도해 주세요.";
}
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await staffFetch(path, { ...init, signal: AbortSignal.timeout(15_000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && window.location.pathname !== "/t") window.location.replace("/t");
    throw new ApiError(d.error ?? "UNKNOWN", r.status, d);
  }
  return d as T;
}
export const jsonBody = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
export function ErrorNote({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="rounded-xl border border-line bg-surface p-3 text-sm font-semibold text-red">
      {children}
    </p>
  ) : null;
}

/** 이 주소의 갈래(lib/site.ts). 하이드레이션 중에는 null(모든 메뉴) */
export const useArea = () => useSyncExternalStore(() => () => {}, () => areaOf(window.location.host), () => null);

/** org(기관 관리자) 주소에 두는 메뉴. teacher 주소에서는 선생님 관리만 뺀다(2026-11-15 본인 「기관 관리자 화면」) */
const ORG_MENUS = ["/t/members", "/t/codes", "/t/report"];

/** 기관 메뉴: 수업 도구와 역할별 기록·관리. area 가 org·teacher 면 그 주소 몫만 */
export const menus = (i: Institution, operator: boolean, area: ReturnType<typeof areaOf> = null) =>
  [
    { href: "/t/class", name: "수업 현황", show: true },
    { href: "/t/care", name: "흙 수분 관리", show: !operator },
    { href: "/t/codes", name: "자리 코드표", show: true },
    { href: "/t/board", name: "전자칠판", show: true },
    { href: "/t/test", name: "테스트 모드", show: true },
    { href: "/t/report", name: "기관 보고", show: true },
    { href: "/t/prep", name: "준비시간", show: !operator },
    { href: "/t/members", name: "선생님 관리", show: operator || i.role === "admin" },
    { href: "/t/survey", name: "학기 말 설문", show: !operator },
  ].filter((m) => m.show && (area === "org" ? ORG_MENUS.includes(m.href) : area !== "teacher" || m.href !== "/t/members"));

export function StaffFrame({ me, institution, children, bare = false }: { me: Me | null; institution?: Institution; children: ReactNode; bare?: boolean }) {
  const path = usePathname();
  const area = useArea();
  if (bare)
    return (
      <main lang="ko" className="min-h-svh min-w-0 break-keep bg-bg-alt p-4 text-sm text-label-normal sm:px-8">
        {children}
      </main>
    );
  return (
    <main lang="ko" className="min-h-svh min-w-0 break-keep bg-bg-alt text-sm text-label-normal">
      <header className="border-b border-line bg-surface print:hidden">
        <div className="mx-auto flex min-h-20 max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3 sm:px-8">
          <Link href="/t" className="flex min-h-11 min-w-0 items-center text-base font-bold">
            {institution?.name ?? (me ? "우리 기관" : area === "org" ? "기관 관리자 로그인" : "선생님 로그인")}
          </Link>
          {me && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="min-w-0 text-label-neutral [overflow-wrap:anywhere]">{me.email}</span>
              {me.operator && <span className="font-semibold text-label-neutral">운영자</span>}
              <button
                className="min-h-11 font-semibold text-primary-readable underline underline-offset-4"
                onClick={() => {
                  signOut();
                  window.location.replace("/t");
                }}
              >
                로그아웃
              </button>
            </div>
          )}
        </div>
      </header>
      {institution && (
        <nav aria-label="기관 메뉴" className="overflow-x-auto border-b border-line bg-surface print:hidden">
          <div className="mx-auto flex w-full max-w-[1440px] px-2 sm:px-8">
            {menus(institution, !!me?.operator, area).map((t) => (
              <Link
                key={t.href}
                href={`${t.href}?institution=${encodeURIComponent(institution.id)}`}
                aria-current={path === t.href ? "page" : undefined}
                className={`flex min-h-14 shrink-0 items-center justify-center whitespace-nowrap border-b-2 px-4 text-sm font-semibold transition-colors sm:px-6 ${path === t.href ? "border-inverse-bg text-label-strong" : "border-transparent text-label-neutral hover:bg-fill-normal"}`}
              >
                {t.name}
              </Link>
            ))}
          </div>
        </nav>
      )}
      <div className="mx-auto w-full max-w-[1440px] px-5 py-8 sm:px-8 sm:py-10 print:max-w-none print:p-0">{children}</div>
    </main>
  );
}

function InstitutionBody({ children, bare }: { children: (i: Institution, me: Me) => ReactNode; bare: boolean }) {
  const id = useSearchParams().get("institution") ?? "";
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let active = true;
    takeSessionFromUrl();
    async function load() {
      if (!(await accessToken())) {
        if (active) window.location.replace("/t");
        return;
      }
      const d = await request<Me>("/api/v2/me");
      if (active) setMe(d);
    }
    void load().catch((e) => {
      if (active) setErr(errorMessage(e));
    });
    return () => {
      active = false;
    };
  }, []);
  const institution = me?.institutions.find((i) => i.id === id);
  return (
    <StaffFrame me={me} institution={institution} bare={bare}>
      {err ? (
        <ErrorNote>{err}</ErrorNote>
      ) : !me ? (
        <p role="status">불러오는 중입니다.</p>
      ) : !institution ? (
        <ErrorNote>이 기관 권한이 없습니다.</ErrorNote>
      ) : (
        <div key={institution.id}>{children(institution, me)}</div>
      )}
    </StaffFrame>
  );
}
export function InstitutionPage({ children, bare = false }: { children: (i: Institution, me: Me) => ReactNode; bare?: boolean }) {
  return (
    <Suspense
      fallback={
        <main lang="ko" className="break-keep p-8" role="status">
          불러오는 중입니다.
        </main>
      }
    >
      <InstitutionBody bare={bare}>{children}</InstitutionBody>
    </Suspense>
  );
}
export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-center justify-between gap-4 print:hidden">
      <h1 className="text-2xl font-bold text-label-strong">{title}</h1>
      {children}
    </div>
  );
}
