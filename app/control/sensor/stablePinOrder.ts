// ━━━ GPIO 탐구 — 후보 핀과 방별 제시 순서 ━━━
//   화면 파일에서 떼어냈다. 「방마다 순서가 다르다」는 성질은 **화면에 순서로만** 나타나
//   tsc·lint·빌드 어느 것도 못 잡고, 한 방만 보면 사람 눈으로도 판단할 수 없다.
//   실제로 이 성질은 조용히 깨진 채로 한 회차를 돌았다(아래 주석). 그래서 함수만 따로 두고
//   e2e 가 방 전체를 돌려 단언한다 (parseRuleCell.ts·checkHysteresis.ts 와 같은 관례).

/** 후보 핀 (firmware/src/main.cpp 화이트리스트·supabase/migration-004 제약과 같은 목록) */
export const GPIO_PINS = [18, 19, 23, 26, 27] as const;

// 방 번호별로 순서는 섞이지만 같은 방에서는 항상 같은 순서 (옆자리 베끼기 방지 + 결정적 UI)
//   ⚠️ 예전 해시(h*31+c 뒤 %997)는 **사실상 섞이지 않았다** — 입력이 "<방>:<핀>" 이라 핀
//   문자열이 커질수록 해시도 단조롭게 커져, 방 1~15 중 **14개 방이 18·19·23·26·27 로 같은
//   순서**였다(14번 방만 달랐다). 그러면 먼저 끝낸 학생이 "세 번째가 펌프"라고 말하는 순간
//   옆자리가 시험 없이 답을 적는다 — 주석이 약속한 성질이 없던 셈이다.
//   avalanche 가 있는 해시(FNV-1a + 최종 믹싱)로 바꿔 15방 중 13가지 순서가 나온다.
export function stablePinOrder(room: string): number[] {
  const hash = (s: string) => {
    let h = 2166136261; // FNV-1a offset basis
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    // 최종 믹싱 — 이게 없으면 인접한 입력이 인접한 출력이 되어 정렬이 원래 순서를 보존한다
    h ^= h >>> 15;
    h = Math.imul(h, 2246822507);
    h ^= h >>> 13;
    h = Math.imul(h, 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
  return [...GPIO_PINS].sort((a, b) => hash(`${room}:${a}`) - hash(`${room}:${b}`));
}
