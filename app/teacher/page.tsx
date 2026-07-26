"use client";

// ━━━ 선생님 전용 화면 (학생 실습 흐름과 분리) ━━━
//   ▸ 방별 리더보드는 원래 학생 허브(/control) 하단에 접이식으로 붙어 있었다.
//     학생 화면에 교사용 정보가 섞여 있는 구조라 이 페이지로 떼어냈다.
//   ▸ 교사 노트북·교탁 PC에는 방 배정이 없다 → 방 잠금(useRequireRoom)을 걸지 않는다.
//   ▸ 학생 허브에서 링크하지 않는다. 주소를 직접 열어 쓴다 (강사 가이드에 안내).
import Link from "next/link";
import { useEffect, useState } from "react";
import { eduConfigured, fetchRoomScores, type RoomScoreRow } from "@/lib/eduSupabase";
import { resetAllRoomsFully } from "@/lib/resetLocal";
import { fmtTime } from "../control/shared";
import { Sprout, Trophy, RotateCcw, TriangleAlert, Eraser } from "lucide-react";

const POLL_MS = 10_000;

type ResetResult = { target: string; ok: boolean; detail: string };

// ━━━ 실습 데이터 초기화 (PIN 잠금) ━━━
//   ▸ PIN 은 서버(/api/reset)에서 검사한다 — 여기에 숫자를 두면 학생이 번들에서 읽는다.
//   ▸ 실수로 누르는 것을 막는 잠금장치이지 보안 장치가 아니다. 주소를 아는 사람은
//     PIN 을 추측해 볼 수 있으므로, 수업 뒤에는 프로젝트를 폐기하는 원칙 그대로 간다.
function ResetPanel() {
  const [pin, setPin] = useState("");
  const [alsoLocal, setAlsoLocal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ResetResult[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const run = async () => {
    if (busy || pin.length === 0) return;
    setBusy(true);
    setResults(null);
    setMessage(null);
    try {
      const post = (verify?: boolean) =>
        fetch("/api/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(verify ? { pin, verify: true } : { pin }),
        });

      // ① 비밀번호부터 확인한다 — 틀린 비밀번호로도 "되돌릴 수 없어요" 경고를 먼저
      //    보게 되면 그 경고가 무뎌진다. 이 호출은 아무것도 지우지 않는다.
      const check = await post(true);
      if (check.status === 403) {
        setMessage("비밀번호가 맞지 않아요.");
        setPin("");
        return;
      }
      if (check.status === 429) {
        setMessage("시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.");
        return;
      }
      if (!check.ok) {
        setMessage(`초기화 요청이 실패했어요. (HTTP ${check.status})`);
        return;
      }

      // ② 비밀번호가 맞을 때만 되돌릴 수 없다는 경고를 띄운다
      if (
        !confirm(
          "리더보드·측정값·보드 상태를 모두 지웁니다. 되돌릴 수 없어요. 진행할까요?"
        )
      ) {
        return;
      }

      const res = await post();
      if (res.status === 429) {
        setMessage("시도가 너무 잦아요. 1분 뒤에 다시 눌러 주세요.");
        return;
      }
      if (!res.ok) {
        setMessage(`초기화 요청이 실패했어요. (HTTP ${res.status})`);
        return;
      }
      const data = (await res.json()) as {
        results: ResetResult[];
        usingServiceKey: boolean;
      };
      setResults(data.results);
      if (!data.usingServiceKey) {
        setMessage(
          "서비스 키가 설정돼 있지 않아 일부 항목은 지우지 못했을 수 있어요. 아래 결과를 확인하세요."
        );
      }
      if (alsoLocal) {
        await resetAllRoomsFully(); // 이 PC 의 진행 상태 + 학습 모델
      }
      setPin("");
    } catch {
      setMessage("초기화 중 문제가 생겼어요. 인터넷을 확인하고 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-10 rounded-2xl bg-bg-card p-5 sm:p-6 shadow-sm max-w-2xl">
      <h2 className="text-lg font-extrabold mb-1.5 flex items-center gap-2">
        <Eraser className="w-5 h-5 text-g1 shrink-0" />
        실습 데이터 초기화
      </h2>
      <p className="text-sm text-txt2 leading-relaxed mb-4">
        리더보드·측정값·보드 제어 상태를 지웁니다. 되돌릴 수 없어요. 비밀번호를 넣어야
        실행됩니다.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-bold text-txt2 mb-1.5 block">비밀번호</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setMessage(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) void run();
            }}
            placeholder="••••"
            className="w-32 rounded-xl border border-brd bg-bg-main px-3 py-2.5 text-sm font-mono font-bold tracking-widest text-txt2 focus:border-g1 focus:outline-none"
          />
        </label>
        <button
          onClick={run}
          disabled={busy || pin.length === 0}
          className="text-sm font-extrabold rounded-xl px-5 py-2.5 bg-red text-white transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {busy ? "지우는 중…" : "초기화 실행"}
        </button>
      </div>

      <label className="mt-3.5 flex items-center gap-2 text-sm text-txt2">
        <input
          type="checkbox"
          checked={alsoLocal}
          onChange={(e) => setAlsoLocal(e.target.checked)}
          className="accent-g1"
        />
        이 PC 의 진행 상태와 학습 모델도 함께 지우기
      </label>

      {message && (
        <p className="mt-3 text-sm font-bold text-[#B45309] flex items-start gap-1.5">
          <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{message}</span>
        </p>
      )}

      {results && (
        <ul className="mt-3 space-y-1.5" style={{ animation: "fadeIn 0.3s ease-out" }}>
          {results.map((r) => (
            <li
              key={r.target}
              className={`text-sm font-bold ${r.ok ? "text-g1" : "text-red"}`}
            >
              {r.ok ? "✓" : "✕"} {r.target} — {r.detail}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-xs text-txt3 leading-relaxed">
        학생 PC 각각에 쌓인 진행 상태는 서버가 지울 수 없어요. 그건 각 PC 의 허브
        하단에서 &lsquo;모든 방 초기화 (선생님용)&rsquo;를 눌러 주세요.
      </p>
    </section>
  );
}

export default function TeacherPage() {
  const [rows, setRows] = useState<RoomScoreRow[] | null>(null);
  const [lastAt, setLastAt] = useState<string | null>(null);
  const configured = eduConfigured();

  useEffect(() => {
    if (!configured) return;
    let alive = true;
    const tick = async () => {
      const r = await fetchRoomScores();
      // null(미설치·순단)은 조용히 무시 — 마지막으로 받은 표를 그대로 둔다
      if (alive && r) {
        setRows(r);
        setLastAt(new Date().toISOString());
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [configured]);

  const scored = (rows ?? []).filter((r) => r.val_acc != null);

  return (
    <div className="lab-page min-h-screen">
      <header className="border-b border-brd bg-white/85 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center gap-4">
          <span className="flex items-center gap-2 font-extrabold text-g1">
            <Sprout className="w-5 h-5 shrink-0" />
            <span className="text-[15px]">스마트팜 실습실</span>
          </span>
          <span className="text-sm font-bold text-white bg-g1 px-3.5 py-1.5 rounded-full whitespace-nowrap">
            선생님 화면
          </span>
          <Link
            href="/control"
            className="ml-auto text-sm font-bold text-txt3 hover:text-g1 whitespace-nowrap"
          >
            실습실로 ›
          </Link>
        </div>
      </header>

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-2xl font-extrabold mb-1.5 flex items-center gap-2">
          <Trophy className="w-6 h-6 text-g1 shrink-0" />방별 리더보드
        </h1>
        <p className="text-sm text-txt2 leading-relaxed mb-6">
          각 방이 STEP 2 홀드아웃 평가에서 낸 최고 검증 정확도예요. {POLL_MS / 1000}초마다
          새로 고쳐요. 이 화면은 학생 실습실과 분리돼 있어서 그대로 띄워 두셔도 됩니다.
        </p>

        {!configured ? (
          <div className="bg-bg-card rounded-2xl p-6 shadow-sm">
            <p className="text-sm text-txt2 leading-relaxed">
              교육용 데이터베이스가 설정되지 않은 빌드예요. 리더보드는 실물 모드에서만
              동작합니다.
            </p>
          </div>
        ) : (
          <div className="bg-bg-card rounded-2xl p-5 sm:p-6 shadow-sm">
            {scored.length === 0 ? (
              <p className="text-sm text-txt3 py-6 text-center">
                아직 올라온 기록이 없어요. 방에서 홀드아웃 평가를 마치면 최고 기록이
                여기에 올라와요.
              </p>
            ) : (
              <div className="overflow-x-auto thin-scroll">
                <table className="w-full text-sm max-w-2xl">
                  <thead>
                    <tr className="text-txt3 bg-[#F7F7F4]">
                      <th className="text-left font-semibold px-3 py-2.5">순위</th>
                      <th className="text-left font-semibold px-3 py-2.5">방</th>
                      <th className="text-left font-semibold px-3 py-2.5">검증 정확도</th>
                      <th className="text-left font-semibold px-3 py-2.5">표본 수</th>
                      <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">
                        갱신 시각
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {scored.map((r, i) => (
                      <tr
                        key={r.room}
                        className={`border-t border-brd ${i === 0 ? "bg-g5" : ""}`}
                      >
                        <td className="px-3 py-2.5 font-mono font-bold text-txt3">{i + 1}</td>
                        <td className="px-3 py-2.5 font-extrabold text-txt2 whitespace-nowrap">
                          {r.room}번 방
                        </td>
                        <td
                          className={`px-3 py-2.5 font-mono font-extrabold ${
                            i === 0 ? "text-g1" : "text-txt2"
                          }`}
                        >
                          {(r.val_acc! * 100).toFixed(1)}%
                        </td>
                        <td className="px-3 py-2.5 font-mono text-txt2">
                          {r.samples != null ? `${r.samples}장` : "—"}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-txt3 whitespace-nowrap">
                          {fmtTime(r.updated_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {lastAt && (
              <p className="mt-4 text-xs text-txt3 inline-flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                마지막 갱신 {fmtTime(lastAt)}
              </p>
            )}
          </div>
        )}

        <p className="mt-6 text-xs text-txt3 leading-relaxed max-w-2xl">
          경쟁이 과열되면 이렇게 안내해 주세요 — 리더보드 숫자는 등수가 아니라 실험
          기록이에요. 홀드아웃 문제가 방마다 달라서 점수만으로 비교할 수 없어요.
        </p>

        <ResetPanel />
      </main>
    </div>
  );
}
