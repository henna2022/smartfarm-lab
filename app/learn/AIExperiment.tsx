"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { BrainCircuit } from "lucide-react";
import { PlayIcon } from "../control/icons";
import { CodeTrafficLights } from "../control/shared";
import { Range } from "./Range";
import type * as Engine from "@/lib/trainer";

export function AIExperiment({onResult}:{onResult:(result:string)=>void}) {
  const [busy,setBusy]=useState(false),[epochs,setEpochs]=useState(10),[progress,setProgress]=useState(0);
  const [status,setStatus]=useState("사진 24장으로 학습하고, 분리된 8장으로 검증해요.");
  const [logs,setLogs]=useState<string[]>([]),[accuracy,setAccuracy]=useState<number|null>(null),[error,setError]=useState("");
  const runId=useRef(0),running=useRef(false);
  useEffect(()=>()=>{runId.current++;},[]);
  async function train(){
    if(running.current)return;
    running.current=true;
    const id=++runId.current;
    const active=()=>runId.current===id;
    let engine:typeof Engine|undefined;
    let head:ReturnType<typeof Engine.createHead>|undefined;
    onResult("");setBusy(true);setError("");setAccuracy(null);setLogs([]);setProgress(0);
    try {
      setStatus("AI 엔진과 예제 사진을 준비하고 있어요. 첫 실행은 조금 걸릴 수 있어요.");
      engine=await import("@/lib/trainer");
      await engine.loadExtractor();
      if(!active())return;
      const response=await fetch("/train-samples/manifest.json", {signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw new Error("사진 목록을 읽지 못했어요.");
      const manifest:Record<string,string[]>=await response.json();
      const trainEmb:Float32Array[]=[],trainLabels:number[]=[],valEmb:Float32Array[]=[],valLabels:number[]=[];
      let loaded=0;
      for(const [classIdx,category] of ["healthy","diseased"].entries()){
        if(!Array.isArray(manifest[category])||manifest[category].length<16)throw new Error("예제 사진이 부족해요.");
        for(let j=0;j<16;j++){
          if(!active())return;
          const img=await engine.loadImageEl(`/train-samples/${category}/${manifest[category][j]}`);
          const emb=await engine.embedImage(img);
          if(!active())return;
          if(j<12){trainEmb.push(emb);trainLabels.push(classIdx);}else{valEmb.push(emb);valLabels.push(classIdx);}
          loaded++;setProgress(Math.round(loaded/32*50));setStatus(`사진의 특징을 읽고 있어요 · ${loaded} / 32장`);
          await engine.nextFrame();
        }
      }
      head=engine.createHead(2);
      await engine.trainHead(head,trainEmb,trainLabels,epochs,(epoch,stats)=>{
        if(!active()) { if(head)head.stopTraining=true;return; }
        setProgress(50+Math.round(epoch/epochs*45));setStatus(`분류기 학습 중 · ${epoch} / ${epochs} epoch`);
        setLogs(prev=>[...prev,`${epoch} epoch · 학습 loss ${stats.loss.toFixed(3)} · 검증 ${((stats.valAcc??0)*100).toFixed(1)}%`]);
      },{embeddings:valEmb,labels:valLabels},100);
      if(!active())return;
      let correct=0;
      for(let j=0;j<valEmb.length;j++){
        const prediction=await engine.predictEmbedding(head,valEmb[j],["건강한 잎","병해 잎"],{skipScope:true});
        // 분류 정확도는 argmax 기준. 판단보류를 포함한 서비스 채점과 구별한다.
        if(prediction.classIdx===valLabels[j])correct++;
      }
      if(!active())return;
      const acc=correct/valEmb.length*100;
      setAccuracy(acc);setProgress(100);setStatus(`검증 사진 8장 중 ${correct}장을 맞혔어요.`);
      onResult(`실제 브라우저 전이학습 · 학습 24장 / 검증 8장 · ${epochs} epoch · 검증 분류 정확도 ${acc.toFixed(1)}% (${correct}/8). 반복 사용한 검증셋이며 독립 시험 결과가 아니에요.`);
    }catch(e){if(active()){setError(e instanceof Error?e.message:"학습을 완료하지 못했어요.");setStatus("연결 상태를 확인하고 다시 학습해 주세요.");}}
    finally{if(head&&engine)engine.disposeHead(head);running.current=false;if(active())setBusy(false);}
  }
  return <><span className="sim-badge"><BrainCircuit size={13}/>브라우저에서 실제 학습</span><div className="ai-samples">{["healthy/healthy_01.jpg","healthy/healthy_02.jpg","diseased/blight_01.jpg","diseased/blight_02.jpg"].map((src,i)=><Image key={src} width={110} height={110} src={`/train-samples/${src}`} alt={`${i<2?"건강한":"병해"} 잎 학습 예제 ${i%2+1}`} unoptimized/>)}</div><p>미리 학습된 MobileNet이 사진 특징을 읽고, 새 분류기가 건강한 잎과 병해 잎을 구분하도록 학습해요.</p><fieldset disabled={busy}><legend className="sr-only">AI 학습 설정</legend><Range label="학습 반복 횟수" value={epochs} set={setEpochs} unit="epoch" min={5} max={30}/></fieldset><button disabled={busy} className="learn-primary" onClick={train}><PlayIcon/>{busy?"학습 중…":"AI 학습 시작"}</button><p className="experiment-result" role="status">{status}</p>{busy&&<progress value={progress} max={100} aria-label="AI 학습 진행률"/>}{accuracy!==null&&<><div className="ai-result" data-testid="personal-ai-accuracy">{accuracy.toFixed(1)}% <small style={{fontSize:12,fontWeight:400}}>검증 분류 정확도</small></div><p className="lesson-note">8장으로 평가한 실측 결과예요. 매번 달라질 수 있고, 실제 농장의 질병 진단 성능을 보장하지 않아요. 재학습으로 검증 점수를 최적화했다면 새 시험 사진으로 최종 확인하세요.</p></>}{error&&<p className="feedback" role="alert">{error}</p>}{logs.length>0&&<div className="lab-code-view mt-3.5"><div className="lab-code-heading"><CodeTrafficLights /><span className="lab-file-tab">train.log</span></div><pre className="ai-log" aria-label="실제 학습 기록">{logs.join("\n")}</pre></div>}<p className="lesson-note">사진은 이 브라우저에서 처리해요. 미션을 완료하면 학습 결과가 저장되며, 분류기 자체는 페이지를 나가면 해제해요.</p></>;
}
