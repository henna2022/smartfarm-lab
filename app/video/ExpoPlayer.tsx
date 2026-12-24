"use client";

import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Maximize, Pause, Play } from "lucide-react";
import { EXPO_POSTER, EXPO_VIDEO, LEAD_MAX, useExpoSync } from "./useExpoSync";
import styles from "./expo.module.css";

const SEEK_ZONE = 120; // 화면 아래에서 이 높이(px) 안에 마우스가 오면 재생바를 보인다
const SEEK_EVENTS = ["timeupdate", "durationchange", "seeked"] as const;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

function SeekBar({ videoRef }: { videoRef: RefObject<HTMLVideoElement | null> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const byPointer = useRef(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const subscribe = useCallback((onChange: () => void) => {
    const video = videoRef.current;
    SEEK_EVENTS.forEach((name) => video?.addEventListener(name, onChange));
    return () => SEEK_EVENTS.forEach((name) => video?.removeEventListener(name, onChange));
  }, [videoRef]);
  const time = useSyncExternalStore(subscribe, () => Math.floor(videoRef.current?.currentTime ?? 0), () => 0);
  const duration = useSyncExternalStore(subscribe, () => Math.floor(videoRef.current?.duration || 0), () => 0);

  // 놓을 때 한 번만 옮긴다. 끄는 동안 옮기면 옮길 때마다 키트 명령이 나가 요청 한도에 걸린다
  useEffect(() => {
    const input = inputRef.current;
    const commit = () => {
      const video = videoRef.current;
      if (video && input) video.currentTime = input.valueAsNumber;
      setDragging(null);
      if (byPointer.current) input?.blur(); // 포커스가 남으면 조작 줄이 숨지 않고 스페이스·F 단축키도 듣지 않는다
      byPointer.current = false;
    };
    input?.addEventListener("change", commit);
    return () => input?.removeEventListener("change", commit);
  }, [videoRef]);

  const shown = dragging ?? time;
  return (
    <div className={styles.seek}>
      <span>{clock(shown)}</span>
      <input
        ref={inputRef}
        type="range"
        aria-label="재생 위치"
        aria-valuetext={`${clock(shown)} / ${clock(duration)}`}
        min={0}
        max={duration}
        step={1}
        value={shown}
        disabled={!duration}
        onPointerDown={() => { byPointer.current = true; }}
        onClick={(event) => event.currentTarget.blur()}
        onChange={(event) => setDragging(event.target.valueAsNumber)}
      />
      <span>{clock(duration)}</span>
    </div>
  );
}

export default function ExpoPlayer() {
  const stageRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [paused, setPaused] = useState(true);
  const [idle, setIdle] = useState(false);
  const [nearBottom, setNearBottom] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sync = useExpoSync(videoRef);

  const reveal = useCallback(() => {
    setIdle(false);
    if (hideTimer.current !== null) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setIdle(true), 3000);
  }, []);

  const trackPointer = (event: ReactPointerEvent<HTMLElement>) => {
    reveal();
    // 재생바를 끄는 중에는 마우스가 위로 벗어나도 닫지 않는다
    if (event.type === "pointerdown" || !event.buttons) setNearBottom(event.currentTarget.getBoundingClientRect().bottom - event.clientY <= SEEK_ZONE);
  };

  const play = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      await video.play();
      setNotice(null);
    } catch {
      setPaused(video.paused);
      setNotice("영상을 재생하지 못했습니다. 영상 파일을 확인해 주세요.");
    }
  }, []);

  const togglePlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    reveal();
    if (video.paused) void play();
    else video.pause();
  }, [play, reveal]);

  const toggleFullscreen = useCallback(async () => {
    reveal();
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
      setNotice(null);
    } catch {
      setNotice("전체 화면으로 바꾸지 못했습니다. 브라우저 설정을 확인해 주세요.");
    }
  }, [reveal]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
      if (event.code === "Space") {
        // 조작 단추의 스페이스 동작과 전역 단축키가 동시에 실행되지 않게 한다.
        if (target instanceof Element && target.closest("button, a")) return;
        event.preventDefault();
        togglePlayback();
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        void toggleFullscreen();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (hideTimer.current !== null) clearTimeout(hideTimer.current);
    };
  }, [togglePlayback, toggleFullscreen]);

  const playbackChanged = () => {
    setPaused(videoRef.current?.paused ?? true);
    reveal();
  };

  return (
    <main
      ref={stageRef}
      lang="ko"
      aria-label="스마트팜 실습실 전시 영상"
      className={styles.stage}
      data-idle={idle && !paused && !nearBottom}
      data-seek={nearBottom}
      onPointerMove={trackPointer}
      onPointerDown={trackPointer}
      onPointerLeave={() => setNearBottom(false)}
    >
      <video
        ref={videoRef}
        className={styles.video}
        src={EXPO_VIDEO}
        poster={EXPO_POSTER}
        aria-label="스마트팜 실습실 소개 영상, 소리 없음"
        muted
        loop
        playsInline
        autoPlay
        onPlay={playbackChanged}
        onPause={playbackChanged}
        onLoadedData={playbackChanged}
        onError={() => {
          setPaused(true);
          setNotice("영상을 불러오지 못했습니다. 영상 파일을 확인해 주세요.");
        }}
      />

      <SeekBar videoRef={videoRef} />

      <section className={styles.operator} aria-label="전시 운영자 조작" onFocusCapture={reveal} onBlurCapture={reveal}>
        {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
        <div className={styles.playback}>
          <button type="button" aria-label={paused ? "재생" : "일시정지"} aria-keyshortcuts="Space" title={paused ? "재생 (스페이스)" : "일시정지 (스페이스)"} onClick={togglePlayback}>
            {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
          </button>
          <button type="button" aria-label="처음부터" onClick={() => {
            const video = videoRef.current;
            if (!video) return;
            video.currentTime = 0;
            reveal();
            void play();
          }}>처음부터</button>
          <button type="button" aria-label="전체 화면" aria-keyshortcuts="F" title="전체 화면 (F)" onClick={() => void toggleFullscreen()}>
            <Maximize size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.syncControls}>
          <div className={styles.connection}>
            <span>{sync.linked ? `${sync.room}번 방 키트와 연동 중` : "영상만 재생 중"}</span>
            {!sync.linked ? <Link href="/k" prefetch={false}>수업 코드로 입장</Link> : null}
          </div>

          <button className={styles.switch} type="button" role="switch" aria-label="키트 연동" aria-checked={sync.enabled} disabled={!sync.linked} onClick={() => sync.setEnabled(!sync.enabled)}>
            <span className={styles.track} aria-hidden="true"><span /></span>
            키트 연동
          </button>

          <div className={styles.setting}>
            <button className={styles.switch} type="button" role="switch" aria-label="펌프 포함" aria-describedby="expo-pump-note" aria-checked={sync.withPump} disabled={!sync.linked} onClick={() => sync.setWithPump(!sync.withPump)}>
              <span className={styles.track} aria-hidden="true"><span /></span>
              펌프 포함
            </button>
            <small id="expo-pump-note">물이 나갑니다</small>
          </div>

          <div className={styles.setting}>
            <div className={styles.lead} role="group" aria-label="미리 보내기" aria-describedby="expo-lead-note">
              <span>미리 보내기 {sync.lead}초</span>
              <button type="button" aria-label="미리 보내기 1초 줄이기" disabled={!sync.linked || sync.lead <= 0} onClick={() => sync.setLead(sync.lead - 1)}>−</button>
              <button type="button" aria-label="미리 보내기 1초 늘리기" disabled={!sync.linked || sync.lead >= LEAD_MAX} onClick={() => sync.setLead(sync.lead + 1)}>+</button>
            </div>
            <small id="expo-lead-note" className={styles.leadNote}>키트가 늦게 따라오면 늘립니다</small>
          </div>

        </div>

        <div className={styles.kitControls}>
          <button type="button" aria-label="키트 처음 상태로" disabled={!sync.linked} onClick={sync.resetKit}>키트 처음 상태로</button>

          <div className={styles.commands}>
            <p aria-live="polite" aria-atomic="true">마지막 명령: {sync.last ? `${sync.last.label} · ${sync.last.ok ? "보냄" : sync.last.message}` : "없음"}</p>
            <p>다음 명령: {sync.next ? `${sync.next.label} · ${sync.next.inSec}초 뒤` : "없음"}</p>
          </div>
        </div>
      </section>
    </main>
  );
}
