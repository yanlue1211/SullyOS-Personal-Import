import { beforeEach, expect, it } from 'vitest';
import { applyQuota, DEFAULT_BUDGET_LIMITS, type QuotaPort } from '../features/yiyu/quota';
import { initializeCloudSpace, readCloudSpace, cloudEvents, configureCloudSpace } from '../features/yiyu/cloudState';
import { registerSpaceJob, claimSpaceJob, completeSpaceJob, cancelSpaceJob, listSpaceJobs, settleSpaceJob, inspectSpaceJob } from '../features/yiyu/jobs';
const created=Date.parse('2026-12-09T12:00:00Z'),scope={charId:'job-char',ownerGeneration:0},generation='gen-1';
const settings={...scope,generation,enabled:true,name:'空间',description:'日常',displayLimit:20,pinLimit:10};
const id=(n=1)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const input=(n=1)=>({id:id(n),generation,dueAt:new Date(created+120000).toISOString(),plan:'想去看看',context:JSON.stringify([{role:'system',content:'完整角色上下文'}])});
let data:Map<string,unknown>,now:number,writes:string[],failAt:number,lostAck:boolean;
const port:QuotaPort={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>{writes.push(k);if(writes.length===failAt&&!lostAck)throw Error('storage interrupted');data.set(k,structuredClone(v));if(writes.length===failAt&&lostAck)throw Error('ack lost');}};
const readRoot=async()=> (await readCloudSpace(port,scope.charId,0))!;
beforeEach(async()=>{data=new Map();now=created;writes=[];failAt=0;lostAck=false;await initializeCloudSpace(port,settings);await applyQuota(port,0,{operation:'configure',expectedRevision:0,config:{generation,enabled:true,tzId:'Asia/Shanghai',limits:{...DEFAULT_BUDGET_LIMITS,activity:20,llm:5}}},now);writes=[];});
it('registers one immutable future appointment, hides full context from listings, and enforces pending bounds',async()=>{
 for(let n=1;n<=5;n++)await registerSpaceJob(port,scope,input(n),now);
 await expect(registerSpaceJob(port,scope,input(6),now)).rejects.toThrow('5个');
 expect(await registerSpaceJob(port,scope,input(),now)).toMatchObject({status:'pending'});
 await expect(registerSpaceJob(port,scope,{...input(),plan:'改写'},now)).rejects.toThrow('不能修改');
 expect(JSON.stringify(await listSpaceJobs(port,scope))).not.toContain('完整角色上下文');
 await expect(registerSpaceJob(port,scope,{...input(7),dueAt:new Date(now+100).toISOString()},now)).rejects.toThrow('一分钟');
 await expect(registerSpaceJob(port,scope,{...input(7),dueAt:'2026-12-09T12:30:00'},now)).rejects.toThrow('无效');
});
it('only claims at the actual due time and reserves both activity and model before issuing execution once',async()=>{
 await registerSpaceJob(port,scope,input(),now);
 expect(await claimSpaceJob(port,scope,id(),now)).toMatchObject({execute:false,afterMs:120000});now+=120000;
 expect(await claimSpaceJob(port,scope,id(),now)).toMatchObject({execute:true,job:{status:'running'}});
 expect(await claimSpaceJob(port,scope,id(),now+1)).toMatchObject({execute:false});
 expect(await applyQuota(port,0,{operation:'inspect'},now)).toMatchObject({used:{activity:1,llm:1}});
});
it('each interrupted claim or lost acknowledgement can authorize at most one paid call across all retries',async()=>{
 await registerSpaceJob(port,scope,input(),now);now+=120000;const snapshot=structuredClone(data);
 writes=[];await claimSpaceJob(port,scope,id(),now);const total=writes.length;
 for(const ack of [false,true])for(let stop=1;stop<=total;stop++){
  data=structuredClone(snapshot);writes=[];failAt=stop;lostAck=ack;
  await expect(claimSpaceJob(port,scope,id(),now)).rejects.toThrow();failAt=0;
  const retry=await claimSpaceJob(port,scope,id(),now+1000);
  // Any reservation already issued or committed RUNNING is never paid again.
  expect(retry.execute).toBe(stop<3||(!ack&&stop===3));
  const another=await claimSpaceJob(port,scope,id(),now+2000);expect(another.execute).toBe(false);
 }
});
it('completes one action under the already-reserved activity receipt, with no second charge or notification',async()=>{
 await registerSpaceJob(port,scope,input(),now);now+=120000;await claimSpaceJob(port,scope,id(),now);
 const action={action:'leave',items:[{type:'text',text:'记下一小件事'}]};
 await completeSpaceJob(port,scope,id(),action,now,{prompt:17,cacheRead:9});
 expect(await completeSpaceJob(port,scope,id(),action,now+1)).toMatchObject({replayed:true});
 await settleSpaceJob(port,scope,id(),now+1);
 expect(await applyQuota(port,0,{operation:'inspect'},now)).toMatchObject({used:{activity:1,llm:1}});
 const events=await cloudEvents(port,await readRoot());expect(events.events).toHaveLength(1);expect(events.events[0]).toMatchObject({notice:false});
 expect(await inspectSpaceJob(port,scope,id())).toMatchObject({status:'success',usage:{prompt:17,cacheRead:9}});
});
it('cancelling a running job fences its late model output before any content or history commit',async()=>{
 await registerSpaceJob(port,scope,input(),now);now+=120000;await claimSpaceJob(port,scope,id(),now);
 await cancelSpaceJob(port,scope,id(),now+1);
 await expect(completeSpaceJob(port,scope,id(),{action:'leave',items:[{type:'text',text:'晚到内容'}]},now+2)).rejects.toThrow('取消');
 expect((await readRoot()).head).toBe(0);await settleSpaceJob(port,scope,id(),now+3);
 expect(await applyQuota(port,0,{operation:'inspect'},now)).toMatchObject({used:{activity:1,llm:1}});
});
it('closed/reopened or restored owners never revive an old appointment or write late content',async()=>{
 await registerSpaceJob(port,scope,input(),now);now+=120000;await claimSpaceJob(port,scope,id(),now);
 await configureCloudSpace(port,scope.charId,0,(await readRoot()).revision,{...settings,generation:'closed',enabled:false});
 await expect(completeSpaceJob(port,scope,id(),{action:'browse'},now)).rejects.toThrow('关闭');
 await expect(claimSpaceJob(port,{...scope,ownerGeneration:1},id(),now)).rejects.toThrow('代次');
 await configureCloudSpace(port,scope.charId,0,(await readRoot()).revision,{...settings,generation:'reopened'});
 await expect(claimSpaceJob(port,scope,id(),now)).rejects.toThrow('授权');
});
it('recovers a published content commit when the final job write fails; never records it as a failed life event',async()=>{
 await registerSpaceJob(port,scope,input(),now);now+=120000;await claimSpaceJob(port,scope,id(),now);const snapshot=structuredClone(data);
 const action={action:'leave',items:[{type:'text',text:'已经完成'}]};writes=[];await completeSpaceJob(port,scope,id(),action,now);const total=writes.length;
 data=structuredClone(snapshot);writes=[];failAt=total;
 await expect(completeSpaceJob(port,scope,id(),action,now)).rejects.toThrow();failAt=0;
 expect((await readRoot()).head).toBe(1);
 expect(await settleSpaceJob(port,scope,id(),now+1,'failed')).toMatchObject({status:'success'});
 expect((await cloudEvents(port,await readRoot())).events).toHaveLength(1);
});
it('an old task expires without a model call, and quota failures never reset counters',async()=>{
 await registerSpaceJob(port,scope,input(),now);now+=2*86400000;
 expect(await claimSpaceJob(port,scope,id(),now)).toMatchObject({execute:false,job:{status:'failed'}});
 expect(await applyQuota(port,0,{operation:'inspect'},now)).toMatchObject({used:{activity:0,llm:0}});
});

