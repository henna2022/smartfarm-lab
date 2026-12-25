"use client";

// ━━━ 첫 화면의 이름·언어 단추·네 갈래. 둘러보기(TourSection)와 같은 언어 설정(lib/lang)을 쓴다 ━━━
import Link from "next/link";
import { ArrowRight, Sprout } from "lucide-react";
import { setLang, useLang } from "@/lib/lang";
import { areaUrl, type Area } from "@/lib/site";
import styles from "./start.module.css";

const AREAS: Exclude<Area, "test">[] = ["personal", "org", "student", "teacher"];
const COPY = {
  ko: {
    title: "스마트팜 실습실", question: "어떻게 들어오셨나요?", nav: "들어가기",
    personal: ["개인", "키트로 혼자 배워요"],
    org: ["기관", "기관 관리자: 선생님 초대와 자리 코드"],
    student: ["학생", "선생님이 알려 준 수업 코드로 들어가요"],
    teacher: ["선생님", "수업 현황과 전자칠판"],
  },
  en: {
    title: "Smart Farm Lab", question: "How are you joining?", nav: "Sign in",
    personal: ["On my own", "Learn with your own kit"],
    org: ["School admin", "Invite teachers and print seat codes"],
    student: ["Student", "Join with the class code from your teacher"],
    teacher: ["Teacher", "Class progress and whiteboard"],
  },
} as const;

export function StartEntry({ host }: { host: string }) {
  const lang = useLang();
  const c = COPY[lang];
  const other = lang === "en" ? "ko" : "en";
  return (
    <div className={styles.entry} lang={lang}>
      <header className={styles.head}>
        <div className={styles.brand}>
          <span className={styles.brandIcon}><Sprout size={24} aria-hidden="true" /></span>
          <h1>{c.title}</h1>
          {/* 누르면 바뀔 언어를 그 언어로 적는다(control/shared LangToggle 과 같은 방식) */}
          <button type="button" lang={other} className={styles.langToggle} onClick={() => setLang(other)}>
            {other === "en" ? "English" : "한국어"}
          </button>
        </div>
        <p>{c.question}</p>
      </header>
      <nav aria-label={c.nav} className={styles.choices}>
        {AREAS.map((area) => {
          // 갈래마다 주소가 달라 언어 저장소가 따로다. 고른 언어를 ?lang= 으로 넘긴다(받는 쪽: app/LangParam). 같은 주소의 경로(미리보기)는 저장소가 같아 그대로
          const url = areaUrl(host, area);
          return (
            <Link key={area} href={url.startsWith("http") ? `${url}/?lang=${lang}` : url} className={styles.choice}>
              <span className={styles.choiceHeading}>
                <strong>{c[area][0]}</strong>
                <ArrowRight size={18} aria-hidden="true" />
              </span>
              <span className={styles.choiceDescription}>{c[area][1]}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
