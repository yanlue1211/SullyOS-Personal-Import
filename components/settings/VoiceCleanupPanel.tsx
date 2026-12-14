import CleanupProgress from './CleanupProgress';
import React,{useState} from 'react';
import Modal from '../os/Modal';
import {inspectAllVoices,clearAllVoices,type VoiceCleanupPlan} from '../../utils/voiceCleanup';
import {formatBytes} from '../../utils/storageStats';
export default function VoiceCleanupPanel({onChanged}:{onChanged?:()=>void} = {}){
 const [busy,setBusy]=useState(false),[plan,setPlan]=useState<VoiceCleanupPlan|null>(null),[result,setResult]=useState(''),[progress,setProgress]=useState('');
 const [refresh,setRefresh]=useState(false);
 const inspect=async()=>{setBusy(true);setRefresh(false);setResult('');setProgress('');try{setPlan(await inspectAllVoices());}catch(e){setResult(String(e));}finally{setBusy(false);}};
 const clear=async()=>{if(!plan||busy)return;setBusy(true);setProgress('正在准备清理…');try{const r=await clearAllVoices(plan,setProgress);setPlan(null);setResult(`已清理 ${r.files} 项语音，释放约 ${formatBytes(r.freedBytes)}。${r.retainedFiles?`${r.retainedFiles} 个文件仍被其他内容引用，已保留。`:''}`);setRefresh(r.files>0);}catch(e){setResult(`清理未完成：${String(e)}。已清理部分不会自动恢复，请重新扫描。`);setPlan(null);}finally{setBusy(false);setProgress('');onChanged?.();}};
 return <div className="mt-4 p-4 rounded-2xl bg-emerald-50 border border-emerald-100">
  <div className="text-xs font-bold text-slate-700">语音一键清理（保留收藏）</div>
  <p className="text-xs text-slate-500 leading-relaxed mt-2">清理角色语音、用户录音、陪伴语音、月栖语音和一隅有文字的未收藏语音；手动收藏的语音原文件和收藏记录保留。文字、转写、语气、聊天和记忆保留；音乐与 BGM 保留。</p>
  <button disabled={busy} onClick={()=>void inspect()} className="mt-3 px-4 py-2 rounded-xl bg-white text-emerald-700 border border-emerald-200 text-xs font-bold disabled:opacity-50">{busy?'处理中…':'扫描并清理全部语音'}</button>
  {busy&&!plan&&<CleanupProgress label="正在扫描语音与录音…"/>}
  {refresh&&<button type="button" className="mt-2 text-xs text-emerald-700" onClick={()=>window.location.reload()}>仍显示旧语音？刷新页面</button>}
  {result&&<p role="status" className="mt-2 text-xs text-slate-600">{result}</p>}
  <Modal isOpen={!!plan} title="清理全部语音" onClose={()=>{if(!busy)setPlan(null);}} footer={<>
   <button disabled={busy} className="flex-1 py-3 rounded-xl bg-slate-100" onClick={()=>setPlan(null)}>取消</button>
   <button disabled={busy} className="flex-1 py-3 rounded-xl bg-rose-100 text-rose-700" onClick={()=>void clear()}>{busy?'清理中…':'确认清理全部语音'}</button>
  </>}>
   <p className="text-sm leading-relaxed">预计可清理约 {formatBytes(plan?.estimatedBytes??0)}。手动收藏的语音会完整保留。一隅保留转写文字。未收藏的原始录音也会被清理，无法补回；普通角色 TTS 日后可以重新生成。请先结束正在进行的录音、通话和月栖播放。</p>
   {busy&&progress&&<CleanupProgress label={progress}/>}
  </Modal>
 </div>;
}
