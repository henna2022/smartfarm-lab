"use client";
export function Range({label,value,set,unit="%",min=0,max=100}:{label:string;value:number;set:(n:number)=>void;unit?:string;min?:number;max?:number}){
 return <label className="range-field"><span>{label}<strong>{value}<small> {unit}</small></strong></span><input type="range" aria-label={label} min={min} max={max} step={1} value={value} onChange={e=>set(Number(e.target.value))}/></label>;
}
