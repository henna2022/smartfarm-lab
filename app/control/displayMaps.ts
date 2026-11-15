// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 저장값(한국어 고정) → en 표시 전용 맵 모음 (i18n 불변식 — 저장 데이터는 그대로,
//   화면에 보여줄 문구만 언어에 맞춰 바꾼다)
//   ▸ REGION_EN   — 지역명(날씨 API) 표시 전용 en 맵
//   ▸ SKY_EN      — 기상청 하늘 상태(Sit.sky·weather.sky) 표시 전용 en 맵
//   ▸ SkyIcon     — 하늘 상태 → lucide 아이콘
//   ▸ AI_LABEL_EN · aiLabelText — AI 진단 라벨 표시 전용 en 맵 + 적용 헬퍼
//   ▸ diagCellText — diagnoses 표(STEP 2 ⑧·허브) 칸 표시
//   ▸ noteDisplay  — camera_frames.note(STEP 2 카메라 판정·허브) 표시
//   .ts 파일이라(.tsx 아님) SkyIcon은 JSX 대신 createElement로 만든다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { createElement } from "react";
import { Sun, Cloud, CloudRain, Snowflake, Thermometer, CircleHelp } from "lucide-react";
import { fmtTime, type Lang } from "@/lib/lang";
import { OUT_OF_SCOPE_LABEL, RANGE_LABEL_RE } from "@/lib/leafModelConstants";

// 지역명 표시 전용 en 맵 — 저장값은 한국어 고정
export const REGION_EN: Record<string, string> = {
  서울: "Seoul",
  양평: "Yangpyeong",
  광주: "Gwangju",
  부산: "Busan",
  제주: "Jeju",
  "내 위치": "My location",
};

// 기상청 하늘 상태(Sit.sky·weather.sky) 표시 전용 en 맵 — 저장값은 한국어 고정
export const SKY_EN: Record<string, string> = {
  맑음: "Sunny",
  구름: "Cloudy",
  비: "Rain",
  눈: "Snow",
  구름많음: "Mostly cloudy",
  흐림: "Overcast",
  "비·눈": "Rain and snow",
  빗방울: "Rain droplets",
  "빗방울·눈날림": "Rain droplets and snow flurries",
  눈날림: "Snow flurries",
  "확인 불가": "Unavailable",
};

// 하늘 상태 → lucide 아이콘
export function SkyIcon({ sky, className }: { sky: string; className?: string }) {
  switch (sky) {
    case "맑음":
      return createElement(Sun, { className });
    case "구름":
    case "구름많음":
    case "흐림":
      return createElement(Cloud, { className });
    case "비":
    case "빗방울":
    case "비·눈":
    case "빗방울·눈날림":
      return createElement(CloudRain, { className });
    case "눈":
    case "눈날림":
      return createElement(Snowflake, { className });
    case "확인 불가":
      return createElement(CircleHelp, { className });
    default:
      return createElement(Thermometer, { className });
  }
}

// AI 진단 라벨(diag.label·aiLabel) 표시 전용 en 맵 — 값 자체(데이터 키)는 그대로 두고
// 화면 표시만 바꾼다. 판정 기록은 ⑧·STEP 4 모두 "병해 의심"(judgementName)이고, "병해 잎"은 클래스 이름이자
// 2026-10-18 이전 STEP 4 기록의 라벨이라 함께 둔다.
export const AI_LABEL_EN: Record<string, string> = {
  "덜 익음": "Unripe",
  "반쯤 익음": "Half-ripe",
  "다 익음": "Ripe",
  "건강한 잎": "Healthy leaf",
  "병해 의심": "Possible disease",
  "병해 잎": "Diseased leaf",
  "해충 흔적": "Pest signs",
  "판단보류": "Hold judgment",
  "판단보류 · 학습 범위 밖": "Hold judgment · outside what it learned",
};

export function aiLabelText(label: string, lang: Lang): string {
  const [base, suffix] = label.split(" · 익음 정도 ");
  if (lang !== "en") return base + (suffix ? ` · 익음 분류 지수 ${suffix.replace(/%$/, "")}/100` : "");
  const range = RANGE_LABEL_RE.exec(base); // 구간 판정 「반쯤 익음~다 익음 사이」
  const text =
    range && AI_LABEL_EN[range[1]] && AI_LABEL_EN[range[2]]
      ? `Between ${AI_LABEL_EN[range[1]].toLowerCase()} and ${AI_LABEL_EN[range[2]].toLowerCase()}`
      : AI_LABEL_EN[base] ?? base;
  return text + (suffix ? ` · ripeness index ${suffix.replace(/%$/, "")}/100` : "");
}

