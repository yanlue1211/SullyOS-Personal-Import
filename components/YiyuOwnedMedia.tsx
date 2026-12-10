import React,{useEffect,useRef,useState} from "react";
import * as M from "../features/yiyu/mediaRetention";
import {MAX_OWNED_ROLE_BYTES} from "../features/yiyu/mediaContract";
import type {Item} from "../features/yiyu/schema";
import type {APIConfig} from "../types";
import {readPhotoPreview} from "../features/yiyu/photoPreview";
import {generateOwnedSpeech} from "../features/yiyu/voicePlayback";

const size=(n:number)=>n>=1048576?(n/1048576).toFixed(1)+" MB":(n/1024).toFixed(1)+" KB";

/** Only the trusted host displays owned binary data. No raw media URL is sent
 * to theme scripts or placed into the character's context. */
export function YiyuOwnedMedia({item,api}:{item:Item;api:APIConfig}){
  const [url,setUrl]=useState("");
  const [ready,setReady]=useState(false);
  const [error,setError]=useState("");
  const [revision,setRevision]=useState(0),[generating,setGenerating]=useState(false);
  const controller=useRef<AbortController>();
  useEffect(()=>()=>{controller.current?.abort()},[item.charId,item.id]);
  const generate=async()=>{
    if(controller.current)return;
    const ac=new AbortController();controller.current=ac;setGenerating(true);setError("");
    try{
      await generateOwnedSpeech(item.charId,item.id,api,ac.signal);
      if(!ac.signal.aborted)setRevision(n=>n+1);
    }catch(e){if(!ac.signal.aborted)setError(e instanceof Error?e.message:String(e))}
    finally{if(controller.current===ac)controller.current=undefined;if(!ac.signal.aborted)setGenerating(false)}
  };
  useEffect(()=>{
    let live=true,source="";
    setUrl("");setReady(false);setError("");
    M.readOwnedMedia(item.charId,item.id).then(blob=>{
      if(!live)return;
      if(blob){source=URL.createObjectURL(blob);setUrl(source)}
      setReady(true);
    }).catch(e=>{if(live){setError(e.message);setReady(true)}});
    return()=>{live=false;if(source)URL.revokeObjectURL(source)};
  },[item.charId,item.id,revision]);
  if(!ready)return <p>读取媒体…</p>;
  if(!url&&item.type==="voice"&&item.author==="char")return <section className="yy-owned-media"><small>保留朗读文字 · 尚无本地录音</small><div className="yy-actions"><button type="button" disabled={generating} onClick={()=>void generate()}>{generating?"正在生成…":"生成语音"}</button></div><small>使用角色现有音色；已有缓存不重复计费，缺失时计1次额外额度。</small>{error&&<p role="status">{error}</p>}</section>;
  if(error)return <p role="status">{error}</p>;
  if(!url)return <small>{item.type==="photo"?"虚拟照片 · 保留描述":"仅保留录音文字"}</small>;
  return <div className="yy-owned-media">{item.type==="photo"?<img src={url} alt={item.text} onError={()=>setError("原图无法显示，仍保留描述")}/>:<audio src={url} controls preload="none" onError={()=>setError("录音无法播放，仍保留文字")}/>}</div>;
}

/** Compatible host list uses the same bounded preview, no original byte duplication. */
export function YiyuPhotoPreview({item}:{item:Item}){
  const [src,setSrc]=useState("");
  useEffect(()=>{
    let live=true;setSrc("");
    if(item.type==="photo"&&item.author==="user")void readPhotoPreview(item.charId,item.id).then(v=>{if(live)setSrc(v||"")}).catch(()=>{});
    return()=>{live=false};
  },[item.charId,item.id]);
  return src?<img className="yy-photo-preview" src={src} alt="图片留言" loading="lazy"/>:null;
}

