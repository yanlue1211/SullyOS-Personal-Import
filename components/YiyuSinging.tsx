import TaskPlayer from './song/TaskPlayer';
import React,{useEffect,useRef,useState} from "react";
import type {Sample} from "../features/yiyu/singing";
import {shareOrDownloadBlob} from "../utils/shareExport";

type Props={charId:string; itemId?:string; task?:string; position?:()=>number};
export default function YiyuSinging({charId,itemId,task,position}:Props){
  const [limit,setLimit]=useState(300);
  const [link,setLink]=useState("");
  const [sample,setSample]=useState<Sample>();
  const [id,setId]=useState(task);
  const [reset,setReset]=useState(0);
  const [url,setUrl]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const live=useRef(0);
  useEffect(()=>()=>{live.current++},[]);
  useEffect(()=>{if(task)setId(task)},[task]);
  const blob=sample?.blob;
  useEffect(()=>{
    if(!blob){setUrl("");return;}
    const next=URL.createObjectURL(blob);
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[blob]);
  async function run(fn:(api:typeof import("../features/yiyu/singing"),current:()=>boolean)=>Promise<void>){
    const token=live.current,current=()=>live.current===token;
    setBusy(true);setMessage("");
    try{
      const api=await import("../features/yiyu/singing");
      if(current())await fn(api,current);
    }catch(e){if(current())setMessage(e instanceof Error?e.message:"操作未完成，请先核对海绵任务")}
    finally{if(current())setBusy(false)}
  }
  return <section className="yy-music">
    {position&&!id&&<label>选段长度 <select disabled={busy} value={limit} onChange={e=>{setLimit(Number(e.target.value));setSample(undefined)}}>
      {[15,30,60,120,180,300].map(v=><option key={v} value={v}>最多 {v} 秒</option>)}
    </select></label>}
    {!id&&<button type="button" disabled={busy} onClick={()=>{
      const at=position?.()||0;
      void run(async(api,current)=>{
        const clip=await api.prepare(charId,itemId,at,limit);
        if(current())setSample(clip);
      });
    }}>{position?"从当前进度选清唱片段":itemId?"试听角色写的旋律":"试听清唱测试曲 · 小麻雀"}</button>}
    {sample&&!id&&<><small>{position?"原曲片段":"电子导唱"} · {(sample.end-sample.start).toFixed(1)} 秒 · 仅本机试听</small>
      <p style={{whiteSpace:"pre-wrap"}}>{sample.lyrics}</p></>}
    {!id&&url&&<audio controls preload="none" src={url} aria-label="参考音频"/>}
    {sample&&!id&&<button type="button" disabled={busy} onClick={()=>{
      if(!window.confirm("上传刚才试听的参考片段与对应歌词，用角色专属音色生成一次清唱？会消耗海绵积分。每个角色每天最多提交一次，失败不自动重试。"))return;
      void run(async(api,current)=>{
        const response=await api.submit(sample,true);
        if(current()){setId(response.id);setSample(undefined);setMessage("已提交"+(Number.isFinite(response.credit)?"，消耗 "+response.credit+" 积分":""))}
      });
    }}>用专属音色清唱 · 消耗积分</button>}
    {id&&<>
      <TaskPlayer id={id} reset={reset}/>
      <small style={{overflowWrap:"anywhere"}}>海绵任务 · {id}</small>
    </>}
    {id&&<button disabled={busy} onClick={()=>void run(async(api,current)=>{const next=await api.freshLink(id);if(current())setLink(next)})}>获取下载链接</button>}
    {link&&<a href={link} target="_blank" rel="noreferrer" download>打开临时下载链接</a>}
    {(sample||id||link)&&<button disabled={busy} onClick={()=>{setReset(n=>n+1);setSample(undefined);setLink("");setMessage("缓存已清理，点播放即可重新加载")}}>清理音频缓存</button>}
    {id&&<button type="button" disabled={busy} onClick={()=>void run(async(api,current)=>{
      const media=await api.query(id);
      if(!current())return;
      if(!media){setMessage("仍在生成，请稍后再试");return}
      await shareOrDownloadBlob({blob:media.blob,fileName:"一隅清唱."+media.extension,shareTitle:"一隅清唱",nativeChunked:true});
    })}>下载清唱</button>}
    {(busy||message)&&<small role="status">{busy?"处理中，请稍候…":message}</small>}
  </section>;
}
