import { DB } from '../../db';
import { dreamSimStore } from '../../dreamSimStore';
import { writeCloudGenPending,markDreamPresented } from '../pending';
import type { CloudGenLander } from '../types';
export const lander:CloudGenLander={async land(response,record){
 if(!record)return 'discarded';
 const char=await DB.getCharacter(record.charId);
 if(!char)return 'discarded';
 let script;
 try{script=(await import('../../../apps/DreamTheater')).validateDreamResponse(response);}
 catch(error){return {failed:{code:'invalid-output',message:error instanceof Error?error.message:String(error)}};}
 script={...script,cloudGenJobId:record.jobId};
 writeCloudGenPending('dream',char.id,{jobId:record.jobId,charName:char.name,script});
 markDreamPresented(record.jobId);
 dreamSimStore.set({status:'ready',charId:char.id,charName:char.name,script});
 return 'landed';
},async onFailed(record){dreamSimStore.set({status:'error',charId:record.charId,charName:record.charName});},open(){dreamSimStore.requestOpen();}};
