"use client";

// ━━━ STEP 2 모드 고르기 + 두 모델 상태 — 위저드 위에 늘 보인다 ━━━
//   잎 질병·딸기 익음 모델은 따로 저장된다(lib/trainer). 모드를 바꿔도 다른 모드의 모델은 남는다.
//   버튼 이름은 모드 이름 그대로(시험이 이 이름으로 찾는다), 모델 상태는 aria-describedby 로 잇는다.
import { pick, type Lang } from "@/lib/lang";
import { FINAL_EXAM_VERSION, type FinalExamResult } from "@/lib/finalExam";
import type { TaskKey } from "@/lib/leafModelConstants";

const MODES: { key: TaskKey; ko: string; en: string }[] = [
  { key: "leaf", ko: "잎 질병 · 2가지 분류", en: "Leaf disease · 2 classes" },
  { key: "ripeness", ko: "딸기 익음 · 3단계 분류", en: "Strawberry ripeness · 3 stages" },
];

export function ModelModes({
  task,
  accuracy,
  exams,
  disabled,
  onPick,
  lang,
}: {
  task: TaskKey;
  /** 모드별 저장 모델의 홀드아웃 정확도(%) — 없으면 그 모드는 아직 모델이 없다 */
  accuracy: Partial<Record<TaskKey, number>>;
  exams: Partial<Record<TaskKey, FinalExamResult>>;
  disabled: boolean;
  onPick: (task: TaskKey) => void;
  lang: Lang;
}) {
  return (
    <div role="group" aria-label={pick(lang, "학습 모드", "Training mode")} className="grid h-8 w-[320px] max-w-full min-w-0 grid-cols-2 rounded-lg bg-fill-normal p-0.5">
      {MODES.map((m) => {
        const on = task === m.key;
        const acc = accuracy[m.key];
        const exam = exams[m.key]?.version === FINAL_EXAM_VERSION ? exams[m.key] : undefined;
        return (
          <button
            key={m.key}
            type="button"
            aria-pressed={on}
            aria-label={pick(lang, m.ko, m.en)}
            aria-describedby={`model-status-${m.key}`}
            disabled={disabled}
            onClick={() => onPick(m.key)}
            className={`flex min-w-0 items-center justify-center rounded-[6px] border px-2 py-1 text-center disabled:cursor-not-allowed ${
              on ? "border-fill-normal bg-surface" : "border-transparent hover:bg-surface"
            }`}
          >
            <span className={`min-w-0 text-xs leading-[1.4] text-pretty ${on ? "font-semibold text-label-normal" : "font-semibold text-label-subtitle"}`}>{pick(lang, m.ko, m.en)}</span>
            <span
              id={`model-status-${m.key}`}
              className="sr-only"
            >
              {exam ? pick(lang, `최종 ${exam.correct}/${exam.total}장 · 보류 ${exam.held}장`, `Final ${exam.correct}/${exam.total} · Not sure ${exam.held}`) : acc != null ? pick(lang, `검증 ${acc}% · 최종 시험 전`, `Validation ${acc}% · Final exam pending`) : pick(lang, "모델 없음", "No model")}
            </span>
          </button>
        );
      })}
    </div>
  );
}
