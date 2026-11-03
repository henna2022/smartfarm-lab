"use client";

// ━━━ 스테이션 화면 공용 셸 — 7개 스테이션이 반복해 조립하던 LabShell 배선을 한 곳에 ━━━
//   ▸ 방 배지 + 선생님 확인 버튼 + 진행 배지를 매 스테이션이 손으로 다시 늘어놓지 않게 묶는다.
//   ▸ extraRight — 스테이션별로 헤더 오른쪽에 더 넣을 요소(있으면 TeacherCheckButton 뒤에 붙는다).
//   ▸ LabShell·RoomBadge는 "./shared"에서, TeacherCheckButton·ProgressBadge는 "./teacherCheck"
//     에서 가져온다 — 이 셸을 shared.tsx 안에 두면 shared → teacherCheck → shared 순환
//     참조가 생기므로(teacherCheck가 shared의 TestModeBanner를 쓴다) 별도 파일로 둔다.
import { RoomState } from "@/lib/sim";
import { LabShell, RoomBadge } from "./shared";
import { TeacherCheckButton, ProgressBadge } from "./teacherCheck";

export function StationShell({
  room,
  state,
  children,
  extraRight,
  pageHeader,
}: {
  room: string;
  /** 방 전체 상태 — TeacherCheckButton("깊이" 요약)·ProgressBadge(스테이션 진행) 모두 여기서 파생 */
  state: RoomState;
  children: React.ReactNode;
  extraRight?: React.ReactNode;
  pageHeader?: React.ReactNode;
}) {
  return (
    <LabShell
      backHref="/control"
      pageHeader={pageHeader}
      right={
        <>
          <RoomBadge room={room} />
          <TeacherCheckButton room={room} state={state} />
          {extraRight}
        </>
      }
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      {children}
    </LabShell>
  );
}
