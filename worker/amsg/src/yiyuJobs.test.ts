import { beforeEach, expect, it, vi } from 'vitest';
import { initializeCloudSpace } from '../../../features/yiyu/cloudState';
import { applyQuota, DEFAULT_BUDGET_LIMITS } from '../../../features/yiyu/quota';
const h=vi.hoisted(()=>({rows:new Map<string,unknown>()}));
vi.mock('./yiyuQuota',async original=>({...await original<any>(),ownedYiyuPort:async()=>({get:async(k:string)=>structuredClone(h.rows.get(k)),put:async(k:string,v:unknown)=>{h.rows.set(k,structuredClone(v));}})}));
import { withYiyuJobs, handleYiyuJobs } from './yiyuJobs';
const userId='00000000-0000-4000-8000-000000000001',charId='serialized-char',ownerGeneration=0,generation='gen-1';
const id='00000000-0000-4000-8000-000000000002',created=Date.parse('2026-12-09T12:00:00Z');
let now=created,tail:Promise<unknown>;
const port={get:async(k:string)=>structuredClone(h.rows.get(k)),put:async(k:string,v:unknown)=>{h.rows.set(k,structuredClone(v));}};
const ctx={blockConcurrencyWhile:<T>(fn:()=>Promise<T>)=>{const result=tail.then(fn);tail=result.catch(()=>{});return result;}};
const run=(command:any)=>withYiyuJobs(ctx,{AMSG_MASTER_KEY:'unused'},{} as any,{userId,charId,ownerGeneration,command},now) as Promise<any>;
beforeEach(async()=>{tail=Promise.resolve();h.rows.clear();now=created;
 await initializeCloudSpace(port,{charId,ownerGeneration,generation,enabled:true,name:'角落',description:'日常',displayLimit:20,pinLimit:10});
 await applyQuota(port,0,{operation:'configure',expectedRevision:0,config:{generation,enabled:true,tzId:'Asia/Shanghai',limits:DEFAULT_BUDGET_LIMITS}},now);
 await run({operation:'register',input:{id,generation,dueAt:new Date(now+120000).toISOString(),plan:'看看',context:'[{"role":"system","content":"角色上下文"}]'}});now+=120000;
});
it('parallel scheduler deliveries sharing the DO lock grant exactly one model execution',async()=>{
 const results=await Promise.all(Array.from({length:12},()=>run({operation:'claim',id})));
 expect(results.filter(r=>r.execute)).toHaveLength(1);expect(await applyQuota(port,0,{operation:'inspect'},now)).toMatchObject({used:{activity:1,llm:1}});
});
it('a queued cancel wins over a later queued completion and no late item is published',async()=>{
 await run({operation:'claim',id});const results=await Promise.allSettled([run({operation:'cancel',id}),run({operation:'complete',id,action:{action:'leave',items:[{type:'text',text:'迟到'}]}})]);
 expect(results[0].status).toBe('fulfilled');expect(results[1].status).toBe('rejected');expect((h.rows.get('space-root-v1') as any).head).toBe(0);
});
it('owner/user/request limits fail before calling DO, and all space jobs route to the existing quota mutex',async()=>{
 const rpc=vi.fn(async()=>[]),env:any={AMSG_MASTER_KEY:'unused',AMSG_SERVER_TOKEN:'shared',INSTANT_TICK:{idFromName:(name:string)=>{expect(name).toBe('yiyu-quota:'+JSON.stringify([userId,charId]));return name;},get:()=>({yiyuJob:rpc})}};
 const json=(status:number,body:unknown)=>Response.json(body,{status});
 const request=(body:any,token='shared')=>new Request('https://worker/yiyu-job',{method:'POST',headers:{'X-User-Id':userId,'X-Client-Token':token},body:JSON.stringify(body)});
 expect((await handleYiyuJobs(request({},'bad'),env,json)).status).toBe(401);
 expect((await handleYiyuJobs(request({charId,ownerGeneration,command:{operation:'list'}}),env,json)).status).toBe(200);
 expect((await handleYiyuJobs(request({extra:'x'.repeat(512001)}),env,json)).status).toBe(409);expect(rpc).toHaveBeenCalledTimes(1);
});
