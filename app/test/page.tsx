"use client";

// ━━━ test.smartfarm-lab.com 첫 화면(2026-11-15 본인): 팀 비번 한 번 → 번호·로그인 없이 모든 화면 목록 ━━━
//   입장하면 이 브라우저에 시험 기관(testlab) 1번 방 토큰·시험 선생님 세션·테스트 모드·시험 키트가 함께 들어간다
//   (app/api/test-pass). 방 토큰이 자정(KST)에 끝나므로 목록도 그때까지만 열어 둔다.
import { useEffect, useId, useState, type FormEvent } from "react";
import { LESSONS } from "@/lib/learning";
import { safeGet, safeRemove, safeSet } from "@/lib/sim";
import { markDone } from "@/lib/v2/assessment";
import { refreshClassHours } from "@/lib/v2/classHours";
import { startLab } from "@/lib/v2/labMode";
import { setRoomSession } from "@/lib/v2/roomSession";
import { saveTokens, staffFetch } from "@/lib/v2/staffSession";

const KEY = "sfl:test-pass";
type Pass = { institution: { id: string; code: string; name: string }; until: number };
const errors: Record<string, string> = {
  BAD_PASSWORD: "비밀번호가 맞지 않아요.",
  RATE_LIMITED: "여러 번 틀렸어요. 1분 뒤 다시 넣어 주세요.",
  NOT_FOUND: "이 주소에서는 시험 입장을 쓸 수 없어요.",
  NOT_READY: "시험 계정 설정이 끝나지 않았어요.",
};

/** 다음 한국 자정(방 토큰이 끝나는 때) */
function kstMidnight(now = Date.now()) {
  const k = new Date(now + 9 * 3600_000);
  return Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + 1) - 9 * 3600_000;
}

function readPass(): Pass | null {
  try {
    const p = JSON.parse(safeGet(KEY) ?? "null") as Pass | null;
    return p && p.until > Date.now() ? p : null;
  } catch {
    return null;
  }
}

function screens(p: Pass) {
  const q = `?institution=${encodeURIComponent(p.institution.id)}`;
  const k = `/k/${encodeURIComponent(p.institution.code)}`;
  return [
    { title: "첫 화면", items: [["네 갈래 고르기 (smartfarm-lab.com)", "/start"]] },
    {
      title: "개인 · 시험 키트",
      items: [["나의 학습", "/learn"], ["내 키트 준비", "/learn/kit"], ["학습 기록", "/learn/journal"], ...LESSONS.map((l, i) => [`미션 ${String(i + 1).padStart(2, "0")} ${l.title}`, `/learn/${l.id}`])],
    },
    {
      title: `학생 · ${p.institution.name} 1번 방 (테스트 모드)`,
      items: [
        ["기관 입장", k], ["방 고르기", `${k}/room`], ["실습 허브", "/control"], ["사전 문항", "/control/pre"],
        ["STEP 1 날씨 데이터", "/control/weather"], ["STEP 2 AI 비전", "/control/transfer"], ["STEP 3 센서", "/control/sensor"], ["STEP 4 자동화", "/control/auto"],
        ["AI 대결 소개", "/control/battle/intro"], ["AI 대결", "/control/battle"], ["대결 조정", "/control/battle/tune"], ["골든벨 · 사후 문항", "/control/quiz"],
      ],
    },
    {
      title: "선생님 · 시험 선생님",
      items: [["로그인 · 우리 기관", "/t"], ["수업 현황", `/t/class${q}`], ["흙 수분 관리", `/t/care${q}`], ["자리 코드표", `/t/codes${q}`], ["전자칠판", `/t/board${q}`], ["테스트 모드", `/t/test${q}`], ["준비시간", `/t/prep${q}`], ["학기 말 설문", `/t/survey${q}`]],
    },
    { title: "기관 관리자", items: [["선생님 관리", `/t/members${q}`], ["자리 코드표", `/t/codes${q}`]] },
    { title: "전시", items: [["졸업전시 영상 · 키트 연동", "/video"]] },
  ];
}

