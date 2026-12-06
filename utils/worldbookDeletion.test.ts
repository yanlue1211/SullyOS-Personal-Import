import {afterEach,expect,it,vi} from 'vitest';
import {DB,openDB} from './db';
import {ContextBuilder} from './context';
import {parseStandardWorldbook,toMountedWorldbook,buildWorldbookCatalog} from './worldbook';
import {newGlobalWorldbook,reconcileWorldbookMounts} from './worldbookScope';
import {dedupeTheaterWorldbooks} from './storyTheater';
import {collectDetachedWorldbooks,isWorldbookDeleted,publishWorldbookDeletions,WORLDBOOK_DELETIONS_KEY} from './worldbookDeletion';
import {buildFirePack} from './activeMsgClient';
import type {CharacterProfile,Worldbook,StoryTheaterEntry} from '../types';
const wb=(id:string,extra:Partial<Worldbook>={}):Worldbook=>({id,title:'同名词条',category:'旧版',content:`PAYLOAD_${id}`,constant:true,createdAt:1,updatedAt:1,...extra});
const char=(id:string,books:Worldbook[]=[]):CharacterProfile=>({id,name:id,avatar:'',systemPrompt:'角色',memories:[],timeAwarenessEnabled:false,mountedWorldbooks:books.map(toMountedWorldbook)} as unknown as CharacterProfile);
const user={name:'U',avatar:'',bio:''};
afterEach(()=>vi.restoreAllMocks());
it('native and standard imports use fresh IDs; whole-book deletion excludes all 19 native entries without touching other books',async()=>{
 const entries=Object.fromEntries(Array.from({length:19},(_,i)=>[i,{uid:i,comment:`旧版${i}`,content:`OLD_NATIVE_${i}`,constant:true,disable:true}]));
 const imported=parseStandardWorldbook(JSON.stringify({format:'sullyos-worldbook',version:1,worldbook:{entries}}),'旧版测试').map(newGlobalWorldbook);
 const ordinary=parseStandardWorldbook(JSON.stringify({entries}),'个人书');
 expect(imported).toHaveLength(19);expect(ordinary).toHaveLength(19);
 expect(imported.every(b=>b.scope==='global'&&!b.globalEnabled)).toBe(true);
 expect(new Set([...imported,...ordinary].map(b=>b.id)).size).toBe(38);
 for(const book of imported)await DB.saveWorldbook(book);
 const keep=wb('batch-keep'),local=wb('batch-embedded');await DB.saveWorldbook(keep);
 await DB.saveCharacter(char('batch',[keep,local]));
 await DB.mutateWorldbooks(imported.map(b=>b.id),{globalEnabled:true,disable:false});
 const staleLibrary=await DB.getAllWorldbooks();const stale=(await DB.getCharacter('batch'))!;
 const pkg=buildWorldbookCatalog(staleLibrary).packages.find(p=>p.category==='旧版测试')!;
 await DB.mutateWorldbooks(pkg.books.map(b=>b.id),null);
 const clean=(await DB.getCharacter('batch'))!;
 expect(clean.mountedWorldbooks?.map(b=>b.id)).toEqual([keep.id,local.id]);
 const remount=reconcileWorldbookMounts({...clean,description:'任务完成'},staleLibrary);
 await DB.saveCharacter({...remount,mountedWorldbooks:stale.mountedWorldbooks});
 const saved=(await DB.getCharacter('batch'))!;
 expect(saved.description).toBe('任务完成');expect(saved.mountedWorldbooks?.map(b=>b.id)).toEqual([keep.id,local.id]);
 expect(dedupeTheaterWorldbooks([stale]).some(b=>imported.some(x=>x.id===b.id))).toBe(false);
});
for(const scope of ['global','personal'] as const)it(`${scope}: stale snapshot save, new read, and repeated removal never resurrect; same-title different-ID embedded book stays`,async()=>{
 const dead=wb(`${scope}-dead`,{scope,globalEnabled:scope==='global'}),keep=wb(`${scope}-keep`);
 await DB.saveWorldbook(dead);const stale=char(`${scope}-char`,[dead,keep]);await DB.saveCharacter(stale);
 await DB.mutateWorldbooks([dead.id],null);await DB.saveCharacter({...stale,description:'new profile'});
 expect((await DB.getCharacter(stale.id))?.mountedWorldbooks?.map(b=>b.id)).toEqual([keep.id]);
 expect((await DB.getCharacter(stale.id))?.description).toBe('new profile');
 await DB.mutateWorldbooks([dead.id],null);
 expect((await DB.getAllWorldbooks()).some(b=>b.id===dead.id)).toBe(false);
 expect((await DB.getAllCharacters()).find(c=>c.id===stale.id)?.mountedWorldbooks?.map(b=>b.id)).toEqual([keep.id]);
});
it('both transaction orderings of deletion and character save end without deleted mounts, preserving profile writes',async()=>{
 for(const deleteFirst of [true,false]){
  const dead=wb(`race-${deleteFirst}`);await DB.saveWorldbook(dead);const stale=char(`race-char-${deleteFirst}`,[dead]);await DB.saveCharacter(stale);
  const write=()=>DB.saveCharacter({...stale,description:'async task result'}),remove=()=>DB.mutateWorldbooks([dead.id],null);
  await Promise.all(deleteFirst?[remove(),write()]:[write(),remove()]);
  const saved=(await DB.getCharacter(stale.id))!;expect(saved.mountedWorldbooks).toEqual([]);expect(saved.description).toBe('async task result');
 }
});
it('deleted content is absent from assembled private/date/call requests, group and theater messages, and actual proactive fire pack',async()=>{
 const dead=wb('requests-dead'),keep=wb('requests-keep');await DB.saveWorldbook(dead);const stale=char('requests-char',[dead,keep]);await DB.saveCharacter(stale);await DB.mutateWorldbooks([dead.id],null);
 for(const scene of ['chat.private','offline.date','offline.call'] as const){
  const result=await ContextBuilder.buildCharacterContext({scene,char:stale,user,history:[]});
  expect(JSON.stringify(result.messages)).not.toContain(dead.content);expect(JSON.stringify(result.messages)).toContain(keep.content);
 }
 const render=(slots:{before:string;after:string})=>[{role:'system' as const,content:slots.before+slots.after}];
 const group=ContextBuilder.buildGroupWorldbookRequest({members:[stale],user,history:[],scene:'group.groupChat',render});
 const theater=ContextBuilder.buildWorldbookRequest({books:stale.mountedWorldbooks!,charName:stale.name,userName:user.name,history:[],scene:'apps.storyTheater',render});
 for(const messages of [group,theater]){expect(JSON.stringify(messages)).not.toContain(dead.content);expect(JSON.stringify(messages)).toContain(keep.content);}
 const pack=await buildFirePack(stale,user,[],{weatherEnabled:false,newsEnabled:false} as any,{all:[],categories:[]});
 expect(JSON.stringify(pack)).not.toContain(dead.content);expect(JSON.stringify(pack)).toContain(keep.content);
});
it('deletion atomically removes theater selections and stale theater settings cannot re-add IDs',async()=>{
 const dead=wb('story-dead'),keep=wb('story-keep');await DB.saveWorldbook(dead);
 const entry={id:'deletion-story',updatedAt:1,selectedWorldbookIds:[dead.id,keep.id]} as StoryTheaterEntry;
 await DB.saveStoryTheater(entry);await DB.mutateWorldbooks([dead.id],null);
 expect((await DB.getStoryTheaters()).find(s=>s.id===entry.id)?.selectedWorldbookIds).toEqual([keep.id]);
 await DB.saveStoryTheater(entry);
 expect((await DB.getStoryTheaters()).find(s=>s.id===entry.id)?.selectedWorldbookIds).toEqual([keep.id]);
});
it('transaction failure rolls back library, mounts, selections and deletion intent',async()=>{
 const dead=wb('rollback-dead');await DB.saveWorldbook(dead);await DB.saveCharacter(char('rollback-char',[dead]));
 const original=IDBObjectStore.prototype.put;
 vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:any[]){const result=original.apply(this,args as any);if(this.name==='characters')result.addEventListener('success',()=>this.transaction.abort());return result;});
 await expect(DB.mutateWorldbooks([dead.id],null)).rejects.toBeTruthy();
 expect(isWorldbookDeleted(dead.id)).toBe(false);
 expect((await DB.getAllWorldbooks()).some(b=>b.id===dead.id)).toBe(true);
 expect((await DB.getCharacter('rollback-char'))?.mountedWorldbooks?.map(b=>b.id)).toContain(dead.id);
});
it('rehydrating guard blocks old snapshots even when synchronous mirror was lost',async()=>{
 const dead=wb('restart-dead');await DB.saveWorldbook(dead);const stale=char('restart-char',[dead]);await DB.saveCharacter(stale);await DB.mutateWorldbooks([dead.id],null);
 publishWorldbookDeletions(new Set());
 const result=await ContextBuilder.buildCharacterContext({scene:'chat.private',char:stale,user,history:[]});
 expect(JSON.stringify(result.messages)).not.toContain(dead.content);
 await DB.saveCharacter(stale);expect((await DB.getCharacter(stale.id))?.mountedWorldbooks).toEqual([]);
});
it('explicit same-ID import restores only that ID and old full backup remains restorable',async()=>{
 const restored=wb('restore-dead'),other=wb('restore-other');await DB.saveWorldbook(restored);await DB.saveCharacter(char('restore-char',[restored]));
 const backup=JSON.parse(JSON.stringify(await DB.exportFullData()));
 await DB.mutateWorldbooks([restored.id,other.id],null);await DB.saveWorldbook(restored);
 expect(isWorldbookDeleted(restored.id)).toBe(false);expect(isWorldbookDeleted(other.id)).toBe(true);
 await DB.mutateWorldbooks([restored.id],null);await DB.importFullData(backup,{});
 expect((await DB.getCharacter('restore-char'))?.mountedWorldbooks?.map(b=>b.id)).toContain(restored.id);
 expect(isWorldbookDeleted(restored.id)).toBe(false);
});
it('historical detached books are only listed; user-confirmed exact-ID removal protects unrelated embedded books and library namesakes',async()=>{
 const detached=wb('legacy-detached'),embedded=wb('legacy-valid',{category:'角色卡设定'}),libraryBook=wb('legacy-library');
 await DB.saveWorldbook(libraryBook);await DB.saveCharacter(char('legacy-char',[detached,embedded,libraryBook]));
 const groups=collectDetachedWorldbooks(await DB.getAllCharacters(),await DB.getAllWorldbooks());
 const selected=groups.find(g=>g.ids.has(detached.id))!;expect(selected.ids.has(libraryBook.id)).toBe(false);
 expect((await DB.getCharacter('legacy-char'))?.mountedWorldbooks).toHaveLength(3);
 await DB.mutateWorldbooks([...selected.ids],null);
 expect((await DB.getCharacter('legacy-char'))?.mountedWorldbooks?.map(b=>b.id)).toEqual([embedded.id,libraryBook.id]);
});
it('localStorage unavailable does not prevent transaction-level protection',async()=>{
 const dead=wb('blocked-storage');await DB.saveWorldbook(dead);const stale=char('blocked-storage-char',[dead]);await DB.saveCharacter(stale);
 vi.spyOn(localStorage,'getItem').mockImplementation(()=>{throw new Error('blocked');});vi.spyOn(localStorage,'setItem').mockImplementation(()=>{throw new Error('blocked');});
 await DB.mutateWorldbooks([dead.id],null);await DB.saveCharacter(stale);expect((await DB.getCharacter(stale.id))?.mountedWorldbooks).toEqual([]);
});

it('a readable stale mirror with quota-failed writes cannot undo the authoritative deletion filter',async()=>{
 const dead=wb('quota-mirror');await DB.saveWorldbook(dead);const stale=char('quota-mirror-char',[dead]);await DB.saveCharacter(stale);
 vi.spyOn(localStorage,'setItem').mockImplementation(()=>{throw new DOMException('full','QuotaExceededError');});
 await DB.mutateWorldbooks([dead.id],null);
 expect(isWorldbookDeleted(dead.id)).toBe(true);
 const result=await ContextBuilder.buildCharacterContext({scene:'chat.private',char:stale,user,history:[]});
 expect(JSON.stringify(result.messages)).not.toContain(dead.content);
 await DB.saveCharacter(stale);expect((await DB.getCharacter(stale.id))?.mountedWorldbooks).toEqual([]);
});
