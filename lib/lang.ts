"use client";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 한국어/영어 전환 — 전역(방 번호와 무관) 언어 설정
//
//   ▸ 기본은 항상 한국어(ko). 이 실습실은 원래 한국어로 설계됐고, 영어는
//     선택적 보조 언어다(학생이 아무 것도 안 눌러도 늘 한국어가 보여야 한다).
//   ▸ 방과 무관한 이 PC 전역 설정이다 — lib/sim 의 dg_sim_room(방별 잠금)과 달리
//     방을 바꿔도, 방 배정을 다시 해도 유지된다.
//   ▸ 저장은 lib/sim 의 safeGet/safeSet 을 그대로 쓴다 — 학교 PC(저장 제한)에서도
//     세션 내 메모리 폴백으로 백지 없이 동작한다.
//
// ━━━ 하이드레이션 안전이 최우선 ━━━
//   서버는 항상 "ko"를 렌더한다. 클라이언트도 마운트되기 전(첫 렌더)에는 무조건
//   "ko"를 보여줘야 SSR 마크업과 첫 클라이언트 렌더가 글자 하나까지 일치한다 —
//   안 그러면 hydration mismatch 로 콘솔 경고가 뜨고, 최악의 경우 화면이 깜빡인다.
//   useLang() 훅 안에 "마운트 전엔 ko" 게이트를 내장했다. app/control/page.tsx 의
//   ControlHubPage 가 화면마다 손으로 mounted state 를 만들어 쓰는 것과 같은 이유인데,
//   여기서는 훅 하나에 몰아넣어서 이 파일을 쓰는 모든 화면(특히 여러 곳에 뜨는
//   LangToggle)이 따로 마운트 게이트를 만들 필요가 없게 했다.
//
// ━━━ 다음 단계 에이전트들이 따라할 COPY 패턴 ━━━
//   화면(페이지) 본문 번역은 이 파일이 아니라 각 화면 파일에서 한다. 아래 모양을
//   그대로 따라가면 된다 — 새 파일을 만들 필요 없이 화면 파일 상단에 바로 쓴다.
//
//     import { useLang, pick } from "@/lib/lang";
//
//     const COPY = {
//       ko: {
//         title: "날씨 연결",
//         hint: "기상청 API로 날씨를 받아와요",
//         // JSX 조각도 그대로 담을 수 있다(ReactNode) — 굵게·줄바꿈이 필요할 때
//         intro: <>선생님이 알려준 <b>방 번호</b>를 눌러 시작해요</>,
//       },
//       en: {
//         title: "Connect the weather API",
//         hint: "Fetch live weather from a public API",
//         intro: <>Pick the <b>room number</b> your teacher gave you</>,
//       },
//     } as const;
//
//     export default function WeatherPage() {
//       const lang = useLang();
//       const c = COPY[lang];
//       return <h1>{c.title}</h1>;
//     }
//
//   ▸ 기본은 언제나 ko다 — useLang() 자체가 마운트 전·저장값 애매 시 전부 ko로
//     떨어지므로, COPY[lang] 접근은 항상 안전하다.
//   ▸ pick(lang, ko값, en값) 은 COPY 객체를 새로 만들 필요 없는 한두 줄짜리
//     분기(속성값 하나, 짧은 문구 하나)에 쓴다.
//   ▸ progressCode(R07-W1Y1S0C0) 같은 "코드"·josa() 같은 한국어 전용 문법 유틸은
//     번역 대상이 아니다 — 그대로 둔다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import { useEffect, useState, useSyncExternalStore } from "react";
import { safeGet, safeSet } from "./sim";

export type Lang = "ko" | "en";

const KEY = "dg_lang";
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** 현재 저장된 언어 — 저장값이 정확히 "en"일 때만 en, 그 밖엔(미저장 포함) 전부 ko */
export function getLang(): Lang {
  return safeGet(KEY) === "en" ? "en" : "ko";
}

// ━━━ <html lang> 동기화 ━━━
//   app/layout.tsx 는 서버 컴포넌트라 lang="ko" 로 고정 렌더된다(그래야 하이드레이션이
//   맞는다). 그대로 두면 영어로 바꿔도 문서는 계속 "한국어"라고 선언돼 있어서,
//   화면 낭독기가 영어 문장을 한국어 음성엔진으로 읽는다 — 알아들을 수 없게 된다.
//   axe 의 html-has-lang 은 속성이 "있는지"만 보므로 이 어긋남을 잡지 못한다.
//   React 렌더 밖에서 속성만 바꾸므로 하이드레이션에는 영향이 없다.
//   탭 이름도 여기서 맞춘다. 제목을 따로 둔 화면(/video)은 건드리지 않는다.
const TAB_TITLE = { ko: "스마트팜 실습실", en: "Smart Farm Lab" } as const; // ko 는 app/layout.tsx metadata.title 과 같아야 한다
function syncDocumentLang(l: Lang) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = l;
  syncTabTitle();
  // Next 는 metadata 의 <title> 을 마운트 뒤나 화면 이동 때 다시 넣으므로, <head> 가 바뀔 때마다 맞춘다
  if (titleWatched) return;
  titleWatched = true;
  new MutationObserver(syncTabTitle).observe(document.head, { childList: true, subtree: true, characterData: true });
}
let titleWatched = false;
function syncTabTitle() {
  const want = TAB_TITLE[getLang()];
  if (document.title !== want && (document.title === TAB_TITLE.ko || document.title === TAB_TITLE.en)) document.title = want;
}

export function setLang(l: Lang) {
  safeSet(KEY, l);
  syncDocumentLang(l);
  emit();
}

