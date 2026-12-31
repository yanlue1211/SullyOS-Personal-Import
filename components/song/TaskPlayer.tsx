import React,{useEffect,useRef,useState} from 'react';
import {query} from '../../features/yiyu/singing';

const clock=(n:number)=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
const eventName='songwriting:active-task-player';
/** The controls outlive the audio. Only one finished track is retained at a time. */
export default function TaskPlayer({id,reset,load}:{id:string;reset:number;load?:()=>Promise<{blob:Blob}>}){
  const node=useRef<HTMLAudioElement>(null);
  const generation=useRef(0),pending=useRef(false);
  const [playing,setPlaying]=useState(false),[loading,setLoading]=useState(false);
  const [time,setTime]=useState(0),[duration,setDuration]=useState(0);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    const audio=node.current!;
    function release(){
      generation.current++;pending.current=false;
      audio.pause();
      const url=audio.getAttribute('src');
      if(url){audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url)}
    }
    function clear(){
      release();setTime(0);setLoading(false);setPlaying(false);setMessage('');
    }
    function switchTrack(e:Event){if((e as CustomEvent).detail!==audio)clear()}
    clear();
    window.addEventListener(eventName,switchTrack);
    return ()=>{window.removeEventListener(eventName,switchTrack);release()};
  },[id,reset]);
  async function toggle(){
    const audio=node.current;
    if(!audio||pending.current)return;
    if(!audio.paused){audio.pause();return}
    window.dispatchEvent(new CustomEvent(eventName,{detail:audio}));
    const token=generation.current;
    pending.current=true;setLoading(true);setMessage('');
    try{
      if(!audio.hasAttribute('src')){
        const file=load ? await load() : await query(id);
        if(token!==generation.current)return;
        if(!file){setMessage('暂未取到成品，已保留任务，稍后可再查');return}
        audio.src=URL.createObjectURL(file.blob);
      }
      await audio.play();
    }catch(e){
      if(token!==generation.current)return;
      if(audio.error){
        URL.revokeObjectURL(audio.src);audio.removeAttribute('src');audio.load();
        setMessage('播放失败，请点播放重新加载');
      }else setMessage(e instanceof Error&&e.name==='NotAllowedError'?'音频已就绪，再点一次播放':e instanceof Error?e.message:'未能加载成品');
    }finally{if(token===generation.current){pending.current=false;setLoading(false)}}
  }
  return <div role="group" aria-label="成品播放器" style={{minWidth:0}}>
    <audio ref={node} preload="none" style={{display:'none'}} onPlaying={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
      onTimeUpdate={e=>setTime(e.currentTarget.currentTime||0)}
      onLoadedMetadata={e=>{if(Number.isFinite(e.currentTarget.duration))setDuration(e.currentTarget.duration)}}/>
    <div style={{display:'flex',alignItems:'center',gap:8,background:'rgba(255,255,255,.7)',borderRadius:22,padding:'2px 12px 2px 4px'}}>
      <button type="button" aria-label={playing?'暂停成品':'播放成品'} disabled={loading} onClick={toggle}
        style={{width:40,height:40,borderRadius:'50%',padding:0,background:'transparent',color:'inherit'}}>{loading?'…':playing?'Ⅱ':'▶'}</button>
      <input type="range" aria-label="播放进度" min={0} step={0.1} max={duration||1} value={time} disabled={!duration||!node.current?.hasAttribute('src')}
        style={{flex:1,minWidth:0,width:0,accentColor:'currentColor'}} onChange={e=>{if(node.current)node.current.currentTime=Number(e.target.value)}}/>
      <span style={{fontSize:11,fontVariantNumeric:'tabular-nums'}}>{clock(time)} / {duration?clock(duration):'--:--'}</span>
    </div>
    {(loading||message)&&<small role="status">{loading?'正在加载成品…':message}</small>}
  </div>
}
