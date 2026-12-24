import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { toMountedWorldbook, isWorldbookEntryActive } from './worldbook';
import type { CharacterProfile, Worldbook } from '../types';
const book = (id: string, category = '同组'): Worldbook => ({ id, title: id, content: '内容', category, createdAt: 1, updatedAt: 1, key: ['月亮'], keysecondary: ['海边'], constant: false, selective: true, selectiveLogic: 3 });
const char = (id: string, books: Worldbook[]): CharacterProfile => ({ id, name: id, avatar: '', systemPrompt: '保持人设', mountedWorldbooks: books.map(toMountedWorldbook) } as CharacterProfile);
afterEach(() => vi.restoreAllMocks());
describe('世界书库与角色缓存事务', () => {
  it('整组改名/切换保留 ID、两层关键词和部分挂载，不给未挂载角色加条目', async () => {
    const a=book('batch-a'), b=book('batch-b'), local=book('card-only');
    await DB.saveWorldbook(a); await DB.saveWorldbook(b);
    await DB.saveCharacter(char('both',[a,b,local])); await DB.saveCharacter(char('partial',[b])); await DB.saveCharacter(char('none',[]));
    await DB.mutateWorldbooks([a.id,b.id],{category:'常驻版',constant:true});
    expect((await DB.getCharacter('both'))?.mountedWorldbooks?.map(w=>w.id)).toEqual([a.id,b.id,local.id]);
    expect((await DB.getCharacter('partial'))?.mountedWorldbooks?.map(w=>w.id)).toEqual([b.id]);
    expect((await DB.getCharacter('none'))?.mountedWorldbooks).toEqual([]);
    for(const w of (await DB.getAllWorldbooks()).filter(w=>[a.id,b.id].includes(w.id))) {
      expect(w).toMatchObject({category:'常驻版',constant:true,key:['月亮'],keysecondary:['海边'],selective:true});
      expect(isWorldbookEntryActive(w,[])).toBe(true);
    }
    await DB.mutateWorldbooks([a.id,b.id],{constant:false});
    const updated=(await DB.getCharacter('both'))!.mountedWorldbooks!;
    expect(updated[2]).toEqual(toMountedWorldbook(local));
    expect(isWorldbookEntryActive(updated[0],[{content:'月亮'}])).toBe(false);
    expect(isWorldbookEntryActive(updated[0],[{content:'海边的月亮'}])).toBe(true);
  });
  it('批量删除不会因旧快照复活另一条，也不按同名分类误删角色自带条目', async () => {
    const a=book('delete-a'), b=book('delete-b'), local=book('delete-local');
    await DB.saveWorldbook(a); await DB.saveWorldbook(b); await DB.saveCharacter(char('delete-char',[a,b,local]));
    await DB.mutateWorldbooks([a.id,b.id],null);
    expect((await DB.getAllWorldbooks()).some(w=>[a.id,b.id].includes(w.id))).toBe(false);
    expect((await DB.getCharacter('delete-char'))?.mountedWorldbooks).toEqual([toMountedWorldbook(local)]);
  });
  it('角色缓存写入失败时整个事务回滚，库和挂载都保持原样', async () => {
    const a=book('abort-book');await DB.saveWorldbook(a);await DB.saveCharacter(char('abort-char',[a]));
    const original=IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:any[]) {
      const request=(original as any).apply(this,args) as IDBRequest;
      if(this.name==='characters') request.addEventListener('success',()=>this.transaction.abort());
      return request;
    });
    await expect(DB.mutateWorldbooks([a.id],{category:'不应保存'})).rejects.toBeTruthy();
    expect((await DB.getAllWorldbooks()).find(w=>w.id===a.id)?.category).toBe(a.category);
    expect((await DB.getCharacter('abort-char'))?.mountedWorldbooks).toEqual([toMountedWorldbook(a)]);
  });
  it('整组全关与重开同步到角色挂载缓存，且保留单条词条原有的停用状态', async () => {
    const aActive = { ...book('grp-a1', '书A'), constant: true, disable: false, group: '第一组' };
    const aDivider = { ...book('grp-a2', '书A'), constant: true, disable: true, group: '第一组' };
    const bActive = { ...book('grp-b1', '书B'), constant: true, disable: false, group: '第一组' };
    for (const item of [aActive, aDivider, bActive]) await DB.saveWorldbook(item);
    await DB.saveCharacter(char('grp-char', [aActive, aDivider, bActive]));

    // 整组全关（书A + 书B）
    await DB.mutateWorldbooks([aActive.id, aDivider.id, bActive.id], { bookDisabled: true });
    let mounted = (await DB.getCharacter('grp-char'))!.mountedWorldbooks!;
    expect(mounted.every(w => !isWorldbookEntryActive(w, []))).toBe(true);
    expect(mounted.find(w => w.id === aDivider.id)?.disable).toBe(true);
    expect(mounted.find(w => w.id === aActive.id)?.disable).toBe(false);

    // 整组重开后，aActive 与 bActive 恢复生效，aDivider 仍保持单条停用
    await DB.mutateWorldbooks([aActive.id, aDivider.id, bActive.id], { bookDisabled: false });
    mounted = (await DB.getCharacter('grp-char'))!.mountedWorldbooks!;
    expect(mounted.map(w => isWorldbookEntryActive(w, []))).toEqual([true, false, true]);
  });
  it('备份 exportFullData → importFullData 完整恢复世界书外层分组与整书开关状态', async () => {
    const wb = { ...book('backup-wb-1', '奇幻设定'), constant: true, group: '跑团大组', bookDisabled: true };
    await DB.saveWorldbook(wb);
    await DB.saveCharacter(char('backup-wb-char', [wb]));

    const onDisk = JSON.parse(JSON.stringify(await DB.exportFullData()));
    await DB.deleteWorldbook(wb.id);
    await DB.saveCharacter(char('backup-wb-char', []));
    await DB.importFullData(onDisk as any, {});

    const restoredBook = (await DB.getAllWorldbooks()).find(item => item.id === wb.id);
    const restoredChar = await DB.getCharacter('backup-wb-char');
    expect(restoredBook).toMatchObject({ category: '奇幻设定', group: '跑团大组', bookDisabled: true });
    expect(restoredChar?.mountedWorldbooks?.[0]).toMatchObject({ category: '奇幻设定', group: '跑团大组', bookDisabled: true });
  });
});

