"use client";
import Link from "next/link";
import { ArrowRight, Download, NotebookPen } from "lucide-react";
import { LearnShell } from "../LearnShell";
import { LESSONS, useLearning } from "@/lib/learning";
export default function JournalPage(){
 const p=useLearning();
 const download=()=>{ const data={format:"smartfarm-learning-notes",version:1,exportedAt:new Date().toISOString(),records:p.records}; const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="smartfarm-experiment-notes.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); };
 return <LearnShell title="실험 노트"><div className="page-intro"><div><span className="eyebrow">YOUR LITTLE DISCOVERIES</span><h1>나의 실험 노트</h1><p>무엇을 바꿨고, 어떤 결과를 발견했나요? {p.records.length}개의 기록이 있어요.</p></div>{p.records.length>0&&<button className="learn-secondary" onClick={download}><Download size={15}/>기록 내려받기</button>}</div>{p.records.length===0?<section className="journal-empty"><NotebookPen size={40}/><h2>첫 발견을 기다리고 있어요.</h2><p>미션을 실험하고 나의 관찰을 남기면 여기에 차곡차곡 쌓여요.<br/>기록은 이 브라우저에 저장되며 다른 기기와 동기화되지 않아요.</p><Link className="learn-primary" href="/learn/kit-intro">첫 미션 시작하기<ArrowRight size={16}/></Link></section>:<><p className="lesson-note" style={{marginBottom:20}}>최근 100개의 실험을 이 브라우저에 보관해요. 브라우저 데이터를 지우기 전에 기록을 내려받아 보관하세요.</p>{[...p.records].reverse().map((r,i)=>{const lesson=LESSONS.find(l=>l.id===r.lesson)!;return <article className="lesson-card" key={`${r.at}-${i}`}><div className="record-head"><h2>{lesson.title}</h2><time dateTime={r.at}>{new Date(r.at).toLocaleString("ko-KR")}</time></div><p className="record-result">{r.result}</p><p className="record-note">{r.note}</p><Link className="learn-secondary" href={`/learn/${r.lesson}`}>다시 실험하기<ArrowRight size={14}/></Link></article>})}</>}</LearnShell>;
}
