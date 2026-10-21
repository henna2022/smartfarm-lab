// ━━━ 서버 전용 · 「AI 성능 대결」 시험지 정답 ━━━
//   app/api/battle/check.ts(서버 채점)만 불러온다. 화면 코드("use client")에서 import 하면 정답이 번들에 실린다
//   (e2e/battle.spec.ts 가 학생 화면이 받은 스크립트에 이 배열이 없는지 본다).
//   사진은 public/battle/leaf_NN.jpg·fruit_NN.jpg, 이 배열과 같은 순서다. 사진을 다시 만들면
//   scripts/make_battle_sheet.py 가 끝에 출력하는 배열로 바꾼다.
import type { ExamMode } from "../../../lib/examScore";

export const BATTLE_ANSWERS: Record<ExamMode, readonly string[]> = {
  leaf: ["diseased", "healthy", "healthy", "diseased", "healthy", "diseased", "diseased", "healthy", "diseased", "healthy"],
  ripeness: ["half", "ripe", "unripe", "ripe", "unripe", "half", "unripe", "half", "ripe"],
};
