import { beforeEach, expect, it } from 'vitest';
import { deriveUserEncryptionKey, decryptPayload, encryptPayload } from '@rei-standard/amsg-server/cloudflare';
import { applyQuota, quotaDay, DEFAULT_BUDGET_LIMITS, QUOTA_CONFIG, quotaNamespace, type QuotaCommand, type QuotaPort } from '../../../features/yiyu/quota';
import { withYiyuQuota, handleYiyuQuota } from './yiyuQuota';
import { resolveSullyCloudOwnership } from './cloudDataOwnership';
let map: Map<string,unknown>, writes: number, now: number;
const id=(at=now,n=0)=>String(at)+':00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const gen='space-1',fingerprint='f'.repeat(64);
const config=(limits={})=>({operation:'configure' as const,expectedRevision:0,config:{generation:gen,enabled:true,tzId:'Asia/Shanghai',limits:{...DEFAULT_BUDGET_LIMITS,...limits}}});
const reserve=(n=0,kind='llm',at=now)=>({operation:'reserve',generation:gen,kind,id:id(at,n),fingerprint}) as QuotaCommand;
const port:QuotaPort={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{writes++;map.set(k,structuredClone(v));}};
beforeEach(()=>{map=new Map();writes=0;now=Date.parse('2026-12-09T12:00:00Z');});
it('reserves counter and immutable receipt in ONE write; retry can never execute a second external request',async()=>{
 await applyQuota(port,0,config({llm:1}),now);const before=writes;
 expect(await applyQuota(port,0,reserve(),now)).toMatchObject({execute:true,used:1,remaining:0});expect(writes-before).toBe(1);
 expect(await applyQuota(port,0,reserve(),now+1000)).toMatchObject({execute:false,used:1});expect(writes-before).toBe(1);
 await expect(applyQuota(port,0,reserve(1),now)).rejects.toThrow('额度已用完');
 await expect(applyQuota(port,0,{...reserve(),fingerprint:'a'.repeat(64)} as any,now)).rejects.toThrow('不能修改');
});
it('failed/cancelled requests consume quota; final status cannot be overwritten, units/models never trust a prompt',async()=>{
 await applyQuota(port,0,config({voice:1}),now);await applyQuota(port,0,reserve(0,'voice'),now);
 const done:any={...reserve(0,'voice'),operation:'settle',day:'2026-12-09',status:'failed',usage:{prompt:12,cacheRead:8}};
 await applyQuota(port,0,done,now+1);await applyQuota(port,0,done,now+2);
 await expect(applyQuota(port,0,{...done,status:'success'},now+3)).rejects.toThrow('已确认');
 await expect(applyQuota(port,0,reserve(1,'voice'),now+4)).rejects.toThrow('额度已用完');
 const inspect:any=await applyQuota(port,0,{operation:'inspect'},now);expect(inspect.used.voice).toBe(1);expect(inspect.remaining.voice).toBe(0);
});
it('midnight replay stays charged to the original day; fresh work uses the server character day',async()=>{
 now=Date.parse('2026-12-09T15:59:59Z');await applyQuota(port,0,config({llm:1}),now);
 const original=reserve();await applyQuota(port,0,original,now);
 const after=now+2000;expect(quotaDay(after,'Asia/Shanghai')).toBe('2026-12-10');
 expect(await applyQuota(port,0,original,after)).toMatchObject({execute:false,day:'2026-12-09'});
 expect(await applyQuota(port,0,reserve(1,'llm',after),after)).toMatchObject({execute:true,day:'2026-12-10'});
 await expect(applyQuota(port,0,reserve(2,'llm',now),after)).rejects.toThrow('跨日');
});
it('clock skew/future/old/malformed IDs fail before charging; an old known receipt never triggers execution',async()=>{
 await applyQuota(port,0,config(),now);await applyQuota(port,0,reserve(),now);
 await expect(applyQuota(port,0,reserve(1,'llm',now+120000),now)).rejects.toThrow('尚未到达');
 await expect(applyQuota(port,0,reserve(1,'llm',now-16*60000),now)).rejects.toThrow('过期');
 await expect(applyQuota(port,0,{...reserve(),id:'fake'} as any,now)).rejects.toThrow('编号');
 expect(await applyQuota(port,0,reserve(),now+86400000)).toMatchObject({execute:false});
});
it('closing/reopening rotates authorization without resetting counters; stale configure cannot undo newer settings',async()=>{
 await applyQuota(port,0,config({llm:1}),now);await applyQuota(port,0,reserve(),now);
 const next=config({llm:1});await applyQuota(port,0,{...next,expectedRevision:1,config:{...next.config,generation:'closed',enabled:false}},now);
 await expect(applyQuota(port,0,reserve(1),now)).rejects.toThrow('关闭');
 await expect(applyQuota(port,0,config(),now)).rejects.toThrow('配置已变化');
 await applyQuota(port,0,{...next,expectedRevision:2,config:{...next.config,generation:'reopened'}},now);
 await expect(applyQuota(port,0,reserve(1),now)).rejects.toThrow('过期');
 await expect(applyQuota(port,0,{...reserve(1),generation:'reopened'} as any,now)).rejects.toThrow('额度已用完');
});
it('timezone change requires new authorization; old receipt can settle using its immutable reservation day',async()=>{
 await applyQuota(port,0,config(),now);await applyQuota(port,0,reserve(),now);
 const next={...config(),expectedRevision:1};
 await expect(applyQuota(port,0,{...next,config:{...next.config,tzId:'America/Los_Angeles'}},now)).rejects.toThrow('时区');
 await applyQuota(port,0,{...next,config:{...next.config,generation:'space-2',tzId:'America/Los_Angeles'}},now);
 expect(await applyQuota(port,0,{...reserve(),operation:'settle',status:'success',day:'2026-12-09'} as any,now+1)).toMatchObject({execute:false,receipt:{status:'success',generation:gen}});
});
it('an ambiguous write acknowledgement cannot cause a paid replay; pre-commit failure leaves the bucket intact',async()=>{
 await applyQuota(port,0,config(),now);
 await expect(applyQuota({...port,put:async()=>{throw Error('disk full');}},0,reserve(),now)).rejects.toThrow('disk full');
 expect((await applyQuota(port,0,{operation:'inspect'},now) as any).used.llm).toBe(0);
 await expect(applyQuota({...port,put:async(k,v)=>{await port.put(k,v);throw Error('response lost');}},0,reserve(),now)).rejects.toThrow('response lost');
 expect(await applyQuota(port,0,reserve(),now)).toMatchObject({execute:false,used:1});
});
it('each category is independent; invalid config, usage and corrupt ledgers fail closed',async()=>{
 await expect(applyQuota(port,0,config({llm:101}),now)).rejects.toThrow('配置无效');
 await expect(applyQuota(port,0,{...config(),config:{...config().config,tzId:'not-a-zone'}},now)).rejects.toThrow('时区');
 await applyQuota(port,0,config({llm:1,activity:1}),now);await applyQuota(port,0,reserve(),now);await applyQuota(port,0,reserve(1,'activity'),now);
 await expect(applyQuota(port,0,reserve(2,'singing'),now)).rejects.toThrow('额度已用完');
 await expect(applyQuota(port,0,{...reserve(),operation:'settle',day:'2026-12-09',status:'success',usage:{prompt:-1}} as any,now)).rejects.toThrow('用量');
 map.set('quota:llm:2026-12-09',{version:1,kind:'llm',day:'2026-12-09',used:0,reservations:{invalid:{}}});
 await expect(applyQuota(port,0,reserve(2),now)).rejects.toThrow('账本异常');
});
const userId='c6a804ad-46ea-4e4d-a26a-13c29e23bc55',charId='quota-character';
function queue(){let tail=Promise.resolve();return {blockConcurrencyWhile:<T>(fn:()=>Promise<T>)=>{const task=tail.then(fn);tail=task.then(()=>{},()=>{});return task;}};}
async function encryptedSetup(){
 const env:any={AMSG_MASTER_KEY:'a'.repeat(64),AMSG_SERVER_TOKEN:'shared-secret'},cipherKey=await deriveUserEncryptionKey(userId,env.AMSG_MASTER_KEY);
 const rows=new Map<string,Map<string,string>>();let retired=false;let ownerGen=0;
 const upstream:any={fetch:async(req:Request)=>{
  expect(req.headers.get('X-Client-Token')).toBe('shared-secret');expect(req.headers.get('X-User-Id')).toBe(userId);
  const u=new URL(req.url);
  if(req.method==='GET'){
   expect(u.pathname).toBe('/client-state');expect(u.searchParams.get('key')).toBeTruthy();
   const value=rows.get(u.searchParams.get('namespace')!)?.get(u.searchParams.get('key')!);
   return Response.json({success:true,encrypted:true,data:await encryptPayload({entries:value===undefined?[]:[{key:u.searchParams.get('key'),value}]},cipherKey)});
  }
  const envelope:any=await req.json();expect(JSON.stringify(envelope)).not.toContain('quota-config-v1');
  const body:any=await decryptPayload(envelope,cipherKey);expect(body.entries).toHaveLength(1);
  const e=body.entries[0];expect(e.owner).toEqual({type:'character',id:charId});expect(e.kind).toBe(e.key.startsWith('quota')?'yiyu-quota':'yiyu-space');
  if(!Number.isSafeInteger(e.updatedAt)||e.updatedAt<=0)return Response.json({success:true,data:{upserted:0,rejected:[{code:'INVALID_STATE_UPDATED_AT'}]}});
  if(retired||e.ownerGeneration!==ownerGen)return Response.json({success:true,data:{upserted:0,rejected:[{reason:'OWNER_RETIRED'}]}});
  const m=rows.get(e.namespace)||new Map();m.set(e.key,e.value);rows.set(e.namespace,m);
  return Response.json({success:true,data:{upserted:1,skipped:0,deleted:0}});
 }};
 const ctx=queue();env.INSTANT_TICK={idFromName:(v:string)=>v,get:(name:string)=>{expect(name).toContain(userId);expect(name).toContain(charId);return {yiyuQuota:(args:any)=>withYiyuQuota(ctx,env,upstream,args,now)};}};
 const run=(command:QuotaCommand)=>withYiyuQuota(ctx,env,upstream,{userId,charId,ownerGeneration:0,command},now);
 return {env,upstream,ctx,rows,run,retire:()=>{retired=true;},restore:()=>{retired=false;ownerGen++;}};
}
it('concurrent foreground/background reserves share the exact same serialized, encrypted, owner-stamped bucket',async()=>{
 const {run,rows}=await encryptedSetup();await run(config({llm:3}));
 const results=await Promise.allSettled(Array.from({length:20},(_,n)=>run(reserve(n))));
 expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(3);
 expect((await run({operation:'inspect'}) as any).used.llm).toBe(3);
 expect(rows.get(quotaNamespace(charId))!.size).toBe(2); // config + one daily bucket, no per-item hidden DO rows
});
it('cloud retirement/restoration fences reject old in-flight writes, never silently recreating quota state',async()=>{
 const {run,retire,restore}=await encryptedSetup();await run(config());retire();
 await expect(run(reserve())).rejects.toThrow('代次');restore();
 await expect(run(reserve())).rejects.toThrow('代次');
});
it('authenticated endpoint is scoped; no token/invalid user/missing DO/oversized body never reaches quota RPC',async()=>{
 const {env,run}=await encryptedSetup();await run(config());
 const make=(body:any,headers={})=>new Request('https://worker/yiyu-quota',{method:'POST',headers:{'X-Client-Token':'shared-secret','X-User-Id':userId,...headers},body:JSON.stringify(body)});
 const json=(status:number,body:unknown)=>Response.json(body,{status});
 expect((await handleYiyuQuota(make({}, {'X-Client-Token':'bad'}),env,json)).status).toBe(401);
 expect((await handleYiyuQuota(make({}, {'X-User-Id':'other'}),env,json)).status).toBe(400);
 expect((await handleYiyuQuota(make({}),{...env,INSTANT_TICK:undefined},json)).status).toBe(503);
 expect((await handleYiyuQuota(make({charId,ownerGeneration:0,command:reserve()}),env,json)).status).toBe(200);
 expect((await handleYiyuQuota(make({text:'x'.repeat(17000)}),env,json)).status).toBe(409);
});
it('quota rows are visible as the actual character owner to existing cloud-data management',async()=>{
 expect(await resolveSullyCloudOwnership({type:'state',namespace:quotaNamespace(charId),key:QUOTA_CONFIG})).toEqual({owner:{type:'character',id:charId},kind:'yiyu-quota'});
});

