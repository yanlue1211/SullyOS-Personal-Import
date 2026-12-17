import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from './db';
import {YIYU_STORE,complete,defaultDesign,result} from '../features/yiyu/schema';
import * as storage from '../features/yiyu/storage';
import {context,consume} from '../features/yiyu/bridge';
import {book,syncBooking,toggleBookings} from '../features/yiyu/background';
import {withYiyuJobs} from '../worker/amsg/src/yiyuJobs';
const h=vi.hoisted(()=>({rows:new Map(),schedule:vi.fn()}));
vi.mock('../worker/amsg/src/yiyuQuota',()=>({ownedYiyuPort:async()=>({
 get:async(k:string)=>structuredClone(h.rows.get(k)),put:async(k:string,v:unknown)=>{h.rows.set(k,structuredClone(v))}})}));
const char:any={id:'a',name:'角色A',customTimezoneEnabled:true,customTimezone:'Asia/Shanghai'};
const api:any={baseUrl:'https://example.test/v1',apiKey:'fake-key',model:'test'};
let now=Date.now();
const run=(command:any)=>withYiyuJobs({blockConcurrencyWhile:fn=>fn()},{AMSG_MASTER_KEY:'unused'},{} as any,
 {userId:'00000000-0000-4000-8000-000000000001',charId:'a',ownerGeneration:0,command},now) as Promise<any>;
vi.mock('./activeMsgClient',()=>({resolveChatMessagesForUpload:async(m:any)=>m,ActiveMsgClient:{
 getCronTriggerState:async()=>({supported:true,enabled:true}),scheduleBackgroundJob:h.schedule,
 yiyuCloudSession:async()=>({sourceId:'a'.repeat(64),ownerGeneration:0,assertCurrent:async()=>{},request:(_:string,c:any)=>run(c)})
}}));
beforeEach(async()=>{
 now=Date.now();h.rows.clear();h.schedule.mockReset();
 const db=await openDB(),tx=db.transaction([YIYU_STORE,'characters','messages','assets'],'readwrite'),done=complete(tx);
 for(const name of [YIYU_STORE,'characters','messages','assets'])tx.objectStore(name).clear();
 tx.objectStore('characters').put(char);await done;
 await storage.connect('a');const draft=await storage.saveDraft('a',defaultDesign);await storage.publish('a',1,draft.at);
 expect(await context('a')).not.toContain('action=book');
 await toggleBookings(char,true);
});
const state=async()=> (await storage.getSpace('a')).space!;
async function submit(){
 const sp=await state();
 const r=await consume('好<一隅>'+JSON.stringify({action:'book',spaceGeneration:sp.generation,idea:'晚霞',minutes:10})+'</一隅>','a','request');
 expect(r.text).toBe('好');expect(r.result).toMatchObject({action:'book'});
 await book(char,sp,api,'request',10,'晚霞',[{role:'system',content:'角色资料'}]);
 const p=(await state()).background!.pending!;
 expect(h.schedule).toHaveBeenCalledWith(expect.objectContaining({kind:'yiyu-activity',uuid:p.id,dueAt:new Date(p.due).toISOString(),credRow:expect.objectContaining({credId:'char:a/yiyu'})}));
 expect(JSON.stringify([...h.rows])).not.toContain('fake-key');
 return p;
}
it('预约、同日扣额、静默补收、重复补收与前台共用上限',async()=>{
 await storage.setLimit('a',1);
 const p=await submit(),id=p.id;
 await expect(storage.reserveCall('a',p.day,'test')).rejects.toThrow('额度');
 now=p.due;expect((await run({operation:'claim',id})).execute).toBe(true);
 await run({operation:'complete',id,action:{action:'leave',items:[{type:'text',text:'晚霞'}]},usage:{prompt:8}});
 await Promise.all([syncBooking('a'),syncBooking('a')]);
 expect((await state()).background?.pending).toBeUndefined();
 const rows=await storage.transact('a',false,s=>result<any[]>(s.getAll()));
 expect(rows.filter(x=>x.kind==='item'&&x.text==='晚霞')).toHaveLength(1);
 expect(rows.filter(x=>x.activityDay===p.day)).toHaveLength(1);
 expect(rows.find(x=>x.id===p.call)).toMatchObject({status:'success',usage:{prompt:8}});
});
it('取消后到点不调用，允许关闭角色再接入',async()=>{
 const p=await submit();await expect(storage.setEnabled('a',false)).rejects.toThrow('预约');
 await syncBooking('a',true);now=p.due;
 expect((await run({operation:'claim',id:p.id})).execute).toBe(false);
 await storage.setEnabled('a',false);expect((await state()).background).toBeUndefined();
 await storage.setEnabled('a',true);await toggleBookings(char,true);expect(await context('a')).toContain('action=book');
});
it('跨日迟到不占第二天的预算',async()=>{
 const p=await submit();now=p.due+86400000;
 expect((await run({operation:'claim',id:p.id})).execute).toBe(false);
 await syncBooking('a');expect((await state()).background?.pending).toBeUndefined();
});

it('后台预约真实涂鸦经过权威作品回执静默补收，笔迹不进入生活记录',async()=>{
 const p=await submit();now=p.due;
 expect((await run({operation:'claim',id:p.id})).execute).toBe(true);
 const drawing=[{color:'#789477',width:3,points:[[20,20],[80,80]]}];
 await run({operation:'complete',id:p.id,action:{action:'leave',items:[{type:'doodle',text:'初雪小狗',drawing}]}});
 await Promise.all([syncBooking('a'),syncBooking('a')]);
 const rows=await storage.transact('a',false,s=>result<any[]>(s.getAll()));
 expect(rows.filter(x=>x.kind==='item'&&x.text==='初雪小狗')).toEqual([expect.objectContaining({type:'doodle',drawing})]);
 expect(rows.find(x=>x.kind==='activity'&&x.text.includes('初雪小狗'))?.text).not.toContain('789477');
});
