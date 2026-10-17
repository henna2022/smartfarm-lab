// ━━━ 캡스톤 대결 순위 계산 (선생님 화면 표와 전자칠판 보기가 같이 쓴다) ━━━
//   모델 모드(잎=disease, 익음=ripe)가 다르면 카메라가 알아보는 것이 달라 조건이 같지 않다 —
//   그래서 같은 모드끼리만 순위를 매긴다. 동점은 같은 순위(1, 1, 3). 점수 없는 방은 순위 없음.
import type { FarmScoreRow } from "@/lib/eduSupabase";

export type FarmKey = "growth_score" | "disease_score";
export const modeOf = (r: FarmScoreRow) => r.mode ?? "disease";

export function farmRanks(rows: FarmScoreRow[], key: FarmKey): Map<number, number> {
  const scored = rows.filter((r) => r[key] != null);
  return new Map(
    scored.map((r) => [r.room, 1 + scored.filter((o) => modeOf(o) === modeOf(r) && o[key]! > r[key]!).length])
  );
}

/** 반에 모드가 둘 이상 섞였는가 — 섞였을 때만 화면에 모드를 적는다 */
export const mixedModes = (rows: FarmScoreRow[]) => new Set(rows.map(modeOf)).size > 1;

/** 모드별로 묶고, 생육 순위 → 병해 순위 → 방 번호 순 */
export function sortFarm(rows: FarmScoreRow[]) {
  const g = farmRanks(rows, "growth_score");
  const d = farmRanks(rows, "disease_score");
  const sorted = [...rows].sort(
    (a, b) =>
      modeOf(a).localeCompare(modeOf(b)) ||
      (g.get(a.room) ?? 99) - (g.get(b.room) ?? 99) ||
      (d.get(a.room) ?? 99) - (d.get(b.room) ?? 99) ||
      a.room - b.room
  );
  return { sorted, g, d };
}
