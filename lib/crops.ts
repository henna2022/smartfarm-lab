// 작물 카탈로그는 재배 대상, 수업은 학습 자료의 범위다. 작물을 바꿔도
// 딸기 모델·시험지·자동화 기준을 다른 종의 것으로 바꾸지 않는다.
type Label = { ko: string; en: string };
export const CROP_CATEGORIES = [
  { id: "leafy", name: { ko: "잎채소", en: "Leafy greens" } },
  { id: "herb", name: { ko: "허브", en: "Herbs" } },
  { id: "fruit", name: { ko: "열매 식물", en: "Fruiting plants" } },
  { id: "seed", name: { ko: "씨앗부터 관찰", en: "From seed" } },
] as const;
export type CropCategoryId = typeof CROP_CATEGORIES[number]["id"];

export const GROWTH_STAGES = {
  sown: { ko: "씨앗을 심었어요", en: "Seeds sown" },
  seedling: { ko: "싹·어린 모종이에요", en: "Sprout or young seedling" },
  growing: { ko: "잎과 줄기가 자랐어요", en: "Growing leaves and stems" },
  flowering: { ko: "꽃이 피었어요", en: "Flowering" },
  fruiting: { ko: "열매가 달렸어요", en: "Bearing fruit" },
  unknown: { ko: "아직 잘 모르겠어요", en: "Not sure yet" },
} as const;
export type GrowthStageId = keyof typeof GROWTH_STAGES;

export const CROP_LESSONS = {
  strawberry: {
    id: "strawberry",
    name: { ko: "딸기 AI 수업", en: "Strawberry AI lesson" },
    sampleCropId: "strawberry",
  },
} as const;
export type CropLessonId = keyof typeof CROP_LESSONS;
type CropDefinition = {
  id: string;
  name: Label;
  category: CropCategoryId;
  observation: Label;
  stages: readonly GrowthStageId[];
  // 새 작물의 검증된 수업 자료를 준비하면 수업 레지스트리에 등록하고 연결한다.
  lessonId: CropLessonId | null;
};
const leafStages = ["sown", "seedling", "growing", "unknown"] as const;
const fruitStages = ["sown", "seedling", "growing", "flowering", "fruiting", "unknown"] as const;

export const CROPS = [
  { id: "lettuce", name: { ko: "상추", en: "Lettuce" }, category: "leafy", observation: { ko: "잎의 수와 크기를 관찰해요", en: "Observe leaf number and size" }, stages: leafStages, lessonId: null },
  { id: "bok-choy", name: { ko: "청경채", en: "Bok choy" }, category: "leafy", observation: { ko: "새잎과 줄기의 변화를 살펴봐요", en: "Watch new leaves and stems" }, stages: leafStages, lessonId: null },
  { id: "basil", name: { ko: "바질", en: "Basil" }, category: "herb", observation: { ko: "곁가지와 새잎을 관찰해요", en: "Observe branches and new leaves" }, stages: leafStages, lessonId: null },
  { id: "mint", name: { ko: "민트", en: "Mint" }, category: "herb", observation: { ko: "줄기와 잎의 성장을 기록해요", en: "Record stem and leaf growth" }, stages: leafStages, lessonId: null },
  { id: "strawberry", name: { ko: "딸기", en: "Strawberry" }, category: "fruit", observation: { ko: "꽃과 열매의 변화를 살펴봐요", en: "Watch flowers and fruit develop" }, stages: fruitStages, lessonId: "strawberry" },
  { id: "cherry-tomato", name: { ko: "방울토마토", en: "Cherry tomato" }, category: "fruit", observation: { ko: "열매가 자라고 익는 모습을 관찰해요", en: "Observe fruit growth and ripening" }, stages: fruitStages, lessonId: null },
  { id: "radish-sprouts", name: { ko: "무순", en: "Radish sprouts" }, category: "seed", observation: { ko: "싹이 트고 자라는 모습을 기록해요", en: "Record germination and sprout growth" }, stages: leafStages, lessonId: null },
  { id: "kidney-bean", name: { ko: "강낭콩", en: "Kidney bean" }, category: "seed", observation: { ko: "떡잎에서 본잎까지 관찰해요", en: "Watch seed leaves become true leaves" }, stages: fruitStages, lessonId: null },
] as const satisfies readonly CropDefinition[];
export type CropId = typeof CROPS[number]["id"];
export type PlantSelection = { cropId: CropId; stageId: GrowthStageId };

export function getCrop(id: CropId) {
  return CROPS.find(crop => crop.id === id)!;
}

/** 저장소는 신뢰하지 않는다. 삭제된 작물·잘못된 성장 단계는 다시 선택하도록 한다. */
export function parsePlantSelection(value: unknown): PlantSelection | null {
  if (!value || typeof value !== "object") return null;
  const { cropId, stageId } = value as Record<string, unknown>;
  const crop = CROPS.find(crop => crop.id === cropId);
  if (!crop || !(crop.stages as readonly unknown[]).includes(stageId)) return null;
  return { cropId: crop.id, stageId: stageId as GrowthStageId };
}

export function getCropLesson(id: CropId) {
  const crop = getCrop(id);
  return {
    lesson: CROP_LESSONS[crop.lessonId ?? "strawberry"],
    usesExample: crop.lessonId === null,
  };
}
