import {announceItems} from "./schema";
import { openDB } from "../../utils/db";
import { YIYU_STORE, YIYU_CHANGED, result, complete, type Item, type Space } from "./schema";
import {archiveOverflow} from "./storage";

import { ownedMediaKey, ownedMediaRange, expectedFallback, usableBlob, matchingMedia, validOwnedMediaRow, MAX_OWNED_ROLE_BYTES, type MediaFallback, type OwnedMedia } from "./mediaContract";
export { ownedMediaKey, type MediaFallback } from "./mediaContract";

/** Trusted host must supply the actual image description, spoken text or
 * completed transcription; never substitute a recording placeholder. */
export function makeOwnedMedia(item: Item, blob: Blob, fallback: MediaFallback, fallbackText: string): OwnedMedia {
  if (!item.text.trim() || fallbackText !== item.text || expectedFallback(item) !== fallback ||
      (item.type !== "photo" && item.type !== "voice") || !usableBlob(item.type, blob))
    throw Error("请先保留完整的图片描述、朗读文字或录音转写");
  return {
    owner: "yiyu", charId: item.charId, itemId: item.id, itemAt: item.at,
    author: item.author, type: item.type, fallback, fallbackText,
    version: crypto.randomUUID(), blob,
  };
}

export interface CleanupCandidate {
  itemId: string;
  version: string;
  type: OwnedMedia["type"];
  bytes: number;
}
export interface CleanupPlan {
  charId: string;
  generation: string;
  candidates: CleanupCandidate[];
}

function validIds(ids: string[]) {
  if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => typeof id !== "string" || !id || id.length > 1000))
    throw Error("每批最多检查100件内容");
  return [...new Set(ids)];
}

async function transaction<T>(charId: string, write: boolean,
  fn: (items: IDBObjectStore, assets: IDBObjectStore, space: Space) => Promise<T>) {
  const db = await openDB(), tx = db.transaction([YIYU_STORE, "assets", "characters"], write ? "readwrite" : "readonly"),
    done = complete(tx);
  void done.catch(() => {});
  try {
    const items = tx.objectStore(YIYU_STORE);
    const space = await result<Space | undefined>(items.get("space:" + charId));
    if (!space || !(await result(tx.objectStore("characters").get(charId))))
      throw Error("角色空间不存在");
    const value = await fn(items, tx.objectStore("assets"), space);
    await done;
    return value;
  } catch (e) {
    try { tx.abort(); } catch {}
    await done.catch(() => {});
    throw e;
  }
}

/** Preview explicit items only; absent, foreign or untranscribed media are not candidates. */
export async function previewMediaCleanup(charId: string, itemIds: string[]): Promise<CleanupPlan> {
  const ids = validIds(itemIds);
  return transaction(charId, false, async (items, assets, space) => {
    const candidates: CleanupCandidate[] = [];
    for (const id of ids) {
      const item = await result<Item | undefined>(items.get(id));
      if (item?.charId !== charId || item.kind !== "item") continue;
      const row = await result(assets.get(ownedMediaKey(charId, id)));
      const media = matchingMedia(item, row?.data);
      if (media) candidates.push({itemId: id, version: media.version, type: media.type, bytes: media.blob.size});
    }
    return {charId, generation: space.generation, candidates};
  });
}

/** Explicit confirmation from the trusted host only. The item and its original
 * text, timestamps, privacy, archive, favorites and history are never changed.
 * A newer take or changed fallback is kept; no arbitrary asset keys are accepted. */
export async function clearOwnedMedia(plan: CleanupPlan) {
  const ids = validIds(plan.candidates.map(candidate => candidate.itemId));
  const outcome = await transaction(plan.charId, true, async (items, assets, space) => {
    if (space.generation !== plan.generation) throw Error("空间已变化，请重新检查");
    let deleted = 0, bytes = 0;
    for (const id of ids) {
      const candidate = plan.candidates.find(entry => entry.itemId === id)!;
      const item = await result<Item | undefined>(items.get(id));
      if (item?.charId !== plan.charId || item.kind !== "item") continue;
      const key = ownedMediaKey(plan.charId, id);
      const row = await result(assets.get(key));
      const media = matchingMedia(item, row?.data);
      if (!media || media.version !== candidate.version || media.type !== candidate.type || media.blob.size !== candidate.bytes) continue;
      await result(assets.delete(key));
      deleted++;
      bytes += media.blob.size;
    }
    return {deleted, bytes, skipped: ids.length - deleted};
  });
  if(outcome.deleted)announce(plan.charId);
  return outcome;
}

