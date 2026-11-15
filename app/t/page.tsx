"use client";

// ━━━ T-01 이메일·비밀번호 로그인, 초대 수락과 우리 기관 ━━━
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { accessToken, authConfigured, sendLoginLink, signInWithPassword, takeSessionFromUrl } from "@/lib/v2/staffSession";
import { studentHost } from "@/lib/site";
import { ApiError, ErrorNote, input, jsonBody, menus, PageTitle, primary, request, errorMessage, StaffFrame, useArea, type Me } from "./_ui";

export default function StaffHome() {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [status, setStatus] = useState("");
  const [host, setHost] = useState("");
  const accepting = useRef(false);
  const area = useArea();
  const loadMe = useCallback(async () => {
    try {
      if (!(await accessToken())) {
        setMe(null);
        return;
      }
      const next = await request<Me>("/api/v2/me");
      setMe(next);
      const token = new URLSearchParams(window.location.search).get("invite");
      if (token && !accepting.current) {
        accepting.current = true;
        try {
          const d = await request<{ institution: { name: string } }>("/api/v2/invitations/accept", jsonBody("POST", { token }));
          setStatus(`${d.institution.name}에 들어왔습니다.`);
          setMe(await request<Me>("/api/v2/me"));
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) setMe(null);
          setErr(errorMessage(e, { INVALID_INVITATION: "초대받은 이메일로 로그인해 주세요." }));
        } finally {
          const url = new URL(window.location.href);
          url.searchParams.delete("invite");
          history.replaceState(null, "", url.pathname + url.search + url.hash);
          accepting.current = false;
        }
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else setErr(errorMessage(e));
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => {
    takeSessionFromUrl();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 표시할 호스트는 브라우저 주소에서 읽는다
    setHost(window.location.host);
    // 브라우저 세션을 복원한 뒤 소속과 초대를 확인한다.
    void loadMe();
  }, [loadMe]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      if (usePassword) {
        if (await signInWithPassword(email.trim(), password)) await loadMe();
        else setErr("이메일이나 비밀번호가 맞지 않습니다.");
      } else {
        const invite = new URLSearchParams(window.location.search).get("invite");
        const redirect = `${window.location.origin}/t${invite ? `?invite=${encodeURIComponent(invite)}` : ""}`;
        if (await sendLoginLink(email.trim(), redirect)) setSent(true);
        else setErr("메일을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
      }
    } catch {
      setErr("서버에 연결하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <StaffFrame me={me}>
      {!authConfigured() && <ErrorNote>서버에 로그인 설정이 없습니다.</ErrorNote>}
      <ErrorNote>{err}</ErrorNote>
      {status && (
        <p role="status" className="mb-6 rounded-xl bg-sub-normal p-3 font-semibold text-label-normal">
          {status}
        </p>
      )}
      {checking ? (
        <p role="status" className="mt-6">
          불러오는 중입니다.
        </p>
      ) : me ? (
        <>
          <PageTitle title="우리 기관" />
          {me.institutions.length === 0 ? (
            <p className="rounded-xl border border-line bg-surface p-5 text-label-neutral">소속된 기관이 없습니다. 학교 담당자에게 초대를 요청해 주세요.</p>
          ) : (
            <ul className="flex flex-col gap-5">
              {me.institutions.map((i) => (
                <li
                  key={i.id}
                  className="grid min-w-0 gap-6 rounded-xl border border-line bg-surface p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-center lg:gap-12"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap gap-3 text-sm text-label-neutral">
                      <span>{i.role === "admin" ? "담당자" : "선생님"}</span>
                      {me.operator && <span>운영자</span>}
                      <span>방 {i.room_count}개</span>
                    </p>
                    <h2 className="mt-3 text-base font-bold text-label-strong">
                      <Link
                        href={`/t/class?institution=${encodeURIComponent(i.id)}`}
                        className="inline-flex min-h-11 items-center rounded text-primary-readable focus-visible:outline-2 focus-visible:outline-primary-readable"
                      >
                        {i.name}
                      </Link>
                    </h2>
                    <p className="mt-4 text-sm text-label-neutral">학생 입장 주소</p>
                    <p className="mt-1 font-semibold [overflow-wrap:anywhere]">
                      {studentHost(host)}/k/{i.code}
                    </p>
                  </div>
                  <nav aria-label={`${i.name} 메뉴`} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {menus(i, me.operator, area).map((m) => (
                      <Link
                        key={m.href}
                        href={`${m.href}?institution=${encodeURIComponent(i.id)}`}
                        className="flex min-h-20 items-center justify-center rounded-lg border border-line bg-surface px-3 text-center font-semibold transition-colors hover:border-inverse-bg hover:bg-fill-normal focus-visible:outline-2 focus-visible:outline-primary-readable"
                      >
                        {m.name}
                      </Link>
                    ))}
                  </nav>
                </li>
              ))}
            </ul>
          )}
          {area === "org" && <p className="mt-6 text-label-neutral">수업 도구는 선생님 주소(teacher.smartfarm-lab.com)에 있어요.</p>}
          {area === "teacher" && me.institutions.some((i) => i.role === "admin") && (
            <p className="mt-6 text-label-neutral">선생님 관리는 기관 관리자 주소(org.smartfarm-lab.com)에 있어요.</p>
          )}
        </>
      ) : (
        <div className="grid min-h-[65svh] items-center gap-10 py-8 md:grid-cols-2 lg:gap-20">
          <div>
            <h1 className="text-2xl font-bold text-label-strong">
              {area === "org" ? "기관 관리자" : "우리 기관에"}
              <br />
              로그인
            </h1>
          </div>
          <form onSubmit={submit} className="w-full max-w-xl rounded-xl border border-line bg-surface p-5">
            {sent && !usePassword ? (
              <p role="status" className="mb-6 text-base font-bold">
                메일함에서 링크를 눌러 주세요.
              </p>
            ) : (
              <>
                <label className="block font-semibold">
                  이메일
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    disabled={busy}
                    onChange={(e) => setEmail(e.target.value)}
                    className={input}
                  />
                </label>
                {usePassword && (
                  <label className="mt-5 block font-semibold">
                    비밀번호
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      disabled={busy}
                      onChange={(e) => setPassword(e.target.value)}
                      className={input}
                    />
                  </label>
                )}
                <button disabled={busy || !authConfigured()} aria-busy={busy} className={`${primary} mt-6 w-full`} type="submit">
                  {usePassword ? "로그인" : "로그인 링크 받기"}
                </button>
              </>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setUsePassword((v) => !v);
                setSent(false);
              }}
              className="mt-4 min-h-11 text-sm font-semibold text-primary-readable underline underline-offset-4"
            >
              {usePassword ? "이메일 링크로 로그인" : "비밀번호로 로그인"}
            </button>
          </form>
        </div>
      )}
    </StaffFrame>
  );
}
