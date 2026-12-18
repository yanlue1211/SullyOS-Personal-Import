import { DB,openDB } from '../../db';
import { createPersonaSimLog } from '../../personaSimLog';
import { personaSimStore } from '../../personaSimStore';
import type { CharacterProfile } from '../../../types';
import type { CloudGenLander } from '../types';
export const lander:CloudGenLander={async land(response,record){
 if(!record)return 'discarded';
 const ctx=record.context as {mode?:'daily'|'event';theme?:string};
 const mode=ctx?.mode==='event'?'event':'daily',theme=ctx?.theme||'';
 let script;
 try{script=(await import('../../../apps/PersonaSim')).validatePersonaScriptResponse(response);}
 catch(error){return {failed:{code:'invalid-output',message:error instanceof Error?error.message:String(error)}};}
 const log={...createPersonaSimLog(script,mode,theme),id:`sim-${record.jobId}`};
 const db=await openDB();
 const saved=await new Promise<CharacterProfile|null>((resolve,reject)=>{
 const tx=db.transaction('characters','readwrite'),store=tx.objectStore('characters');let next:CharacterProfile|null=null;
 const req=store.get(record.charId);
 req.onsuccess=()=>{const char=req.result as CharacterProfile|undefined;if(!char)return;
 const logs=char.phoneState?.simLogs||[];
 next={...char,phoneState:{...char.phoneState,simLogs:logs.some(row=>row.id===log.id)?logs:[...logs,log]}} as CharacterProfile;
 store.put(next);};
 tx.oncomplete=()=>resolve(next);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('人格模拟存档中断'));
 });
 if(!saved)return 'discarded';
 window.dispatchEvent(new CustomEvent('cloud-persona-log-landed',{detail:{charId:record.charId,log}}));
 personaSimStore.set({status:'ready',mode,theme,script,logId:log.id,charId:record.charId,charName:saved.name});
 return 'landed';
},async onFailed(record){personaSimStore.set({status:'error',mode:'daily',theme:'',charId:record.charId,charName:record.charName});},open(){personaSimStore.requestOpen();}};
