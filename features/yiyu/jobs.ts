import { QUOTA_CONFIG, quotaDay, applyQuota, type QuotaPort, type QuotaUsage } from './quota';
import { applyCloudAction, cloudHash, readCloudSpace, type CloudSpacePort } from './cloudState';

export { YIYU_JOB_KIND } from './jobProtocol';
const INDEX='space-jobs-v1';
const key=(id:string)=>'space-job:'+id;
const uuid=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
function validUsage(value:QuotaUsage|undefined){
 if(value!==undefined&&(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['prompt','completion','cacheRead','cacheWrite'].includes(k))||Object.values(value).some(v=>!Number.isSafeInteger(v)||v<0)))throw Error('空间预约用量格式无效');
}
export interface SpaceJob {
 version:1; id:string; charId:string; ownerGeneration:number; generation:string;
 dueAt:number; createdAt:number; plan:string; context:string; fingerprint:string;
 status:'pending'|'running'|'success'|'failed'|'cancelled';
 requestId?:string; day?:string; startedAt?:number; finishedAt?:number; error?:string;
 reservedDay?:string; usage?:QuotaUsage; operationId?:string;
 richDrawing?:true; // negotiated by the registering web client; old jobs omit
}
export interface JobScope {charId:string;ownerGeneration:number}
/** All methods share the SAME character DO lock as content and quota. No timer,
 * model call, network scheduling or hidden durable copy belongs in this module. */
async function getJob(port:QuotaPort,scope:JobScope,id:string){
 if(!uuid(id))throw Error('空间预约编号无效');
 const j=await port.get(key(id)) as SpaceJob|undefined;
 if(!j||j.version!==1||j.charId!==scope.charId||j.ownerGeneration!==scope.ownerGeneration||j.id!==id)throw Error('空间预约不存在或代次失效');
 return j;
}
async function validRoot(port:QuotaPort,scope:JobScope,generation:string){
 const root=await readCloudSpace(port,scope.charId,scope.ownerGeneration);
 if(!root?.enabled||root.generation!==generation)throw Error('空间已关闭或原预约授权失效');return root;
}
async function index(port:QuotaPort){
 const value=await port.get(INDEX);
 if(value===undefined)return [] as string[];
 if(!Array.isArray(value)||value.length>35||value.some(id=>!uuid(id))||new Set(value).size!==value.length)throw Error('空间预约索引异常');
 return value as string[];
}
async function updateIndex(port:QuotaPort,id:string){
 const ids=await index(port),pending:string[]=[],recent:string[]=[];
 for(const existing of [id,...ids.filter(x=>x!==id)]){
  const job=await port.get(key(existing)) as SpaceJob|undefined;
  if(!job)throw Error('预约记录缺失，不能跳过');
  (job.status==='pending'||job.status==='running'?pending:recent).push(existing);
 }
 if(pending.length>5)throw Error('最多同时保留5个待执行空间预约');
 await port.put(INDEX,[...pending,...recent.slice(0,30)]);
}
export async function listSpaceJobs(port:QuotaPort,scope:JobScope){
 const jobs:Omit<SpaceJob,'context'|'fingerprint'>[]=[];
 for(const id of await index(port)){const {context:_,fingerprint:__,...job}=await getJob(port,scope,id);jobs.push(job);}
 return jobs;
}
export async function registerSpaceJob(port:QuotaPort,scope:JobScope,input:{id:string;reservedDay?:string;generation:string;dueAt:string;plan:string;context:string;richDrawing?:true},now:number){
 if(!uuid(input.id)||typeof input.generation!=='string'||typeof input.dueAt!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(input.dueAt)||
    typeof input.plan!=='string'||input.plan.length>1000||typeof input.context!=='string'||!input.context||new TextEncoder().encode(input.context).length>400000)throw Error('空间预约输入无效或上下文超出安全传输预算');
 const dueAt=Date.parse(input.dueAt);if(!Number.isFinite(dueAt))throw Error('空间预约时间无效');
 const fingerprint=await cloudHash(JSON.stringify([scope,input.generation,dueAt,input.plan,input.context,input.reservedDay]));
 const prior=await port.get(key(input.id)) as SpaceJob|undefined;
 if(prior){
  if(prior.charId!==scope.charId||prior.ownerGeneration!==scope.ownerGeneration||prior.fingerprint!==fingerprint)throw Error('同一预约不能修改输入');
  if(prior.status==='pending')await updateIndex(port,input.id);
  return prior;
 }
 await validRoot(port,scope,input.generation);
 if(dueAt<now+60000||dueAt>now+30*86400000)throw Error('请选择一分钟后至30天内的一次性时间');
 const jobs=await listSpaceJobs(port,scope);if(jobs.filter(j=>j.status==='pending'||j.status==='running').length>=5)throw Error('最多同时保留5个待执行空间预约');
 if(input.reservedDay){
  const cfg=await port.get(QUOTA_CONFIG) as any;
  if(jobs.some(j=>j.day===input.reservedDay))throw Error('当天已执行过一隅预约');
  if(!cfg?.enabled||cfg.generation!==input.generation||quotaDay(dueAt,cfg.tzId)!==input.reservedDay||jobs.some(j=>j.generation===input.generation&&(j.status==='pending'||j.status==='running')))throw Error('预约额度日期不符或已有预约');
 }
 const job:SpaceJob={version:1,reservedDay:input.reservedDay,...(input.richDrawing===true?{richDrawing:true}:{}),...scope,id:input.id,generation:input.generation,dueAt,createdAt:now,plan:input.plan,context:input.context,fingerprint,status:'pending'};
 await port.put(key(job.id),job);await updateIndex(port,job.id);return job;
}
/** Persist identity before reservations and RUNNING before the caller may call
 * the model. A lost acknowledgement is terminal for execution, not a paid retry. */