// 서버 렌더에는 저장소가 없다 — 항상 ko로 그려 하이드레이션 불일치를 막는다.
function getServerSnapshot(): Lang {
  return "ko";
}

// ━━━ ?lang=en|ko 1회용 URL 덮어쓰기 ━━━
//   lib/sim 의 ?room 소비 방식과 같은 결: 마운트 후 1회만 반영하고, 남겨두면
//   새로고침마다 다시 적용돼 학생이 토글로 바꾼 언어가 되돌아간다 → 반영 즉시
//   history.replaceState 로 주소에서 지운다.
let langParamConsumed = false;
export function consumeLangParam() {
  if (langParamConsumed) return;
  langParamConsumed = true;
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const fromQuery = url.searchParams.get("lang");
  if (fromQuery !== "en" && fromQuery !== "ko") return;
  setLang(fromQuery);
  url.searchParams.delete("lang");
  window.history.replaceState(window.history.state, "", url);
}

/** 현재 언어 구독 훅 — 하이드레이션 안전(마운트 전엔 항상 "ko") */
export function useLang(): Lang {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    consumeLangParam();
    // 저장된 언어가 en 인 채로 새로 연 경우 — setLang 을 거치지 않으므로 여기서 맞춘다
    syncDocumentLang(getLang());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR 마크업과 첫 클라이언트 렌더를 ko로 일치시키기 위한 표준 마운트 게이트(설계 의도, ControlHubPage와 같은 이유)
    setMounted(true);
  }, []);
  const lang = useSyncExternalStore(subscribe, getLang, getServerSnapshot);
  return mounted ? lang : "ko";
}

/** COPY 객체를 새로 만들 필요 없는 한두 줄짜리 분기에 쓰는 헬퍼 */
export function pick<T>(lang: Lang, ko: T, en: T): T {
  return lang === "en" ? en : ko;
}

// ━━━ 한국어 조사 자동 선택 — 마지막 글자의 받침 유무로 조사를 고른다 ━━━
//   앞말이 변수일 때("STEP 2"/"STEP 3", "날씨"/"AI 진단") 조사를 글자로 박아두면
//   둘 중 하나는 반드시 틀린다. 앞말의 받침 유무를 보고 조사를 고른다.
//   ▸ 한글은 유니코드 종성으로, 숫자는 한국어 읽기(0 영 · 1 일 · 2 이 · 3 삼 · 4 사 ·
//     5 오 · 6 육 · 7 칠 · 8 팔 · 9 구)로 판정한다 — 그 받침 유무가 아래 NUM_BATCHIM 표.
//   ▸ 그 밖의 글자는 받침 없음으로 본다 — 이 앱이 넘기는 값은 위 두 가지뿐이다.
//   화면 표시 문구에만 쓰고, en 문장에는 쓰지 않는다.
const NUM_BATCHIM = [true, true, false, true, false, false, true, true, true, false] as const; // 0~9
const NUM_RIEUL = [false, true, false, false, false, false, false, true, true, false] as const; // 1·7·8

function hasFinalConsonant(word: string): boolean {
  const last = word.trim().slice(-1);
  if (!last) return false;
  if (/^[0-9]$/.test(last)) return NUM_BATCHIM[Number(last)];
  const code = last.charCodeAt(0);
  // 한글 음절(가~힣): (코드 − 가) % 28 이 0이면 받침 없음
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  return false;
}

/**
 * 앞말에 맞는 조사 하나를 고른다. 예: josa("STEP 2", "을/를") → "를"
 * 짝은 "받침 있을 때/없을 때" 순서로만 받는다(와/과는 순서가 뒤집혀 있어 넣지 않는다).
 */
export function josa(word: string, pair: "을/를" | "이/가" | "은/는"): string {
  const [withFinal, withoutFinal] = pair.split("/");
  return hasFinalConsonant(word) ? withFinal : withoutFinal;
}

// ━━━ 숫자 뒤 조사(이에요/예요/으로/로) — 마지막 자릿수 발음 기준 ━━━
//   받침 있음(0·1·3·6·7·8) → 이에요, 없음(2·4·5·9) → 예요.
//   으로/로는 ㄹ받침(1·7·8)이 예외 — 받침이 있어도 '로'가 붙는다.
//   예: numJosa(11325, "예요") → "11325예요", numJosa(30, "으로") → "30으로",
//       numJosa(0.001, "으로") → "0.001로".
export function numJosa(
  n: number | string,
  pair: "이에요" | "예요" | "으로" | "로"
): string {
  const str = String(n);
  const lastDigit = /(\d)\D*$/.exec(str)?.[1];
  if (lastDigit == null) return `${str}${pair}`; // 숫자가 아예 없으면 받은 조사 그대로
  const d = Number(lastDigit);
  const chosen =
    pair === "이에요" || pair === "예요"
      ? NUM_BATCHIM[d]
        ? "이에요"
        : "예요"
      : NUM_BATCHIM[d] && !NUM_RIEUL[d]
      ? "으로"
      : "로";
  return `${str}${chosen}`;
}

// lang 은 선택 인자다(기본 ko) — 기존 호출부(각 화면, 다음 단계에서 번역)를 깨지 않으면서
// 화면이 준비되면 자기 lang 을 넘겨 로케일만 맞출 수 있게 한다.
export function fmtTime(v: unknown, lang: Lang = "ko"): string {
  if (typeof v !== "string") return "-";
  const d = new Date(v);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleTimeString(lang === "en" ? "en-US" : "ko-KR", { hour12: false });
}
