import { beforeEach, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { openLegacyBackup, pendingBackupField, writeV2Backup } from './backupFormat';
import { replacedGraphStores } from './restoreGeneration';
import { groupGraphWrites, writeBackupPage } from './backupPageWriter';

const link = (i: number) => ({ id: 'l'+String(i).padStart(5,'0'), sourceId:'n0',targetId:'n1',type:'emotional', strength:0.2789476291284245, note:{i, tags:['测试','扩展']} });
const node = (i: number) => ({ id:'n'+i, charId:'c',content:'实际正文'+i,personalSource:{date:'2026-12-25',id:i} });
async function replace(table:string,rows:any[]) { await writeBackupPage(await openDB(),table,rows,true); }
async function makeOldArchive(rows:any[], nodes:any[] = []) {
 const zip = new JSZip();
 const manifest = await writeV2Backup(zip,{memoryLinks:[...rows],memoryNodes:[...nodes]}, { limits:{maxLen:4*1024*1024,maxItems:500,hardMaxLen:256*1024*1024}});
 return { zip,manifest };
}
beforeEach(async()=>{
 await replace('memory_links',[]); await replace('memory_nodes',[]);
});
it('旧500条分片完整预检后逐页恢复；相同、变化和额外关系均精确核对，保留个人字段',async()=>{
 const rows=Array.from({length:1503},(_,i)=>link(i));
 const nodes=[node(0),node(1)];
 const {zip,manifest}=await makeOldArchive(rows,nodes);
 expect(manifest.stores.memoryLinks.parts).toBe(4);
 const restore=async()=>{
  const data=await openLegacyBackup(zip);
  const pending=pendingBackupField(data.memoryLinks)!;
  expect(pending.orderedRows).toBe(true);
  const forbid=vi.spyOn(pending,'read').mockRejectedValue(new Error('forbidden full table'));
  try {await DB.importFullData(data as any);}
  finally {forbid.mockRestore();}
 };
 await restore();
 expect(await DB.getRawStoreData('memory_links')).toEqual(rows);
 expect(await DB.getRawStoreData('memory_nodes')).toEqual(nodes);
 const db=await openDB();
 const tx=db.transaction('memory_links','readwrite'),table=tx.objectStore('memory_links');
 table.delete(rows[12].id); table.put({...rows[15],strength:.37,note:{i:14,tags:['wrong']}});
 table.put({...link(3000),id:'a'});table.put({...link(3001),id:'z'});
 await new Promise<void>((res,rej)=>{tx.oncomplete=()=>res();tx.onabort=()=>rej(tx.error);});
 const puts=vi.spyOn(IDBObjectStore.prototype,'put');
 try {
  await restore();
  expect(puts.mock.calls.filter(c=>c[0]?.id?.startsWith('l')).map(c=>c[0].id)).toEqual([rows[12].id,rows[15].id]);
  puts.mockClear();
  await restore();
  expect(puts.mock.calls.filter(c=>c[0]?.id?.startsWith('l'))).toHaveLength(0);
 } finally {puts.mockRestore();}
 expect(await DB.getRawStoreData('memory_links')).toEqual(rows);
 expect(await DB.getRawStoreData('memory_nodes')).toEqual(nodes);
});
it('乱序、重复旧主键保留旧覆盖语义；明确空字段清表、缺字段保留',async()=>{
 await replace('memory_nodes',[node(0)]);
 const rows=[link(3),link(1),{...link(3),strength:.22}];
 const {zip,manifest}=await makeOldArchive(rows);
 await DB.importFullData(await openLegacyBackup(zip) as any);
 expect(await DB.getRawStoreData('memory_links')).toEqual([rows[1],rows[2]]);
 await DB.importFullData({} as any);
 expect(await DB.getRawStoreData('memory_links')).toEqual([rows[1],rows[2]]);
 await DB.importFullData({memoryLinks:[]} as any);
 expect(await DB.getRawStoreData('memory_links')).toEqual([]);
});
it('坏分片在写库前拒绝，写入事务首批失败不清旧记录',async()=>{
 await replace('memory_links',[link(0)]);
 const {zip,manifest}=await makeOldArchive([link(3),link(4)]);
 zip.remove('stores/memoryLinks.000.json');
 await expect(openLegacyBackup(zip)).rejects.toThrow();
 expect(await DB.getRawStoreData('memory_links')).toEqual([link(0)]);
 const orig=IDBObjectStore.prototype.put;
 const fault=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this: IDBObjectStore,value:any,key?:IDBValidKey){
  if(this.name==='memory_links' && value.id===link(4).id)throw new Error('write interrupted');
  return orig.call(this,value,key);
 });
 try {await expect(DB.importFullData({memoryLinks:[link(3),link(4)]} as any)).rejects.toThrow('write interrupted');}
 finally{fault.mockRestore();}
 expect(await DB.getRawStoreData('memory_links')).toEqual([link(0)]);
});
it('旧小片并入有界写页，不切坏原片；跳过复制只适用于明确替换的图表',async()=>{
 async function* pages(){for(let j=0;j<17;j++)yield Array.from({length:500},(_,i)=>link(j*500+i));}
 const grouped=[];
 for await(const page of groupGraphWrites(pages())) grouped.push(page.length);
 expect(grouped).toEqual([8000,500]);
 expect(replacedGraphStores({memoryLinks:[],memoryNodes:null,memoryVectors:undefined},false)).toEqual(['memory_links']);
 expect(replacedGraphStores({memoryLinks:[],memoryNodes:[],memoryVectors:[]},true)).toEqual([]);
});
