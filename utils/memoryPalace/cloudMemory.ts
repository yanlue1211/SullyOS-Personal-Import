// Each task transports one original request. Local parsers, approval and writes stay in charge.
import { getCloudGenJob, getCloudGenJobById, subscribeCloudGenJobs } from '../cloudGen/registry';
import { clearCloudGenPending, readCloudGenPending, writeCloudGenPending } from '../cloudGen/pending';
import { resolveCloudGenFeatureSwitches } from '../cloudGen/settings';
import type { CloudGenLander, CloudGenResponse } from '../cloudGen/types';
import type { safeFetchJson } from '../safeApi';
import type { LightLLMConfig } from './pipeline';
import { deferExtraction } from './extractionReview';

export const memoryPurposes=['memory-extract','memory-compress','memory-digest'] as const;
export type Purpose=typeof memoryPurposes[number];
export const MEMORY_PENDING_EVENT='sully-memory-pending';
type Context={fingerprint:string;boxId?:string;lastId?:number};
type Pending=Context & {jobId:string;response:CloudGenResponse};
export const pendingMemory=(purpose:Purpose,charId:string)=>readCloudGenPending<Pending>(purpose,charId);
export const hasMemoryJob=(charId:string,purpose:Purpose)=>getCloudGenJob(charId,purpose)?.status==='running';
export const optedIn=(purpose:Purpose)=>resolveCloudGenFeatureSwitches(null,purpose).enabled;
export function forgetMemoryResult(purpose:Purpose,charId:string,jobId?:string) {
    if(!jobId || pendingMemory(purpose,charId)?.jobId!==jobId) return;
    clearCloudGenPending(purpose,charId);
    if(typeof window!=='undefined') window.dispatchEvent(new Event(MEMORY_PENDING_EVENT));
}
export const lander:CloudGenLander={
    async land(response,record) {
        if(!record || !record.purpose.startsWith('memory-')) return 'discarded';
        const ctx=record.context as Context;
        if(!ctx?.fingerprint) return 'discarded';
        const choice=response.choices[0];
        if(!choice?.message.content?.trim()||['length','content_filter','max_tokens'].includes(choice.finish_reason||'')) {
            return {failed:{code:'incomplete',message:'云端记忆结果不完整，保留原文'}};
        }
        if(record.purpose==='memory-extract') {
            try { (await import('./externalMemory')).parseCompleteExternalMemoryReply(choice.message.content); }
            catch { return {failed:{code:'invalid',message:'记忆提取结果格式不正确，原文已保留'}}; }
        }
        const current=pendingMemory(record.purpose as Purpose,record.charId);
        if(current && current.jobId!==record.jobId) return 'discarded';
        // Keep only the final answer. Reasoning and credentials must not enter the review queue.
        const answer={choices:[{finish_reason:choice.finish_reason,message:{role:'assistant',content:choice.message.content}}]};
        writeCloudGenPending(record.purpose,record.charId,{...ctx,jobId:record.jobId,response:answer});
        if(typeof window!=='undefined') window.dispatchEvent(new Event(MEMORY_PENDING_EVENT));
        return 'landed';
    },
    async onFailed(record) {
        if(record.purpose==='memory-extract') deferExtraction(record.charId,true);
    },
};

async function waitForResult(purpose:Purpose,charId:string,id:string) {
    return new Promise<Pending>((resolve,reject)=>{
        let unsub=()=>{};
        const done=()=>{clearTimeout(timer);unsub();};
        const timer=setTimeout(()=>{done();reject(new Error('云端仍未返回，请稍后到记忆宫殿查看，勿重复提交'));},12*60_000);
        const check=()=>{
            const item=pendingMemory(purpose,charId);
            if(item?.jobId===id) { done();resolve(item);return; }
            const job=getCloudGenJobById(id);
            if(!job || job.status!=='running') {done();reject(new Error('云端整理未完成，请检查任务状态')); }
        };
        unsub=subscribeCloudGenJobs(check);
        check();
    });
}
export function memoryFetch(local:typeof safeFetchJson,purpose:Purpose,charId:string,charName:string,
    api:LightLLMConfig,identity:unknown,scope:Partial<Context>={}):typeof safeFetchJson {
    return async (...args:Parameters<typeof safeFetchJson>)=>{
        let item=pendingMemory(purpose,charId);
        const running=getCloudGenJob(charId,purpose);
        if(!item && running?.status==='running') throw new Error('该角色已有云端整理任务，等待回执');
        if(!item && !optedIn(purpose)) return local(...args);
        const {messages,model,stream,...params}=JSON.parse(String(args[1].body));
        const bytes=new TextEncoder().encode(JSON.stringify([charId,purpose,identity,messages]));
        const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
        if(!item) {
            const {trySubmitCloudGeneration}=await import('../cloudGen/submit');
            const route=await trySubmitCloudGeneration({purpose,char:{id:charId,name:charName},api,messages,params,
                context:{...scope,fingerprint},apiMeta:args[4]||{appName:'记忆宫殿',purpose:purpose}});
            if(route.route==='local') return local(...args);
            if(route.route==='busy') throw new Error('已有云端任务，请等待回执');
            item=await waitForResult(purpose,charId,route.jobId);
        }
        if(item.fingerprint!==fingerprint) throw new Error('待处理结果与当前原文或记忆不同，请先核对旧结果');
        // The caller clears only after approval and a successful write.
        return item.response;
    };
}
