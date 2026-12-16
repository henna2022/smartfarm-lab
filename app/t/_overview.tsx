"use client";

// ━━━ 선생님 화면 공통: v2 계약 타입, 보이는 동안 갱신, 대결 순위 ━━━
import { useCallback, useEffect, useState } from "react";
import { errorMessage, request } from "./_ui";

export type Room = {
  room: number;
  kit: string | null;
  lastAt: string | null;
  latest: { temp: number | null; hum: number | null; soil: number | null; light: number | null } | null;
  progress: {
    weather: boolean;
    ai: boolean;
    sensor: boolean;
    auto: boolean;
    at: string;
    atSince: string;
    trial: string | null;
    updatedAt: string;
    help?: { step: string; at: string } | null; // 힌트를 다 보고도 막혀 「선생님 부르기」를 누른 STEP
  } | null;
  valAcc: number | null;
  battle: { score: number; leaf: number | null; ripe: number | null } | null;
  assess: { pre: boolean; post: boolean } | null; // R4: 오늘 · 이번 회차에 사전 · 사후를 냈는지(0번 방은 null)
};
export type Overview = { now: string; rooms: Room[] };
export type CareHistory = {
  range: "24h" | "7d";
  bucketMinutes: 30 | 180;
  rooms: { room: number; kit: string | null; series: { t: string; soil: number | null; temp: number | null; hum: number | null }[]; watered: string[] }[];
};
export const roomName = (room: number) => (room === 0 ? "시연 키트 (0번)" : `${room}번 방`);
export const teacherUrl = (screen: string, institution: string) => `/t/${screen}?institution=${encodeURIComponent(institution)}`;
export const overviewUrl = (institution: string) => `/api/v2/teacher/overview?institution=${encodeURIComponent(institution)}`;
export const elapsed = (now: string, since: string | null) => (since ? Math.max(0, Date.parse(now) - Date.parse(since)) : Infinity);

/** 늦게 도착한 이전 기관·기간 응답은 버린다. 숨겨진 탭에서는 새 요청을 시작하지 않는다. */
export function useTeacherPoll<T>(path: string, interval: number) {
  const [snapshot, setSnapshot] = useState<{ path: string; data: T } | null>(null);
  const [failure, setFailure] = useState<{ path: string; message: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 기관·기간 변경이나 재시도 때 이전 요청 오류를 비운다
    setFailure(null);
    let active = true;
    let running = false;
    let again = false;
    async function load() {
      if (!active || document.hidden) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const data = await request<T>(path);
        if (active) {
          setSnapshot({ path, data });
          setFailure(null);
        }
      } catch (e) {
        if (active) setFailure({ path, message: errorMessage(e) });
      } finally {
        running = false;
        if (active && again) {
          again = false;
          void load();
        }
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!running) void load();
    }, interval);
    const visible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [path, interval, revision]);
  return { data: snapshot?.path === path ? snapshot.data : null, error: failure?.path === path ? failure.message : "", refresh };
}

export function rankedRooms(rooms: Room[], includeUnplayed = false) {
  const played = rooms.filter((r) => r.room > 0 && r.battle).sort((a, b) => b.battle!.score - a.battle!.score || a.room - b.room);
  const ranked = played.map((room, index) => ({ room, rank: played.findIndex((r) => r.battle!.score === room.battle!.score) + 1, order: index }));
  if (includeUnplayed) {
    rooms
      .filter((r) => r.room > 0 && !r.battle)
      .sort((a, b) => a.room - b.room)
      .forEach((room) => ranked.push({ room, rank: 0, order: ranked.length }));
  }
  return ranked;
}
export function BattleTable({
  rows,
  compact = false,
  label = "대결 순위",
  rowHeight,
}: {
  rows: ReturnType<typeof rankedRooms>;
  compact?: boolean;
  label?: string;
  rowHeight?: string;
}) {
  const cell = compact ? "px-1 leading-none sm:px-2" : "px-2 py-3 sm:px-4";
  const row = rowHeight ? { height: rowHeight } : undefined;
  const score = (value: number | null | undefined) => (value == null ? "-" : String(value));
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface">
      <table className={`w-full table-fixed text-right tabular-nums ${compact ? "text-sm font-bold lg:text-xl" : "text-xs sm:text-sm"}`}>
        <caption className="sr-only">{label}</caption>
        <thead className="bg-fill-normal text-label-neutral">
          <tr style={row}>
            <th scope="col" className={`${cell} w-[16%] text-left`}>
              순위
            </th>
            <th scope="col" className={`${cell} w-[18%] text-left`}>
              방
            </th>
            <th scope="col" className={`${cell} w-[24%]`}>
              합계
            </th>
            <th scope="col" className={`${cell} w-[21%]`}>
              잎
            </th>
            <th scope="col" className={`${cell} w-[21%]`}>
              딸기
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ room: r, rank }) => (
            <tr key={r.room} style={row} className={`border-t border-line ${rank === 1 ? "bg-sub-normal" : ""} ${!r.battle ? "text-label-neutral" : ""}`}>
              <td className={`${cell} text-left`}>{rank ? `${rank}위` : "-"}</td>
              <th scope="row" className={`${cell} text-left font-bold`}>
                {r.room}번
              </th>
              <td className={`${cell} font-bold ${r.battle ? "text-primary-readable" : ""}`}>{score(r.battle?.score)}</td>
              <td className={cell}>{score(r.battle?.leaf)}</td>
              <td className={cell}>{score(r.battle?.ripe)}</td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={5} className="p-5 text-center text-label-neutral">
                아직 도전한 방이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