export async function claimSpaceJob(port:QuotaPort,scope:JobScope,id:string,now:number){
 let job=await getJob(port,scope,id);await validRoot(port,scope,job.generation);
 if(job.status!=='pending')return {execute:false,job};
 if(now<job.dueAt)return {execute:false,job,afterMs:job.dueAt-now};
 if(job.reservedDay&&quotaDay(now,(await port.get(QUOTA_CONFIG) as any).tzId)!==job.reservedDay){
  await cancelSpaceJob(port,scope,id,now,'预约日已过');return {execute:false,job:await getJob(port,scope,id)};
 }
 if(now-job.dueAt>86400000){job={...job,context:'',status:'failed',finishedAt:now,error:'预约已过期，没有调用模型'};await port.put(key(id),job);return {execute:false,job};}
 if(!job.requestId){job={...job,requestId:String(now)+':'+job.id};await port.put(key(id),job);}
 const args={generation:job.generation,id:job.requestId!,fingerprint:job.fingerprint};
 const activity:any=await applyQuota(port,scope.ownerGeneration,{operation:'reserve',kind:'activity',...args},now);
 const llm:any=await applyQuota(port,scope.ownerGeneration,{operation:'reserve',kind:'llm',...args},now);
 if(!llm.execute){job={...job,context:'',status:'failed',day:llm.day,finishedAt:now,error:'前次调用授权已发出，状态不明，不自动重试付费请求'};await port.put(key(id),job);return {execute:false,job};}
 job={...job,status:'running',day:activity.day,startedAt:now};await port.put(key(id),job);return {execute:true,job};
}
export async function cancelSpaceJob(port:QuotaPort,scope:JobScope,id:string,now:number,reason='已取消'){
 const job=await getJob(port,scope,id);if(!['pending','running'].includes(job.status))return job;
 const next={...job,context:'',status:'cancelled' as const,finishedAt:now,error:reason.slice(0,1000)};
 await port.put(key(id),next);return next;
}
/** Cancellation and content commit are serialized on one lock. A cancelled or
 * stale generation can never publish a late model result. */
export async function completeSpaceJob(port:QuotaPort,scope:JobScope,id:string,input:unknown|undefined,now:number,usage?:QuotaUsage){
 validUsage(usage);
 let job=await getJob(port,scope,id);
 if(job.status==='success')return {job,replayed:true};
 if(job.status!=='running'||!job.requestId||!job.day)throw Error('预约已取消、未执行或已终止，未写入内容');
 await validRoot(port,scope,job.generation);
 let operationId:string|undefined;
 if(input!==undefined){
  if(job.reservedDay&&(input as any)?.action!=='leave')throw Error('预约仅支持留下作品');
  // The registration, not the currently running Worker version, tells us
  // whether the receiver can read an SVG receipt. Never send an old browser
  // an artwork format that its local import validator would reject.
  if(!job.richDrawing&&(input as any)?.action==='leave'&&Array.isArray((input as any).items)&&
     (input as any).items.some((i:any)=>i?.drawing!==undefined&&!Array.isArray(i.drawing)||i?.caption!==undefined))
    throw Error('旧预约仅支持原有笔迹格式');
  const actions:CloudSpacePort={...port,reserveActivity:async()=>({day:job.day!,id:job.requestId!,fingerprint:job.fingerprint})};
  const op=await applyCloudAction(actions,{...scope,generation:job.generation,actor:'char',id:job.requestId,input,at:now});
  operationId=op.op;
 }
 job={...job,context:'',status:'success',finishedAt:now,...(operationId?{operationId}:{}),...(usage?{usage}:{})};
 await port.put(key(id),job);return {job,replayed:false};
}
/** Separate usage acknowledgement: its failure must never erase completed
 * content or manufacture a failed life event. Replays only settle old receipts. */
export async function settleSpaceJob(port:QuotaPort,scope:JobScope,id:string,now:number,status?:'failed',error?:string,usage?:QuotaUsage){
 validUsage(usage);
 let job=await getJob(port,scope,id);
 if(status==='failed'&&['pending','running'].includes(job.status)){
  // Root may already have committed when the final job acknowledgement failed.
  const root=await readCloudSpace(port,scope.charId,scope.ownerGeneration);
  const op=job.requestId?await port.get('space-operation:'+await cloudHash(job.requestId)) as any:undefined;
  const log=op&&root&&op.seq<=root.head?await port.get('space-log:'+Math.floor((op.seq-1)/20)) as any:undefined;
  if(op&&log?.[String(op.seq)]===job.requestId)job={...job,context:'',status:'success',operationId:job.requestId,finishedAt:now,...(usage?{usage}:{})};
  else job={...job,context:'',status:'failed',error:(error||'空间活动未完成').slice(0,1000),finishedAt:now,...(usage?{usage}:{})};
  await port.put(key(id),job);
 }
 if(!job.requestId||!job.day||!['success','failed','cancelled'].includes(job.status))return job;
 for(const kind of ['activity','llm'] as const)await applyQuota(port,scope.ownerGeneration,{operation:'settle',kind,id:job.requestId,fingerprint:job.fingerprint,generation:job.generation,day:job.day,status:job.status as 'success'|'failed'|'cancelled',...(kind==='llm'&&job.usage?{usage:job.usage}:{})},now);
 return job;
}
export async function inspectSpaceJob(port:QuotaPort,scope:JobScope,id:string){return getJob(port,scope,id);}