type Page=Awaited<ReturnType<typeof M.listOwnedMediaForCleanup>>;
export function YiyuMediaManager({charId}:{charId:string}){
  const [page,setPage]=useState<Page>();
  const [usage,setUsage]=useState<Awaited<ReturnType<typeof M.ownedMediaUsage>>>();
  const [chosen,setChosen]=useState<string[]>([]);
  const [plan,setPlan]=useState<M.CleanupPlan>();
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false),life=useRef(0);
  useEffect(()=>()=>{life.current++},[]);
  const run=async(fn:(active:()=>boolean)=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setStatus("");
    const token=life.current,active=()=>life.current===token;
    try{await fn(active)}catch(e){if(active())setStatus(e instanceof Error?e.message:String(e))}
    finally{lock.current=false;if(active())setBusy(false)}
  };
  const load=async(active:()=>boolean,cursor?:string)=>{
    const [p,u]=await Promise.all([M.listOwnedMediaForCleanup(charId,cursor),M.ownedMediaUsage(charId)]);
    if(active()){setPage(p);setUsage(u);setChosen([]);setPlan(undefined)}
  };
  const select=(id:string)=>{setPlan(undefined);setChosen(old=>old.includes(id)?old.filter(i=>i!==id):[...old,id])};
  return <section className="yy-media-management">
    <h4>真实图片与语音</h4>
    <p>只清理当前角色在一隅的原图和普通录音。原描述、转写、收藏及历史均保留。</p>
    <button type="button" disabled={busy} onClick={()=>void run(active=>load(active))}>检查可清理媒体</button>
    {usage&&<p>原图 {size(usage.photo)} · 语音 {size(usage.voice)}<br/>合计 {size(usage.bytes)} / {size(MAX_OWNED_ROLE_BYTES)}</p>}
    {page&&<>
      <div className="yy-actions"><button type="button" disabled={busy||!page.items.length} onClick={()=>{setChosen(page.items.map(i=>i.itemId));setPlan(undefined)}}>全选本页</button><button type="button" disabled={busy} onClick={()=>{setChosen([]);setPlan(undefined)}}>取消选择</button></div>
      {page.items.map(i=><label className="yy-media-choice" key={i.itemId}>
        <input type="checkbox" checked={chosen.includes(i.itemId)} disabled={busy} onChange={()=>select(i.itemId)}/>
        <span><strong>{i.title||i.text||"媒体"}</strong><small>{i.type==="photo"?"原图":"录音"} · {i.author==="user"?"你留下的":"TA留下的"} · {size(i.bytes)} · {new Date(i.at).toLocaleDateString()}</small></span>
      </label>)}
      {!page.items.length&&<p>本页没有符合保留文字条件的媒体。</p>}
      {page.cursor&&<button type="button" disabled={busy} onClick={()=>void run(active=>load(active,page.cursor))}>下一页</button>}
      <button type="button" disabled={busy||!chosen.length} onClick={()=>void run(async active=>{
        const preview=await M.previewMediaCleanup(charId,chosen);
        if(active())setPlan(preview);
      })}>预览清理（{chosen.length}）</button>
      {plan&&<div className="yy-media-confirm">
        <p>将清理 {plan.candidates.length} 件 · {size(plan.candidates.reduce((sum,i)=>sum+i.bytes,0))}。仅保留文字，确认后原文件无法从一隅找回，除非已有备份。</p>
        <div className="yy-actions"><button type="button" disabled={busy||!plan.candidates.length} onClick={()=>void run(async active=>{
          const outcome=await M.clearOwnedMedia(plan);
          if(!active())return;
          await load(active);
          if(active())setStatus("已清理 "+outcome.deleted+" 件，释放 "+size(outcome.bytes)+"；跳过 "+outcome.skipped+" 件已变化的内容。");
        })}>确认清理原文件</button><button type="button" disabled={busy} onClick={()=>setPlan(undefined)}>取消</button></div>
      </div>}
    </>}
    {status&&<p role="status">{status}</p>}
  </section>
}
