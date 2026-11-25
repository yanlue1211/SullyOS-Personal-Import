import React,{useEffect,useState} from 'react';
import type {CallMeter} from './callActivity';

export type CallMeterRef = {current: CallMeter | null};
/** Only this small strip redraws at meter rate; the call screen itself does not. */
export default function CallRecordingMeter({meter}:{meter:CallMeterRef}){
 const [view,setView]=useState<{levels:number[];elapsedMs:number;available:boolean}>({levels:[],elapsedMs:0,available:false});
 useEffect(()=>{
  const start=performance.now();
  const tick=()=>{
   const value=meter.current;
   setView(previous=>({
    levels:value?[...previous.levels.slice(-15),Math.max(0,Math.min(1,Math.sqrt(Math.max(0,value.rms)*12)))]:[],
    elapsedMs:value?.elapsedMs??performance.now()-start,
    available:!!value,
   }));
  };
  tick();const timer=setInterval(tick,100);return()=>clearInterval(timer);
 },[meter]);
 const seconds=Math.floor(view.elapsedMs/1000);
 const time=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
 return <div className="flex flex-1 min-w-0 items-center gap-2 px-2 text-white/65" aria-label="正在录音">
  {view.available?<div className="flex flex-1 min-w-0 h-6 items-center justify-center gap-1 overflow-hidden" aria-hidden="true">
   {Array.from({length:16},(_,i)=>{const level=view.levels[i-(16-view.levels.length)]??0;return <span key={i} className="w-[3px] shrink-0 bg-current" style={{height:Math.max(2,Math.round(level*24))}}/>;})}
  </div>:<span className="flex-1 min-w-0 truncate text-[11px] text-white/45">收音中 · 音量暂无数据</span>}
  <span className="shrink-0 tabular-nums text-xs">{time}</span>
 </div>;
}
