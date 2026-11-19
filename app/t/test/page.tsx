"use client";

// ━━━ T-06 이 PC의 테스트 모드 상태, 켜기와 끄기 ━━━
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { markDone } from "@/lib/v2/assessment";
import { refreshClassHours } from "@/lib/v2/classHours";
import { startTestLab } from "@/lib/v2/labMode";
import { ErrorNote, errorMessage, InstitutionPage, jsonBody, PageTitle, primary, request, secondary, type Institution } from "../_ui";
type Mode = { on: boolean; until?: string; code?: string };
function TestMode({ institution }: { institution: Institution }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let active = true;
    const check = () =>
      request<Mode>("/api/v2/teacher/test-mode")
        .then((d) => {
          if (active) {
            setMode(d);
            setErr("");
          }
        })
        .catch((e) => {
          if (active) setErr(errorMessage(e));
        });
    void check();
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 30_000);
    return () => {
      active = false;
      window.removeEventListener("focus", check);
      window.clearInterval(timer);
    };
  }, []);
  async function toggle() {
    if (!mode || busy) return;
    setBusy(true);
    setErr("");
    try {
      setMode(await request<Mode>("/api/v2/teacher/test-mode", jsonBody("POST", mode.on ? { on: false } : { institution: institution.id, on: true })));
    } catch (e) {
      setErr(errorMessage(e, { FORBIDDEN: "이 기관에서 켤 수 없습니다.", NO_SECRET: "서버 설정이 끝나지 않았습니다." }));
    } finally {
      setBusy(false);
    }
  }
  function enterLab() {
    startTestLab(mode?.code ?? institution.code); // 켠 기관은 서버 답이 기준. 방금 켠 응답에는 code 가 없어 이 화면의 기관이다
    markDone("pre"); // 사전 문항 관문 없이 허브로
    void refreshClassHours();
    router.push("/control");
  }
  return (
    <>
      <PageTitle title="테스트 모드" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="flex flex-col items-start rounded-xl border border-line bg-surface p-5">
          {!mode ? (
            <p role="status">{err ? "상태를 불러오지 못했습니다." : "불러오는 중입니다."}</p>
          ) : (
            <>
              <p role="status" className="mb-4 text-base font-bold">
                {mode.on ? "이 PC는 테스트 모드입니다." : "이 PC는 테스트 모드가 꺼져 있습니다."}
              </p>
              {mode.on && mode.until && (
                <p className="mb-6 text-label-neutral">
                  끝나는 시각{" "}
                  <time dateTime={mode.until} className="font-semibold">
                    {new Date(mode.until).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false })}
                  </time>
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                {mode.on && (
                  <button type="button" disabled={busy} onClick={enterLab} className={`${primary} min-w-32`}>
                    실습실로 이동
                  </button>
                )}
                <button disabled={busy} aria-busy={busy} onClick={toggle} className={`${mode.on ? secondary : primary} min-w-32`}>
                  {mode.on ? "끄기" : "켜기"}
                </button>
              </div>
            </>
          )}
          {err && (
            <div className="mt-5">
              <ErrorNote>{err}</ErrorNote>
            </div>
          )}
        </section>
        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-5 text-base font-bold">켜면 달라지는 것</h2>
          <ul className="list-inside list-disc space-y-4 text-label-neutral">
            <li>단계 잠금 풀림</li>
            <li>정답 채우기</li>
            <li>시연 키트 명령</li>
          </ul>
        </section>
      </div>
    </>
  );
}
export default function TestPage() {
  return <InstitutionPage>{(i) => <TestMode institution={i} />}</InstitutionPage>;
}
