"use client";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Check, CloudSun, Droplets, Fan, Lightbulb, Radio } from "lucide-react";
import { decide, type AutoActuators } from "@/lib/automation";
import { useLearning, updateLearning, type LessonId } from "@/lib/learning";
import { KitChecklist } from "./KitChecklist";
import { Range } from "./Range";
import { PlayIcon } from "../control/icons";
import { CodeTrafficLights } from "../control/shared";
import { AIExperiment } from "./AIExperiment";

const PythonExperiment = dynamic(() => import("./python/PythonExperiment"), { loading: () => <p>파이썬 실습을 준비하고 있어요.</p> });

type Props = { id: LessonId; onResult: (result: string) => void };
export function Experiments({id,onResult}:Props){
 if(id==="kit-intro")return <KitExperiment onResult={onResult}/>;
 if(id==="python-ai")return <PythonExperiment onResult={onResult}/>;
 if(id==="ai")return <AIExperiment onResult={onResult}/>;
 if(id==="weather")return <WeatherExperiment onResult={onResult}/>;
 if(id==="data")return <DataExperiment onResult={onResult}/>;
 if(id==="confidence")return <ConfidenceExperiment onResult={onResult}/>;
 return <SensorExperiment key={id} id={id} onResult={onResult}/>;
}
function KitExperiment({onResult}:{onResult:Props["onResult"]}){
 const p=useLearning();
 return <><KitChecklist checked={p.checklist} onChange={checklist=>updateLearning({checklist})}/><button className="learn-primary" disabled={!p.checklist.every(Boolean)} onClick={()=>onResult("키트의 입력·판단·출력 역할과 실험 준비 3항목을 확인했어요.")}><Check size={16}/>준비 내용 확인하기</button></>;
}
function SensorExperiment({id,onResult}:Props){
 const [light,setLight]=useState(60),[hum,setHum]=useState(55),[soil,setSoil]=useState(30);
 const [lightTh,setLightTh]=useState(40),[humTh,setHumTh]=useState(70),[soilTh,setSoilTh]=useState(40);
 const [clock,setClock]=useState(180000);
 const [act,setAct]=useState<AutoActuators>({led:false,fan:false,lastPumpAt:null,runs:0});
 const [message,setMessage]=useState("");
 const observations=useRef({hum:false,soil:false,on:false,off:false,runs:0,pumped:false});
 const advance=()=>{setClock(c=>c+180000);setMessage("실험 시계만 180초 앞으로 이동했어요. 실제 장치에는 명령을 보내지 않아요.");};
 const run=(nextLight=light)=>{
  const next=decide(act,{light:nextLight,hum:id==="light"?0:hum,soil:id==="light"?100:soil}, {light_th:lightTh,hum_th:humTh,soil_th:soilTh},clock);
  setAct(next.next);observations.current.runs++;
  if(next.next.led) observations.current.on=true;
  if(!next.next.led && observations.current.on) observations.current.off=true;
  if(next.pumped)observations.current.pumped=true;
  const pumpText=next.pumped ? "급수 1회 요청" : soil>=soilTh ? "급수 조건 아님" : next.next.runs>=3 ? "연속 3회 한도 · 센서·급수 상태 확인" : "급수 대기 · 180초 간격 유지";
  const result=id==="light" ? `가상 밝기 ${nextLight}% · 켜짐 기준 40 미만 / 꺼짐 기준 43 이상 · LED ${next.next.led?"켜짐":"꺼짐"}` : `가상 시각 ${clock/1000}초 · 밝기 ${nextLight} / 습도 ${hum} / 흙 수분 ${soil}\n기준값 ${lightTh} / ${humTh} / ${soilTh} · LED ${next.next.led?"켜짐":"꺼짐"} · 팬 ${next.next.fan?"켜짐":"꺼짐"} · ${pumpText}`;
  setMessage(result);
  if(id==="light" && observations.current.on && observations.current.off)onResult(result);
  if(id==="rules" && observations.current.pumped && !next.pumped && soil<soilTh)onResult(result);
  if(id==="capstone" && observations.current.runs>=2)onResult(result);
 };
 const sensors=id==="sensors",onlyLight=id==="light",capstone=id==="capstone";
 return <>
 <p className="lesson-note">가상 센서값을 직접 조절해요. 실측 데이터가 아니며 실제 키트가 움직이지 않아요.</p>
 {(onlyLight||capstone)&&<Range label="주변 밝기" value={light} set={n=>{setLight(n);if(onlyLight)run(n);}}/>}
 {!onlyLight&&<><Range label="공기 상대습도" value={hum} unit="%RH" set={n=>{setHum(n);observations.current.hum=true;}}/><Range label="흙 수분 센서 상대값" value={soil} set={n=>{setSoil(n);observations.current.soil=true;}}/></>}
 {!sensors&&!onlyLight&&<><h3>나의 기준값</h3>{capstone&&<><Range label="LED 켜짐 기준" value={lightTh} set={setLightTh}/><Range label="팬 켜짐 기준" value={humTh} set={setHumTh}/></>}<Range label="급수 기준" value={soilTh} set={setSoilTh}/></>}
 {sensors?<><div className="experiment-output"><div className="output-tile"><span><Radio size={15}/>공기</span><strong>{hum}%RH</strong></div><div className="output-tile"><span><Droplets size={15}/>흙</span><strong>{soil}%</strong></div></div><button className="learn-primary" onClick={()=>{if(observations.current.hum&&observations.current.soil){const r=`가상 관찰 · 공기 ${hum}%RH / 흙 센서 상대값 ${soil}%. 두 값은 다른 측정값이에요.`;setMessage(r);onResult(r);}else setMessage("공기 습도와 흙 수분 슬라이더를 각각 한 번씩 움직여 관찰해 주세요.");}}>관찰 결과 확인하기<ArrowIcon/></button></>:<><div className="experiment-code"><div className="lab-code-heading"><CodeTrafficLights /><span className="lab-file-tab">automation.cpp</span></div><pre className="experiment-code-body">{onlyLight?`if (light < 40) LED = ON;\nelse if (light >= 43) LED = OFF;`:`${capstone?`if (light < ${lightTh}) LED = ON;\nif (humidity > ${humTh}) FAN = ON;\n`:""}if (soil < ${soilTh} && cooldownPassed && runs < 3) {\n  requestOneWatering();\n}`}</pre></div><div className="experiment-output">{(onlyLight||capstone)&&<div className={`output-tile ${act.led?"on":""}`}><span><Lightbulb size={15}/>LED</span><strong>{act.led?"켜짐":"꺼짐"}</strong></div>}{capstone&&<div className={`output-tile ${act.fan?"on":""}`}><span><Fan size={15}/>환기팬</span><strong>{act.fan?"켜짐":"꺼짐"}</strong></div>}{!onlyLight&&<div className="output-tile"><span><Droplets size={15}/>연속 급수 요청</span><strong>{act.runs} / 3회</strong></div>}</div>{!onlyLight&&<div className="button-row"><button className="learn-primary" onClick={()=>run()}><PlayIcon/>규칙 실행하기</button><button className="learn-secondary" onClick={advance}>실험 시계 +180초</button></div>}</>}
 {message&&<p className="experiment-result" role="status">{message}</p>}
 {onlyLight&&<p className="lesson-note">밝기를 낮춰 LED를 켠 뒤, 43 이상으로 올려 꺼짐까지 확인해 주세요.</p>}
 {!onlyLight&&!sensors&&<p className="lesson-note">급수 후 흙이 저절로 젖는 것으로 가정하지 않아요. 슬라이더로 관찰 조건을 직접 설정해요. 대기 중에도 LED·팬 규칙은 동작해요.</p>}
 </>;
}
function ArrowIcon(){return <Check size={15}/>;}
function WeatherExperiment({onResult}:{onResult:Props["onResult"]}){
 const [missing,setMissing]=useState(true);const [seen,setSeen]=useState(false);
 const toggle=()=>{const next=!missing;setMissing(next);setSeen(true);};
 return <><p>아래는 API 구조를 설명하는 고정 예제예요. 현재 날씨가 아니에요.</p><div className="experiment-code"><div className="lab-code-heading"><CodeTrafficLights /><span className="lab-file-tab">weather.json</span></div><pre className="experiment-code-body">{JSON.stringify({source:"교육용 예제",observed:{temperature:22,precipitation:0},forecast:{sky:missing?null:"구름"}},null,2)}</pre></div><div className="experiment-output"><div className="output-tile"><span>예제 관측 기온</span><strong>22°C</strong></div><div className="output-tile"><span><CloudSun size={15}/>예제 하늘 예보</span><strong>{missing?"확인 불가":"구름"}</strong></div></div><div className="button-row"><button className="learn-secondary" onClick={toggle}>{missing?"하늘상태가 있는 예제 보기":"하늘상태 누락 예제 보기"}</button><button className="learn-primary" disabled={!seen} onClick={()=>onResult("예제 API 비교: 강수 없음(0)과 하늘상태 누락(null)은 서로 달라요. 누락된 하늘상태는 확인 불가로 표시했어요.")}>비교 결과 확인하기<Check size={15}/></button></div></>;
}
function DataExperiment({onResult}:{onResult:Props["onResult"]}){
 const [answer,setAnswer]=useState("");const [feedback,setFeedback]=useState("");
 return <><p>같은 센서로 얻었다고 가정한 예제 데이터예요. 실제 키트 측정값은 아니에요.</p><table className="data-table"><caption className="sr-only">급수 전후 흙 수분 상대값 예제</caption><thead><tr><th>관찰 시점</th><th>흙 수분 상대값</th><th>상태</th></tr></thead><tbody>{[28,30,32,44,46,48].map((n,i)=><tr key={i}><td>{i+1}회차</td><td>{n}%</td><td>{i<3?"급수 전":"급수 후"}</td></tr>)}</tbody></table><label htmlFor="difference" className="field-label">급수 후 평균 − 급수 전 평균 (%p)</label><input className="learn-input" id="difference" type="number" value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="계산한 변화량을 입력하세요"/><div className="button-row"><button className="learn-primary" onClick={()=>{if(answer!==""&&Number(answer)===16){const r="예제 관찰: 급수 전 평균 30%, 후 평균 46%, 변화 +16%p. 반복 측정과 조건 기록이 필요해요.";setFeedback(r);onResult(r);}else setFeedback("각 구간의 세 값을 더해 3으로 나눈 뒤, 뒤 평균에서 앞 평균을 빼 보세요.");}}>계산 확인하기<Check size={15}/></button></div>{feedback&&<p className="experiment-result" role="status">{feedback}</p>}</>;
}
function ConfidenceExperiment({onResult}:{onResult:Props["onResult"]}){
 const [confidence,setConfidence]=useState(70),[threshold,setThreshold]=useState(75);const [seen,setSeen]=useState(false);
 return <><p>판단보류 원리를 보여주는 예제 점수예요. 실제 모델의 추론 결과는 아니에요.</p><Range label="예제 모델의 분류 점수" value={confidence} set={v=>{setConfidence(v);setSeen(true);}}/><Range label="판단보류 기준" value={threshold} set={v=>{setThreshold(v);setSeen(true);}}/><p className="experiment-result">{confidence<threshold?"판단보류 · 기준보다 점수가 낮아요":"분류 결과 표시 · 높은 점수여도 틀릴 수 있어요"}</p><div className="button-row"><button disabled={!seen} className="learn-primary" onClick={()=>onResult(`예제 분류 점수 ${confidence}%, 판단보류 기준 ${threshold}% → ${confidence<threshold?"보류":"표시"}. 점수는 실제 정답 확률을 보장하지 않아요.`)}>해석 확인하기<Check size={15}/></button></div></>;
}
