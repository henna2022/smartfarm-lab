"use client";

// ━━━ T-03 전자칠판: 전체 방 대결 순위, 20개 초과 시 두 열 ━━━
import Link from "next/link";
import { ErrorNote, InstitutionPage, type Institution } from "../_ui";
import { BattleTable, overviewUrl, rankedRooms, teacherUrl, useTeacherPoll, type Overview } from "../_overview";

function Board({ institution }: { institution: Institution }) {
  const { data, error } = useTeacherPoll<Overview>(overviewUrl(institution.id), 10_000);
  const rows = rankedRooms(data?.rooms ?? [], true);
  const split = rows.length > 20;
  const middle = Math.ceil(rows.length / 2);
  // 1280×720 스크롤 없이: 머리(약 10rem)를 뺀 높이를 한 열의 줄 수(+표 머리)로 나눈다
  const rowHeight = `min(3.25rem, calc((100svh - 10rem) / ${(split ? middle : rows.length) + 1}))`;
  return (
    <>
      <Link
        href={teacherUrl("class", institution.id)}
        className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-readable underline underline-offset-4"
      >
        수업 현황
      </Link>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h1 className="text-2xl font-bold text-label-strong">{institution.name}</h1>
        {data && <p className="font-semibold sm:text-lg">{rows.filter((r) => r.room.battle).length}개 방이 도전했어요.</p>}
      </div>
      <ErrorNote>{error ? `${error}${data ? " 마지막으로 받은 순위입니다." : ""}` : ""}</ErrorNote>
      {!data ? (
        <p role="status" className="py-4">
          {error ? "순위를 불러오지 못했습니다." : "불러오는 중입니다."}
        </p>
      ) : (
        <div className={`grid items-start gap-4 ${split ? "md:grid-cols-2" : ""}`}>
          <BattleTable rows={split ? rows.slice(0, middle) : rows} compact rowHeight={rowHeight} label={split ? "대결 순위 앞쪽" : "대결 순위"} />
          {split && <BattleTable rows={rows.slice(middle)} compact rowHeight={rowHeight} label="대결 순위 뒤쪽" />}
        </div>
      )}
    </>
  );
}
export default function BoardPage() {
  return <InstitutionPage bare>{(i) => <Board institution={i} />}</InstitutionPage>;
}
