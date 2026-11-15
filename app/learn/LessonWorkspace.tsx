"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Clock3, FlaskConical } from "lucide-react";
import { LearnShell } from "./LearnShell";
import { Experiments } from "./Experiments";
import { LESSONS, LEVELS, completeLesson, useLearning, type Lesson } from "@/lib/learning";

export default function LessonWorkspace({lesson}:{lesson:Lesson}){
  const p=useLearning();
  const [result,setResult]=useState("");
  const [selected,setSelected]=useState<number|null>(null),[checked,setChecked]=useState(false),[saved,setSaved]=useState(false);
  const correct=checked&&selected===lesson.answer;
  const index=LESSONS.findIndex(l=>l.id===lesson.id);
  const next=LESSONS[index+1];
  const level=LEVELS.find(l=>l.id===lesson.level)!;
  const ready=!!result&&correct;
  const save=()=>{if(!ready)return;completeLesson(lesson.id,result);setSaved(true);};
  return <LearnShell title={lesson.title}><Link href="/learn" className="lesson-back"><ArrowLeft size={14}/>나의 학습으로</Link><div className="lesson-title"><div className="lesson-meta"><span>{level.name} · MISSION {String(index+1).padStart(2,"0")}</span><span>·</span><Clock3 size={13}/><span>약 {lesson.minutes}분</span>{p.completed.includes(lesson.id)&&<span>· 완료한 미션</span>}</div><h1>{lesson.title}</h1><p>{lesson.desc}</p></div><div className="progress-steps" role="group" aria-label={`학습 단계 ${saved?3:result?2:1}/3`}>{[true,!!result,saved].map((on,i)=><span key={i} className={on?"active":""}/>)}</div><div className="lesson-grid"><div><section className="lesson-card"><span className="lesson-number">01 · 이해하기</span><h2>이번 미션에서 발견할 것</h2><p className="goal">{lesson.goal}</p><p>{lesson.concept}</p></section><section className="lesson-card"><span className="lesson-number">02 · 실험하기</span><div className="experiment-heading"><h2>직접 바꾸고, 관찰해 보세요</h2>{lesson.id!=="ai"&&lesson.id!=="python-ai"&&<span className="sim-badge"><FlaskConical size={12}/>{lesson.id==="kit-intro"?"키트 준비":"가상 실험 · 실물 미연결"}</span>}</div><p>{lesson.task}</p><Experiments id={lesson.id} onResult={r=>{setResult(r);setSaved(false);}}/>{result&&<p className="lesson-note"><CheckCircle2 size={13} className="inline mr-1"/>실험 확인 완료 · 개념 확인 문제를 풀어 주세요.</p>}</section></div><aside><section className="lesson-card"><span className="lesson-number">03 · 개념 확인</span><h2>잠깐, 생각해 볼까요?</h2><p id="concept-question">{lesson.question}</p><div className="quiz-options" role="radiogroup" aria-labelledby="concept-question">{lesson.options.map((option,i)=><label key={option}><input type="radio" name="concept-check" checked={selected===i} onChange={()=>{setSelected(i);setChecked(false);setSaved(false);}}/>{option}</label>)}</div><div className="button-row"><button className="learn-secondary" disabled={selected===null} onClick={()=>setChecked(true)}>답 확인하기</button></div>{checked&&<p className={`feedback ${correct?"correct":""}`} role="status">{correct?`맞아요! ${lesson.explanation}`:"다시 생각해 보세요. 왼쪽 ‘이번 미션에서 발견할 것’에서 힌트를 찾을 수 있어요."}</p>}<div className="button-row"><button className="learn-primary" disabled={!ready||saved} onClick={save}><CheckCircle2 size={15}/>{saved?"미션 완료됨":"미션 완료하기"}</button></div>{!ready&&<p className="lesson-note">{!result?"실험 활동을 먼저 확인해 주세요.":"개념 확인 문제를 풀어 주세요."}</p>}</section>{saved&&<section className="completion-card" role="status"><CheckCircle2 size={25}/><h2>미션을 완료했어요!</h2><p>실험 결과와 완료 상태를 저장했어요.</p><Link className="learn-primary" href={next?`/learn/${next.id}`:"/learn/journal"}>{next?"다음 미션으로":"학습 기록 보기"}<ArrowRight size={16}/></Link><div className="button-row"><Link href="/learn/journal" className="learn-secondary">내 기록 확인하기</Link></div></section>}<details className="help-details"><summary>도움이 필요해요</summary><p>슬라이더와 버튼으로 실험한 뒤 개념 확인 문제를 풀어 주세요. 값이 예상과 다르면 단위와 비교 기준부터 확인해 보세요.</p><p>개인 실험은 실제 보드에 명령을 보내지 않아요. 학습 기록은 이 브라우저에만 저장돼요. AI 학습이 실패하면 네트워크를 확인하고 다시 시작할 수 있어요.</p></details></aside></div></LearnShell>;
}
