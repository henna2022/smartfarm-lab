"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { useLang } from "@/lib/lang";
import { PlayIcon } from "@/app/control/icons";
import styles from "./tour.module.css";

const SEEN_KEY = "sfl:tour-seen";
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

function subscribeLocation(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

function isTourEnabled() {
  return window.location.hostname === "smartfarm-lab.com"
    || window.location.hostname === "www.smartfarm-lab.com"
    || window.location.hostname === "test.smartfarm-lab.com"
    || new URLSearchParams(window.location.search).get("tour") === "1";
}

function serverSnapshot() { return false; }

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function motionServerSnapshot() { return true; }

export function TourDialog() {
  const enabled = useSyncExternalStore(subscribeLocation, isTourEnabled, serverSnapshot);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, motionServerSnapshot);
  const lang = useLang();
  const copy = COPY[lang];
  const [page, setPage] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [playingPage, setPlayingPage] = useState<number | null>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const backdropPress = useRef(false);
  const id = useId();
  const slide = copy.slides[page];
  const last = page === copy.slides.length - 1;

  useEffect(() => {
    if (!enabled) return;
    try {
      if (localStorage.getItem(SEEN_KEY) === "1") return;
    } catch { /* Storage restrictions must not prevent the tour from opening. */ }
    const frame = requestAnimationFrame(() => {
      if (!dialogRef.current?.open) dialogRef.current?.showModal();
      setIsOpen(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [enabled]);

  useEffect(() => {
    const videos = videoRefs.current.filter((video) => video !== null);
    videos.forEach((video) => video.pause());
    const video = videoRefs.current[page];
    if (!enabled || !isOpen || reducedMotion || !video) return;

    let cancelled = false;
    video.currentTime = 0;
    video.play().then(() => {
      if (!cancelled) setPlayingPage(page);
    }).catch(() => {
      // Keep the still image visible if playback is blocked or the MP4 is missing.
      if (!cancelled) setPlayingPage(null);
    });
    return () => {
      cancelled = true;
      videos.forEach((item) => item.pause());
    };
  }, [enabled, isOpen, page, reducedMotion]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog?.open && (!dialog.contains(document.activeElement) || document.activeElement?.matches(":disabled"))) {
      dialog.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    }
  }, [page]);

  function openTour() {
    setPage(0);
    dialogRef.current?.showModal();
    setIsOpen(true);
  }

  function closeTour() {
    videoRefs.current.forEach((video) => video?.pause());
    setPlayingPage(null);
    setIsOpen(false);
    dialogRef.current?.close();
  }

  function handleClose() {
    videoRefs.current.forEach((video) => video?.pause());
    setPlayingPage(null);
    setIsOpen(false);
    try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* The tour still closes without storage. */ }
    triggerRef.current?.focus({ preventScroll: true });
  }

  function changePage(direction: number) {
    const nextPage = Math.max(0, Math.min(copy.slides.length - 1, page + direction));
    if (nextPage === page) return;
    setPlayingPage(null);
    setPage(nextPage);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      changePage(event.key === "ArrowRight" ? 1 : -1);
    }
    if (event.key === "Tab") {
      const controls = event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]");
      const first = controls[0];
      const end = controls[controls.length - 1];
      if (!Array.from(controls).some((control) => control === document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? end : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        end?.focus();
      } else if (!event.shiftKey && document.activeElement === end) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  if (!enabled) return null;

  return (
    <div className={styles.entry} lang={lang}>
      <button ref={triggerRef} type="button" className={`${styles.button} ${styles.trigger}`} onClick={openTour} aria-haspopup="dialog" aria-controls={id}>
        <PlayIcon className={styles.playIcon} />{copy.tour}
      </button>
      <dialog ref={dialogRef} id={id} className={styles.dialog} lang={lang} aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
        onClose={handleClose} onCancel={(event) => { event.preventDefault(); closeTour(); }} onKeyDown={handleKeyDown}
        onPointerDown={(event) => { backdropPress.current = event.target === event.currentTarget; }}
        onClick={(event) => { if (backdropPress.current && event.target === event.currentTarget) closeTour(); backdropPress.current = false; }}>
        <div className={styles.panel}>
          <div className={styles.topbar}>
            <button type="button" className={`${styles.button} ${styles.close}`} onClick={closeTour} aria-label={copy.close}><X size={20} aria-hidden="true" /></button>
          </div>
          <div className={styles.slide}>
            <div className={styles.image}>
              {isOpen && !reducedMotion && copy.slides.map((item, index) => (
                <video key={index} ref={(video) => { videoRefs.current[index] = video; }}
                  className={styles.media} data-visible={!reducedMotion && page === index && playingPage === index}
                  muted playsInline loop preload="auto" poster={`/tour/${index + 1}.webp`} src={`/tour/${index + 1}.mp4`}
                  width={1440} height={900} aria-label={`${item.title}${lang === "ko" ? " 화면" : " screen"}`}
                  aria-hidden={reducedMotion || page !== index || playingPage !== index}
                  onPause={() => setPlayingPage((current) => current === index ? null : current)}
                  onError={() => { if (page === index) setPlayingPage(null); }} />
              ))}
              {/* Use the original still directly, including when playback is unavailable. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.media} data-visible={reducedMotion || playingPage !== page || !isOpen}
                src={`/tour/${page + 1}.webp`} width={1440} height={900}
                alt={`${slide.title}${lang === "ko" ? " 화면" : " screen"}`}
                aria-hidden={!reducedMotion && playingPage === page && isOpen} />
            </div>
            <div key={page} className={styles.copy} aria-live="polite" aria-atomic="true">
              <p className={styles.counter}>{page + 1} / {copy.slides.length}</p>
              <h2 id={`${id}-title`} className={styles.title}>{slide.title}</h2>
              <p id={`${id}-description`} className={styles.description}>{slide.lines.map((line) => <span key={line}>{line}</span>)}</p>
            </div>
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.button} disabled={page === 0} onClick={() => changePage(-1)}>{copy.previous}</button>
            <div className={styles.forward}>
              {last && <a className={`${styles.button} ${styles.primary}`} href="https://makenew.kr" target="_blank" rel="noopener noreferrer">{copy.contact}</a>}
              <button type="button" className={`${styles.button}${last ? "" : ` ${styles.primary}`}`} onClick={last ? closeTour : () => changePage(1)}>{last ? copy.close : copy.next}</button>
            </div>
          </div>
        </div>
      </dialog>
    </div>
  );
}
