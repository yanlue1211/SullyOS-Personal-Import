import { memoryPurposes, optedIn, MEMORY_PENDING_EVENT, pendingMemory,forgetMemoryResult,type Purpose } from '../../utils/memoryPalace/cloudMemory';
import { CLOUD_GEN_PURPOSE_META } from '../../utils/cloudGen/types';
import type { CharacterProfile } from '../../types';
import type { MemoryPalaceGlobalConfig } from '../../context/OSContext';
import React, { useState, useSyncExternalStore } from 'react';
import { cloudPlatesEnabled, setCloudPlates, WORKER_HEALTH_EVENT, workerStalled } from '../../utils/memoryPalace/workerHealth';

function subscribe(update:()=>void) {
    window.addEventListener(WORKER_HEALTH_EVENT,update);
    window.addEventListener('storage',update);
    return ()=>{ window.removeEventListener(WORKER_HEALTH_EVENT,update); window.removeEventListener('storage',update); };
}
export default function MemoryWorkerSettings({char,config,userName}:{char?:CharacterProfile|null;config:MemoryPalaceGlobalConfig;userName:string}) {
    const global=!char;
    const [,refresh]=React.useReducer((x:number)=>x+1,0);
    React.useEffect(()=>{
        window.addEventListener(MEMORY_PENDING_EVENT,refresh);
        window.addEventListener('storage',refresh);
        return ()=>{window.removeEventListener(MEMORY_PENDING_EVENT,refresh);window.removeEventListener('storage',refresh);};
    },[]);
    const pending=char?memoryPurposes.filter(p=>pendingMemory(p,char.id)):[];
    async function resume(p:Purpose) {
        if(!char || busy) return;
        const item=pendingMemory(p,char.id);
        if(!item) return;
        setBusy(true);setMessage('正在核对原文…');
        try {
            const llm=config.lightLLM,emb=config.embedding;
            if(!char.memoryPalaceEnabled || !llm?.model || !emb?.apiKey) throw new Error('请先检查角色记忆宫殿及副 API、向量设置。');
            if(p==='memory-extract') {
                const {processNewMessagesWithAutoArchive}=await import('../../utils/memoryPalace/autoArchive');
                await processNewMessagesWithAutoArchive([],char.id,char.name,emb,llm,userName,false,setMessage,{manualMaintenanceStep:true,requireAllBatches:true});
            } else if(p==='memory-compress' && item.boxId) {
                const {maybeCompressEventBoxes}=await import('../../utils/memoryPalace/eventBoxCompression');
                const {EventBoxDB}=await import('../../utils/memoryPalace/db');
                if((await EventBoxDB.getById(item.boxId))?.charId!==char.id) throw new Error('事件盒归属已改变');
                const result=await maybeCompressEventBoxes([item.boxId],llm,emb,char.name,userName);
                if(!result.compressed) throw new Error('未完成整合，原记录保留。');
            } else if(p==='memory-digest') {
                const {runCognitiveDigestion}=await import('../../utils/memoryPalace/digestion');
                const persona=[char.systemPrompt||'',char.worldview||''].filter(Boolean).join('\n');
                if(!await runCognitiveDigestion(char.id,char.name,persona,llm,true,userName,emb,setMessage)) throw new Error('本轮消化未完成。');
            }
            setMessage(pendingMemory(p,char.id)?'仍在等待处理，请核对材料是否变化或原任务是否正在运行。':'本轮处理已结束。');
        } catch(error) {setMessage(error instanceof Error?error.message:'请稍后重试');}
        finally {setBusy(false);refresh();}
    }
    const [enabled,setEnabled]=useState(cloudPlatesEnabled);
    const [busy,setBusy]=useState(false);
    const [message,setMessage]=useState('');
    const stalled=useSyncExternalStore(subscribe,workerStalled,()=>false);
    async function check() {
        if (busy) return;
        setBusy(true);
        try {
            const {ActiveMsgClient}=await import('../../utils/activeMsgClient');
            const supported=await ActiveMsgClient.checkMemoryWorker();
            const local=memoryPurposes.filter(p=>!supported.purposes.includes(p)).map(p=>CLOUD_GEN_PURPOSE_META[p].label);
            setMessage(!supported.background?'已连接，当前 Worker 未提供后台任务，继续在本机整理。':local.length?'已连接。当前版本的'+local.join('、')+'仍在本机处理，更新 Worker 后再检查。':'已连接，Worker 支持四种记忆任务。');
        } catch(error) {
            setMessage(error instanceof Error ? error.message : '无法连接，请检查主动消息 2.0 设置后重试。');
        } finally { setBusy(false); }
    }
    if(!global&&!stalled&&!pending.length&&!message&&!busy) return null;
    return <section className="mt-4 rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
        {stalled && <p role="alert" className="mb-3 rounded-xl bg-amber-100 p-3 text-amber-900">已连续三天联系不上 Worker。请检查主动消息 2.0 的地址和凭据。未返回的任务可能仍在运行。</p>}
        {char && pending.map(p=>{
            const item=pendingMemory(p,char.id);
            if(!item) return null;
            return <details key={item.jobId} className="mb-3">
                <summary className="py-2 font-medium text-slate-800">{CLOUD_GEN_PURPOSE_META[p].label} · 云端结果待处理</summary>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words">{item.response.choices[0]?.message?.content}</pre>
                <div className="flex gap-4">
                    <button type="button" className="min-h-11 text-emerald-700" disabled={busy} onClick={()=>void resume(p)}>{p==='memory-extract'?'继续审核':'核对并继续'}</button>
                    <button type="button" disabled={busy} onClick={()=>{if(window.confirm('放弃本次云端结果？原记录不变，下次整理可能重新调用模型。')) forgetMemoryResult(p,char.id,item.jobId);}}>放弃这份结果</button>
                </div>
            </details>;
        })}
        {global && <>
            <h3 className="font-semibold text-slate-800">云端记忆整理</h3>
            <p className="my-2">默认在本机整理。开启后，所有角色对应材料会交给主动消息 2.0 的 Worker 调用副 API，可能产生模型费用。旧版 Worker 不支持的任务继续在本机处理。关闭后仍接收已提交的结果。</p>
            {memoryPurposes.map(p=><label key={p} className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium text-slate-800">
                {CLOUD_GEN_PURPOSE_META[p].label}
                <input type="checkbox" checked={optedIn(p)} className="h-5 w-5" onChange={e=>{
                    try { localStorage.setItem('local_opt_in_'+p,e.target.checked?'1':'0');refresh(); }
                    catch { setMessage('无法保存开关，请检查本机空间。'); }
                }}/>
            </label>)}
            <label className="flex items-center justify-between gap-3 text-sm font-medium text-slate-800">
                云端整理门牌
                <input type="checkbox" className="h-5 w-5" checked={enabled} onChange={event=>{
                    try { setCloudPlates(event.target.checked);setEnabled(cloudPlatesEnabled()); }
                    catch { setMessage('本机无法保存开关，请检查存储空间。'); }
                }}/>
            </label>
            <p className="mt-2">单批日常提取可交云端，多批提取保留本机处理。离开后可在对应角色的记忆设置里继续审核。</p>
        </>}
        <button type="button" disabled={busy} className="mt-2 min-h-10 rounded-xl border border-slate-200 bg-white px-3" onClick={check}>{busy?'检查中…':'检查 Worker 连接'}</button>
        {message && <p role="status" className="mt-2 break-words">{message}</p>}
    </section>;
}
