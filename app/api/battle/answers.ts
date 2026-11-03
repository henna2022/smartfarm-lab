// ━━━ 서버 전용 · 「AI 성능 대결」 시험지 정답 ━━━
//   app/api/battle/check.ts(서버 채점)만 불러온다. 화면 코드("use client")에서 import 하면 정답이 번들에 실린다
//   (e2e/battle.spec.ts 가 학생 화면이 받은 스크립트에 이 배열이 없는지 본다).
//   사진은 public/battle/leaf_NN.jpg·fruit_NN.jpg, 이 배열과 같은 순서다. 사진을 다시 만들면
//   scripts/make_battle_sheet.py 가 끝에 출력하는 배열로 바꾼다.
//   시험지마다 마지막 한 장(leaf_11·fruit_10)은 잎·딸기가 아닌 키트 사진(학습 범위 밖, 2026-11-03 본인)이다. 정답 "none" 은
//   어느 클래스와도 같지 않아 판정하면 틀림(0점), 판단보류하면 7점이라 만점(100점)이 원리상 나오지 않는다.
//   make_battle_sheet.py 로 사진을 다시 만들면 이 두 장과 "none" 을 다시 붙인다(deck/assets/img/kit-front.jpg 를 잘라 224px).
import type { ExamMode } from "../../../lib/examScore";

export const BATTLE_ANSWERS: Record<ExamMode, readonly string[]> = {
  leaf: ["diseased", "healthy", "healthy", "diseased", "healthy", "diseased", "diseased", "healthy", "diseased", "healthy", "none"],
  ripeness: ["half", "ripe", "unripe", "ripe", "unripe", "half", "unripe", "half", "ripe", "none"],
};
