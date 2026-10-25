"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { CROPS, CROP_CATEGORIES, getCrop, type CropCategoryId, type CropId, type PlantSelection } from "@/lib/crops";
import { pick, type Lang } from "@/lib/lang";
import { CropIllustration } from "@/app/components/CropIllustration";

export function PlantSetup({ initial, onSave, onCancel, lang = "ko" }: {
  lang?: Lang;
  initial: PlantSelection | null;
  onSave: (plant: PlantSelection) => void;
  onCancel?: () => void;
}) {
  const [category, setCategory] = useState<CropCategoryId | "all">("all");
  const [cropId, setCropId] = useState<CropId | null>(initial?.cropId ?? null);
  const heading = useRef<HTMLHeadingElement>(null);
  const crop = cropId ? getCrop(cropId) : null;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  return (
    <div className="plant-setup max-w-4xl mx-auto py-2 sm:py-6">
      <h1 ref={heading} tabIndex={-1} className="text-2xl sm:text-3xl font-extrabold tracking-tight focus:outline-none">
        {pick(lang, "어떤 식물을 키우고 있나요?", "What are you growing?")}
      </h1>
      <p className="plant-setup-intro mt-3 mb-7 text-sm sm:text-base text-txt2 leading-relaxed">
        {pick(lang, "잎과 줄기가 있는 모종을 준비한 뒤 작물을 골라 주세요. 선택하면 바로 실습을 시작할 수 있어요.", "Prepare a young plant with leaves and a stem, then choose your crop to start learning.")}
      </p>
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
                    onChange={() => setCropId(item.id)} className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" />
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

      <div className="mt-7 border-t border-brd pt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="text-sm text-txt2" aria-live="polite">
          {crop ? <span className="font-extrabold text-g1">{crop.name[lang]}</span> : pick(lang, "작물을 선택해 주세요", "Choose a plant to continue")}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {onCancel && <button type="button" onClick={onCancel} className="py-3 px-2 text-sm font-bold text-txt2">{pick(lang, "취소", "Cancel")}</button>}
          <button type="button" disabled={!crop}
            onClick={() => { if (cropId) onSave({ cropId, stageId: initial?.cropId === cropId ? initial.stageId : "growing" }); }}
            className="inline-flex items-center justify-center gap-2 bg-g1 text-white rounded-xl px-5 py-3 text-sm font-extrabold disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1">
            {initial ? pick(lang, "변경 저장", "Save changes") : pick(lang, "실습 시작하기", "Start learning")}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
