"use client";

// ━━━ 챕터 끝 복습(설계안 14-4): STEP 을 마치면 그 STEP 의 AI·데이터 이론 2~3문항. 한 화면에 모두, 서버가 채점 ━━━
//   낸 뒤에는 맞음·틀림과 틀린 문항의 해설을 보이고 다음 STEP(next)으로. 같은 회차에 이미 냈으면 그 결과를 다시 보인다.
//   기관 수업(방 토큰)이 아니면 복습 없이 next 로. 서버가 답하지 못해도 수업은 멈추지 않게 「건너뛰기」를 둔다.
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLang, pick } from "@/lib/lang";
import { REVIEW, REVIEW_SET, REVIEW_STEPS, type ReviewStep } from "@/lib/review";
import { getLabCode, labFetch } from "@/lib/v2/labMode";
import { rememberRun } from "@/lib/v2/process";

type Result = { answers: number[]; correct: number; total: number; key: number[]; explain: [string, string][] };
const STEP_NO: Record<ReviewStep, number> = { weather: 1, ai: 2, sensor: 3, auto: 4 };
const btn = "min-h-12 min-w-36 rounded-lg px-6 py-3 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40";

function Review() {
  const lang = useLang();
  const router = useRouter();
  const params = useSearchParams();
  const step = params.get("step") as ReviewStep;
  const raw = params.get("next") ?? "/control";
  const next = raw.startsWith("/control") ? raw : "/control"; // 바깥 주소로 보내지 않는다
  const valid = REVIEW_STEPS.includes(step);
  const [count, setCount] = useState<number | null>(null);
  const [run, setRun] = useState<number | undefined>(undefined); // 문항을 연 때의 회차로 낸다(그새 초기화됐으면 서버가 409 로 버림)
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!valid || !getLabCode()) {
      router.replace(next);
      return;
    }
    let live = true;
    labFetch(`/api/review?step=${step}`, { signal: AbortSignal.timeout(5_000) })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const s = (await r.json()) as { run?: number; count: number; done: Result | null };
        if (!live) return;
        rememberRun(s.run);
        setRun(s.run);
        setCount(s.count);
        setAnswers(Array(s.count).fill(null));
        setResult(s.done);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [valid, step, next, router]);

  if (!valid) return null;
  const items = REVIEW[step].slice(0, count ?? 0);
  const nextLabel = next === "/control" ? pick(lang, "실습실로", "Back to the lab") : pick(lang, "다음 STEP 시작하기", "Start the next STEP");

  async function send() {
    setBusy(true);
    try {
      const r = await labFetch("/api/review", {
        method: "POST",
        body: JSON.stringify({ step, set: REVIEW_SET, answers, run }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!r.ok) throw new Error(String(r.status));
      setResult((await r.json()) as Result); // 이미 냈으면 서버가 첫 응답을 돌려준다. 그것을 그대로 보인다
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="review-title" className="mx-auto w-full max-w-3xl">
      <h1 id="review-title" className="text-lg font-bold text-g1">
        {pick(lang, `STEP ${STEP_NO[step]} 복습`, `STEP ${STEP_NO[step]} review`)}
      </h1>
      <p className="mt-1 mb-6 text-sm text-label-neutral">
        {pick(lang, "방금 한 실습에 담긴 AI·데이터 개념을 짧게 확인해요. 점수는 다른 자리와 비교하지 않아요.", "A quick check of the AI and data ideas in the activity you just did. Scores are never compared between seats.")}
      </p>
      {count === null && !failed && <p role="status">{pick(lang, "불러오는 중이에요.", "Loading.")}</p>}
      {items.map((it, i) => {
        const picked = result ? result.answers[i] : answers[i];
        const right = result ? result.answers[i] === result.key[i] : null;
        return (
          <fieldset key={i} className="mb-6" data-testid="review-item">
            <legend className="mb-3 text-xl font-bold leading-[1.5] text-label-strong">
              {i + 1}. {pick(lang, ...it.q)}
            </legend>
            <div className="space-y-2">
              {it.options.map((opt, k) => (
                <label
                  key={k}
                  className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 ${
                    result && k === result.key[i] ? "border-g1 bg-g5 font-bold" : picked === k ? "border-g1" : "border-brd bg-surface"
                  } ${result ? "" : "cursor-pointer hover:border-primary-readable"}`}
                >
                  <input
                    type="radio"
                    name={`review-${i}`}
                    checked={picked === k}
                    disabled={!!result}
                    onChange={() => setAnswers(answers.map((a, j) => (j === i ? k : a)))}
                    className="h-5 w-5 shrink-0 accent-g1"
                  />
                  {pick(lang, ...opt)}
                </label>
              ))}
            </div>
            {result && (
              <p role="status" className={`mt-2 text-sm font-bold ${right ? "text-g1" : "text-red"}`}>
                {right ? pick(lang, "맞았어요.", "Correct.") : `${pick(lang, "다시 보기", "Look again")}: ${pick(lang, ...result.explain[i])}`}
              </p>
            )}
          </fieldset>
        );
      })}
      {result && (
        <p className="mb-6 text-lg font-bold" data-testid="review-score">
          {pick(lang, `${result.total}문항 중 ${result.correct}문항을 맞혔어요.`, `You got ${result.correct} of ${result.total} right.`)}
        </p>
      )}
      {failed && (
        <p role="alert" className="mb-4 text-sm font-bold text-red">
          {pick(lang, "복습 문항을 주고받지 못했어요. 건너뛰고 수업을 이어가도 돼요.", "Couldn't reach the review. You can skip it and keep going.")}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {!result && (
          <Link href={next} className={`${btn} border border-line bg-surface text-label-normal hover:bg-fill-normal inline-flex items-center`}>
            {pick(lang, "건너뛰기", "Skip")}
          </Link>
        )}
        {result ? (
          <Link href={next} className={`${btn} bg-primary-normal text-label-on-primary hover:bg-primary-strong inline-flex items-center`}>
            {nextLabel}
          </Link>
        ) : (
          count !== null && (
            <button
              type="button"
              disabled={busy || answers.some((a) => a === null)}
              aria-busy={busy}
              onClick={send}
              className={`${btn} bg-primary-normal text-label-on-primary hover:bg-primary-strong`}
            >
              {pick(lang, "확인하기", "Check")}
            </button>
          )
        )}
      </div>
    </section>
  );
}

export default function ReviewPage() {
  return (
    <main className="flex min-h-svh flex-col break-keep bg-bg-alt px-5 py-12 text-label-normal sm:px-10 sm:py-16">
      <Suspense>
        <Review />
      </Suspense>
    </main>
  );
}