/** Read physical owned bytes, not text serialization or shared source assets. */
async function roleMediaUsage(assets: IDBObjectStore, charId: string) {
  const rows: {photo:number;voice:number;bytes:number} = {photo:0,voice:0,bytes:0};
  await new Promise<void>((resolve,reject)=>{
    const req = assets.openCursor(ownedMediaRange(charId));
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const cursor=req.result;
      if(!cursor)return resolve();
      const row=cursor.value;
      // Even an orphaned owned copy still occupies disk; count it conservatively.
      if(row?.data?.blob instanceof Blob) {
        rows.bytes+=row.data.blob.size;
        if(row.data.type==="photo")rows.photo+=row.data.blob.size;
        if(row.data.type==="voice")rows.voice+=row.data.blob.size;
      }
      cursor.continue();
    };
  });
  return rows;
}
export async function ownedMediaUsage(charId:string) {
  return transaction(charId,false,async(_items,assets)=>roleMediaUsage(assets,charId));
}

/** Trusted host attachment only, after the real fallback text is present.
 * No API, compression, source deletion, or overwrite of another take. */
export async function attachOwnedMedia(charId:string,itemId:string,blob:Blob,fallback:MediaFallback,fallbackText:string,expectedGeneration:string,expectedAt?:number) {
  return transaction(charId,true,async(items,assets,space)=>{
    if(!space.enabled || !space.current || space.generation!==expectedGeneration)
      throw Error("空间已变化");
    const item=await result<Item|undefined>(items.get(itemId));
    if(item?.kind!=="item" || item.charId!==charId)throw Error("内容不存在");
    if(expectedAt!==undefined&&item.at!==expectedAt)throw Error("原内容已变化");
    const data=makeOwnedMedia(item,blob,fallback,fallbackText);
    const key=ownedMediaKey(charId,itemId);
    if(await result(assets.get(key)))throw Error("原媒体仍存在，请勿覆盖");
    const usage=await roleMediaUsage(assets,charId);
    if(usage.bytes+blob.size>MAX_OWNED_ROLE_BYTES)throw Error("一隅媒体容量已满");
    await result(assets.add({id:key,data}));
    return {version:data.version,bytes:blob.size};
  });
}
export async function readOwnedMedia(charId:string,itemId:string) {
  return transaction(charId,false,async(items,assets)=>{
    const item=await result<Item|undefined>(items.get(itemId));
    if(item?.kind!=="item" || item.charId!==charId)throw Error("内容不存在");
    const row=await result(assets.get(ownedMediaKey(charId,itemId)));
    const media=matchingMedia(item,row?.data);
    return media?.blob;
  });
}

/** Validate and merge backup bytes against the live item and character in a
 * single transaction. No changes to history, newer takes or other app assets. */
export async function restoreOwnedMediaRows(db:IDBDatabase, rows:unknown[]) {
  if(!rows.every(validOwnedMediaRow))throw Error("一隅媒体备份格式无效");
  if(!rows.length)return {restored:0,skipped:0};
  const tx=db.transaction([YIYU_STORE,"assets","characters"],"readwrite"),done=complete(tx);
  void done.catch(()=>{});
  try {
    const items=tx.objectStore(YIYU_STORE), assets=tx.objectStore("assets"), chars=tx.objectStore("characters");
    const totals=new Map<string,number>();
    let restored=0;
    for(const row of rows) {
      const m=row.data;
      const item=await result<Item|undefined>(items.get(m.itemId));
      const space=await result<Space|undefined>(items.get('space:'+m.charId));
      if(!matchingMedia(item,m) || space?.kind!=='space' || space.charId!==m.charId || !(await result(chars.get(m.charId))))continue;
      // A newer local copy is never overwritten, including a previously
      // unknown take. The user can clean it explicitly before a media restore.
      if(await result(assets.get(row.id)))continue;
      const bytes=totals.get(m.charId) ?? (await roleMediaUsage(assets,m.charId)).bytes;
      if(bytes+m.blob.size>MAX_OWNED_ROLE_BYTES)throw Error("一隅媒体恢复超过角色容量上限");
      await result(assets.add(row));
      totals.set(m.charId,bytes+m.blob.size);
      restored++;
    }
    await done;
    return {restored,skipped:rows.length-restored};
  }catch(e){try{tx.abort()}catch{}await done.catch(()=>{});throw e}
}

