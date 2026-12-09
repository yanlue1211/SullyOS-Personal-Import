import {beforeEach, expect, it, vi} from "vitest";
import {DB,openDB} from "./db";
import * as S from "../features/yiyu/storage";
import * as M from "../features/yiyu/mediaRetention";
import {ownedMediaRange, MAX_OWNED_FILE_BYTES} from "../features/yiyu/mediaContract";
import {complete,YIYU_STORE,defaultDesign} from "../features/yiyu/schema";
import {exportBackup,restoreBackup} from "../features/yiyu/backup";
import {externalizeVoiceMessageBlob,restoreVoiceMessageBlobs,VOICE_BACKUP_MARKER} from "./voiceMessageBackup";
import {exportActivityTextAsset} from "./activityBackup";

const a="owned-test:a", b="owned-test:ab";
beforeEach(async()=>{
  const db=await openDB(),tx=db.transaction([YIYU_STORE,"characters","assets","messages"],"readwrite"),done=complete(tx);
  for(const key of [YIYU_STORE,"characters","assets","messages"])tx.objectStore(key).clear();
  for(const id of [a,b])tx.objectStore("characters").put({id,name:id});
  await done;
  for(const id of [a,b]){
    await S.connect(id);
    const draft=await S.saveDraft(id,defaultDesign);
    await S.publish(id,1,draft.at);
  }
});
async function photo(owner:string,requestId:string){
  const item=await S.leave(owner,{type:"photo",text:"原图的描述",requestId});
  const generation=(await S.getSpace(owner)).space!.generation;
  return {item,generation,key:M.ownedMediaKey(owner,item.id)};
}
it("专属原图与录音沿原ZIP二进制通道，纯文字只留item，补媒体不覆盖已有版本",async()=>{
  const {item,generation,key}=await photo(a,"photo");
  const bytes=new Blob(["synthetic-photo"],{type:"image/png"});
  await M.attachOwnedMedia(a,item.id,bytes,"description",item.text,generation);
  expect(await M.ownedMediaUsage(a)).toEqual({photo:bytes.size,voice:0,bytes:bytes.size});
  const row={id:key,data:await DB.getAssetRaw(key)};
  expect(exportActivityTextAsset(row)).toBeUndefined();
  const files=new Map<string,Blob>();
  externalizeVoiceMessageBlob(row,0,(path,blob)=>files.set(path,blob));
  expect(files.size).toBe(1);
  expect(row.data.blob[VOICE_BACKUP_MARKER]).toBe(true);
  const serialized=JSON.parse(JSON.stringify(row));
  await restoreVoiceMessageBlobs([serialized],async path=>new Uint8Array(await files.get(path)!.arrayBuffer()));
  expect(await serialized.data.blob.text()).toBe("synthetic-photo");
  const records=await exportBackup(await openDB());
  expect(JSON.stringify(records)).not.toContain("synthetic-photo");
  expect(await M.restoreOwnedMediaRows(await openDB(),[serialized])).toEqual({restored:0,skipped:1});
  const plan=await M.previewMediaCleanup(a,[item.id]);
  await M.clearOwnedMedia(plan);
  await restoreBackup(await openDB(),records);
  expect(await M.readOwnedMedia(a,item.id)).toBeUndefined();
  await DB.importFullData({collaborationBackupMode:"media_only",assets:[serialized]} as any);
  expect(await (await M.readOwnedMedia(a,item.id))!.text()).toBe("synthetic-photo");
  await expect(M.readOwnedMedia(b,item.id)).rejects.toThrow();
  await expect(restoreVoiceMessageBlobs([JSON.parse(JSON.stringify(row))],async()=>null)).rejects.toThrow();
  const invalid={...serialized,data:{...serialized.data,charId:b}};
  await expect(M.restoreOwnedMediaRows(await openDB(),[invalid])).rejects.toThrow();
  expect((await S.getItem(a,item.id)).text).toBe(item.text);
});
it("普通全量资源恢复只替换原资源，不删一隅自有副本；角色删除仅删精确命名空间",async()=>{
  const one=await photo(a,"one"),two=await photo(b,"two");
  const blob=new Blob(["image"],{type:"image/png"});
  await M.attachOwnedMedia(a,one.item.id,blob,"description",one.item.text,one.generation);
  await M.attachOwnedMedia(b,two.item.id,blob,"description",two.item.text,two.generation);
  await DB.saveAsset("ordinary-before","old");
  await DB.importFullData({assets:[{id:"ordinary-after",data:"new"}]} as any);
  const db=await openDB();
  expect(await DB.getAsset("ordinary-before")).toBeNull();
  expect(await DB.getAsset("ordinary-after")).toBe("new");
  expect(await M.readOwnedMedia(a,one.item.id)).toBeInstanceOf(Blob);
  expect(await M.readOwnedMedia(b,two.item.id)).toBeInstanceOf(Blob);
  const removal=db.transaction("assets","readwrite"),removed=complete(removal);
  removal.objectStore("assets").delete(ownedMediaRange(a));
  await removed;
  expect(await DB.getAssetRaw(one.key)).toBeNull();
  expect(await DB.getAssetRaw(two.key)).not.toBeNull();
  expect(await DB.getAsset("ordinary-after")).toBe("new");
});
it("同一件媒体并发只存一份，不可跨角色、覆盖、附无转写文件或过期空间",async()=>{
  const {item,generation}=await photo(a,"concurrent");
  const blob=new Blob(["photo"],{type:"image/png"});
  const outcomes=await Promise.allSettled([
    M.attachOwnedMedia(a,item.id,blob,"description",item.text,generation),
    M.attachOwnedMedia(a,item.id,blob,"description",item.text,generation),
  ]);
  expect(outcomes.filter(x=>x.status==="fulfilled")).toHaveLength(1);
  expect((await M.ownedMediaUsage(a)).bytes).toBe(blob.size);
  await expect(M.attachOwnedMedia(b,item.id,blob,"description",item.text,generation)).rejects.toThrow();
  const voice=await S.leave(a,{type:"voice",text:"已保存转写",requestId:"voice"});
  const audio=new Blob(["voice"],{type:"audio/mpeg"});
  await expect(M.attachOwnedMedia(a,voice.id,audio,"transcript","",generation)).rejects.toThrow();
  await M.attachOwnedMedia(a,voice.id,audio,"transcript",voice.text,generation);
  const oversized=new Blob([new Uint8Array(MAX_OWNED_FILE_BYTES+1)],{type:"image/png"});
  expect(()=>M.makeOwnedMedia(item,oversized,"description",item.text)).toThrow();
  const other=await photo(a,"late");
  await S.setEnabled(a,false);
  await expect(M.attachOwnedMedia(a,other.item.id,blob,"description",other.item.text,generation)).rejects.toThrow();
});

