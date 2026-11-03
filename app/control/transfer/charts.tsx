"use client";

import { memo, useEffect, useRef } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import { pick, type Lang } from "@/lib/lang";

// 한 epoch 의 실제 학습 기록 — 값 전부 model.fit() 콜백에서 온 실측치 (연출 없음)
// loss/valLoss 는 소수 3자리, acc/valAcc 는 % 소수 1자리로 반올림해 저장
export type Curve = { epoch: number; loss: number; acc: number; valLoss?: number; valAcc?: number };

// Colab 풍 학습 곡선 2종(손실·정확도) — props(curve 참조)가 바뀔 때(=epoch 진행)만 리렌더.
// tick/margin 은 매 렌더 새 객체가 되지 않도록 모듈 상수로 둔다 (memo 무력화 방지).
const CHART_TICK = { fontSize: 12, fill: "var(--color-label-alternative)" } as const;
const CHART_MARGIN = { top: 4, right: 4, bottom: 0, left: 0 } as const;
const ACC_DOMAIN: [number, number] = [0, 100];

/** 손실 곡선 — 학습(실선)·검증(점선). 색약 대응: 색이 없어도 선 모양으로 구분된다 */
export const LossChart = memo(function LossChart({ curve, lang }: { curve: Curve[]; lang: Lang }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={curve} margin={CHART_MARGIN}>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="epoch" tick={CHART_TICK} axisLine={{ stroke: "var(--color-line)" }} tickLine={false} />
        <YAxis tick={CHART_TICK} width={32} />
        <Tooltip />
        <Line type="monotone" dataKey="loss" name={pick(lang, "훈련 loss", "train loss")} stroke="var(--color-inverse-bg)" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="valLoss" name={pick(lang, "검증 loss", "val loss")} stroke="var(--color-primary)" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
});

/** 정확도 곡선 — 학습(실선)·검증(점선), 0~100% 고정 축 */
export const AccChart = memo(function AccChart({ curve, lang }: { curve: Curve[]; lang: Lang }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={curve} margin={CHART_MARGIN}>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="epoch" tick={CHART_TICK} axisLine={{ stroke: "var(--color-line)" }} tickLine={false} />
        <YAxis tick={CHART_TICK} width={32} domain={ACC_DOMAIN} />
        <Tooltip />
        <Line type="monotone" dataKey="acc" name={pick(lang, "훈련 acc", "train acc")} stroke="var(--color-inverse-bg)" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="valAcc" name={pick(lang, "검증 acc", "val acc")} stroke="var(--color-primary)" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
});

/** ④ 채점 중 누적 정확도 곡선 — x=채점한 장수, y=그 시점까지의 누적 정확도(%).
 *  props(curve 참조)가 바뀔 때(=한 장 채점될 때)만 리렌더 */
export const EvalAccChart = memo(function EvalAccChart({
  curve,
  lang,
}: {
  curve: { n: number; acc: number }[];
  lang: Lang;
}) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={curve} margin={CHART_MARGIN}>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="n" tick={CHART_TICK} axisLine={{ stroke: "var(--color-line)" }} tickLine={false} />
        <YAxis tick={CHART_TICK} width={32} domain={ACC_DOMAIN} />
        <Tooltip />
        <Line
          type="monotone"
          dataKey="acc"
          name={pick(lang, "누적 정확도", "cumulative accuracy")}
          stroke="var(--color-inverse-bg)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
});

/** Colab 풍 epoch 로그 — curve 에서 그대로 유도해 그린다 (별도 상태 없음, 실측값 그대로)
 *  로그 줄 자체(Epoch n/N — loss … val_acc …)는 번역 대상이 아니다(영문 그대로) — aria-label 만 lang 을 따른다 */
export const EpochLogPanel = memo(function EpochLogPanel({
  curve,
  total,
  lang,
}: {
  curve: Curve[];
  total: number;
  lang: Lang;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  // 새 epoch 줄이 붙을 때마다 맨 아래로 자동 스크롤
  useEffect(() => {
    const el = boxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [curve]);
  return (
    <div className="mt-6 rounded-xl bg-inverse-bg text-inverse-label p-5">
      <p className="mb-4 font-sans text-base font-bold">{pick(lang, "학습 로그", "Training log")}</p>
      <div
        ref={boxRef}
        role="log"
        aria-label={pick(lang, "epoch별 학습 로그", "per-epoch training log")}
        tabIndex={0}
        className="w-full min-w-0 pr-2 pb-2 font-mono text-[13px] max-sm:text-[11px] font-normal leading-[1.5] max-h-[18em] overflow-auto thin-scroll whitespace-pre"
      >
        {curve.map((p) => (
          <div key={p.epoch} className="last:text-lime-80">
            {`Epoch ${p.epoch}/${total} · loss ${p.loss.toFixed(3)} · acc ${p.acc.toFixed(1)}%` +
              (p.valLoss != null && p.valAcc != null
                ? ` · val_loss ${p.valLoss.toFixed(3)} · val_acc ${p.valAcc.toFixed(1)}%`
                : "")}
          </div>
        ))}
      </div>
    </div>
  );
});