// diagnoses 표(STEP 2 ⑧·허브)의 칸 표시 — 저장값(crop "딸기", 한국어 라벨)은 그대로 두고 화면만 바꾼다
export function diagCellText(k: string, v: unknown, lang: Lang, row?: object): string {
  if (k === "created_at") return fmtTime(v, lang);
  // 학습 범위 밖 보류는 신뢰도 없음. 구간 판정의 신뢰도는 한 단계 확률(75% 미만)이라 「왜 판정했나」로 읽혀 숨긴다(저장값은 그대로)
  if (k === "confidence")
    return v == null || (row && "label" in row && RANGE_LABEL_RE.test(String(row.label).split(" · 익음 정도 ")[0])) ? "-" : `${v}%`;
  if (k === "label") return aiLabelText(String(v ?? "-"), lang).replace(/ · /g, "\u00a0· ");
  if (k === "crop" && lang === "en" && v === "딸기") return "Strawberry";
  return String(v ?? "-");
}

// camera_frames.note 표(STEP 2 카메라 판정·허브) 표시 — 저장값(한국어)은 그대로 두고 화면만 바꾼다
//   noteMeta() 의 includes() 매칭은 저장값(한국어) 기준이라 건드리지 않는다.
//   아래 맵은 화면에 보여줄 라벨만 바꿔치기한다.
const NOTE_DISPLAY_EN: Record<string, string> = {
  "딸기 잎 감지": "Strawberry leaf detected",
  "딸기 꽃 감지": "Strawberry flower detected",
  "열매 감지": "Fruit detected",
  "포기 전체": "Whole plant",
  "스냅샷": "Snapshot",
  [OUT_OF_SCOPE_LABEL]: "Hold judgment · outside what it learned",
};
export function noteDisplay(lang: Lang, note: string): string {
  if (lang !== "en") return aiLabelText(note, lang);
  const exact = NOTE_DISPLAY_EN[note];
  if (exact) return exact;
  // 진짜 AI 판정은 「<판정 라벨> <신뢰도>%」 형태로 저장된다(예: "병해 잎 81%").
  //   정확 일치 맵만 보면 이 형태가 통째로 비껴가, 한 목록 안에서 체험 장면은 영어인데
  //   AI 판정만 한국어로 남아 두 언어가 섞였다. 라벨 부분만 표시용으로 바꿔친다
  //   (저장값은 그대로 — i18n 불변식).
  const ripe = /^(.*) · 익음 정도 (\d+(?:\.\d+)?)%$/.exec(note);
  if (ripe) {
    const prediction = /^(.+?)\s(\d+(?:\.\d+)?)%$/.exec(ripe[1]);
    // 구간 판정(「반쯤 익음~다 익음 사이 · 익음 정도 72%」)은 신뢰도 없이 이름만 있다
    return `${prediction ? aiLabelText(prediction[1], lang) + " " + prediction[2] + "%" : aiLabelText(ripe[1], lang)} · ripeness index ${ripe[2]}/100`;
  }
  const m = /^(.+?)\s(\d+(?:\.\d+)?)%$/.exec(note);
  if (m) {
    const label = AI_LABEL_EN[m[1]];
    if (label) return `${label} ${m[2]}%`;
  }
  return note;
}


// Presentation-only sub-step catalogue. Keys and order mirror each existing StepWizard.
export const WIZARD_LABELS: Record<string, Record<string, readonly [string, string]>> = {
  weather: { guide: ["발급 절차", "Get a key"], editor: [".env 만들기", "Write .env"], live: ["실황 확인", "Live check"] },
  transfer: { samples: ["견본 데이터", "Samples"], webcam: ["내 사진 찍기", "Shoot your own"], holdout: ["시험 문제", "Test set"], train: ["학습", "Training"], eval: ["시험 평가", "Test evaluation"], quality: ["데이터 실험", "Data experiments"], threshold: ["판단보류 실험", "Hold judgment experiment"], diagnose: ["진단", "Diagnose"], bias: ["편향 찾기", "Find the bias"], python: ["파이썬", "Python"], camera: ["카메라 판정", "Camera check"] },
  sensor: { power: ["전원", "Power"], board: ["내 보드", "My board"], lcd: ["LCD 이름", "LCD name"], gpio: ["GPIO 탐구", "GPIO explore"], measure: ["측정 실험", "Measurement"], control: ["원격 제어", "Remote control"], detective: ["이상치 탐정", "Outlier detective"], sql: ["SQL 조회", "SQL query"] },
};
export function wizardLabel(storageKey: string, key: string, lang: Lang, fallback = key): string {
  const station = storageKey.split(":")[1];
  if (station === "sensor" && storageKey.includes(":real") && key === "measure") return lang === "ko" ? "센서 실험" : "Sensor experiment";
  const label = WIZARD_LABELS[station]?.[key];
  return label ? label[lang === "ko" ? 0 : 1] : fallback;
}
