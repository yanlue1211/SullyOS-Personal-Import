import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import HandsFreeCallControl from '../../features/personal/calls/HandsFreeCallControl';
const ctx=new AudioContext(),source=ctx.createOscillator(),gain=ctx.createGain(),mix=ctx.createGain(),offset=ctx.createConstantSource();gain.gain.value=0;source.connect(gain);gain.connect(mix);offset.offset.value=.035;offset.connect(mix);offset.start();source.start();
// Keep a continuous synthetic microphone; each recording receives fresh tracks.
const microphone=ctx.createMediaStreamDestination();mix.connect(microphone);
const analyses:AudioContext[]=[],NativeAudioContext=AudioContext,health={blocked:false};
(window as any).AudioContext=class extends NativeAudioContext{constructor(options?:AudioContextOptions){super(options);analyses.push(this);}resume(){return health.blocked?Promise.reject(Error('QA interrupted')):super.resume();}};
const liveAnalysis=()=>[...analyses].reverse().find(context=>context.state!=='closed');
const q={sent:0,sendTimes:[] as number[],meter:[] as Array<{rms:number;elapsedMs:number}>,audioTime:()=>ctx.currentTime,pauseAudioStart:0,resumeAudioAt:0,pauseFor:async(seconds:number)=>{await ctx.resume();const now=ctx.currentTime;q.pauseAudioStart=now;q.resumeAudioAt=now+seconds;gain.gain.cancelScheduledValues(now);gain.gain.setValueAtTime(0,now);gain.gain.setValueAtTime(.08,q.resumeAudioAt);},interrupt:async(blocked=false)=>{health.blocked=blocked;await liveAnalysis()!.suspend();},analysisState:()=>liveAnalysis()?.state,unblock:()=>{health.blocked=false;},level:async(value:number)=>{await ctx.resume();gain.gain.cancelScheduledValues(ctx.currentTime);gain.gain.setValueAtTime(value,ctx.currentTime);}};
Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>microphone.stream.clone()}});
(window as any).__hfQA=q;
function Preview(){
 const [enabled,setEnabled]=useState(false),[ready,setReady]=useState(true),[sent,setSent]=useState(0);
 return <main style={{padding:'24px 12px'}}><h1 style={{fontSize:18,marginBottom:24}}>语音通话 · 免手持</h1><section className="flex items-start justify-between gap-2"><select aria-label="通话识别方式" style={{maxWidth:'42%',borderRadius:20,padding:'8px 6px',fontSize:11,color:'white',background:'#263c4c'}}><option>音频 API · 原话与语气</option></select><HandsFreeCallControl enabled={enabled} onEnabledChange={setEnabled} ready={ready} waitReason={ready?'':'等待对方回应'} sessionId="qa" inputMode="real" apiConfig={{}} onStart={()=>{void ctx.resume();}} onMeter={value=>{if(value){q.meter.push(value);if(q.meter.length>50)q.meter.shift();}}} onUtterance={async value=>{if(!value.audio?.size)throw Error('No captured audio');q.sent++;q.sendTimes.push(ctx.currentTime);setSent(q.sent);setReady(false);setTimeout(()=>setReady(true),800);}}/></section><p style={{fontSize:12,marginTop:32}}>已发送：{sent}</p></main>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
