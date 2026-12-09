import { expect, it } from 'vitest';
import { deriveUserEncryptionKey, decryptPayload, encryptPayload } from '@rei-standard/amsg-server/cloudflare';
import { withYiyuSpace, handleYiyuSpace } from './yiyuSpace';
import { withYiyuQuota } from './yiyuQuota';
import { DEFAULT_BUDGET_LIMITS, quotaNamespace } from '../../../features/yiyu/quota';
import { resolveSullyCloudOwnership } from './cloudDataOwnership';
const userId='c6a804ad-46ea-4e4d-a26a-13c29e23bc55',charId='space-char',generation='space-1',now=Date.parse('2026-12-09T12:00:00Z');
const id=(n:number)=>`${now}:00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const settings={generation,enabled:true,name:'小屋',description:'日常空间',displayLimit:20,pinLimit:10};
const leave=(n:number)=>({operation:'apply',generation,actor:'char',id:id(n),action:{action:'leave',items:[{type:'text',text:'真实落盘'+n}]}});
async function setup(limit=3){
 const env:any={AMSG_MASTER_KEY:'b'.repeat(64),AMSG_SERVER_TOKEN:'shared-secret'};
 const key=await deriveUserEncryptionKey(userId,env.AMSG_MASTER_KEY),rows=new Map<string,string>();
 let retired=false,ownerGen=0,failSettlement=false;
 const upstream:any={fetch:async(req:Request)=>{
  expect(req.headers.get('X-User-Id')).toBe(userId);expect(req.headers.get('X-Client-Token')).toBe('shared-secret');
  const u=new URL(req.url);
  if(req.method==='GET'){
   expect(u.searchParams.get('namespace')).toBe(quotaNamespace(charId));const name=u.searchParams.get('key')!;
   return Response.json({success:true,encrypted:true,data:await encryptPayload({entries:rows.has(name)?[{key:name,value:rows.get(name)}]:[]},key)});
  }
  const envelope:any=await req.json();expect(JSON.stringify(envelope)).not.toContain('真实落盘');
  const body:any=await decryptPayload(envelope,key);expect(body.entries).toHaveLength(1);const e=body.entries[0];
  expect(e.namespace).toBe(quotaNamespace(charId));expect(e.owner).toEqual({type:'character',id:charId});
  expect(e.kind).toBe(e.key.startsWith('quota')?'yiyu-quota':'yiyu-space');
  if(retired||e.ownerGeneration!==ownerGen)return Response.json({success:true,data:{upserted:0,rejected:[{reason:'OWNER_RETIRED'}]}});
  if(failSettlement&&e.key.startsWith('quota:')&&e.value.includes('"status":"success"'))return Response.json({success:false},{status:503});
  rows.set(e.key,e.value);return Response.json({success:true,data:{upserted:1,skipped:0,deleted:0}});
 }};
 let tail=Promise.resolve();const ctx={blockConcurrencyWhile:<T>(fn:()=>Promise<T>)=>{const task=tail.then(fn);tail=task.then(()=>{},()=>{});return task;}};
 const run=(command:any):Promise<any>=>withYiyuSpace(ctx,env,upstream,{userId,charId,ownerGeneration:0,command},now);
 const quota=(command:any)=>withYiyuQuota(ctx,env,upstream,{userId,charId,ownerGeneration:0,command},now);
 env.INSTANT_TICK={idFromName:(v:string)=>v,get:(name:string)=>{expect(name).toBe('yiyu-quota:'+JSON.stringify([userId,charId]));return {yiyuSpace:(args:any)=>withYiyuSpace(ctx,env,upstream,args,now)};}};
 await quota({operation:'configure',expectedRevision:0,config:{generation,enabled:true,tzId:'Asia/Shanghai',limits:{...DEFAULT_BUDGET_LIMITS,activity:limit}}});
 await run({operation:'initialize',emptyLocal:true,settings});
 return {env,run,quota,rows,retire:()=>{retired=true;},restore:()=>{retired=false;ownerGen++;},failSettlement:(v:boolean)=>{failSettlement=v;}};
}
it('space actions and external reservations serialize on the SAME character lock and hard activity counter',async()=>{
 const {run,quota}=await setup(3);
 const operations=Array.from({length:12},(_,n)=>n%2?run(leave(n)):quota({operation:'reserve',id:id(n),generation,kind:'activity',fingerprint:'a'.repeat(64)}));
 const done=await Promise.allSettled(operations);expect(done.filter(r=>r.status==='fulfilled')).toHaveLength(3);
 expect((await quota({operation:'inspect'}) as any).used.activity).toBe(3);
 expect((await run({operation:'events'})).events).toHaveLength(1);
 expect((await run({operation:'list'})).items).toHaveLength(1);
});
it('lost post-commit quota settlement cannot turn saved content into failure or cause duplicate content/events',async()=>{
 const {run,quota,failSettlement}=await setup();failSettlement(true);
 expect(await run(leave(1))).toMatchObject({replayed:false,quotaSettled:false});
 failSettlement(false);expect(await run(leave(1))).toMatchObject({replayed:true,quotaSettled:true});
 expect((await run({operation:'events'})).events).toHaveLength(1);
 expect((await run({operation:'read'})).root.itemCount).toBe(1);
 expect((await quota({operation:'inspect'}) as any).used.activity).toBe(1);
});
it('retirement and restore fence old writes, so deleted content cannot be recreated by an old task',async()=>{
 const {run,retire,restore,rows}=await setup();retire();
 await expect(run(leave(1))).rejects.toThrow('代次');restore();await expect(run(leave(1))).rejects.toThrow('代次');
 expect(JSON.parse(rows.get('space-root-v1')!).itemCount).toBe(0);
});
it('initialization refuses nonempty local snapshots and existing roots; authenticated transport stays bounded',async()=>{
 const {run,env}=await setup();await expect(run({operation:'initialize',emptyLocal:false,settings})).rejects.toThrow('逐页导入');
 await expect(run({operation:'initialize',emptyLocal:true,settings})).rejects.toThrow('不能');
 const make=(body:any,token='shared-secret')=>new Request('https://worker/yiyu-space',{method:'POST',headers:{'X-User-Id':userId,'X-Client-Token':token},body:JSON.stringify(body)});
 const json=(status:number,body:unknown)=>Response.json(body,{status});
 expect((await handleYiyuSpace(make({},'bad'),env,json)).status).toBe(401);
 expect((await handleYiyuSpace(make({charId,ownerGeneration:0,command:leave(1)}),env,json)).status).toBe(200);
 expect((await handleYiyuSpace(make({padding:'x'.repeat(512001)}),env,json)).status).toBe(409);
});
it('all content/index/journal rows remain owned visible data for existing cloud deletion management',async()=>{
 const {run,rows}=await setup();await run(leave(1));
 for(const name of rows.keys())expect(await resolveSullyCloudOwnership({type:'state',namespace:quotaNamespace(charId),key:name})).toEqual({owner:{type:'character',id:charId},kind:name.startsWith('quota')?'yiyu-quota':'yiyu-space'});
});
