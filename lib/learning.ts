"use client";

import { useSyncExternalStore } from "react";
import { safeGet, safeSet } from "./sim";
import { parsePlantSelection, type PlantSelection } from "./crops";

export type Level = "starter" | "beginner" | "advanced";
export const LEVELS: { id: Level; name: string; caption: string; description: string }[] = [
  { id: "starter", name: "입문", caption: "관찰하며 시작해요", description: "키트를 알아보고, 센서와 친해지는 첫걸음" },
  { id: "beginner", name: "초보", caption: "규칙을 만들어요", description: "데이터를 읽고, 나만의 자동화 규칙 만들기" },
  { id: "advanced", name: "고급", caption: "스스로 실험해요", description: "AI를 학습시키고, 근거를 바탕으로 개선하기" },
];
export type LessonId = "kit-intro" | "sensors" | "light" | "weather" | "rules" | "data" | "ai" | "python-ai" | "confidence" | "capstone";
export type Lesson = { id: LessonId; level: Level; title: string; desc: string; minutes: number; tag: string; goal: string; concept: string; task: string; question: string; options: string[]; answer: number; explanation: string };
export const LESSONS: Lesson[] = [
  { id: "kit-intro", level: "starter", title: "내 작은 농장과 첫 만남", desc: "센서와 장치가 하는 일을 알아봐요.", minutes: 10, tag: "키트 알아보기", goal: "입력·판단·출력의 역할을 구분할 수 있어요.", concept: "센서는 환경을 읽고, ESP32는 프로그램의 규칙을 실행해요. LED·팬·펌프는 그 결과에 따라 움직이는 출력 장치예요.", task: "세 가지 부품의 역할을 확인하고 준비 항목을 체크해 보세요.", question: "흙의 상태를 읽는 입력 장치는 무엇일까요?", options: ["토양수분 센서", "급수 펌프", "LED"], answer: 0, explanation: "센서가 상태를 읽고, 펌프와 LED는 제어 결과를 실행해요." },
  { id: "sensors", level: "starter", title: "식물의 환경을 읽는 방법", desc: "공기 습도와 흙 수분은 어떻게 다를까요?", minutes: 12, tag: "센서 관찰", goal: "공기 습도와 토양수분 센서값을 구분할 수 있어요.", concept: "공기 상대습도(%RH)와 흙 수분은 서로 다른 측정값이에요. 이 키트의 흙 수분 %는 건조·습윤 기준을 바탕으로 환산한 상대값으로, 흙 속 물의 실제 부피 비율이 아니에요.", task: "공기 습도와 흙 수분 슬라이더를 각각 움직여 차이를 관찰하세요.", question: "공기 습도가 높으면 흙도 반드시 젖어 있을까요?", options: ["네, 두 값은 같아요", "아니요, 따로 측정해야 해요", "흙 수분은 필요 없어요"], answer: 1, explanation: "공기가 습해도 흙은 마를 수 있어요. 급수는 흙의 상태를 따로 확인해야 해요." },
  { id: "light", level: "starter", title: "어두워지면 불이 켜지는 농장", desc: "첫 번째 조건문으로 LED를 켜 봐요.", minutes: 15, tag: "첫 자동화", goal: "측정값과 기준값을 비교하는 조건문을 설명할 수 있어요.", concept: "밝기가 기준값보다 낮으면 LED를 켜요. 이때 쓰는 밝기 %는 키트 센서의 상대값이며 조도 단위인 lux와 달라요. 켜는 기준과 끄는 기준을 조금 다르게 두면 경계에서 깜빡임을 줄여요.", task: "밝기를 40 아래로 내렸다가 43 이상으로 올려 LED를 켜고 꺼 보세요.", question: "LED를 40 미만에서 켜고 43 이상에서 끄는 이유는?", options: ["전기를 더 쓰려고", "빛의 단위를 바꾸려고", "경계값 근처의 깜빡임을 줄이려고"], answer: 2, explanation: "켜짐과 꺼짐에 간격을 두는 히스테리시스예요. 작은 측정 오차 때문에 계속 켜졌다 꺼지는 일을 줄여요." },
  { id: "weather", level: "beginner", title: "우리 농장 밖의 날씨 읽기", desc: "외부 날씨와 내부 센서를 비교해요.", minutes: 15, tag: "공공데이터", goal: "관측·예보·누락 데이터를 구분할 수 있어요.", concept: "기상청의 지역 관측값은 농장 안 센서값과 같지 않아요. 초단기실황의 강수형태와 초단기예보의 하늘상태도 서로 다른 정보예요. 응답이 없을 때는 맑음이나 0으로 만들어 넣지 않아요.", task: "예제 응답에서 하늘상태가 누락된 경우와 있는 경우를 비교해 보세요.", question: "하늘상태 응답이 없을 때 올바른 표시는?", options: ["맑음", "확인 불가", "0°C"], answer: 1, explanation: "값이 없는 것은 맑다는 뜻이 아니에요. 누락 상태를 보존해야 잘못된 판단을 피할 수 있어요." },
  { id: "rules", level: "beginner", title: "목마른 흙에 물 주는 규칙", desc: "센서와 기준값으로 급수 조건을 만들어요.", minutes: 20, tag: "조건문", goal: "급수 조건을 만들고 반복 급수를 제한할 수 있어요.", concept: "급수는 공기 습도가 아닌 토양수분 센서값을 기준으로 해요. 한 번 급수한 뒤에는 물이 스며들 시간을 기다려요. 실제 키트의 펌프 시간과 유량은 보드·호스에 따라 달라서 시간만으로 물의 양을 단정할 수 없어요.", task: "흙 수분보다 기준값을 높여 급수를 요청한 뒤, 바로 다시 실행해 대기 상태를 확인하세요.", question: "물을 준 직후에도 센서값이 낮다면?", options: ["펌프를 계속 켜요", "바로 한 번 더 줘요", "기다린 뒤 센서·배관을 확인해요"], answer: 2, explanation: "물의 이동과 측정에는 지연이 있어요. 180초 간격과 연속 3회 제한을 두어 과도한 급수를 막아요." },
  { id: "data", level: "beginner", title: "데이터에서 변화 찾기", desc: "한 번의 수치보다 전후 변화를 살펴봐요.", minutes: 15, tag: "데이터 해석", goal: "전후 데이터를 비교하고 인과관계를 조심스럽게 설명할 수 있어요.", concept: "급수 전후 수치가 올랐다고 한 번의 관찰로 모든 조건에서 효과가 같다고 결론 내릴 수는 없어요. 센서 위치·흙 종류·시간을 함께 기록하고 반복 관찰해야 해요.", task: "예제 기록에서 급수 전·후 평균과 변화량을 계산해 보세요.", question: "급수 전 평균 30, 후 평균 46이면 변화량은?", options: ["16%p 상승", "16% 감소", "46%p 상승"], answer: 0, explanation: "퍼센트로 표시된 수치의 차이는 퍼센트포인트(%p)로 표현해요. 46 − 30 = 16%p예요." },
  { id: "ai", level: "advanced", title: "잎을 구분하는 AI 만들기", desc: "사진으로 실제 분류 모델을 학습시켜요.", minutes: 25, tag: "AI 전이학습", goal: "학습 사진과 검증 사진을 분리해 모델을 평가할 수 있어요.", concept: "이미지 특징을 추출하는 MobileNet에 작은 분류기를 학습시켜요. 사진 전체를 분류하는 모델이며, 잎의 위치를 찾는 객체 탐지 모델은 아니에요. 검증 사진으로 반복 개선했다면 마지막 성능 확인에는 별도의 새 시험 사진이 필요해요.", task: "학습 시작을 눌러 24장으로 분류기를 학습하고, 학습에 쓰지 않은 8장의 검증 결과를 확인하세요.", question: "학습에 쓴 사진만으로 성능을 평가하면?", options: ["새 사진에서도 같은 성능을 보장해요", "외운 결과를 실력으로 오해할 수 있어요", "사진 수는 중요하지 않아요"], answer: 1, explanation: "학습에 없는 데이터에서 얼마나 잘 작동하는지 확인해야 해요. 여기의 작은 검증 점수는 실제 농장 성능을 보장하지 않아요." },
  { id: "python-ai", level: "advanced", title: "파이썬으로 잎 분류기 학습하기", desc: "기본 예제나 내 잎 사진으로 학습하고 100장으로 시험해요.", minutes: 40, tag: "Python · NumPy", goal: "파이썬으로 분류기를 학습하고 학습·검증 결과를 비교할 수 있어요.", concept: "기존 MobileNet이 읽은 사진 특징을 입력으로 사용해요. 파이썬의 NumPy로 손실을 계산하고 가중치를 갱신하는 작은 선형 분류기를 직접 학습해요. MobileNet 자체를 재학습하거나 객체를 탐지하는 실습은 아니에요.", task: "기본 예제 300장을 불러오거나 내 사진을 올리세요. 학습·검증·시험은 각각 100장(건강 50·병해 50)이에요. 학습과 검증으로 설정을 정한 뒤, 시험 사진 100장으로 평가하세요.", question: "모델의 가중치를 갱신할 때 사용할 데이터는?", options: ["학습 데이터", "검증 데이터의 정답", "시험 데이터의 정답"], answer: 0, explanation: "가중치는 학습 데이터로 갱신해요. 검증 데이터는 설정을 비교하는 데 사용하므로, 최종 성능은 별도의 새 시험 사진으로 확인해야 해요." },
  { id: "confidence", level: "advanced", title: "AI가 자신 있어도 틀릴 수 있어요", desc: "확신 점수와 정확도를 구분해요.", minutes: 15, tag: "AI 해석", goal: "한 사진의 모델 점수와 여러 사진의 정확도를 구분할 수 있어요.", concept: "분류 점수 90%는 모델이 한 클래스를 강하게 선택했다는 뜻이에요. 실제로 맞을 확률이 90%라고 보장하지 않아요. 정확도는 정답이 있는 여러 사진에서 맞힌 비율이에요. 판단보류 기준 75%도 교육용 설정이며 보편적인 정답은 아니에요.", task: "예제 모델 점수와 판단보류 기준을 바꿔 보세요. 점수가 같아도 기준에 따라 판단이 달라져요.", question: "한 사진에서 분류 점수가 95%라는 것은?", options: ["실제 정답 확률이 반드시 95%예요", "작물의 95%가 건강해요", "모델이 해당 클래스를 강하게 선택했어요"], answer: 2, explanation: "점수는 모델의 출력이에요. 낯선 사진에서도 높은 점수로 틀릴 수 있어, 학습 범위와 실제 검증을 함께 봐야 해요." },
  { id: "capstone", level: "advanced", title: "나만의 스마트팜 설계하기", desc: "빛·습도·흙 수분 규칙을 함께 실험해요.", minutes: 30, tag: "종합 프로젝트", goal: "세 가지 자동화 규칙의 동작을 확인할 수 있어요.", concept: "LED·환기팬·급수는 서로 다른 조건으로 제어해요. 규칙 기반 자동화는 AI 학습과 달라요. 이 실험은 규칙의 동작을 검증하는 시뮬레이션이며 식물 생장이나 실제 온실 환경을 예측하지 않아요.", task: "환경과 세 기준값을 바꿔 규칙을 두 번 이상 실행하고, 결과가 어떻게 달라지는지 확인하세요.", question: "정해진 기준으로 펌프를 켜는 것은?", options: ["규칙 기반 자동화", "자동으로 학습한 AI", "실제 생장 예측"], answer: 0, explanation: "사람이 작성한 조건문을 실행하는 자동화예요. 데이터에서 판단 기준을 학습하는 AI와 구분해요." },
];

