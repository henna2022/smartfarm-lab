"use client";

// ━━━ STEP 2 모드 고르기 + 두 모델 상태 — 위저드 위에 늘 보인다 ━━━
//   잎 질병·딸기 익음 모델은 따로 저장된다(lib/trainer). 모드를 바꿔도 다른 모드의 모델은 남는다.
//   카메라 판정까지 마친 모드는 「마침」을 붙인다(모드마다 따로 마친다, 2026-10-30).
//   버튼 이름은 모드 이름 그대로(시험이 이 이름으로 찾는다), 모델 상태는 aria-describedby 로 잇는다.
import { pick, type Lang } from "@/lib/lang";
import type { TaskKey } from "@/lib/leafModelConstants";
import type { ModelMeta } from "@/lib/trainer";

/** 모드 버튼·저장 모델 안내가 보는 메타. holdThreshold 가 있으면 「내 AI 성능 검토하기」가 저장한 모델이라 accuracy 는 ⑤ 시험 정확도가 아니다 */
export type ModelBadge = Pick<ModelMeta, "accuracy" | "holdThreshold" | "reviewScore">;

const MODES: { key: TaskKey; ko: string; en: string }[] = [
  { key: "leaf", ko: "잎 질병 (2가지)", en: "Leaf disease (2 classes)" },
  { key: "ripeness", ko: "딸기 익음 (3단계)", en: "Strawberry ripeness (3 stages)" },
];

export function ModelModes({
  task,
  accuracy,
  done,
  disabled,
  onPick,
  lang,
}: {
  task: TaskKey;
  /** 모드별 저장 모델 메타. 없으면 그 모드는 아직 모델이 없다 */
  accuracy: Partial<Record<TaskKey, ModelBadge>>;
  /** 카메라 판정까지 마친 모드 */
  done: Partial<Record<TaskKey, boolean>>;
  disabled: boolean;
  onPick: (task: TaskKey) => void;
  lang: Lang;
}) {
  return (
    <div role="group" aria-label={pick(lang, "학습 모드", "Training mode")} className="grid min-w-0 gap-2 sm:grid-cols-2">
      {MODES.map((m) => {
        const on = task === m.key;
        const meta = accuracy[m.key];
        return (
          <button
            key={m.key}
            type="button"
            aria-pressed={on}
            aria-label={pick(lang, m.ko, m.en)}
            aria-describedby={`model-status-${m.key}`}
            disabled={disabled}
            onClick={() => onPick(m.key)}
            className={`flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border-2 px-4 py-3 text-left disabled:cursor-not-allowed ${
              on ? "border-g1 bg-g5 shadow-sm" : "border-brd bg-bg-card hover:border-g3"
            }`}
          >
            <span className={`min-w-0 text-base leading-snug text-pretty ${on ? "font-extrabold text-g1 underline decoration-2 underline-offset-4" : "font-bold text-txt2"}`}>{pick(lang, m.ko, m.en)}</span>
            <span
              id={`model-status-${m.key}`}
              className="shrink-0 whitespace-nowrap text-xs font-medium leading-relaxed tabular-nums text-txt3"
            >
              {meta == null
                ? pick(lang, "모델 없음", "No model")
                : meta.holdThreshold != null
                ? pick(lang, `검토 모델${meta.reviewScore ? ` ${meta.reviewScore}점` : ""}`, `Reviewed model${meta.reviewScore ? ` ${meta.reviewScore} pts` : ""}`)
                : pick(lang, `모델 ${meta.accuracy}%`, `Model ${meta.accuracy}%`)}
              {meta != null && done[m.key] && pick(lang, " · 마침", " · Done")}
            </span>
          </button>
        );
      })}
    </div>
  );
}
