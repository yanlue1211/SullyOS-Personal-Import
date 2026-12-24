import { beforeEach, expect, it } from 'vitest';
import { applyCloudAction, cloudEvents, cloudHash, cloudItem, cloudList, configureCloudSpace, initializeCloudSpace, readCloudSpace, type CloudSpacePort } from '../features/yiyu/cloudState';
import { applyQuota, DEFAULT_BUDGET_LIMITS } from '../features/yiyu/quota';
const now=Date.parse('2026-12-09T12:00:00Z'),charId='cloud-char',generation='space-1';
const settings={charId,ownerGeneration:0,generation,enabled:true,name:'小屋',description:'自己的空间',displayLimit:2,pinLimit:1};
const id=(n:number)=>`${now}:00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let data:Map<string,unknown>,writes:string[],reads:string[];
let failAt=0,ack=false;
const port:CloudSpacePort={get:async k=>{reads.push(k);return structuredClone(data.get(k));},put:async(k,v)=>{
 writes.push(k);if(writes.length===failAt&&!ack)throw Error('write interrupted');
 data.set(k,structuredClone(v));if(writes.length===failAt&&ack)throw Error('ack lost');
},reserveActivity:async(request,fingerprint,gen)=>{
 const r:any=await applyQuota(port,0,{operation:'reserve',id:request,fingerprint,generation:gen,kind:'activity'},now);return {day:r.day};
}};
const root=async()=> (await readCloudSpace(port,charId,0))!;
const action=(n:number,input:any,actor:'char'|'user'='char',gen=generation)=>applyCloudAction(port,{charId,ownerGeneration:0,generation:gen,actor,id:id(n),input,at:now});
const leave=(n:number,text='生活记录'+n,actor:'char'|'user'='char')=>action(n,{action:'leave',items:[{type:'text',text}]},actor);
const itemId=(n:number)=>'item:'+id(n)+':0';
beforeEach(async()=>{
 data=new Map();writes=[];reads=[];failAt=0;ack=false;
 await initializeCloudSpace(port,settings);
 await applyQuota(port,0,{operation:'configure',expectedRevision:0,config:{generation,enabled:true,tzId:'Asia/Shanghai',limits:{...DEFAULT_BUDGET_LIMITS,activity:200}}},now);
 writes=[];reads=[];
});
it('does not reveal User text through lists, detail, search, logs or preloading; explicit read alone discovers it',async()=>{
 await leave(1,'独有秘密', 'user');
 expect(JSON.stringify(await cloudList(port,await root(),'char'))).not.toContain('独有秘密');
 expect(JSON.stringify(await cloudItem(port,await root(),itemId(1),'char'))).not.toContain('独有秘密');
 expect((await cloudList(port,await root(),'char',{query:'独有秘密'})).items).toEqual([]);
 const browse=await action(2,{action:'browse'});expect(browse.notice).toBe(false);expect(browse.event).not.toContain('独有秘密');
 expect((await cloudEvents(port,await root())).events[0].event).toBe('');
 const seen=await action(3,{action:'read',ids:[itemId(1)]});expect(seen.notice).toBe(true);expect(seen.event).toContain('独有秘密');
 expect(await cloudItem(port,await root(),itemId(1),'char')).toMatchObject({text:'独有秘密',discoveredAt:now});
 expect((await action(3,{action:'read',ids:[itemId(1)]})).replayed).toBe(true);
});
it('preserves committed content across every interrupted mutation write and lost acknowledgement',async()=>{
 await leave(1);const snapshot=structuredClone(data);
 await action(2,{action:'pin',id:itemId(1)});
 data=structuredClone(snapshot);writes=[];await action(2,{action:'pin',id:itemId(1)});const total=writes.length;
 for(const lostAck of [false,true])for(let stop=1;stop<=total;stop++){
  data=structuredClone(snapshot);writes=[];failAt=stop;ack=lostAck;
  await expect(action(2,{action:'pin',id:itemId(1)})).rejects.toThrow();failAt=0;
  const visible:any=await cloudItem(port,await root(),itemId(1),'user');
  expect(visible.pinned).toBe(lostAck&&stop===total);
  const replay=await action(2,{action:'pin',id:itemId(1)});
  expect(replay.replayed).toBe(lostAck&&stop===total);
  expect(await cloudItem(port,await root(),itemId(1),'user')).toMatchObject({pinned:true,text:'生活记录1'});
  expect((await cloudEvents(port,await root())).events).toHaveLength(2);
  expect((await applyQuota(port,0,{operation:'inspect'},now) as any).used.activity).toBe(2);
 }
});
it('an orphaned sequence reused by another operation cannot expose its item or lose a prior committed version',async()=>{
 await leave(1);const initial=structuredClone(data);
 writes=[];await action(2,{action:'pin',id:itemId(1)});const total=writes.length;
 data=structuredClone(initial);writes=[];failAt=total;ack=false;
 await expect(action(2,{action:'pin',id:itemId(1)})).rejects.toThrow();failAt=0;
 await leave(3,'另一件');
 expect(await cloudItem(port,await root(),itemId(1),'user')).toMatchObject({pinned:false});
 await action(2,{action:'pin',id:itemId(1)});
 expect(await cloudItem(port,await root(),itemId(1),'user')).toMatchObject({pinned:true});
 expect((await cloudEvents(port,await root())).events.map(e=>e.op)).toEqual([id(1),id(3),id(2)]);
});
it('partial creation stays invisible; later creation and replay retain distinct stable IDs and exact history',async()=>{
 writes=[];await leave(1);const total=writes.length;data=new Map();await initializeCloudSpace(port,settings);
 await applyQuota(port,0,{operation:'configure',expectedRevision:0,config:{generation,enabled:true,tzId:'Asia/Shanghai',limits:DEFAULT_BUDGET_LIMITS}},now);
 writes=[];failAt=total;await expect(leave(1)).rejects.toThrow();failAt=0;
 expect((await cloudList(port,await root(),'user')).items).toEqual([]);
 await expect(cloudItem(port,await root(),itemId(1),'user')).rejects.toThrow('不存在');
 await leave(2);await leave(1);expect((await root()).itemCount).toBe(2);
 expect((await cloudList(port,await root(),'user')).items.map(i=>i.id)).toEqual([itemId(1),itemId(2)]);
});
it('every partial batch/autoarchive commit preserves the old view and recovers all five items exactly once',async()=>{
 await leave(1);await leave(2);const snapshot=structuredClone(data);
 const input={action:'leave',items:Array.from({length:5},(_,n)=>({type:'text',text:'新增'+n}))};
 writes=[];await action(3,input);const total=writes.length;
 for(const lostAck of [false,true])for(let stop=1;stop<=total;stop++){
  data=structuredClone(snapshot);writes=[];failAt=stop;ack=lostAck;
  await expect(action(3,input)).rejects.toThrow();failAt=0;
  const published=lostAck&&stop===total;
  expect((await root()).itemCount).toBe(published?7:2);
  expect((await cloudList(port,await root(),'user')).items.map(i=>i.text)).toEqual(published?['新增4','新增3']:['生活记录2','生活记录1']);
  await action(3,input);expect((await root()).itemCount).toBe(7);
  expect((await cloudEvents(port,await root())).events).toHaveLength(3);
  expect((await cloudList(port,await root(),'user',{view:'history'})).items).toHaveLength(5);
 }
});
it('a failed explicit read never discovers User content or publishes a notice until its root commits',async()=>{
 await leave(1,'只在打开后知道','user');const snapshot=structuredClone(data);
 const input={action:'read',ids:[itemId(1)]};writes=[];await action(2,input);const total=writes.length;
 for(let stop=1;stop<=total;stop++){
  data=structuredClone(snapshot);writes=[];failAt=stop;ack=false;
  await expect(action(2,input)).rejects.toThrow();failAt=0;
  expect(JSON.stringify(await cloudItem(port,await root(),itemId(1),'char'))).not.toContain('只在打开后知道');
  expect((await cloudEvents(port,await root())).events.some(e=>e.notice)).toBe(false);
  expect(await action(2,input)).toMatchObject({notice:true,replayed:false});
 }
});
it('bounded current contents, pin limits and paged history survive many additions without all-history reads',async()=>{
 await leave(1);await action(2,{action:'pin',id:itemId(1)});
 for(let n=3;n<70;n++)await leave(n,'记录'+n);
 expect((await root()).current).toHaveLength(3);
 await expect(action(80,{action:'pin',id:itemId(69)})).rejects.toThrow('已满');
 reads=[];let page=await cloudList(port,await root(),'user',{view:'history'});
 expect(page.items).toHaveLength(18);expect(page.cursor).toBe(48);expect(reads.length).toBeLessThan(50);
 const ids=new Set(page.items.map(i=>i.id));while(page.cursor!==undefined){page=await cloudList(port,await root(),'user',{view:'history',cursor:page.cursor});for(const i of page.items){expect(ids.has(i.id)).toBe(false);ids.add(i.id);}}
 expect(ids.size).toBe(65);expect(ids.has(itemId(1))).toBe(false);
});
it('close/reopen fences stale work, preserves history, and allows a committed replay without new charges',async()=>{
 await leave(1);await configureCloudSpace(port,charId,0,(await root()).revision,{...settings,generation:'closed',enabled:false});
 await expect(leave(2)).rejects.toThrow('关闭');expect((await leave(1)).replayed).toBe(true);
 await configureCloudSpace(port,charId,0,(await root()).revision,{...settings,generation:'reopened'});
 await expect(leave(2)).rejects.toThrow('过期');expect((await root()).itemCount).toBe(1);
 await expect(initializeCloudSpace(port,settings)).rejects.toThrow('不能');
 await expect(initializeCloudSpace(port,{...settings,generation:123} as any)).rejects.toThrow('设置无效');
 await expect(readCloudSpace(port,'different-char',0)).rejects.toThrow('状态异常');
 await expect(action(1,{action:'leave',items:[{type:'text',text:'改写'}]})).rejects.toThrow('不能修改');
});
it('User cannot use the cloud action channel to change character state or reveal private favorites',async()=>{
 await leave(1);await expect(action(2,{action:'collect',id:itemId(1)},'user')).rejects.toThrow('私人收藏');
 await leave(3,'未知','user');await expect(action(4,{action:'collect',id:itemId(3)})).rejects.toThrow('尚未读过');
 expect(JSON.stringify(await cloudEvents(port,await root()))).not.toContain('userFavorited');
});
it('event pages preserve cursors and strip raw actions; oversized input is rejected before writing contents',async()=>{
 for(let n=1;n<=23;n++)await leave(n);
 let events=await cloudEvents(port,await root());expect(events.events).toHaveLength(20);expect(events.more).toBe(true);
 expect(events.events[0]).not.toHaveProperty('action');expect(events.events[0]).not.toHaveProperty('fingerprint');
 events=await cloudEvents(port,await root(),events.cursor);expect(events.events).toHaveLength(3);expect(events.more).toBe(false);
 await expect(leave(30,'x'.repeat(16001))).rejects.toThrow('格式');
 const hash=await cloudHash(itemId(1));data.set('space-item:'+hash,{version:99});
 await expect(cloudItem(port,await root(),itemId(1),'user')).rejects.toThrow('版本损坏');
});
it('deduplicates char notes across requests and within a batch without changing replay identity',async()=>{
 await leave(1,'第一张');
 const input={action:'leave',items:[' 第一张 ','第二张','第二张'].map(text=>({type:'text',text}))};
 const op=await action(2,input);
 expect(op.outcome.items).toEqual([{id:'item:'+id(2)+':1',type:'text'}]);
 expect(op.event).not.toContain('第一张');
 expect((await action(2,input)).replayed).toBe(true);
 await expect(leave(2,'第二张')).rejects.toThrow('修改内容');
 expect(await leave(3,'第二张')).toMatchObject({event:'',outcome:{skippedDuplicates:1,items:[]}});
 await leave(4,'第二张','user');
 expect((await root()).itemCount).toBe(3);
});

it('keeps validated doodle strokes in durable items without exposing them in character context or history',async()=>{
 const drawing=[{color:'#789477',width:3,points:[[20,20],[80,80]]}];
 const op=await action(1,{action:'leave',items:[{type:'doodle',text:'雪地里的小狗',drawing}]});
 expect(op.notice).toBe(false);expect(op.event).toContain('画了一张涂鸦');
 expect(op.event).not.toContain('789477');
 expect(await cloudItem(port,await root(),itemId(1),'user')).toMatchObject({drawing});
 expect(await cloudItem(port,await root(),itemId(1),'char')).toMatchObject({hasDrawing:true});
 expect(JSON.stringify(await cloudList(port,await root(),'char'))).not.toContain('789477');
 expect(JSON.stringify(await cloudEvents(port,await root()))).not.toContain('789477');
 await expect(action(2,{action:'leave',items:[{type:'doodle',text:'坏笔迹',drawing:[{color:'#789477',width:3,points:[[300,0]]}]}]})).rejects.toThrow('格式');
 expect((await root()).head).toBe(1);
});

it('supports negotiated static drawing and caption without exposing SVG in cloud context',async()=>{
 const drawing={svg:"<svg viewBox='0 0 100 150'><defs><linearGradient id='sky'><stop offset='0' stop-color='#fff'/><stop offset='1' stop-color='#aabbee'/></linearGradient></defs><rect width='100' height='150' fill='url(#sky)'/></svg>"};
 const note={type:'doodle',text:'完整天空原画详细说明',caption:'把天色留下来。',drawing};
 const op=await action(1,{action:'leave',items:[note]});
 expect(op.event).toContain(note.text);
 expect(op.event).not.toContain('linearGradient');
 expect(await cloudItem(port,await root(),itemId(1),'user')).toMatchObject(note);
 expect(await cloudItem(port,await root(),itemId(1),'char')).toMatchObject({hasDrawing:true,text:note.text});
 expect(JSON.stringify(await cloudList(port,await root(),'char'))).not.toContain('linearGradient');
 await expect(action(2,{action:'leave',items:[{...note,drawing:{svg:"<svg viewBox='0 0 100 100'><image href='https://bad.invalid'/></svg>"}}]})).rejects.toThrow();
 expect((await root()).head).toBe(1);
});