/** A bounded, User-only management view; no model or sandbox receives it. */
export async function listOwnedMediaForCleanup(charId:string, after?:string) {
  return transaction(charId,false,async(items,assets,space)=>{
    const range=ownedMediaRange(charId);
    if(after!==undefined && (typeof after!=="string" || !range.includes(after)))throw Error("媒体分页无效");
    const page: Array<CleanupCandidate & {title:string;text:string;at:number;author:Item["author"]}>=[];
    let cursor:string|undefined;
    // Fetch at most 100 asset records; unmatched/orphan media are not deletable.
    const rows=await result(assets.getAll(after ? IDBKeyRange.bound(after,range.upper,true,true):range,101));
    for(const row of rows.slice(0,100)){
      cursor=row.id;
      if(!validOwnedMediaRow(row))continue;
      const i=await result<Item|undefined>(items.get(row.data.itemId));
      const m=matchingMedia(i,row.data);
      if(!m||!i)continue;
      page.push({itemId:i.id,version:m.version,type:m.type,bytes:m.blob.size,title:i.title,text:i.text.slice(0,150),at:i.at,author:i.author});
    }
    return {charId,generation:space.generation,items:page,cursor:rows.length>100?cursor:undefined};
  });
}

function announce(charId:string){
  announceItems(charId);
  if(typeof window==="undefined")return;
  try{
    window.dispatchEvent(new Event(YIYU_CHANGED));
    if(typeof BroadcastChannel!=="undefined"){
      const channel=new BroadcastChannel(YIYU_CHANGED);
      channel.postMessage(charId);channel.close();
    }
  }catch{/* A post-commit UI notification must not turn a saved item into a failure. */}
}

/** One transaction creates the User's item and its actual original photo.
 * No partial item, no fake success if quota or binary persistence fails.
 * A User-supplied factual description is retained without a paid request. */
export async function checkPhotoHeader(blob:Blob){
  if(!usableBlob("photo",blob))throw Error("图片格式不支持或超过32 MB");
  const bytes=new Uint8Array(await blob.slice(0,64).arrayBuffer());
  const ascii=(start:number,end:number)=>String.fromCharCode(...bytes.slice(start,end));
  const mime=blob.type.toLowerCase();
  const valid=mime==="image/png"?[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b):
    mime==="image/jpeg"?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:
    mime==="image/gif"?["GIF87a","GIF89a"].includes(ascii(0,6)):
    mime==="image/webp"?ascii(0,4)==="RIFF"&&ascii(8,12)==="WEBP":
    mime==="image/avif"?ascii(4,8)==="ftyp"&&(/avif|avis/.test(ascii(8,64))):false;
  if(!valid)throw Error("所选文件不是有效的图片格式");
}

type UserMediaInput={title:string;text:string;requestId:string;blob:Blob;generation:string};
export async function leaveOwnedPhoto(charId:string,input:UserMediaInput){
  await checkPhotoHeader(input.blob);
  return leaveOwnedUserMedia(charId,input,"photo");
}
/** Called only by the trusted recorder after the actual STT result. */
export async function leaveRecordedVoice(charId:string,input:UserMediaInput){
  const bytes=new Uint8Array(await input.blob.slice(0,12).arrayBuffer());
  const ascii=(a:number,b:number)=>String.fromCharCode(...bytes.slice(a,b));
  if(input.blob.type!=="audio/wav"||ascii(0,4)!=="RIFF"||ascii(8,12)!=="WAVE")
    throw Error("缺少真实录音文件");
  return leaveOwnedUserMedia(charId,input,"voice");
}
async function leaveOwnedUserMedia(charId:string,input:UserMediaInput,type:"photo"|"voice"){
  if(typeof input.text!=="string"||!input.text.trim()||input.text.length>16000||
     typeof input.title!=="string"||input.title.length>300||
     typeof input.requestId!=="string"||!input.requestId||input.requestId.length>100||
     !usableBlob(type,input.blob))throw Error("缺少有效媒体或保留文字");
  const item=await transaction(charId,true,async(items,assets,space)=>{
    if(!space.enabled||!space.current||space.generation!==input.generation)throw Error("空间已变化，请重新打开");
    const id="item:"+charId+":"+input.requestId;
    const existing=await result<Item|undefined>(items.get(id));
    if(existing){
      if(existing.kind!=="item"||existing.charId!==charId||existing.author!=="user"||existing.type!==type||
        existing.title!==input.title||existing.text!==input.text)throw Error("该留言已经提交");
      return existing;
    }
    const i:Item={id,charId,kind:"item",at:Date.now(),type,author:"user",title:input.title,text:input.text,pinned:false,archived:false,shelf:"current",requestId:input.requestId};
    const data=makeOwnedMedia(i,input.blob,type==="photo"?"description":"transcript",i.text);
    if((await roleMediaUsage(assets,charId)).bytes+data.blob.size>MAX_OWNED_ROLE_BYTES)throw Error("一隅媒体容量已满");
    const row={id:ownedMediaKey(charId,id),data};
    if(!validOwnedMediaRow(row))throw Error("媒体记录格式无效");
    await result(items.add(i));
    await result(assets.add(row));
    await archiveOverflow(items,charId,space.displayLimit);
    return i;
  });
  announce(charId);
  return item;
}
