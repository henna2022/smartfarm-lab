"use client";
import Link from "next/link";
import { ArrowRight, Cable, Check, GraduationCap } from "lucide-react";
import { LearnShell, FarmIllustration } from "../LearnShell";
import { KitChecklist } from "../KitChecklist";
import { updateLearning, useLearning } from "@/lib/learning";
export default function KitPage(){
  const p=useLearning();
  return <LearnShell title="내 키트 준비"><div className="page-intro"><div><span className="eyebrow">MEET YOUR LITTLE FARM</span><h1>우리 농장의 첫 준비</h1><p>구성품을 알고 시작하면, 실험이 더 쉬워져요.</p></div></div><div className="lesson-grid"><section className="lesson-card"><h2>키트 준비 체크리스트</h2><p>체크 항목은 준비 기록이에요. 실제 기기 연결을 확인하는 기능은 아니에요.</p><label className="field-label" htmlFor="kit-name">나의 농장 이름</label><input id="kit-name" className="learn-input" maxLength={30} value={p.kitName} onChange={e=>updateLearning({kitName:e.target.value})}/><KitChecklist checked={p.checklist} onChange={checklist=>updateLearning({checklist})}/>{p.checklist.every(Boolean)&&<p className="experiment-result"><Check size={16} className="inline mr-2"/>준비 체크를 마쳤어요. 첫 미션으로 이동해 보세요.</p>}<Link className="learn-primary" href="/learn/kit-intro">키트 알아보기 미션<ArrowRight size={16}/></Link></section><aside><div className="lesson-card"><FarmIllustration/><h2>{p.kitName || "나의 스마트팜"}</h2><div className="kit-status"><strong><Cable size={16}/>개인 키트 · 아직 연결되지 않았어요</strong><p>현재 개인 학습은 가상 센서 실험을 지원해요. 개인 키트 등록·소유권 확인 기능은 준비 중이에요. 학교용 방 번호를 개인 기기 연결에 사용하지 마세요.</p></div><details className="help-details"><summary>학교에서 받은 키트로 수업하고 있나요?</summary><p>선생님이 배정한 번호와 보드 스티커를 확인하고 학교·기관 실습실로 이동하세요.</p><Link href="/control" className="learn-secondary"><GraduationCap size={15}/>학교 실습실</Link></details></div></aside></div></LearnShell>;
}
