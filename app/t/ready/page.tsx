"use client";

// ━━━ 수업 준비: 수업 직전에 위에서부터 차례로. 테스트 모드·자리 코드표는 원래 주소로 보내고, 설정·초기화는 이 쪽에서 ━━━
import Link from "next/link";
import { InstitutionPage, PageTitle, secondary, type Institution } from "../_ui";
import { teacherUrl } from "../_overview";
import { Management } from "../_manage";

function Ready({ institution, operator }: { institution: Institution; operator: boolean }) {
  const steps: { name: string; help: string; link?: [string, string] }[] = [
    { name: "테스트 모드로 리허설", help: "이 PC만 단계 잠금이 풀립니다. 수업 전에 한 번 끝까지 눌러 봅니다.", link: ["test", "테스트 모드 열기"] },
    ...(operator
      ? []
      : [
          { name: "실습 데이터 초기화", help: "앞 반의 점수·대결·측정값을 지웁니다. 아래 「초기화」에서 두 번 확인합니다." },
          { name: "수업 판 · 검토 제한 시간 저장", help: "이번 반의 수업 판과 검토 제한 시간을 아래에서 고릅니다." },
        ]),
    { name: "자리 코드표 인쇄", help: "자리마다 붙일 코드표를 인쇄합니다.", link: ["codes", "자리 코드표 열기"] },
  ];
  return (
    <>
      <PageTitle title="수업 준비">
        <span className="text-sm text-label-neutral">수업 직전에 위에서부터 차례로</span>
      </PageTitle>
      <ol className="rounded-xl border border-line bg-surface">
        {steps.map((s, i) => (
          <li key={s.name} className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5 last:border-b-0">
            <div className="min-w-0">
              <p className="text-base font-bold">
                <span className="mr-2 tabular-nums text-label-neutral">{i + 1}</span>
                {s.name}
              </p>
              <p className="mt-1 text-sm text-label-neutral">{s.help}</p>
            </div>
            {s.link && (
              <Link href={teacherUrl(s.link[0], institution.id)} className={secondary}>
                {s.link[1]}
              </Link>
            )}
          </li>
        ))}
      </ol>
      {!operator && <Management institution={institution} />}
    </>
  );
}
export default function ReadyPage() {
  return <InstitutionPage>{(i, me) => <Ready institution={i} operator={me.operator} />}</InstitutionPage>;
}
