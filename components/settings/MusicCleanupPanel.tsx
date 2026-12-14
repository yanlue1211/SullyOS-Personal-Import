import CleanupProgress from './CleanupProgress';
import React,{useState} from 'react';
import {inspectMusic,clearMusic} from '../../utils/downloadableMusic';
import {formatBytes} from '../../utils/storageStats';
import Modal from '../os/Modal';
export default function MusicCleanupPanel({onChanged}:{onChanged?:()=>void} = {}){
 const [rows,setRows]=useState<Awaited<ReturnType<typeof inspectMusic>>>(),[busy,setBusy]=useState(false),[message,show]=useState('');
 const [progress,setProgress]=useState('');
 async function run(){
  if(busy)return;
  setBusy(true);show('');setProgress(rows?'正在准备清理…':'正在扫描可下载音乐…');
  try{
   if(!rows){setRows(await inspectMusic());return}
   const {bytes,skipped}=await clearMusic(rows,setProgress);
   show('已释放临时播放器，清理文件 '+formatBytes(bytes)+(skipped?'，保留 '+skipped+' 个下载地址未确认或已变化的文件。':''));
   setRows(undefined);
  }catch{show('操作未完成，请重新扫描');setRows(undefined)}finally{setBusy(false);if(rows)onChanged?.()}
 }
 return <div className="mt-4 p-4 rounded-2xl bg-sky-50 border border-sky-100 text-xs text-slate-600">
 <strong>可下载音乐</strong>
 <p className="my-2 leading-relaxed">释放音乐、一隅和写歌播放器的临时音频。保留歌单、歌词、任务和本地原件。</p>
 <button className="bg-white rounded-xl px-4 py-2 text-sky-700" disabled={busy} onClick={run}>扫描并清理可下载音乐</button>
 {busy&&!rows&&<CleanupProgress label={progress}/>}
 <p role="status">{message}</p>
 <Modal isOpen={!!rows} title="清理可下载音乐" onClose={()=>{if(!busy)setRows(undefined)}}>
 <p className="text-sm">将停止播放。最多可释放 {formatBytes(rows?.reduce((n,r)=>n+r.bytes,0)||0)} 的海绵成品文件，另含临时播放内存。链接歌曲通常不占本地文件空间。只移除能重新取得下载地址的成品。再次播放需要有效的海绵登录，若云端下架将无法恢复。不会重新生成。</p>
 {busy&&<CleanupProgress label={progress}/>}
 <div className="flex gap-4 mt-4"><button disabled={busy} onClick={()=>setRows(undefined)}>取消</button><button disabled={busy} onClick={run}>{busy?'清理中…':'确认清理'}</button></div>
 </Modal></div>;
}
