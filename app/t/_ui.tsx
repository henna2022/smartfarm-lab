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

/** 기관 메뉴. main 은 줄에, record 는 「기록」 펼침에. also 는 그 메뉴 밑에 딸린 주소(메뉴에 불이 들어옴).
 *  2026-12-18 정리안 F1: 수업 준비(테스트 모드·자리 코드표·설정) · 수업 현황(전자칠판) · 수업 결과(기관 보고) */
export type Menu = { href: string; name: string; group: "main" | "record"; also?: string[] };
export const menus = (i: Institution, operator: boolean, area: ReturnType<typeof areaOf> = null): Menu[] => {
  const all: (Menu & { show: boolean })[] =
    area === "org" // org(기관 관리자) 주소 메뉴는 그대로(2026-11-15 본인 「기관 관리자 화면」). teacher 주소에서는 선생님 관리를 뺀다
      ? [
          { href: "/t/members", name: "선생님 관리", group: "main", show: operator || i.role === "admin" },
          { href: "/t/codes", name: "자리 코드표", group: "main", show: true },
          { href: "/t/report", name: "기관 보고", group: "main", show: true },
        ]
      : [
          { href: "/t/ready", name: "수업 준비", group: "main", show: true, also: ["/t/test", "/t/codes"] },
          { href: "/t/class", name: "수업 현황", group: "main", show: true, also: ["/t/board"] },
          { href: "/t/result", name: "수업 결과", group: "main", show: true, also: ["/t/report"] },
          { href: "/t/care", name: "흙 수분 관리", group: "main", show: !operator },
          { href: "/t/prep", name: "준비시간", group: "record", show: !operator },
          { href: "/t/survey", name: "학기 말 설문", group: "record", show: !operator },
          { href: "/t/members", name: "선생님 관리", group: "record", show: (operator || i.role === "admin") && area !== "teacher" },
        ];
  return all.filter((m) => m.show);
};

/** 내 첫 수업 준비시간 기록이 없으면 true(「기록」 메뉴에 점). 운영자는 묻지 않는다 */
function usePrepNeeded(institution: Institution | undefined, enabled: boolean) {
  const [need, setNeed] = useState(false);
  const id = institution?.id;
  useEffect(() => {
    if (!id || !enabled) return;
    let active = true;
    request<{ log: unknown }>(`/api/v2/teacher/prep?institution=${encodeURIComponent(id)}`)
      .then((d) => active && setNeed(!d.log))
      .catch((e) => active && console.warn("prep:", errorMessage(e)));
    return () => {
      active = false;
    };
  }, [id, enabled]);
  return need;
}

export function StaffFrame({ me, institution, children, bare = false }: { me: Me | null; institution?: Institution; children: ReactNode; bare?: boolean }) {
  const path = usePathname();
  const area = useArea();
  const prepNeeded = usePrepNeeded(institution, !!me && !me.operator && area !== "org");
  const list = institution ? menus(institution, !!me?.operator, area) : [];
  const records = list.filter((t) => t.group === "record");
  const tab = "flex min-h-14 shrink-0 items-center justify-center whitespace-nowrap border-b-2 px-4 text-sm font-semibold transition-colors sm:px-6";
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
        <nav aria-label="기관 메뉴" className="overflow-x-auto border-b border-line bg-surface md:overflow-visible print:hidden">
          <div className="mx-auto flex w-full max-w-[1440px] px-2 sm:px-8">
            {list.filter((t) => t.group === "main").map((t) => {
              const on = path === t.href || !!t.also?.includes(path);
              return (
                <Link
                  key={t.href}
                  href={`${t.href}?institution=${encodeURIComponent(institution.id)}`}
                  aria-current={path === t.href ? "page" : undefined}
                  className={`${tab} ${on ? "border-inverse-bg text-label-strong" : "border-transparent text-label-neutral hover:bg-fill-normal"}`}
                >
                  {t.name}
                </Link>
              );
            })}
            {records.length > 0 && (
              <details key={path} className="relative ml-auto shrink-0">
                <summary
                  className={`${tab} cursor-pointer list-none gap-1 ${records.some((t) => t.href === path) ? "border-inverse-bg text-label-strong" : "border-transparent text-label-neutral hover:bg-fill-normal"}`}
                >
                  기록
                  {prepNeeded && <span aria-label="적을 것 있음" className="size-2 rounded-full bg-orange" />}
                  <span aria-hidden="true">▾</span>
                </summary>
                <ul className="absolute right-0 z-20 min-w-48 rounded-lg border border-line bg-surface p-1 shadow-lg">
                  {records.map((t) => (
                    <li key={t.href}>
                      <Link
                        href={`${t.href}?institution=${encodeURIComponent(institution.id)}`}
                        aria-current={path === t.href ? "page" : undefined}
                        className="flex min-h-11 items-center justify-between gap-3 rounded px-3 font-semibold hover:bg-fill-normal"
                      >
                        {t.name}
                        {t.href === "/t/prep" && prepNeeded && <span className="text-xs text-orange">적어 주세요</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            )}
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
