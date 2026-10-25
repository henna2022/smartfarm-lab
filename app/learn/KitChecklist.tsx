"use client";
import { Cpu, Droplets, Radio } from "lucide-react";
export const PREPARATIONS = ["센서·ESP32·LED·팬·펌프 구성품을 확인했어요.", "배선은 전원을 뺀 상태에서 확인하고, 전자 부품을 물과 분리해요.", "흙 수분은 센서 위치와 흙 종류에 따라 달라지는 상대값임을 알아요."];
export function KitChecklist({checked, onChange}: { checked:boolean[];onChange:(next:boolean[])=>void }) {
  return <><div className="kit-parts"><div><Radio size={26}/><b>센서</b><small>환경 읽기 · 입력</small></div><div><Cpu size={26}/><b>ESP32</b><small>규칙 실행 · 판단</small></div><div><Droplets size={26}/><b>LED · 팬 · 펌프</b><small>장치 움직이기 · 출력</small></div></div><div className="check-list">{PREPARATIONS.map((text,i)=><label key={text}><input type="checkbox" checked={checked[i] ?? false} onChange={e=>onChange(Array.from({length:3},(_,j)=>j===i?e.target.checked:!!checked[j]))}/><span>{text}</span></label>)}</div></>;
}
