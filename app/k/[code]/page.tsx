"use client";

// ━━━ S-01 기관 입장: 시작 또는 오늘 들어온 방 확인 ━━━
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { getRoomSession, type RoomSession } from "@/lib/v2/roomSession";
import { startLab, leaveLab, expireLab, getLabCode } from "@/lib/v2/labMode";
import { refreshClassHours } from "@/lib/v2/classHours";
import { primary, secondary, StudentFrame, useInstitution } from "../_ui";

export default function EnterPage() {
  const code = String(useParams<{ code: string }>().code).toLowerCase();
  const router = useRouter();
  const { inst, error } = useInstitution(code);
  const [session, setSession] = useState<RoomSession | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const current = getRoomSession(code);
    if (current) {
      startLab(code);
      void refreshClassHours(); // STEP 화면을 처음 열 때부터 수업 판에 맞는 단계로
    } else if (getLabCode() === code) expireLab(code);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 오늘 방 토큰은 하이드레이션 뒤 브라우저 저장소에서 읽는다
    setSession(current);
    // 저장소 확인 전에는 시작 동작을 막는다.
    setReady(true);
  }, [code]);
  const roomPath = `/k/${encodeURIComponent(code)}/room`;
  return (
    <StudentFrame>
      <section className="mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center px-5 py-16 sm:px-10">
        <div className="flex min-h-[26rem] w-full flex-col items-center justify-center rounded-xl border border-line bg-surface px-5 py-14 text-center sm:px-12 sm:py-20">
          {session && inst ? (
            <>
              <p className="mb-6 text-lg font-semibold text-label-neutral">{inst.name}</p>
              <h1 role="status" className="text-6xl font-bold sm:text-8xl">
                {session.room}번 방
              </h1>
              <Link href="/control" className={`${primary} mt-12 w-full max-w-xs text-lg`}>
                실습 시작
              </Link>
              <button
                className={`${secondary} mt-4`}
                onClick={() => {
                  leaveLab(code);
                  router.push(roomPath);
                }}
              >
                다른 방 고르기
              </button>
            </>
          ) : (
            <>
              <h1 className="max-w-4xl text-3xl font-bold leading-snug sm:text-5xl lg:text-6xl">
                {inst?.name ?? (error ? "입장할 수 없습니다" : "불러오는 중")}
              </h1>
              {error && (
                <p role="alert" className="mt-6 text-red">
                  {error}
                </p>
              )}
              {ready && inst ? (
                <Link href={roomPath} className={`${primary} mt-12 w-full max-w-xs text-lg`}>
                  시작
                </Link>
              ) : (
                <button disabled className={`${primary} mt-12 w-full max-w-xs text-lg`}>
                  시작
                </button>
              )}
            </>
          )}
        </div>
      </section>
    </StudentFrame>
  );
}
