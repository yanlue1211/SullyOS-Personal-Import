import React,{useEffect,useRef,useState} from 'react';
import type {Item} from '../features/yiyu/schema';
import {cardKind,playCard} from '../features/yiyu/cardPlayback';
import {freshLink,query} from '../features/yiyu/singing';
import {shareOrDownloadBlob} from '../utils/shareExport';

const event='songwriting:active-task-player';
const clock=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
export default function YiyuCardPlayer({item,compact=false,open}:{item:Item;compact?:boolean;open?:()=>void}){
  const ref=useRef<HTMLAudioElement>(null),epoch=useRef(0),lock=useRef(false);
  const [playing,setPlaying]=useState(false),[busy,setBusy]=useState(false);
  const [time,setTime]=useState(0),[duration,setDuration]=useState(0);
  const [notice,setNotice]=useState(''),[task,setTask]=useState(item.singingTask),[link,setLink]=useState('');
  const kind=cardKind(item);
  const paid=kind!=='原曲'&&!task&&!item.singingPending;
  function release(audio:HTMLAudioElement){
    epoch.current++;lock.current=false;
    audio.pause();
    const url=audio.getAttribute('src');
    if(url){audio.removeAttribute('src');audio.load();if(url.startsWith('blob:'))URL.revokeObjectURL(url)}
  }
  function clear(){
    if(ref.current)release(ref.current);
    setBusy(false);setPlaying(false);setTime(0);setNotice('');setLink('');
  }
  useEffect(()=>{
    const audio=ref.current!;
    function stop(e:Event){if((e as CustomEvent).detail!==audio)clear()}
    window.addEventListener(event,stop);
    return ()=>{window.removeEventListener(event,stop);release(audio)};
  },[]);
  async function run(fn:(current:()=>boolean)=>Promise<void>){
    if(lock.current)return;
    const token=epoch.current,current=()=>token===epoch.current;
    lock.current=true;setBusy(true);setNotice('');
    try{await fn(current)}
    catch(e){if(current())setNotice(e instanceof Error?(e.name==='NotAllowedError'?'已就绪，再点播放':e.message):'加载失败')}
    finally{if(current()){lock.current=false;setBusy(false)}}
  }
  function toggle(e:React.MouseEvent){
    const audio=ref.current;
    if(!e.nativeEvent.isTrusted||!audio||lock.current)return;
    if(!audio.paused){audio.pause();return}
    window.dispatchEvent(new CustomEvent(event,{detail:audio}));
    void run(async current=>{
      if(!audio.hasAttribute('src')){
        const src=await playCard(item,current,s=>{if(current())setNotice(s)},setTask);
        if(!current()){if(src.revoke)URL.revokeObjectURL(src.url);return}
        audio.src=src.url;
      }
      setNotice('');
      await audio.play();
    });
  }
  return <div className={'yy-song-control'+(compact?' yy-song-inline':'')} role="group" aria-label="作品播放器">
    <audio hidden ref={ref} preload="none" onPlaying={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
      onLoadedMetadata={e=>setDuration(e.currentTarget.duration||0)} onTimeUpdate={e=>setTime(e.currentTarget.currentTime||0)}
      onError={()=>{clear();setNotice('播放失败，点播放重新加载')}}/>
    <div className="yy-song-line">
      <button type="button" onClick={toggle} disabled={busy} aria-label={playing?'暂停作品':'播放'+kind+(paid?' · 首次消耗积分':'')}>
        {busy?'…':playing?'Ⅱ':'▶'}
      </button>
      <div className="yy-song-track">
        <span>{busy?notice:paid?kind+' · 首次耗积分':kind+' '+clock(time)+(duration?' / '+clock(duration):'')}</span>
        <input aria-label="作品进度" type="range" min="0" max={duration||1} step=".1" value={time}
          disabled={!duration||!ref.current?.hasAttribute('src')} onChange={e=>{if(ref.current)ref.current.currentTime=+e.target.value}}/>
      </div>
      {open&&<button aria-label="作品详情" type="button" onClick={open}>•••</button>}
    </div>
    {!busy&&notice&&<small role="status">{notice}</small>}
    {!compact&&<div className="yy-actions">
      {task&&<><button disabled={busy} onClick={()=>void run(async active=>{const url=await freshLink(task);if(active())setLink(url)})}>获取下载链接</button>
      <button disabled={busy} onClick={()=>void run(async active=>{
        const file=await query(task);if(!active())return;
        if(!file){setNotice('仍在生成');return}
        await shareOrDownloadBlob({blob:file.blob,fileName:'一隅'+kind+'.'+file.extension,shareTitle:'一隅'+kind,nativeChunked:true});
      })}>下载{kind}</button></>}
      <button onClick={clear}>清理音频缓存</button>
      {link&&<a href={link} target="_blank" rel="noreferrer" download>打开临时下载链接</a>}
    </div>}
  </div>
}
