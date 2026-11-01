"use client";

// ━━━ T-01 선생님 로그인 + 소속 기관 (/t) — R3 기능 확인용 임시 화면, 디자인은 R1 에서 새로 그린다 ━━━
//   이메일 링크가 기본, 학교 메일이 링크를 막으면 「비밀번호로 로그인」. 로그인하면 /api/v2/me 로 소속 기관을 읽는다.
import { useEffect, useState } from "react";
import Link from "next/link";
import { authConfigured, sendLoginLink, signInWithPassword, signOut, staffFetch, takeSessionFromUrl } from "@/lib/v2/staffSession";

type Me = { email: string; operator: boolean; institutions: { id: string; code: string; name: string; room_count: number; role: string }[] };

export default function StaffHome() {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const loadMe = async () => {
    const r = await staffFetch("/api/v2/me").catch(() => null);
    setMe(r?.ok ? ((await r.json()) as Me) : null);
    setChecking(false);
  };

  useEffect(() => {
    takeSessionFromUrl();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 로그인 세션은 브라우저 저장소에 있어 하이드레이션 뒤에만 읽을 수 있다
    loadMe();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (usePassword) {
        if (await signInWithPassword(email.trim(), password)) await loadMe();
        else setErr("이메일이나 비밀번호가 맞지 않습니다.");
      } else {
        if (await sendLoginLink(email.trim(), `${window.location.origin}/t`)) setSent(true);
        else setErr("메일을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
      }
    } catch {
      setErr("연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    }
    setBusy(false);
  };

  return (
    <main lang="ko" className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-8 break-keep px-4 py-10 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-txt2">스마트팜 실습실 선생님</p>
          <h1 className="mt-1 text-3xl font-extrabold">{me ? "우리 기관" : "로그인"}</h1>
        </div>
        {me && (
          <button
            type="button"
            onClick={() => {
              signOut();
              setMe(null);
            }}
            className="min-h-11 rounded-xl border border-brd px-4 font-bold"
          >
            로그아웃 ({me.email})
          </button>
        )}
      </header>

      {!authConfigured() && <p role="alert" className="text-base font-bold text-red">서버에 로그인 설정(NEXT_PUBLIC_SFL_SUPABASE_URL)이 없습니다.</p>}

      {!checking && me && (
        <section className="grid gap-4 sm:grid-cols-2">
          {me.institutions.length === 0 && (
            <p className="text-base text-txt2">소속된 기관이 없습니다. 학교 담당자에게 초대를 요청해 주세요.</p>
          )}
          {me.institutions.map((i) => (
            <article key={i.id} className="flex flex-col gap-3 rounded-3xl bg-bg-card p-6 shadow-sm">
              <h2 className="text-xl font-extrabold">{i.name}</h2>
              <p className="text-sm text-txt2">
                방 {i.room_count}개 · 학생 입장 주소 /k/{i.code} · {i.role === "admin" ? "담당자" : "선생님"}
              </p>
              <Link href={`/t/codes?institution=${i.id}`} className="inline-flex min-h-11 w-fit items-center rounded-xl bg-g1 px-5 font-extrabold text-bg-card">
                오늘 자리 코드표
              </Link>
            </article>
          ))}
        </section>
      )}

      {!checking && !me && authConfigured() && (
        <form onSubmit={submit} className="flex max-w-md flex-col gap-4 rounded-3xl bg-bg-card p-6 shadow-sm">
          {sent ? (
            <>
              <p role="status" className="text-base font-bold">
                {email} 로 로그인 링크를 보냈습니다. 메일의 링크를 눌러 주세요.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSent(false);
                  setUsePassword(true);
                }}
                className="text-sm font-bold text-txt2 underline"
              >
                메일이 오지 않으면 비밀번호로 로그인
              </button>
              <button type="button" onClick={() => setSent(false)} className="text-sm font-bold text-txt2 underline">
                이메일 다시 입력
              </button>
            </>
          ) : (
            <>
              <label className="text-base font-extrabold">
                학교 이메일
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  className="mt-2 block min-h-12 w-full rounded-xl border border-brd bg-bg-main px-3 text-base"
                />
              </label>
              {usePassword && (
                <label className="text-base font-extrabold">
                  비밀번호
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    className="mt-2 block min-h-12 w-full rounded-xl border border-brd bg-bg-main px-3 text-base"
                  />
                </label>
              )}
              {err && (
                <p role="alert" className="text-[14px] font-bold text-red">
                  {err}
                </p>
              )}
              <button type="submit" disabled={busy} className="min-h-12 rounded-xl bg-g1 font-extrabold text-bg-card disabled:opacity-40">
                {usePassword ? "로그인" : "로그인 링크 받기"}
              </button>
              <button type="button" onClick={() => setUsePassword((v) => !v)} className="text-sm font-bold text-txt2 underline">
                {usePassword ? "이메일 링크로 로그인" : "메일 링크가 오지 않으면 비밀번호로 로그인"}
              </button>
            </>
          )}
        </form>
      )}
    </main>
  );
}