it('DST repeated clock hours share one character day and cannot reset a daily cap',async()=>{
 now=Date.parse('2026-11-01T08:30:00Z');const c=config({llm:1});await applyQuota(port,0,{...c,config:{...c.config,tzId:'America/Los_Angeles'}},now);
 await applyQuota(port,0,reserve(),now);const repeated=now+3600000;
 expect(quotaDay(now,'America/Los_Angeles')).toBe(quotaDay(repeated,'America/Los_Angeles'));
 await expect(applyQuota(port,0,reserve(1,'llm',repeated),repeated)).rejects.toThrow('额度已用完');
});
it('configuration whitelists data and settlement canonicalizes usage order',async()=>{
 await applyQuota(port,0,{...config(),config:{...config().config,secret:'must-not-persist'}} as any,now);
 expect(JSON.stringify(map.get(QUOTA_CONFIG))).not.toContain('must-not-persist');
 await applyQuota(port,0,reserve(),now);
 const cmd:any={...reserve(),operation:'settle',day:'2026-12-09',status:'success',usage:{completion:2,prompt:3}};
 await applyQuota(port,0,cmd,now+1);await expect(applyQuota(port,0,{...cmd,usage:{prompt:3,completion:2}},now+2)).resolves.toMatchObject({execute:false});
});
it('bounded gzip transport works and rejects a decompression bomb before the quota authority',async()=>{
 const {env,run}=await encryptedSetup();await run(config());
 const json=(status:number,body:unknown)=>Response.json(body,{status});
 const make=async(body:unknown)=>new Request('https://worker/yiyu-quota',{method:'POST',headers:{'X-Client-Token':'shared-secret','X-User-Id':userId,'Content-Encoding':'gzip'},body:await new Response(new Blob([JSON.stringify(body)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()});
 const good=await handleYiyuQuota(await make({charId,ownerGeneration:0,command:reserve()}),env,json);
 expect(good.status).toBe(200);expect((await good.json() as any).data.execute).toBe(true);
 const bad=await handleYiyuQuota(await make({padding:'x'.repeat(100000)}),env,json);expect(bad.status).toBe(409);
 expect((await run({operation:'inspect'}) as any).used.llm).toBe(1);
});

it('connectBookings writes valid encrypted SDK entries for both space and quota, then reconnects',async()=>{
 const {env,ctx,upstream,rows}=await encryptedSetup();
 const {withYiyuJobs}=await import('./yiyuJobs');
 const command={operation:'connectBookings',generation:gen,name:'冰箱',description:'日常',zone:'Asia/Shanghai'};
 const connect=()=>withYiyuJobs(ctx,env,upstream,{userId,charId,ownerGeneration:0,command},now);
 await expect(connect()).resolves.toMatchObject({ready:true});
 expect(rows.get(quotaNamespace(charId))?.has(QUOTA_CONFIG)).toBe(true);
 expect(rows.get(quotaNamespace(charId))?.has('space-root-v1')).toBe(true);
 await expect(connect()).resolves.toMatchObject({ready:true});
});
