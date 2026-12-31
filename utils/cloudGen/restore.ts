import type { CharacterProfile, DreamScript } from '../../types';
import { dreamSimStore } from '../dreamSimStore';
import { personaSimStore } from '../personaSimStore';
import { readCloudGenPending,clearCloudGenPending,wasDreamPresented,markDreamPresented } from './pending';
import { listCloudGenJobs } from './registry';
/** Restore only idle stores: reopening must not interrupt an active playback. */
export function restoreCloudGenerationState(characters:CharacterProfile[]):void {
 for(const char of characters){
  const pending=readCloudGenPending<{jobId:string;script:DreamScript}>('dream',char.id);
  if(pending){
   if(char.dreamLogs?.some(log=>log.id===`dream-cloud-${pending.jobId}`))clearCloudGenPending('dream',char.id);
   else if(dreamSimStore.getFor(char.id).status==='idle'&&!wasDreamPresented(pending.jobId)){markDreamPresented(pending.jobId);dreamSimStore.restore({status:'ready',charId:char.id,charName:char.name,script:pending.script});}
  }
 }
 for(const job of listCloudGenJobs()){
  const char=characters.find(row=>row.id===job.charId);if(!char)continue;
  if(job.purpose==='dream'&&job.status==='running'&&dreamSimStore.getFor(char.id).status==='idle')dreamSimStore.set({status:'loading',charId:char.id,charName:char.name});
  if(job.purpose==='persona-sim'&&personaSimStore.get().status==='idle'){
   const ctx=job.context as {mode?:'daily'|'event';theme?:string};
   const mode=ctx?.mode==='event'?'event':'daily',theme=ctx?.theme||'';
   const log=char.phoneState?.simLogs?.find(row=>row.id===`sim-${job.jobId}`);
   if(log?.script)personaSimStore.set({status:'ready',charId:char.id,charName:char.name,mode,theme,script:log.script,logId:log.id});
   else if(job.status==='running')personaSimStore.set({status:'loading',charId:char.id,charName:char.name,mode,theme});
  }
 }
}
