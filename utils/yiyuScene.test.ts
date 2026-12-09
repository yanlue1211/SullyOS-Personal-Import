import { beforeEach, it, expect, vi } from 'vitest';
import { openDB, DB } from './db';
import * as S from '../features/yiyu/storage';
import { complete, defaultDesign, YIYU_STORE } from '../features/yiyu/schema';
import { sceneContext, consumeScene } from '../features/yiyu/scene';
import { pendingNotices } from '../features/yiyu/activities';
const actors = [{id:'a',name:'A'},{id:'b',name:'B'}];
beforeEach(async()=>{
 const db=await openDB(),tx=db.transaction(['characters',YIYU_STORE,'messages'],'readwrite'),done=complete(tx);
 for(const n of ['characters',YIYU_STORE,'messages'])tx.objectStore(n).clear();
 for(const actor of actors)tx.objectStore('characters').put(actor);
 await done;
 for(const actor of actors){await S.connect(actor.id);const d=await S.saveDraft(actor.id,defaultDesign);await S.publish(actor.id,1,d.at);}
  // Ignore completed setup history when asserting the subsequent activity delta.
  const reset = (await openDB()).transaction("messages", "readwrite"), resetDone = complete(reset);
  reset.objectStore("messages").clear();
  await resetDone;
});
const tag=(v:unknown)=>'<一隅>'+JSON.stringify(v)+'</一隅>';
it('真实参与者独立提供空间信息，未读User正文和他人私藏不进场景',async()=>{
 await S.leave('a',{type:'text',text:'未知留言正文',requestId:'user'});
 const prompt=await sceneContext(actors,true);
 expect(prompt).toContain('charId="a"');expect(prompt).toContain('charId="b"');expect(prompt).not.toContain('未知留言正文');
 await S.setEnabled('b',false);
 expect(await sceneContext(actors,true)).not.toContain('charId="b"');
 expect(await sceneContext(actors,false)).toBe('');
});
it('多人动作明确归属并沿原事务写静默历史，回放不重复',async()=>{
 const generation=(await S.getSpace('b')).space!.generation;
 const raw='继续日常剧情'+tag({charId:'b',spaceGeneration:generation,action:'leave',items:[{type:'text',text:'B的日常'}]});
 const a=await consumeScene(raw,actors,'story:1',true);
 expect(a.text).toBe('继续日常剧情');expect('charId' in a&&a.charId).toBe('b');
 await consumeScene(raw,actors,'story:1',true);
 expect((await S.list('a')).items).toEqual([]);expect((await S.list('b')).items).toHaveLength(1);
 const rows=(await DB.getMessagesByCharId('b')).filter(m=>m.content.includes('B的日常'));
 expect(rows).toHaveLength(1);expect(rows[0].metadata?.source).toBe('yiyu');expect(await pendingNotices()).toEqual([]);
});
it('虚构、重掷、陌生角色、归属不明均不产生真实空间动作',async()=>{
 const generation=(await S.getSpace('a')).space!.generation;
 const base={spaceGeneration:generation,action:'leave',items:[{type:'text',text:'不能发生'}]};
 const failure=vi.fn();
 expect((await consumeScene('普通剧情'+tag({...base,charId:'a'}),actors,'fiction',false)).text).toBe('普通剧情');
 await consumeScene(tag(base),actors,'ambiguous',true,failure);
 await consumeScene(tag({...base,charId:'other'}),actors,'foreign',true,failure);
 expect(failure).toHaveBeenCalledTimes(2);expect((await S.list('a')).items).toEqual([]);
});
it('单人可省charId；只有真实read成功后才出现User知情卡',async()=>{
 const item=await S.leave('a',{type:'photo',text:'窗台的花',requestId:'u'});
 const spaceGeneration=(await S.getSpace('a')).space!.generation;
 await consumeScene(tag({spaceGeneration,action:'browse'}),[actors[0]],'browse',true);
 expect(await pendingNotices()).toEqual([]);
 const read=await consumeScene(tag({spaceGeneration,action:'read',ids:[item.id]}),[actors[0]],'read',true);
 expect(read.text).toBe('');expect(await pendingNotices()).toHaveLength(1);
 await S.setEnabled('a',false);await S.setEnabled('a',true);
 const failed=vi.fn();await consumeScene(tag({spaceGeneration,action:'leave',items:[{type:'text',text:'旧授权'}]}),[actors[0]],'stale',true,failed);
 expect(failed).toHaveBeenCalledWith('空间活动授权已过期');expect((await S.list('a')).items).toHaveLength(1);
});
it('草稿不记经历，发布/装修/回退同事务产生静默历史，失败不发布也不重复',async()=>{
 const snap=await S.getSpace('a');
 const draft=await S.saveDraft('a',{...defaultDesign,name:'新布置',description:'浅色的窗台，收着零碎日常。'});
 expect(await DB.getMessagesByCharId('a')).toEqual([]);
 const add=IDBObjectStore.prototype.add;
 const failure=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args:any[]){
   if(this.name==='messages')throw Error('history full');return add.apply(this,args as any);
 });
 await expect(S.publish('a',snap.space!.revision,draft.at)).rejects.toThrow('history full');
 expect((await S.getSpace('a')).space!.current).toBe(snap.space!.current);
 expect((await S.getSpace('a')).draft!.at).toBe(draft.at);
 failure.mockRestore();
 await S.publish('a',snap.space!.revision,draft.at);
 await expect(S.publish('a',snap.space!.revision,draft.at)).rejects.toThrow('重新预览');
 const next=await S.getSpace('a');await S.rollback('a',snap.version!.id,next.space!.revision);
 const rows=await DB.getMessagesByCharId('a');expect(rows).toHaveLength(2);
 expect(rows.map(m=>m.content).join()).toContain('新布置');expect(rows[1].content).toContain('已恢复此前的布置');
 expect(rows.every(m=>m.metadata?.source==='yiyu')).toBe(true);
 expect(rows.map(m=>m.content).join()).not.toMatch(/const |querySelector|API|模型|代码/);
 expect(await pendingNotices()).toEqual([]);
});