export type LearningRecord = { lesson: LessonId; note: string; at: string; result: string };
type Progress = { plant: PlantSelection | null; level: Level; completed: LessonId[]; records: LearningRecord[]; drafts: Partial<Record<LessonId, string>>; kitName: string; checklist: boolean[] };
const KEY = "smartfarm_personal_v1";
const EMPTY: Progress = { plant: null, level: "starter", completed: [], records: [], drafts: {}, kitName: "나의 첫 스마트팜", checklist: [false, false, false] };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); window.addEventListener("storage", fn); return () => { listeners.delete(fn); window.removeEventListener("storage", fn); }; };
const read = () => safeGet(KEY) ?? "";
function parse(raw: string): Progress {
  try {
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return EMPTY;
    return { plant: parsePlantSelection(p.plant), level: LEVELS.some(l => l.id === p.level) ? p.level : "starter", completed: Array.isArray(p.completed) ? [...new Set(p.completed.filter((id: LessonId) => LESSONS.some(l => l.id === id)))] as LessonId[] : [], records: Array.isArray(p.records) ? p.records.filter((r: LearningRecord) => r && LESSONS.some(l => l.id === r.lesson) && typeof r.note === "string" && typeof r.at === "string" && typeof r.result === "string").slice(-100) : [], drafts: p.drafts && typeof p.drafts === "object" ? Object.fromEntries(Object.entries(p.drafts).filter(([k,v]) => LESSONS.some(l=>l.id===k) && typeof v === "string")) : {}, kitName: typeof p.kitName === "string" ? p.kitName.slice(0, 30) : EMPTY.kitName, checklist: Array.from({length:3}, (_,i) => p.checklist?.[i] === true) };
  } catch { return EMPTY; }
}
export function useLearning() { return parse(useSyncExternalStore(subscribe, read, () => "")); }
export function updateLearning(patch: Partial<Progress>) { safeSet(KEY, JSON.stringify({ ...parse(read()), ...patch })); listeners.forEach(fn => fn()); }
export function completeLesson(id: LessonId, result: string) {
  const p = parse(read());
  updateLearning({ completed: [...new Set([...p.completed, id])], records: [...p.records, { lesson: id, note: "", result, at: new Date().toISOString() }].slice(-100) });
}
