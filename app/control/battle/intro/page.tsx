"use client";

// ━━━ AI 성능 대결 설명 (/control/battle/intro) ━━━
//   STEP 4 를 마치면 자동화 화면(app/control/auto)의 「AI 성능 대결 →」이 여기로 온다. 대결 규칙과 판단보류 기준이 점수에
//   주는 영향을 보여 주고, 아래 두 버튼으로 「내 AI 성능 검토하기」(/control/battle/tune) 또는 대결(/control/battle)로 간다.
//   잠금은 대결 화면과 같다(STEP 1~4, 테스트 모드 예외, 교사용 방은 테스트 모드일 때만).
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRoom, useRoomState, completedCount, TEACHER_ROOM } from "@/lib/sim";
import { useRequireRoom } from "../../shared";
import { StationShell } from "../../stationShell";
import { useTestMode } from "@/lib/testMode";
import { useLang } from "@/lib/lang";
import { EXAM_POINTS } from "@/lib/examScore";
import { BATTLE_OUT_OF_SCOPE, BATTLE_PHOTOS } from "../battleApi";
import { DEFAULT_TUNE_MINUTES, fetchTuneMinutes } from "../tuneLimit";
import { FlaskConical, Swords } from "lucide-react";

const LEAF = BATTLE_PHOTOS.leaf.length;
const FRUIT = BATTLE_PHOTOS.ripeness.length;
const MAX = (LEAF + FRUIT) * EXAM_POINTS.ok;

const COPY = {
  ko: {
    title: "AI 성능 대결",
    lead: "내 잎 모델과 딸기 모델이 모든 방과 같은 시험지를 풀고 점수를 겨뤄요.",
    rules: [
      ["시험지", `잎 시험지 ${LEAF}장과 딸기 시험지 ${FRUIT}장이에요. 학습 견본에 없는 사진이고, 시험지마다 잎·딸기가 아닌 사진(학습 범위 밖)이 ${BATTLE_OUT_OF_SCOPE}장 섞여 있어요.`],
      ["채점", `맞힘 ${EXAM_POINTS.ok}점 · 판단보류 ${EXAM_POINTS.hold}점 · 틀림 ${EXAM_POINTS.wrong}점이에요. 잎·딸기가 아닌 사진은 판단보류하면 ${EXAM_POINTS.hold}점, 판정하면 틀림이라 100점은 나오지 않아요. ${MAX}점을 100점 만점으로 환산해 소수 둘째 자리까지 보여요.`],
      ["판단보류 기준", `신뢰도가 기준보다 낮으면 판단보류예요. 틀릴 사진이 보류되면 ${EXAM_POINTS.wrong}점 대신 ${EXAM_POINTS.hold}점, 맞힐 사진이 보류되면 ${EXAM_POINTS.ok}점 대신 ${EXAM_POINTS.hold}점이에요.`],
      ["순위", "여러 번 할 수 있고, 방마다 가장 높은 점수가 순위에 남아요."],
    ] as [string, string][],
    tuneTitle: "내 AI 성능 검토하기",
    tune: (m: number) =>
      `${m}분 동안 판단보류 기준, 반복 횟수, 학습률, 학습 사진(카메라로 더 찍기 · 예비 사진 1~150장)을 바꿔 다시 학습하고, 평가 사진으로 대결과 같은 채점을 해요. 점수가 가장 높은 모델과 기준이 대결에 쓰여요.`,
    tuneBtn: "내 AI 성능 검토하기",
    battleBtn: "대결 시작하기",
    lockedTitle: "AI 성능 대결은 아직 잠겨 있어요",
    lockedBody: (done: number) => `STEP 1~4를 모두 마치면 열려요. 지금 ${done}/4`,
    lockedLink: "허브로 돌아가기 →",
    teacherRoom: "교사용 방에서는 대결하지 않아요. 테스트 모드를 켜면 시연할 수 있어요.",
    loading: "불러오는 중…",
  },
  en: {
    title: "AI performance battle",
    lead: "Your leaf and ripeness models take the same test sheet as every room and compete on score.",
    rules: [
      ["Test sheet", `A leaf sheet of ${LEAF} and a strawberry sheet of ${FRUIT}, none of them in the training samples. Each sheet has ${BATTLE_OUT_OF_SCOPE} photo that is neither a leaf nor a strawberry (outside the training range).`],
      ["Scoring", `Correct ${EXAM_POINTS.ok} · hold ${EXAM_POINTS.hold} · wrong ${EXAM_POINTS.wrong}. A photo that is neither a leaf nor a strawberry scores ${EXAM_POINTS.hold} if held and counts as wrong if judged, so 100 can't be reached. The ${MAX} points are scaled to 100, shown to two decimal places.`],
      ["Hold threshold", `Below the threshold confidence the model holds. A held photo it would have got wrong scores ${EXAM_POINTS.hold} instead of ${EXAM_POINTS.wrong}; one it would have got right scores ${EXAM_POINTS.hold} instead of ${EXAM_POINTS.ok}.`],
      ["Ranking", "You can go as many times as you like. Each room's best score stays on the ranking."],
    ] as [string, string][],
    tuneTitle: "Review my AI",
    tune: (m: number) =>
      `For ${m} minutes, change the hold threshold, epochs, learning rate and training photos (take more with the camera · add 1-150 reserve photos), retrain, and score on the evaluation photos with the battle rules. The model and threshold with the highest score are used in the battle.`,
    tuneBtn: "Review my AI",
    battleBtn: "Start the battle",
    lockedTitle: "The AI battle is still locked",
    lockedBody: (done: number) => `It opens after STEP 1-4. Now ${done}/4`,
    lockedLink: "Back to the hub →",
    teacherRoom: "The teacher room doesn't battle. Turn test mode on to demo it.",
    loading: "Loading…",
  },
} as const;