it('repairs legacy stale personal switches before first context, retains global exclusions and embedded content',async()=>{
 const {openDB}=await import('./db');const {ContextBuilder}=await import('./context');
 const disabled={...book('startup-disabled'),constant:true,bookDisabled:true,content:'CLOSED_BOOK_PAYLOAD'};
 const global={...book('startup-global'),constant:true,scope:'global' as const,globalEnabled:true,content:'EXCLUDED_GLOBAL_PAYLOAD'};
 const local={...book('startup-card-only'),constant:true,content:'EMBEDDED_CARD_PAYLOAD'};
 await DB.saveWorldbook(disabled);await DB.saveWorldbook(global);
 const profile={...char('startup-worldbook',[{...disabled,bookDisabled:false},global,local]),disabledGlobalWorldbookIds:[global.id]};
 // Old programs could persist this stale snapshot. Bypass current saveCharacter intentionally.
 const db=await openDB();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('characters','readwrite');tx.objectStore('characters').put(profile);tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});
 const repaired=await DB.repairMountedWorldbookSwitches(await DB.getAllCharacters(),await DB.getAllWorldbooks());const restored=repaired.get(profile.id)!;
 expect(restored.mountedWorldbooks?.find(b=>b.id===disabled.id)?.bookDisabled).toBe(true);
 expect(restored.mountedWorldbooks?.find(b=>b.id===global.id)?.disable).toBe(true);
 const result=await ContextBuilder.buildCharacterContext({scene:'chat.private',char:restored,user:{name:'U',avatar:'',bio:''},history:[]});
 expect(JSON.stringify(result.messages)).not.toContain(disabled.content);expect(JSON.stringify(result.messages)).not.toContain(global.content);expect(JSON.stringify(result.messages)).toContain(local.content);
 expect((await DB.repairMountedWorldbookSwitches(await DB.getAllCharacters(),await DB.getAllWorldbooks())).size).toBe(0);
});


describe('worldbook bundle additive transaction', () => {
  it('commits distinct entries without auto-mounting; duplicate name or a later storage error rolls all back', async () => {
    const old = { ...book('bundle-existing','既有资料'), constant: true };
    const a = { ...book('bundle-alpha','合集甲'), scope: 'personal' as const, globalEnabled: false };
    const b = { ...book('bundle-beta','合集乙'), scope: 'global' as const, globalEnabled: false };
    await DB.saveWorldbook(old);
    await DB.saveCharacter(char('bundle-char',[old]));
    const mountsBefore = (await DB.getCharacter('bundle-char'))?.mountedWorldbooks;
    await DB.importWorldbookBundle([a,b]);
    expect((await DB.getAllWorldbooks()).filter(w => [a.id,b.id].includes(w.id))).toEqual(expect.arrayContaining([a,b]));
    expect((await DB.getCharacter('bundle-char'))?.mountedWorldbooks).toEqual(mountsBefore);
    const c = {...a, id:'bundle-rollback-first', category:'不能留下的词条'};
    await expect(DB.importWorldbookBundle([c,{...b,id:'bundle-duplicate'}])).rejects.toThrow('已存在同名世界书');
    expect((await DB.getAllWorldbooks()).some(w => w.id===c.id)).toBe(false);
    await expect(DB.importWorldbookBundle([c,{...b,id:old.id,category:'不同名但已有编号'}])).rejects.toBeTruthy();
    expect((await DB.getAllWorldbooks()).some(w => w.id===c.id)).toBe(false);
    expect((await DB.getAllWorldbooks()).find(w => w.id===old.id)).toMatchObject(old);
    const archived = {...book('bundle-historical','合集历史条例'),scope:'global' as const,constant:true,globalEnabled:false,disable:true};
    await DB.importWorldbookBundle([archived]);
    // Same update the existing global group switch applies, no disable patch.
    await DB.mutateWorldbooks([b.id,archived.id],{bookDisabled:false,globalEnabled:true});
    const rows=await DB.getAllWorldbooks();
    expect(rows.find(w=>w.id===archived.id)).toMatchObject({globalEnabled:true,disable:true});
    expect(isWorldbookEntryActive(rows.find(w=>w.id===archived.id)!,[])).toBe(false);
  });
});