it("真实User照片原子留下、重复提交不重写、清理预览只包含当前角色真实副本",async()=>{
  const generation=(await S.getSpace(a)).space!.generation;
  const blob=new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,1,2,3])],{type:"image/png"});
  const input={title:"照片",text:"实际描述",requestId:"host-photo",blob,generation};
  await expect(M.leaveOwnedPhoto(a,{...input,blob:new Blob(["wrong"],{type:"image/png"})})).rejects.toThrow("图片格式");
  expect((await S.list(a)).items).toHaveLength(0);
  const item=await M.leaveOwnedPhoto(a,input);
  expect(await M.leaveOwnedPhoto(a,input)).toEqual(item);
  expect((await S.list(a)).items).toHaveLength(1);
  expect((await M.readOwnedMedia(a,item.id))?.size).toBe(blob.size);
  expect((await DB.getMessagesByCharId(a,true)).every(m=>!m.content?.includes("实际描述"))).toBe(true);
  const page=await M.listOwnedMediaForCleanup(a);
  expect(page.items).toHaveLength(1);
  expect(page.items[0]).toMatchObject({itemId:item.id,bytes:blob.size,author:"user",title:"照片"});
  expect((await M.listOwnedMediaForCleanup(b)).items).toHaveLength(0);
  await S.favorite(a,item.id,true);
  const plan=await M.previewMediaCleanup(a,[item.id]);
  expect(await M.clearOwnedMedia(plan)).toMatchObject({deleted:1,bytes:blob.size});
  expect(await M.readOwnedMedia(a,item.id)).toBeUndefined();
  expect(await S.getItem(a,item.id)).toEqual(item);
  expect(await S.isFavorite(a,item.id)).toBe(true);
  expect((await M.listOwnedMediaForCleanup(a)).items).toHaveLength(0);
});
it("原图写入事务失败不留下虚假照片条目",async()=>{
  const generation=(await S.getSpace(a)).space!.generation;
  const blob=new Blob([Uint8Array.from([137,80,78,71,13,10,26,10])],{type:"image/png"});
  const original=IDBObjectStore.prototype.add;
  const spy=vi.spyOn(IDBObjectStore.prototype,"add").mockImplementation(function(this:IDBObjectStore,...args:Parameters<IDBObjectStore["add"]>){
    if(this.name==="assets"&&String(args[0]?.id).startsWith("yiyu-media:v1:"))throw Error("simulated disk failure");
    return original.apply(this,args);
  });
  try{
    await expect(M.leaveOwnedPhoto(a,{title:"",text:"描述",requestId:"fail",blob,generation})).rejects.toThrow("simulated disk failure");
    expect((await S.list(a)).items).toHaveLength(0);
    expect((await M.ownedMediaUsage(a)).bytes).toBe(0);
  }finally{spy.mockRestore()}
});
