"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Sprout } from "lucide-react";
import { CROPS, CROP_CATEGORIES, GROWTH_STAGES, getCrop, getCropLesson, type CropCategoryId, type CropId, type GrowthStageId, type PlantSelection } from "@/lib/crops";
import { pick, type Lang } from "@/lib/lang";

import { CropIllustration } from "@/app/components/CropIllustration";

export function PlantSetup({ initial, onSave, onCancel, lang = "ko" }: {
  lang?: Lang;
  initial: PlantSelection | null;
  onSave: (plant: PlantSelection) => void;
  onCancel?: () => void;
}) {
  const [step, setStep] = useState<"crop" | "stage">("crop");
  const [category, setCategory] = useState<CropCategoryId | "all">("all");
  const [cropId, setCropId] = useState<CropId | null>(initial?.cropId ?? null);
  const [stageId, setStageId] = useState<GrowthStageId | null>(initial?.stageId ?? null);
  const heading = useRef<HTMLHeadingElement>(null);
  const crop = cropId ? getCrop(cropId) : null;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step]);

  return (
    <div className="plant-setup max-w-4xl mx-auto py-2 sm:py-6">
      <ol aria-label={pick(lang, "실습 준비 단계", "Setup progress")} className="flex flex-wrap items-center gap-3 text-xs font-bold text-txt2 mb-7">
        <li aria-current={step === "crop" ? "step" : undefined} className={step === "crop" ? "text-g1" : ""}>01 · {pick(lang, "작물 선택", "Choose a plant")}</li>
        <li aria-current={step === "stage" ? "step" : undefined} className={step === "stage" ? "text-g1" : ""}>02 · {pick(lang, "성장 상태", "Growth stage")}</li>
      </ol>
      <h1 ref={heading} tabIndex={-1} className="text-2xl sm:text-3xl font-extrabold tracking-tight focus:outline-none">
        {step === "crop" ? pick(lang, "어떤 식물을 키우고 있나요?", "What are you growing?") : pick(lang, "지금 얼마나 자랐나요?", "How far has it grown?")}
      </h1>
      <p className="plant-setup-intro mt-3 mb-7 text-sm sm:text-base text-txt2 leading-relaxed">
        {step === "crop"
          ? pick(lang, "심었거나 가지고 있는 작물을 골라 주세요. 나중에 바꿀 수 있어요.", "Choose the plant you have or planted. You can change this later.")
          : pick(lang, "눈앞의 식물과 가장 가까운 상태를 골라 주세요.", "Choose the stage that best matches your plant.")}
      </p>

      {step === "crop" ? (
        <>
          <div role="group" aria-label={pick(lang, "작물 카테고리", "Plant categories")} className="flex flex-wrap gap-2 mb-5">
            {[{ id: "all", name: { ko: "전체 8종", en: "All 8 plants" } }, ...CROP_CATEGORIES].map(item => (
              <button key={item.id} type="button" aria-pressed={category === item.id} onClick={() => setCategory(item.id as CropCategoryId | "all")}
                className={`rounded-full px-4 py-2.5 text-sm font-bold border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g1 ${category === item.id ? "bg-g1 text-white border-g1" : "bg-white text-txt2 border-brd hover:border-g1"}`}>
                {item.name[lang]}
              </button>
            ))}
          </div>
          <fieldset>
            <legend className="sr-only">{pick(lang, "내 작물", "My plant")}</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              {CROPS.filter(item => category === "all" || item.category === category).map(item => (
                <label key={item.id} className="relative cursor-pointer">
                  <input type="radio" name="crop" value={item.id} aria-label={item.name[lang]} checked={cropId === item.id}
                    onChange={() => { setCropId(item.id); if (cropId !== item.id) setStageId(null); }} className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" />
                  <span className="flex h-full min-h-40 flex-col items-start rounded-2xl border-2 border-brd bg-bg-card p-4 sm:p-5 transition peer-checked:border-g1 peer-checked:bg-g5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-g1 hover:border-g3">
                    <CropIllustration cropId={item.id} className="h-20 w-20 mb-2" />
                    <span className="font-extrabold text-base text-g1">{item.name[lang]}</span>
                    <span className="mt-1 text-xs text-txt2">{CROP_CATEGORIES.find(c => c.id === item.category)!.name[lang]}</span>
                  </span>
                  {cropId === item.id && <Check aria-hidden="true" className="absolute right-3 top-3 w-5 h-5 text-g1" />}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      ) : crop && (
        <>
          <div className="flex items-center gap-4 bg-g5 rounded-2xl p-5 mb-6">
            <CropIllustration cropId={crop.id} className="h-16 w-16 shrink-0" />
            <div><p className="font-extrabold text-g1">{crop.name[lang]}</p><p className="text-sm text-txt2 mt-1">{crop.observation[lang]}</p></div>
          </div>
          <fieldset>
            <legend className="sr-only">{pick(lang, "현재 성장 상태", "Current growth stage")}</legend>
            <div className="grid sm:grid-cols-2 gap-3">
              {crop.stages.map(id => (
                <label key={id} className="relative cursor-pointer">
                  <input type="radio" name="growth-stage" value={id} checked={stageId === id} onChange={() => setStageId(id)} className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" />
                  <span className="flex items-center gap-3 min-h-16 rounded-2xl border-2 border-brd bg-bg-card px-5 py-4 font-bold text-sm text-txt2 peer-checked:border-g1 peer-checked:bg-g5 peer-checked:text-g1 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-g1 hover:border-g3">
                    {stageId === id ? <Check className="w-5 h-5 shrink-0" aria-hidden="true" /> : <Sprout className="w-5 h-5 shrink-0" aria-hidden="true" />}
                    {GROWTH_STAGES[id][lang]}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {getCropLesson(crop.id).usesExample && (
            <p className="mt-5 rounded-xl border border-brd bg-white p-4 text-sm text-txt2 leading-relaxed">
              {pick(lang, "환경 관찰은 내 작물로, AI 학습은 딸기 예제로 진행해요. 딸기 AI의 결과는 내 작물의 진단이 아니에요.", "Observe your own plant’s environment. AI training uses strawberry examples; their results do not diagnose your plant.")}
            </p>
          )}
        </>
      )}

      <div className="mt-7 border-t border-brd pt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="text-sm text-txt2" aria-live="polite">
          {crop ? <><span className="font-extrabold text-g1">{crop.name[lang]}</span>{stageId && <> · {GROWTH_STAGES[stageId][lang]}</>}</> : pick(lang, "작물을 선택해 주세요", "Choose a plant to continue")}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {step === "stage" && <button type="button" onClick={() => setStep("crop")} className="inline-flex items-center gap-1 py-3 text-sm font-bold text-txt2"><ArrowLeft className="w-4 h-4" aria-hidden="true" />{pick(lang, "작물 다시 고르기", "Choose another plant")}</button>}
          {onCancel && <button type="button" onClick={onCancel} className="py-3 px-2 text-sm font-bold text-txt2">{pick(lang, "취소", "Cancel")}</button>}
          <button type="button" disabled={!crop || (step === "stage" && !stageId)}
            onClick={() => { if (step === "crop") setStep("stage"); else if (cropId && stageId) onSave({ cropId, stageId }); }}
            className="inline-flex items-center justify-center gap-2 bg-g1 text-white rounded-xl px-5 py-3 text-sm font-extrabold disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1">
            {step === "crop" ? pick(lang, "성장 상태 선택", "Choose growth stage") : initial ? pick(lang, "변경 저장", "Save changes") : pick(lang, "실습 시작하기", "Start learning")}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
