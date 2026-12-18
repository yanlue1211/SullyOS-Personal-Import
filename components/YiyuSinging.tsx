import TaskPlayer from './song/TaskPlayer';
import React,{useEffect,useRef,useState} from "react";
import type {Sample} from "../features/yiyu/singing";
import {shareOrDownloadBlob} from "../utils/shareExport";

type Props={charId:string; itemId?:string; task?:string; plan?:import("../features/yiyu/performance").Performance;position?:()=>number};
export default function YiyuSinging({charId,itemId,task,position,plan}:Props){
  const full=plan?.mode==="cover";
  const label=full?"带伴奏翻唱":"清唱";
  const [limit,setLimit]=useState(2);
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
    {plan&&<strong>{full?"整首翻唱 · 保留伴奏":"清唱 · TA 选的连续片段"}</strong>}
    {position&&!plan&&!id&&<label>选段长度 <select disabled={busy} value={limit} onChange={e=>{setLimit(Number(e.target.value));setSample(undefined)}}>
      {[1,2,4,8,12,16,24,32].map(v=><option key={v} value={v}>最多 {v} 句</option>)}
    </select></label>}
    {!id&&<button type="button" disabled={busy} onClick={()=>{
      const at=position?.()||0;
      void run(async(api,current)=>{
        const clip=await api.prepare(charId,itemId,at,limit);
        if(current())setSample(clip);
      });
    }}>{full?"试听翻唱原曲":plan?"试听 TA 选的片段":position?"从当前进度选清唱片段":itemId?"试听角色写的旋律":"试听清唱测试曲 · 小麻雀"}</button>}
    {sample&&!id&&<><small>{full?"完整原曲":position?"原曲片段":"电子导唱"} · {(sample.end-sample.start).toFixed(1)} 秒 · 仅本机试听</small>
      <p style={{whiteSpace:"pre-wrap"}}>{sample.lyrics}</p></>}
    {!id&&url&&<audio controls preload="none" src={url} aria-label="参考音频"/>}
    {sample&&!id&&<button type="button" disabled={busy} onClick={()=>{
      if(!window.confirm((full?"上传整首原曲和歌词，生成带伴奏翻唱？":"上传刚才试听的参考片段与对应歌词，生成清唱？")+"会消耗海绵积分。一隅清唱和翻唱每个角色每天共一次，失败不自动重试。"))return;
      void run(async(api,current)=>{
        const response=await api.submit(sample,true);
        if(current()){setId(response.id);setSample(undefined);setMessage("已提交"+(Number.isFinite(response.credit)?"，消耗 "+response.credit+" 积分":""))}
      });
    }}>用专属音色{label} · 消耗积分</button>}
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
      await shareOrDownloadBlob({blob:media.blob,fileName:"一隅"+label+"."+media.extension,shareTitle:"一隅"+label,nativeChunked:true});
    })}>下载{label}</button>}
    {(busy||message)&&<small role="status">{busy?"处理中，请稍候…":message}</small>}
  </section>;
}