export default function BattleIntroPage() {
  const lang = useLang();
  const c = COPY[lang];
  const [room] = useRoom();
  useRequireRoom();
  const state = useRoomState(room);
  const done = completedCount(state);
  const testMode = useTestMode();
  const [mounted, setMounted] = useState(false);
  const [minutes, setMinutes] = useState<number>(DEFAULT_TUNE_MINUTES);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 하이드레이션 완료 후에만 저장된 진행 상태를 믿을 수 있다
    setMounted(true);
    fetchTuneMinutes().then((r) => r && setMinutes(r.minutes));
  }, []);
  const locked = mounted && !testMode && done < 4;

  return (
    <StationShell room={room} state={state}>
      {!mounted || !room ? (
        <p role="status" className="py-10 text-center text-txt3">{c.loading}</p>
      ) : locked ? (
        <div className="rounded-3xl bg-bg-card p-7 shadow-sm">
          <h1 className="mb-1.5 text-2xl font-extrabold">{c.lockedTitle}</h1>
          <p className="mb-4 text-sm leading-relaxed text-txt2">{c.lockedBody(done)}</p>
          <Link href="/control" className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 inline-flex items-center rounded-xl bg-g1 px-4 py-2 text-sm font-extrabold text-white">
            {c.lockedLink}
          </Link>
        </div>
      ) : room === TEACHER_ROOM && !testMode ? (
        <div className="rounded-3xl bg-bg-card p-7 shadow-sm">
          <h1 className="mb-1.5 text-2xl font-extrabold">{c.title}</h1>
          <p className="text-sm leading-relaxed text-txt2">{c.teacherRoom}</p>
        </div>
      ) : (
        <div className="min-w-0 break-keep rounded-3xl bg-bg-card p-5 shadow-sm sm:p-8">
          <h1 className="mb-3 flex items-center gap-3 text-balance text-2xl font-extrabold">
            <Swords className="h-6 w-6 shrink-0 text-g1" /> {c.title}
          </h1>
          <p className="max-w-3xl text-pretty text-base leading-relaxed text-txt2">{c.lead}</p>
          <dl className="mt-7 grid gap-3">
            {c.rules.map(([k, v]) => (
              <div key={k} className="grid gap-2 rounded-2xl bg-bg-main p-4 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-6 sm:px-5 sm:py-4">
                <dt className="text-sm font-extrabold text-g1 sm:text-base">{k}</dt>
                <dd className="break-keep text-pretty text-sm leading-7 sm:text-base">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 rounded-2xl bg-g5 p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-g1 sm:text-lg">
              <FlaskConical className="h-5 w-5 shrink-0" /> {c.tuneTitle}
            </h2>
            <p className="mt-1.5 break-keep text-pretty text-sm leading-7 sm:text-base">{c.tune(minutes)}</p>
          </div>
          <div className="mt-7 grid gap-3 sm:grid-cols-2">
            <Link href="/control/battle/tune" className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 border-g1 px-6 py-3 text-lg font-extrabold text-g1 hover:bg-g5">
              <FlaskConical className="h-5 w-5 shrink-0" /> {c.tuneBtn}
            </Link>
            <Link href="/control/battle" className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-g1 inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-g1 px-6 py-3 text-lg font-extrabold text-white hover:bg-g2">
              <Swords className="h-5 w-5 shrink-0" /> {c.battleBtn}
            </Link>
          </div>
        </div>
      )}
    </StationShell>
  );
}