it('keeps an old booking in stroke format and only permits rich receipts for new negotiated clients',async()=>{
 const drawing={svg:"<svg viewBox='0 0 100 100'><circle cx='20' cy='20' r='8' fill='#ffff00'/></svg>"};
 const rich={action:'leave',items:[{type:'doodle',text:'整张画描述',caption:'给你。',drawing}]};
 const old=await registerSpaceJob(port,scope,input(1),now);
 expect(old.richDrawing).toBeUndefined();
 expect((await registerSpaceJob(port,scope,{...input(1),richDrawing:true},now)).richDrawing).toBeUndefined();
 const newer=await registerSpaceJob(port,scope,{...input(2),richDrawing:true},now);
 expect(newer.richDrawing).toBe(true);
 now+=120000;await claimSpaceJob(port,scope,id(1),now);
 await expect(completeSpaceJob(port,scope,id(1),rich,now)).rejects.toThrow('旧预约');
 expect((await readRoot()).head).toBe(0);
 const legacy={action:'leave',items:[{type:'doodle',text:'旧画描述',drawing:[{color:'#123456',width:3,points:[[20,20],[50,50]]}]}]};
 await completeSpaceJob(port,scope,id(1),legacy,now);await settleSpaceJob(port,scope,id(1),now);
 await claimSpaceJob(port,scope,id(2),now);
 await completeSpaceJob(port,scope,id(2),rich,now);await settleSpaceJob(port,scope,id(2),now);
 expect((await readRoot()).head).toBe(2);
 expect(await inspectSpaceJob(port,scope,id(2))).toMatchObject({richDrawing:true,status:'success'});
});
