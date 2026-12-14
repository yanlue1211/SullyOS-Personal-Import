import CleanupProgress from './CleanupProgress';
import React,{useRef,useState} from 'react';
import {inspectMusic,clearMusic,forceClearMusic,type RetainedMusic} from '../../utils/downloadableMusic';
import {formatBytes} from '../../utils/storageStats';
import Modal from '../os/Modal';
const fileName=(row:RetainedMusic)=>row.title||'未知歌名';
export default function MusicCleanupPanel({onChanged}:{onChanged?:()=>void} = {}){
 const [rows,setRows]=useState<Awaited<ReturnType<typeof inspectMusic>>>(),[busy,setBusy]=useState(false),[message,show]=useState('');
 const [progress,setProgress]=useState('');
 const [retained,setRetained]=useState<RetainedMusic[]>([]),[expanded,setExpanded]=useState(false);
 const [selected,setSelected]=useState<RetainedMusic>();
 const lock=useRef(false);
 async function run(){
  if(lock.current)return;
  lock.current=true;setBusy(true);show('');setProgress(rows?'正在准备清理…':'正在扫描可下载音乐…');
  try{
   if(!rows){setRetained([]);setExpanded(false);setRows(await inspectMusic());return}
   const {bytes,skipped,retained:remaining}=await clearMusic(rows,setProgress);
   show('已释放临时播放器，清理文件 '+formatBytes(bytes)+(skipped?'，保留 '+skipped+' 个下载地址未确认或已变化的文件。':''));
   setRetained(remaining);setExpanded(false);setRows(undefined);
  }catch{show('操作未完成，请重新扫描');setRows(undefined)}finally{lock.current=false;setBusy(false);if(rows)onChanged?.()}
 }
 async function force(){
  if(lock.current||!selected)return;
  lock.current=true;setBusy(true);setProgress('正在核对并删除本地音频…');
  try{
   const bytes=await forceClearMusic(selected);
   if(bytes){
    setRetained(current=>current.filter(row=>row.key!==selected.key));
    show('已手动清理 '+formatBytes(bytes)+'，歌曲资料与任务记录保留。');
   }else{
    setRetained(current=>current.map(row=>row.key===selected.key?{...row,reason:'changed'}:row));
    show('文件已变化、被收藏或已删除，请重新扫描。');
   }
  }catch{show('手动清理未完成，请重新扫描');}
  finally{setSelected(undefined);lock.current=false;setBusy(false);onChanged?.()}
 }
 return <div className="mt-4 p-4 rounded-2xl bg-sky-50 border border-sky-100 text-xs text-slate-600">
 <strong>可下载音乐</strong>
 <p className="my-2 leading-relaxed">释放音乐、一隅和写歌播放器的临时音频。保留歌单、歌词、任务和本地原件。</p>
 <button className="bg-white rounded-xl px-4 py-2 text-sky-700" disabled={busy||!!rows||!!selected} onClick={run}>扫描并清理可下载音乐</button>
 {busy&&!rows&&!selected&&<CleanupProgress label={progress}/>}
 <p role="status">{message}</p>
 {retained.length>0&&<div className="mt-2">
 <button className="text-sky-700 py-2" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}> {expanded?'收起':'查看'}未清理文件（{retained.length}）</button>
 {expanded&&<div className="space-y-2">{retained.map(row=><div key={row.key} className="rounded-xl bg-white p-3 space-y-1">
 <p className="font-medium break-words">{fileName(row)} · {formatBytes(row.bytes)}</p>
 <p className="break-all text-slate-500">任务编号：{row.key.slice('songwriting:haimian-audio:'.length)}</p>
 <p>{row.reason==='link'?'下载地址未确认（可能已删除、登录失效或请求失败）':'文件已变化、已删除或受到收藏保护，请重新扫描。'}</p>
 {row.reason==='link'&&<button className="text-red-600 py-2" disabled={busy||!!rows||!!selected} onClick={()=>setSelected(row)}>手动删除本地音频</button>}
 </div>)}
 <button className="text-sky-700 py-2" disabled={busy||!!rows||!!selected} onClick={run}>重新扫描并检查下载地址</button>
 </div>}
 </div>}
 <Modal isOpen={!!rows} title="清理可下载音乐" onClose={()=>{if(!busy)setRows(undefined)}}>
 <p className="text-sm">将停止播放。最多可释放 {formatBytes(rows?.reduce((n,r)=>n+r.bytes,0)||0)} 的海绵成品文件，另含临时播放内存。链接歌曲通常不占本地文件空间。只移除能重新取得下载地址的成品。再次播放需要有效的海绵登录，若云端下架将无法恢复。不会重新生成。</p>
 {busy&&<CleanupProgress label={progress}/>}
 <div className="flex gap-4 mt-4"><button disabled={busy} onClick={()=>setRows(undefined)}>取消</button><button disabled={busy} onClick={run}>{busy?'清理中…':'确认清理'}</button></div>
 </Modal>
 <Modal isOpen={!!selected} title="确认手动删除音频" onClose={()=>{if(!busy)setSelected(undefined)}}>
 {selected&&<p className="text-sm break-words">删除「{fileName(selected)}」的本地音频（{formatBytes(selected.bytes)}）。如果海绵端已删除，这可能是最后一份音频，删除后无法恢复。歌单、歌词、任务和聊天记录不会删除，也不会重新生成歌曲。</p>}
 {busy&&selected&&<CleanupProgress label={progress}/>}
 <div className="flex gap-4 mt-4"><button disabled={busy} onClick={()=>setSelected(undefined)}>取消</button><button className="text-red-600" disabled={busy||!selected} onClick={force}>{busy?'删除中…':'确认永久删除本地音频'}</button></div>
 </Modal></div>;
}
