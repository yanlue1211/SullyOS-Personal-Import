import { beforeEach, expect, it, vi } from 'vitest';
import { DB, openDB } from './db';
import * as storage from '../features/yiyu/storage';
import { defaultDesign, YIYU_STORE, complete, result } from '../features/yiyu/schema';
import { applyCloudHistoryPage, cloudHistoryCursor, syncCloudHistory, type CloudHistoryScope, type CloudEventReceipt } from '../features/yiyu/cloudHistory';
import { pendingNotices, dismissNotice } from '../features/yiyu/activities';
import { loadCharacterContextRange } from './chatContextRange';
import { isVisibleChatMessage, isChatPreviewMessage } from './chatMessageVisibility';
import { formatMessageForPrompt } from './messageFormat';
import { applyCloudAction, initializeCloudSpace, cloudEvents, readCloudSpace } from '../features/yiyu/cloudState';
import { applyQuota, DEFAULT_BUDGET_LIMITS } from '../features/yiyu/quota';
const at=Date.parse('2026-12-09T12:00:00Z');
let scope:CloudHistoryScope;
const op=(n:number)=>`${at}:00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function event(n:number):CloudEventReceipt{return {seq:n,op:op(n),generation:'remote-gen',at:at+n,actor:'char',event:'在自己的一隅留下了：\n看见一朵花',notice:false,quotaDay:'2026-12-09',outcome:{action:'leave',items:[{id:'remote-item-'+n,type:'text'}]}};}
const page=(events:CloudEventReceipt[],more=false)=>({events,cursor:events.at(-1)?.seq||0,more});
beforeEach(async()=>{
 const db=await openDB(),tx=db.transaction([YIYU_STORE,'characters','messages','assets'],'readwrite'),done=complete(tx);
 for(const name of [YIYU_STORE,'characters','messages','assets'])tx.objectStore(name).clear();
 tx.objectStore('characters').put({id:'a',name:'角色A',contextRangePolicyVersion:1,contextRangeMode:'manual',contextLimit:200});await done;
 await storage.connect('a');const draft=await storage.saveDraft('a',defaultDesign);await storage.publish('a',1,draft.at);
 const clean=(await openDB()).transaction('messages','readwrite'),cleaned=complete(clean);clean.objectStore('messages').clear();await cleaned;
 scope={charId:'a',sourceId:'a'.repeat(64),ownerGeneration:0,localGeneration:(await storage.getSpace('a')).space!.generation};
});
it('one transaction backfills native silent history, activities and cursor, and concurrent replay writes them only once',async()=>{
 const p=page([event(1),event(2)]);const results=await Promise.all([applyCloudHistoryPage(scope,0,p),applyCloudHistoryPage(scope,0,p)]);
 expect(results.filter(r=>r.replayed)).toHaveLength(1);expect(await cloudHistoryCursor(scope)).toBe(2);
 const messages=await DB.getMessagesByCharId('a');expect(messages).toHaveLength(2);
 expect(messages.every(m=>!isVisibleChatMessage(m)&&!isChatPreviewMessage(m))).toBe(true);
 expect(formatMessageForPrompt(messages[0],'角色A','User')).toContain('看见一朵花');
 expect((await loadCharacterContextRange((await DB.getCharacter('a'))!)).messages.map(m=>m.id)).toEqual(messages.map(m=>m.id));
 expect(await pendingNotices()).toEqual([]);
});
it('User placements advance transport only and never inject their unread text or create notices',async()=>{
 const e={...event(1),actor:'user' as const,event:'',quotaDay:undefined,outcome:{action:'leave',items:[{id:'secret-id',type:'text'}]}};
 await applyCloudHistoryPage(scope,0,page([e]));expect(await DB.getMessagesByCharId('a')).toEqual([]);expect(await pendingNotices()).toEqual([]);expect(await cloudHistoryCursor(scope)).toBe(1);
 await expect(applyCloudHistoryPage(scope,1,page([{...event(2),outcome:{action:'browse',items:[{author:'user',text:'不能知道的内容'}]}}]))).rejects.toThrow('未发现');
 expect(await cloudHistoryCursor(scope)).toBe(1);
});
it('only an actual committed read produces the native User card; dismissed cards never return on replay',async()=>{
 const item=await storage.leave('a',{type:'text',title:'纸条',text:'User留下的内容',requestId:'u1'});
 const e:CloudEventReceipt={...event(1),event:'在自己的一隅实际打开并读到了：\nUser留下的内容',notice:true,outcome:{action:'read',items:[{id:item.id,type:'text',author:'user',title:item.title,text:item.text}]}};
 await applyCloudHistoryPage(scope,0,page([e]));const notices=await pendingNotices();expect(notices).toHaveLength(1);
 expect((await storage.getItem('a',item.id)).discoveredAt).toBe(e.at);await dismissNotice(notices[0].id);
 await applyCloudHistoryPage(scope,0,page([e]));expect(await pendingNotices()).toEqual([]);expect(await DB.getMessagesByCharId('a')).toHaveLength(1);
});
it('malformed, missing, reordered or oversized pages fail without advancing history or the cursor',async()=>{
 for(const bad of [page([event(2)]),{...page([event(1)]),cursor:2},page([event(1),{...event(2),op:op(1)}]),page([{...event(1),notice:true}])])await expect(applyCloudHistoryPage(scope,0,bad)).rejects.toThrow();
 await expect(applyCloudHistoryPage(scope,1,page([event(2)]))).rejects.toThrow('缺页');
 expect(await cloudHistoryCursor(scope)).toBe(0);expect(await DB.getMessagesByCharId('a')).toEqual([]);
});
it('an IndexedDB failure rolls back the activity, message and cursor together',async()=>{
 const original=IDBObjectStore.prototype.add;
 const fail=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){if(value?.metadata?.source==='yiyu')throw new DOMException('disk full','QuotaExceededError');return key===undefined?original.call(this,value):original.call(this,value,key);});
 try{await expect(applyCloudHistoryPage(scope,0,page([event(1)]))).rejects.toThrow('disk full');}finally{fail.mockRestore();}
 expect(await cloudHistoryCursor(scope)).toBe(0);expect(await storage.recentActivities('a')).toEqual([]);expect(await DB.getMessagesByCharId('a')).toEqual([]);
});
it('changing or deleting the local space while fetch is in flight stops backfill instead of reviving it',async()=>{
 await expect(syncCloudHistory(scope,async()=>{await storage.setEnabled('a',false);return page([event(1)]);})).rejects.toThrow('空间已变化');
 expect(await DB.getMessagesByCharId('a')).toEqual([]);
});
it('restored owner generations deduplicate the SAME past event by original delivery ID, without overwriting a renamed character',async()=>{
 await applyCloudHistoryPage(scope,0,page([event(1)]));const db=await openDB(),tx=db.transaction('characters','readwrite'),done=complete(tx);
 const char=await result<any>(tx.objectStore('characters').get('a'));tx.objectStore('characters').put({...char,name:'改名后'});await done;
 await applyCloudHistoryPage({...scope,ownerGeneration:1},0,page([event(1)]));expect(await DB.getMessagesByCharId('a')).toHaveLength(1);
});
it('a partial app restore can repair a missing native message while retaining an existing dismissed activity',async()=>{
 await applyCloudHistoryPage(scope,0,page([event(1)]));const db=await openDB(),tx=db.transaction(['messages','assets'],'readwrite'),done=complete(tx);tx.objectStore('messages').clear();tx.objectStore('assets').clear();await done;
 await applyCloudHistoryPage(scope,0,page([event(1)]));expect(await DB.getMessagesByCharId('a')).toHaveLength(1);expect(await storage.recentActivities('a')).toHaveLength(1);
});
it('large backlogs stop after three bounded pages and report continuation instead of reading all history',async()=>{
 const seen:number[]=[];const r=await syncCloudHistory(scope,async after=>{seen.push(after);return page([event(after+1)],true);});
 expect(seen).toEqual([0,1,2]);expect(r).toMatchObject({cursor:3,more:true,created:3});
});
it('cloud silent events enter the original extraction HTTP body while undiscovered User text stays absent',async()=>{
 const {extractMemoriesFromBuffer}=await import('./memoryPalace/extraction');
 await storage.leave('a',{type:'text',text:'用户还没被发现的独有正文',requestId:'secret'});
 await applyCloudHistoryPage(scope,0,page([event(1)]));
 const calls:any[]=[];const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async(_url,options)=>{calls.push(JSON.parse(String(options?.body)));return new Response(JSON.stringify({choices:[{message:{content:'[]'}}]}),{status:200});});
 try{
  await extractMemoriesFromBuffer(await DB.getMessagesByCharId('a',true),'a','角色A',{baseUrl:'https://memory.invalid/v1',apiKey:'fixture',model:'fixture'},undefined,'User');
  expect(JSON.stringify(calls)).toContain('看见一朵花');expect(JSON.stringify(calls)).not.toContain('用户还没被发现的独有正文');
 }finally{fetch.mockRestore();}
});
it('real cloud ledger output round-trips through native backfill without preloading User knowledge',async()=>{
 const map=new Map<string,unknown>(),generation='remote-gen';
 const port={get:async(k:string)=>structuredClone(map.get(k)),put:async(k:string,v:unknown)=>{map.set(k,structuredClone(v));},reserveActivity:async(id:string,fingerprint:string,generation:string)=>{
  const r:any=await applyQuota(port,0,{operation:'reserve',id,fingerprint,generation,kind:'activity'},at);return {day:r.day};
 }};
 await initializeCloudSpace(port,{charId:'a',ownerGeneration:0,generation,enabled:true,name:'冰箱',description:'日常',displayLimit:20,pinLimit:10});
 await applyQuota(port,0,{operation:'configure',expectedRevision:0,config:{generation,enabled:true,tzId:'Asia/Shanghai',limits:DEFAULT_BUDGET_LIMITS}},at);
 await applyCloudAction(port,{charId:'a',ownerGeneration:0,generation,actor:'user',id:op(1),at,input:{action:'leave',items:[{type:'text',text:'用户独有的未读正文'}]}});
 await applyCloudAction(port,{charId:'a',ownerGeneration:0,generation,actor:'char',id:op(2),at,input:{action:'browse'}});
 const remote=await cloudEvents(port,(await readCloudSpace(port,'a',0))!);
 await applyCloudHistoryPage(scope,0,remote);
 const messages=await DB.getMessagesByCharId('a');expect(messages).toHaveLength(1);expect(JSON.stringify(messages)).not.toContain('用户独有的未读正文');expect(await pendingNotices()).toEqual([]);
});
it('advances past explicit duplicate receipts without recording a life event',async()=>{
 const skipped={...event(1),event:'',outcome:{action:'leave',items:[],skippedDuplicates:1}};
 await expect(applyCloudHistoryPage(scope,0,page([{...skipped,outcome:{action:'leave',items:[]}}]))).rejects.toThrow();
 expect((await applyCloudHistoryPage(scope,0,page([skipped]))).created).toBe(0);
 expect(await cloudHistoryCursor(scope)).toBe(1);
 expect(await DB.getMessagesByCharId('a')).toEqual([]);
});
