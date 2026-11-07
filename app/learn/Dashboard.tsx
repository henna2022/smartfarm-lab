"use client";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight, Clock3, CloudSun, Code2, Cpu, FlaskConical, Leaf, Lightbulb, NotebookPen, Package, Sprout, TrendingUp } from "lucide-react";
import { LearnShell, FarmIllustration } from "./LearnShell";
import { LESSONS, LEVELS, updateLearning, useLearning } from "@/lib/learning";

const icons = [Package, Leaf, Lightbulb, CloudSun, Code2, Cpu, TrendingUp, Sprout, Code2, Lightbulb, FlaskConical];
export default function Dashboard() {
  const p = useLearning();
  const list = LESSONS.filter(l=>l.level===p.level);
  const next = list.find(l=>!p.completed.includes(l.id)) ?? list[0];
  const level = LEVELS.find(l=>l.id===p.level)!;
  const complete = list.filter(l=>p.completed.includes(l.id)).length;
  return <LearnShell>
    <div className="page-intro"><div><span className="eyebrow">GROW YOUR CURIOSITY</span><h1>오늘은 어떤 발견을 해볼까요?</h1><p>씨앗 하나에서 시작하는 데이터, 코딩, AI의 세계.</p></div><span className="outline-pill"><Sprout size={15}/> 나만의 속도로 배우기</span></div>
    <section className="learn-hero"><div className="hero-copy"><span className="hero-label"><span/> MY FIRST SMART FARM</span><h2>내 손으로 키우는 식물,<br/><em>내 코드로 자라는 농장.</em></h2><p>관찰하고, 규칙을 만들고, AI로 실험해 보세요.<br/>작은 스마트팜에서 시작하는 나의 첫 연구.</p><Link className="learn-primary" href={`/learn/${next.id}`}>{p.completed.length ? "이어서 학습하기" : "첫 미션 시작하기"}<ArrowRight size={17}/></Link><span className="hero-hint"><Clock3 size={13}/> {next.minutes}분부터 · 경험이 없어도 괜찮아요</span></div><div className="hero-visual"><span className="hero-grid-label">A LITTLE FARM. A BIG DISCOVERY.</span><FarmIllustration/><span className="art-caption">나의 작은 농장 미리보기 · 개념 일러스트</span></div></section>
    <div className="learning-stats"><div><span className="stat-icon"><BookIcon/></span><span><strong>{p.completed.length}<small> / {LESSONS.length}</small></strong><small>완료한 미션</small></span></div><div><span className="stat-icon"><NotebookPen size={20}/></span><span><strong>{p.records.length}<small>개</small></strong><small>나의 실험 기록</small></span></div><div><span className="stat-icon"><Sprout size={21}/></span><span><strong>{level.name}<small> 과정</small></strong><small>{level.caption}</small></span></div><Link href="/learn/kit"><span className="stat-icon warm"><Package size={20}/></span><span><strong>키트 준비하기</strong><small>{p.checklist.every(Boolean) ? "준비 체크 완료 · 실물 연결 전" : "실험 전, 구성품부터 확인해요"}</small></span><ChevronRight size={18}/></Link></div>
    <div className="learning-columns"><section className="learning-path"><div className="section-heading"><div><h2>나의 학습 여정</h2><p>작은 성공부터, 한 단계씩 깊어지는 실험.</p></div><span>3개 과정 · {LESSONS.length}개 미션</span></div>
      <div className="level-tabs" aria-label="학습 난이도">{LEVELS.map((l,i)=><button key={l.id} aria-pressed={p.level===l.id} onClick={()=>updateLearning({level:l.id})}><span>0{i+1}</span><b>{l.name}</b><small>{l.caption}</small></button>)}</div>
      <div className="path-caption"><span>{level.description}</span><b>{complete} / {list.length} 완료</b></div>
      <div className="mission-list">{list.map((l,i)=>{const done=p.completed.includes(l.id);const Icon=icons[LESSONS.indexOf(l)];return <Link className={`mission-row ${done ? "is-complete" : ""} ${next.id===l.id && !done ? "recommended" : ""}`} href={`/learn/${l.id}`} key={l.id}><span className={`mission-icon tone-${i}`}><Icon size={25}/></span><span className="mission-copy"><span className="mission-kicker">MISSION {String(LESSONS.indexOf(l)+1).padStart(2,"0")} · {l.tag}{done ? <span className="done-label"><Check size={11}/>완료</span> : next.id===l.id && <span className="next-label">추천 미션</span>}</span><h3>{l.title}</h3><p>{l.desc}</p></span><span className="mission-time"><Clock3 size={13}/>{l.minutes}분</span><span className="mission-arrow"><ArrowRight size={17}/></span></Link>})}</div>
      <p className="path-footnote"><FlaskConical size={14}/> 처음이라면 입문부터. 익숙한 내용은 자유롭게 골라도 좋아요.</p>
    </section><aside className="learning-aside"><section className="today-note"><span className="eyebrow">THINK LIKE A SCIENTIST</span><Lightbulb size={26}/><h3>식물은 언제<br/>목이 마를까요?</h3><p>공기가 습하다고 흙도 젖어 있을까요? 센서 두 개의 값을 비교하며 답을 찾아보세요.</p><Link href="/learn/sensors">센서로 알아보기<ArrowRight size={15}/></Link><div className="note-doodle" aria-hidden="true"><Leaf size={60} strokeWidth={1}/></div></section><section className="journal-preview"><NotebookPen size={21}/><h3>학습 기록</h3><p>{p.records.length ? `지금까지 ${p.records.length}개의 실험을 남겼어요. 지난 결과와 비교해 볼까요?` : "미션을 완료하면 실험 결과가 자동으로 저장돼요."}</p><Link href="/learn/journal">내 학습 기록<ChevronRight size={15}/></Link></section></aside></div>
  </LearnShell>;
}
function BookIcon(){return <FlaskConical size={21}/>;}
