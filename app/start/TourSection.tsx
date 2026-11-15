"use client";

// ━━━ 첫 화면 둘러보기 영상(2026-11-15 본인 「설명 영상은 홈페이지에, 팝업 없이 화면 안에」) ━━━
//   예전 입장 화면 팝업(TourDialog)의 영상 5개·글을 그대로 쓴다. 화면에 보일 때만 지금 장면을 재생하고,
//   한 편이 끝나면 다음 장면으로 넘어간다. 움직임 줄이기 설정이면 영상 대신 첫 장면 사진.
//   영상 다시 찍기: BASE=<로컬 서버> node scripts/make_tour_videos.mjs [쪽]
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight } from "lucide-react";
import { useLang } from "@/lib/lang";
import styles from "./start.module.css";

const COPY = {
  ko: {
    tour: "둘러보기", previous: "이전", next: "다음", contact: "도입 문의", close: "닫기",
    slides: [
      { title: "코드로 완성하는 스마트팜 실습실", lines: ["학생이 직접 쓴 코드로 날씨 데이터, AI, 센서를 연결해요.", "4단계를 마치면 보드가 스스로 판단하는 스마트팜이 돼요."] },
      { title: "4단계를 한 화면에서", lines: ["공공데이터 연결 → AI 비전 학습 → IoT 센서 연결 → 캡스톤 자동화 순서로 진행해요.", "지금 할 단계와 만들어지는 데이터가 대시보드에 바로 보여요."] },
      { title: "사진으로 AI를 학습시켜요", lines: ["잎 질병(2가지)과 딸기 익음(3단계) 사진으로 AI를 직접 학습시켜요.", "학습 곡선과 시험 평가로 내 AI의 실력을 확인해요."] },
      { title: "센서 값을 읽고, 보드가 움직여요", lines: ["보드가 보낸 온도·습도·흙 수분을 SQL로 조회해요.", "기준값을 정하면 팬·펌프·조명이 스스로 켜지고 꺼져요."] },
      { title: "AI 성능 대결, 그리고 선생님 화면", lines: ["완성한 AI로 성능 대결에 나가요.", "선생님은 수업 현황 화면에서 반 전체 진행을 한눈에 봐요."] },
    ],
  },
  en: {
    tour: "Take a tour", previous: "Previous", next: "Next", contact: "Contact us", close: "Close",
    slides: [
      { title: "Build a smart farm with code", lines: ["Connect weather data, AI, and sensors with code you write yourself.", "Complete four steps to build a smart farm whose board makes its own decisions."] },
      { title: "Four steps on one screen", lines: ["Connect public data → Train AI vision → Connect IoT sensors → Automate your capstone project.", "Your dashboard shows the current step and the data you create."] },
      { title: "Train AI with photos", lines: ["Train your own AI with photos of two leaf disease categories and three strawberry ripeness stages.", "Check your AI's skills with learning curves and test evaluations."] },
      { title: "Read sensors and put your board to work", lines: ["Use SQL to query temperature, humidity, and soil moisture sent by your board.", "Set thresholds to turn fans, pumps, and lights on and off automatically."] },
      { title: "AI competitions and the teacher dashboard", lines: ["Enter an AI performance competition with your trained AI.", "Teachers can see the whole class's progress at a glance on their dashboard."] },
    ],
  },
} as const;

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function TourSection() {
  const lang = useLang();
  const copy = COPY[lang];
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => true);
  const [page, setPage] = useState(0);
  const [inView, setInView] = useState(false);
  const section = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const id = useId();
  const slide = copy.slides[page];
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (inView) v.play().catch(() => {}); // 재생이 막혀도 poster(첫 장면)가 남는다
    else v.pause();
  }, [page, inView, reducedMotion]);
  return (
    <section ref={section} className={styles.tour} aria-labelledby={`${id}-heading`} lang={lang}>
      <h2 id={`${id}-heading`} className={styles.tourHeading}>{copy.tour}</h2>
      <ol className={styles.tourSteps}>
        {copy.slides.map((item, index) => (
          <li key={item.title}>
            <button type="button" aria-pressed={page === index} onClick={() => setPage(index)} className={styles.tourStep}>
              <span className={styles.tourStepNumber}>{index + 1}</span>
              <span className={styles.tourStepTitle}>{item.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className={styles.tourStage}>
        {reducedMotion ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.tourMedia} src={`/tour/${page + 1}.webp`} width={1440} height={900} alt={`${slide.title}${lang === "ko" ? " 화면" : " screen"}`} />
        ) : (
          <video key={page} ref={video} className={styles.tourMedia} muted playsInline preload="metadata"
            poster={`/tour/${page + 1}.webp`} src={`/tour/${page + 1}.mp4`} width={1440} height={900}
            aria-label={`${slide.title}${lang === "ko" ? " 화면" : " screen"}`}
            onEnded={() => setPage((p) => (p + 1) % copy.slides.length)} />
        )}
      </div>
      <div className={styles.tourCopy} aria-live="polite">
        <h3>{slide.title}</h3>
        <p>{slide.lines.map((line) => <span key={line}>{line}</span>)}</p>
      </div>
      <a className={styles.tourContact} href="https://makenew.kr" target="_blank" rel="noopener noreferrer">
        {copy.contact}<ArrowUpRight size={16} aria-hidden="true" />
      </a>
    </section>
  );
}