/** 수업 판(2·3·4시간판, lib/v2/classHours.ts). 시험 선생님 권한으로 testlab 값을 바꾸고 이 PC 저장분도 새로 받는다 */
function HoursPicker({ id }: { id: string }) {
  const [hours, setHours] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    staffFetch("/api/v2/me")
      .then((r) => r.json())
      .then((d: { institutions?: { id: string; class_hours?: number }[] }) => setHours(d.institutions?.find((i) => i.id === id)?.class_hours ?? 3))
      .catch(() => setErr("판을 불러오지 못했어요. 다시 입장해 보세요."));
  }, [id]);
  async function pick(h: 2 | 3 | 4) {
    setBusy(true);
    setErr("");
    try {
      const r = await staffFetch("/api/v2/teacher/class-hours", { method: "POST", body: JSON.stringify({ institution: id, hours: h }), signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error();
      setHours(h);
      await refreshClassHours();
    } catch {
      setErr("바꾸지 못했어요. 다시 입장해 보세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-8 rounded-xl border border-line bg-surface p-5">
      <h2 className="font-bold text-label-strong">수업 판</h2>
      <p className="mt-1 text-label-neutral">시험 기관 전체에 바로 적용돼요. 같이 시험하는 사람의 학생 화면도 같은 판으로 바뀌어요.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {([2, 3, 4] as const).map((h) => (
          <button key={h} type="button" aria-pressed={hours === h} disabled={busy || hours === null} onClick={() => pick(h)}
            className="min-h-10 rounded-lg border border-line px-4 font-semibold aria-pressed:border-primary-normal aria-pressed:bg-primary-normal aria-pressed:text-label-on-primary disabled:opacity-60">
            {h}시간판
          </button>
        ))}
      </div>
      {err && <p role="alert" className="mt-3 font-semibold text-red">{err}</p>}
    </section>
  );
}

export default function TestHome() {
  const [pass, setPass] = useState<Pass | null>(null);
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const id = useId();
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 입장 기록은 하이드레이션 뒤 브라우저 저장소에서 읽는다
    setPass(readPass());
    setReady(true);
  }, []);

  async function enter(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/test-pass", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }), signal: AbortSignal.timeout(15_000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(errors[d.error] ?? "연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
        return;
      }
      setRoomSession(d.institution.code, { room: d.room, token: d.token });
      startLab(d.institution.code);
      markDone("pre"); // 허브·STEP 을 열 때마다 사전 문항으로 돌리지 않게. 사전 문항은 목록에서 따로 연다
      saveTokens(d.staff);
      const next: Pass = { institution: d.institution, until: Math.min(Date.now() + 12 * 3600_000, kstMidnight()) };
      safeSet(KEY, JSON.stringify(next));
      setPass(next);
      setPassword("");
    } catch {
      setErr("연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main lang="ko" className="min-h-svh break-keep bg-bg-alt px-4 py-10 text-label-normal sm:px-8">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-2xl font-bold text-label-strong">스마트팜 실습실 시험 화면</h1>
        {!ready ? null : !pass ? (
          <form onSubmit={enter} className="mt-8 max-w-md rounded-xl border border-line bg-surface p-5">
            <label htmlFor={`${id}-pw`} className="block font-semibold">팀 비밀번호</label>
            <input id={`${id}-pw`} type="password" required autoComplete="current-password" value={password} disabled={busy}
              onChange={(e) => { setPassword(e.target.value); setErr(""); }}
              className="mt-2 block min-h-11 w-full rounded-lg border border-line bg-surface px-3 focus-visible:outline-2 focus-visible:outline-primary-readable" />
            <button disabled={busy} aria-busy={busy} className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary-normal px-4 font-semibold text-label-on-primary disabled:bg-fill-normal disabled:text-label-neutral">
              입장
            </button>
            {err && <p role="alert" className="mt-4 font-semibold text-red">{err}</p>}
          </form>
        ) : (
          <>
            <p className="mt-3 text-label-neutral">
              코드·로그인 없이 바로 열려요. 끝나는 시각{" "}
              {new Date(pass.until).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false })}
              {" · "}
              <button type="button" className="font-semibold text-primary-readable underline underline-offset-4" onClick={() => { safeRemove(KEY); setPass(null); }}>
                다시 입장
              </button>
            </p>
            <HoursPicker id={pass.institution.id} />
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              {screens(pass).map((g) => (
                <section key={g.title} className="rounded-xl border border-line bg-surface p-5">
                  <h2 className="mb-3 font-bold text-label-strong">{g.title}</h2>
                  <ul className="flex flex-col">
                    {g.items.map(([name, href]) => (
                      <li key={href + name}>
                        <a href={href} className="flex min-h-10 items-center rounded px-2 text-primary-readable hover:bg-fill-normal focus-visible:outline-2 focus-visible:outline-primary-readable">{name}</a>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <p className="mt-6 text-label-neutral">코드를 넣는 입장 화면은 시크릿 창에서 personal·student·teacher·org 주소를 열어 보세요.</p>
          </>
        )}
      </div>
    </main>
  );
}
