"use client";

// 4시간판 STEP 2 「파이썬」 단계: 개인 학습의 파이썬 실습(app/learn/python)을 compact(예제 사진만, 설명 칸 없음)로 쓴다.
// 버튼·칸 모양이 learning.css 에 있어 함께 불러온다(규칙은 .learn-* 등으로 묶여 있어 control 화면과 겹치지 않는다).
import "../../learn/learning.css";
import PythonExperiment from "../../learn/python/PythonExperiment";

export default function PythonStep() {
  return <PythonExperiment compact onResult={() => {}} />;
}
