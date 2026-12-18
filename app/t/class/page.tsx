"use client";

// ━━━ T-02 수업 현황: 수업 중에 보는 급한 일, 방별 진행, 대결. 수업 뒤 기록은 /t/result, 설정·초기화는 /t/ready ━━━
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ErrorNote, InstitutionPage, PageTitle, secondary, type Institution } from "../_ui";
import { BattleTable, elapsed, overviewUrl, rankedRooms, teacherUrl, useTeacherPoll, type Overview, type Room } from "../_overview";

const steps = [
  { key: "weather", name: "날씨" },
  { key: "ai", name: "AI" },
  { key: "sensor", name: "센서" },
  { key: "auto", name: "자동화" },
] as const;
const stageNames: Record<string, string> = {
  hub: "실습실",
  weather: "날씨",
  ai: "AI",
  sensor: "센서",
  auto: "자동화",
  battle: "대결",
  tune: "검토",
  quiz: "퀴즈",
};
const trialNames: Record<string, string> = { internet: "인터넷", kit: "키트 응답 없음", choice: "학생 선택" };
const disconnected = (room: Room, now: string) => room.kit !== null && elapsed(now, room.lastAt) > 50_000;

function Classroom({ institution }: { institution: Institution }) {
  const { data, error } = useTeacherPoll<Overview>(overviewUrl(institution.id), 10_000);
  const [highlight, setHighlight] = useState<number | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    },
    [],
  );
  const rooms = data?.rooms.filter((r) => r.room > 0) ?? [];
  const urgent = rooms.flatMap((r) => {
    const items: { key: string; room: number; text: string }[] = [];
    if (disconnected(r, data!.now)) items.push({ key: `${r.room}-kit`, room: r.room, text: "키트 끊김" });
    if (r.progress?.help) {
      items.push({
        key: `${r.room}-help`,
        room: r.room,
        text: `도움 요청 · ${stageNames[r.progress.help.step] ?? r.progress.help.step} · ${Math.floor(elapsed(data!.now, r.progress.help.at) / 60_000)}분째`,
      });
    }
    if (r.progress?.trial) items.push({ key: `${r.room}-trial`, room: r.room, text: `체험 · ${trialNames[r.progress.trial] ?? r.progress.trial}` });
    if (r.progress && r.progress.at !== "hub" && elapsed(data!.now, r.progress.atSince) > 600_000) {
      items.push({
        key: `${r.room}-stuck`,
        room: r.room,
        text: `${stageNames[r.progress.at] ?? r.progress.at} · ${Math.floor(elapsed(data!.now, r.progress.atSince) / 60_000)}분째`,
      });
    }
    return items;
  });
  function focusRoom(room: number) {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    setHighlight(room);
    const target = document.getElementById(`room-${room}`);
    target?.scrollIntoView({ behavior: "instant", block: "center" });
    target?.focus({ preventScroll: true });
    highlightTimer.current = setTimeout(() => setHighlight(null), 3000);
  }
  return (
    <>
      <PageTitle title="수업 현황">
        <span className="text-sm text-label-neutral">10초마다 갱신</span>
      </PageTitle>
      <ErrorNote>{error ? `${error}${data ? " 마지막으로 받은 현황입니다." : ""}` : ""}</ErrorNote>
      {!data ? (
        <p role="status" className="py-5">
          {error ? "현황을 불러오지 못했습니다." : "불러오는 중입니다."}
        </p>
      ) : (
        <>
          <section aria-labelledby="urgent-title" className="mb-6 rounded-xl border border-line bg-surface p-5">
            <h2 id="urgent-title" className="text-base font-bold">
              급한 일 <span className="text-label-neutral">{urgent.length}</span>
            </h2>
            {urgent.length ? (
              <ul className="mt-2 grid max-h-40 gap-x-4 overflow-y-auto sm:grid-cols-2 xl:grid-cols-4">
                {urgent.map((item) => (
                  <li key={item.key}>
                    <a
                      href={`#room-${item.room}`}
                      onClick={(e) => {
                        e.preventDefault();
                        history.replaceState(null, "", `#room-${item.room}`);
                        focusRoom(item.room);
                      }}
                      className="flex min-h-11 flex-wrap items-center gap-x-2 rounded px-1 text-sm font-semibold text-orange underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary-readable"
                    >
                      <span>{item.room}번 방</span>
                      <span>{item.text}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-label-neutral">지금 손댈 일 없음</p>
            )}
          </section>
          <section aria-labelledby="rooms-title">
            <h2 id="rooms-title" className="mb-3 text-base font-bold">
              방별 진행 <span className="text-base font-normal text-label-neutral">{rooms.length}개 방</span>
            </h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
              {rooms.map((r) => {
                const status = r.progress?.trial ? "체험" : r.kit === null ? "키트 없음" : disconnected(r, data.now) ? "끊김" : "연결";
                return (
                  <li
                    key={r.room}
                    id={`room-${r.room}`}
                    tabIndex={-1}
                    className={`min-w-0 scroll-mt-5 rounded-xl border bg-surface p-5 focus-visible:outline-2 focus-visible:outline-primary-readable ${highlight === r.room ? "border-inverse-bg outline-2 outline-primary-readable" : "border-line"}`}
                  >
                    <h3 className="text-base font-bold">{r.room}번 방</h3>
                    <div
                      className="my-2 grid grid-cols-2 gap-1"
                      role="img"
                      aria-label={steps.map((s) => `${s.name} ${r.progress?.[s.key] ? "완료" : "미완료"}`).join(", ")}
                    >
                      {steps.map((s) => (
                        <span
                          key={s.key}
                          aria-hidden="true"
                          className={`whitespace-nowrap rounded py-1 text-center text-xs font-semibold ${r.progress?.[s.key] ? "bg-sub-normal text-primary-readable" : "bg-fill-normal text-label-neutral"}`}
                        >
                          {s.name}
                        </span>
                      ))}
                    </div>
                    {r.assess && (
                      <div className="mb-2 grid grid-cols-2 gap-1" role="img" aria-label={`사전 ${r.assess.pre ? "냄" : "안 냄"}, 사후 ${r.assess.post ? "냄" : "안 냄"}`}>
                        {(["pre", "post"] as const).map((k) => (
                          <span
                            key={k}
                            aria-hidden="true"
                            className={`whitespace-nowrap rounded py-1 text-center text-xs font-semibold ${r.assess![k] ? "bg-sub-normal text-primary-readable" : "bg-fill-normal text-label-neutral"}`}
                          >
                            {k === "pre" ? "사전" : "사후"}
                          </span>
                        ))}
                      </div>
                    )}
                    <p className={`text-xs font-semibold ${status === "끊김" || status === "체험" ? "text-orange" : "text-label-neutral"}`}>키트 · {status}</p>
                    <p className="mt-1 flex flex-wrap items-baseline justify-between gap-x-1 text-xs text-label-neutral">
                      <span>STEP 2 정확도</span>
                      <strong className="text-sm text-label-normal">{r.valAcc == null ? "-" : `${Math.round(r.valAcc * 100)}%`}</strong>
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
          <section aria-labelledby="battle-title" className="mt-8">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="battle-title" className="text-base font-bold">
                대결
              </h2>
              <Link href={teacherUrl("board", institution.id)} className={secondary}>
                전자칠판 열기
              </Link>
            </div>
            <BattleTable rows={rankedRooms(rooms)} />
          </section>
        </>
      )}
    </>
  );
}
export default function ClassPage() {
  return <InstitutionPage>{(i) => <Classroom institution={i} />}</InstitutionPage>;
}
