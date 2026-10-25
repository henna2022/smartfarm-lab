import { parsePlantSelection } from "./crops";

// 납품할 Vercel 프로젝트의 빌드 환경에서 지정한다. 학생 브라우저의 선택값과 분리.
const selection = parsePlantSelection({
  cropId: process.env.NEXT_PUBLIC_CLASSROOM_CROP_ID ?? "strawberry",
  stageId: process.env.NEXT_PUBLIC_CLASSROOM_GROWTH_STAGE ?? "unknown",
});
if (!selection) throw new Error("Invalid classroom crop / growth stage configuration. See lib/crops.ts.");
export const CLASSROOM_PLANT = selection;
