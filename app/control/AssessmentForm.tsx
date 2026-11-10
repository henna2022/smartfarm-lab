"use client";

// ━━━ R4 사전·사후 문항 화면(S-03·S-12): 한 화면에 한 문항, 점수·해설 없음 ━━━
//   마우스·터치로 보기를 누르면 다음 문항으로 넘어간다. 키보드(화살표)로 고를 때는 넘기지 않는다(고르다 지나가지 않게).
//   고른 답은 이 PC 에 초안으로 남아 새로고침해도 이어서 푼다.
import { useEffect, useRef, useState } from "react";
import { ITEMS, UNKNOWN, UNKNOWN_LABEL, type Phase } from "@/lib/r4";
import { loadDraft, saveDraft, submit } from "@/lib/v2/assessment";

const btn = "min-h-12 min-w-36 rounded-lg px-6 py-3 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-readable";

export function AssessmentForm({ phase, onDone }: { phase: Phase; onDone: () => void }) {
  const [answers, setAnswers] = useState<(number | null)[]>(() => ITEMS.map(() => null));
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const question = useRef<HTMLParagraphElement>(null);
  const moved = useRef(false);
  const advance = useRef<number | undefined>(undefined);

  useEffect(() => {
    // 초안은 하이드레이션 뒤 이 PC 저장소에서 읽는다. 처음 안 고른 문항부터
    const draft = loadDraft(phase);
    const first = draft.findIndex((a) => a === null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장소는 브라우저에서만 읽을 수 있다
    setAnswers(draft);
    setI(first === -1 ? ITEMS.length - 1 : first);
    return () => window.clearTimeout(advance.current);
  }, [phase]);

  useEffect(() => {
    if (moved.current) question.current?.focus();
  }, [i]);

  const go = (n: number) => {
    window.clearTimeout(advance.current);
    moved.current = true;
    setI(n);
  };
  const choose = (k: number) => {
    const next = answers.map((a, j) => (j === i ? k : a));
    setAnswers(next);
    saveDraft(phase, next);
  };

  const item = ITEMS[i];
  const last = i === ITEMS.length - 1;
  const all = answers.every((a) => a !== null);
  const options = [...item.options, UNKNOWN_LABEL];
  const Heading = phase === "pre" ? "h1" : "h2";

  return (
    <section aria-labelledby="assess-title" className="mx-auto w-full max-w-3xl">
      <div className="flex items-baseline justify-between gap-4">
        {/* 사전은 따로 선 화면이라 h1, 사후는 학생 화면 틀(StationShell) 안이라 h2 */}
        <Heading id="assess-title" className="text-lg font-bold text-g1">
          {phase === "pre" ? "사전 문항" : "사후 문항"}
        </Heading>
        <span className="text-lg font-bold text-txt2">
          {i + 1} / {ITEMS.length}
        </span>
      </div>
      <div className="mb-7 mt-3 flex gap-1.5" aria-hidden="true">
        {ITEMS.map((_, j) => (
          <span key={j} className={`h-1.5 flex-1 rounded-full ${answers[j] !== null ? "bg-g1" : j === i ? "bg-g3" : "bg-fill-normal"}`} />
        ))}
      </div>
      <fieldset key={i}>
        <legend className="sr-only">{`${i + 1}번. ${item.q}`}</legend>
        <p ref={question} tabIndex={-1} className="mb-5 text-2xl font-bold leading-[1.5] text-label-strong [text-wrap-style:balance] focus:outline-none">
          {item.q}
        </p>
        <div className="space-y-2.5">
          {options.map((opt, k) => {
            const picked = answers[i] === k;
            return (
              <label
                key={k}
                className={`flex cursor-pointer items-center gap-3.5 rounded-xl border-2 px-5 py-4 text-lg transition ${
                  picked ? "border-g1 bg-g5 font-bold text-g1" : `border-brd bg-surface hover:border-primary-readable ${k === UNKNOWN ? "text-txt2" : "text-label-normal"}`
                }`}
              >
                <input
                  type="radio"
                  name={`assess-${phase}-${i}`}
                  checked={picked}
                  onChange={() => choose(k)}
                  onClick={(e) => {
                    // detail 0 = 키보드가 낸 클릭
                    if (e.detail > 0 && !last) advance.current = window.setTimeout(() => go(i + 1), 250);
                  }}
                  className="h-5 w-5 shrink-0 accent-g1"
                />
                <span className={item.code && k !== UNKNOWN ? "font-mono text-base" : ""}>{opt}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-8 flex justify-between gap-3">
        <button type="button" disabled={i === 0 || busy} onClick={() => go(i - 1)} className={`${btn} border border-line bg-surface text-label-normal hover:bg-fill-normal`}>
          이전
        </button>
        {last ? (
          <button
            type="button"
            disabled={!all || busy}
            aria-busy={busy}
            onClick={async () => {
              setBusy(true);
              await submit(phase, answers as number[]);
              onDone();
            }}
            className={`${btn} bg-primary-normal text-label-on-primary hover:bg-primary-strong`}
          >
            제출
          </button>
        ) : (
          <button type="button" disabled={answers[i] === null} onClick={() => go(i + 1)} className={`${btn} bg-primary-normal text-label-on-primary hover:bg-primary-strong`}>
            다음
          </button>
        )}
      </div>
    </section>
  );
}
