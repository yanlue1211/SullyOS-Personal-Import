import React,{useState,useEffect,useRef} from 'react';
import {scanSpace,releaseSelected,actionable,type Entry} from '../../utils/spaceReview';
import {formatBytes} from '../../utils/storageStats';
import '../../apps/spaceManager.css';

function Preview({entry}:{entry:Entry}){
 const [src,setSrc]=useState(''),[video,setVideo]=useState(false);
 useEffect(()=>{
  let active=true,url='';
  setSrc('');setVideo(false);
  entry.load().then((v:any)=>{
   if(!active)return;
   const media=v?.blob??v?.audio??v;
   if(media instanceof Blob){url=URL.createObjectURL(media);setVideo(media.type.startsWith('video/'));setSrc(url)}
   else if(typeof media==='string'&&/^data:(image|audio)\//.test(media))setSrc(media);
  }).catch(()=>{});
  return ()=>{active=false;if(url)URL.revokeObjectURL(url)};
 },[entry]);
 if(!src)return <small>暂无预览</small>;
 if(entry.group!=='图片与视频')return <audio className="w-full h-9 my-2" controls preload="none" src={src}/>;
 return <div className="sp-thumb">{video?<video controls preload="metadata" src={src}/>:<img loading="lazy" src={src} alt={entry.title}/>}</div>
}

export default function SpaceReview({onChanged}:{onChanged:()=>void}){
 const [rows,setRows]=useState<Entry[]>(),[selected,pick]=useState(new Set<Entry>()),[busy,setBusy]=useState(false),[status,report]=useState('');
 const [group,switchTo]=useState<Entry['group']>('图片与视频'),[page,go]=useState(0),[confirm,ask]=useState(false);
 const lock=useRef(false);
 async function run(clean=false){
  if(lock.current)return;
  lock.current=true;setBusy(true);ask(false);setRows(undefined);go(0);pick(new Set());
  try{
   if(clean){
    const bytes=await releaseSelected([...selected],report);
    report('已释放 '+formatBytes(bytes)+'。无法核验或已经变化的文件已保留。');
   }else{
    const result=await scanSpace(report);setRows(result);switchTo(result[0]?.group||'图片与视频');
    report(result.length?'':'未找到可展示的缓存');
   }
  }catch{report('未能完成操作，请重新扫描核对。')}
  finally{if(clean)onChanged();lock.current=false;setBusy(false)}
 }
 const items=rows?.filter(r=>r.group===group)||[];
 return <section className="sp-root rounded-3xl mb-5 border border-violet-100" style={{height:'auto',paddingTop:12}}>
  <div className="sp-summary"><div><b className="text-lg">空间管家</b><br/><span>存储用量 · 按项目选择</span></div>
  <button disabled={busy||confirm} type="button" onClick={()=>run()}>{busy?'处理中…':rows?'重新扫描':'扫描本机'}</button></div>
  <p className="mx-4 mb-3 text-xs leading-5 text-slate-500">只清理有副本的无引用图片、重复语音和可重新下载的海绵音乐。保留聊天、识别文字、原始录音和任务编号。</p>
  <p role="status" className="mx-4 mb-2 text-xs">{status}</p>
  {rows&&<>
   <nav>{(['图片与视频','语音','音乐'] as const).map(g=><button type="button" key={g} disabled={confirm} aria-pressed={group===g} onClick={()=>{go(0);switchTo(g)}}>{g} <small>{rows.filter(r=>r.group===g).length}</small></button>)}</nav>
   <div className={group==='图片与视频'?'sp-grid p-3':'p-3 space-y-3'}>
    {items.slice(page*12,page*12+12).map((r,i)=><article key={group+':'+page+':'+i} data-selected={selected.has(r)} className="bg-white p-2 rounded-xl text-xs break-all">
     <Preview entry={r}/>
     <label className="block py-2"><input type="checkbox" className="accent-violet-600 mr-1" disabled={confirm||!actionable(r)} checked={selected.has(r)} onChange={()=>{const next=new Set(selected);if(!next.delete(r))next.add(r);pick(next)}}/>{r.title}<br/>{formatBytes(r.bytes)}<br/><small>{r.music?'清理前核验下载链接':actionable(r)?'有相同副本':'仅查看'}</small></label>
    </article>)}
   </div>
   {items.length>12&&<div className="sp-pages"><button type="button" disabled={!page} onClick={()=>go(page-1)}>上一页</button>{page+1} / {Math.ceil(items.length/12)}<button type="button" disabled={(page+1)*12>=items.length} onClick={()=>go(page+1)}>下一页</button></div>}
   <div className="p-4 space-y-2">
    <p>已选 {selected.size} 项 · {formatBytes([...selected].reduce((n,r)=>n+r.bytes,0))}</p>
    {confirm&&<><p className="text-xs">确认清理所选项目？音乐再次播放需要联网。</p><button type="button" className="p-2" onClick={()=>ask(false)}>取消</button></>}
    <button type="button" className="sp-primary w-full" disabled={!selected.size} onClick={()=>confirm?run(true):ask(true)}>{confirm?'确认清理':'核对所选项目'}</button>
   </div>
  </>}
 </section>
}
