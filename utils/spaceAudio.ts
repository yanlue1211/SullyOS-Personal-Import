import {hashBlob} from '@rei-standard/blob-store';
import {DB,openDB} from './db';
import {idbResult,transactionDone} from '../features/workroom/schema';
import {VOICE_FAVORITES_INDEX_ASSET_ID} from './voiceFavorites';
import {isAudioKey} from './messageVoiceStorage';
import {reclaimUnreferencedVoiceBlobs} from './voiceBlobBatchCleanup';
import { recordingText } from '../features/personal/chatMedia/transcript';
import type {UserRecording} from '../features/personal/chatMedia/cleanup';

export type VoiceFile={key:string;digest:string;links:string[]};
export type RecordingPair={item:UserRecording;anchor:UserRecording;digest:string};
function favorites(index:any){
 const items=Array.isArray(index)?index:index?.items;
 if(index!=null&&!Array.isArray(items))throw Error('无法读取语音收藏');
 return new Set<string>((items||[]).filter((v:any)=>v.source==='chat').map((v:any)=>String(v.sourceKey).split(':').pop()));
}
export async function voiceIndex(){
 const saved=favorites(await DB.getAssetRaw(VOICE_FAVORITES_INDEX_ASSET_ID));
 const links=new Map<string,string[]>();
 let after:IDBValidKey|null=null;
 for(;;){
  const page=await DB.getStoreRowsPage('assets',after,32);
  for(const {id,data} of page.rows as any[]){
   if(!/^voice_msg_\d+$/.test(id))continue;
   const key=data?.audioKey||id;
   if(data?.favorite)saved.add(id.slice(10));
   if(!links.has(key))links.set(key,[]);
   links.get(key)!.push(id);
  }
  if(page.lastKey===null||page.rows.length<32)break;
  after=page.lastKey;
 }
 return {saved,links};
}
// Only synthetic cache keys or inline generated speech with source text qualify.
export function regenerable(key:string,data:any){
 return data?.blob instanceof Blob&&!data.favorite&&(/^tts_[a-f0-9]{16}$/.test(key)
  ||(/^voice_msg_\d+$/.test(key)&&!data.audioKey&&typeof data.originalText==='string'&&!!data.originalText.trim()));
}
async function checkDigest(store:IDBObjectStore,key:string,blobs:Blob[],digest:string){
 let valid:boolean|undefined;
 void Promise.all(blobs.map(b=>hashBlob(b))).then(h=>{valid=h.every(v=>v===digest)},()=>{valid=false});
 while(valid===undefined)await idbResult(store.getKey(key));
 return valid;
}
export function recognizedRecording(r:UserRecording){
 return r.role==='user' && !r.favorite && !!(r.transcript?.trim() || r.analysis?.trim() || (typeof r.description==='string' && r.description.trim()));
}

// Re-read both the recognition and the attachment inside the write transaction.
export function detachRecognized(current:any,r:UserRecording){
 if(!recognizedRecording(r)||current?.role!=='user'||current.type!=='audio'||current.id!==r.id||
    current.charId!==r.charId||current.timestamp!==r.timestamp||current.content!==r.ref||
    current.metadata?.audioCleared||current.metadata?.favorite||
    !/^(blobref:.+|data:audio\/)/i.test(r.ref))return;
 const {transcript,analysis}=recordingText(current.metadata);
 if(transcript!==(r.transcript||'')||analysis!==(r.analysis||'')||
    (current.metadata?.audioDescription||'')!==r.description)return;
 return {...current,content:'[用户录音已清理]',metadata:{...current.metadata,audioCleared:true}};
}
export async function clearAudioFiles(files:VoiceFile[],pairs:RecordingPair[],recordings:UserRecording[]=[],
 onRecordings?:(removed:number)=>void){
 if(!files.length&&!pairs.length&&!recordings.length)return 0;
 const db=await openDB();
 const tx=db.transaction(['assets','messages','blob_assets'],'readwrite');
 const done=transactionDone(tx);void done.catch(()=>{});
 const store=tx.objectStore('assets'),messages=tx.objectStore('messages'),blobs=tx.objectStore('blob_assets');
 let bytes=0;
 const loose=new Map<string,number>();
 try{
  const saved=favorites((await idbResult(store.get(VOICE_FAVORITES_INDEX_ASSET_ID)))?.data);
  const plans=new Map(files.map(f=>[f.key,f]));
  const refs=new Map<string,any[]>();
  if(files.length)await new Promise<void>((resolve,reject)=>{
   const cur=store.openCursor(IDBKeyRange.bound('voice_msg_','voice_msg_\uffff'));
   cur.onerror=()=>reject(cur.error);
   cur.onsuccess=()=>{
    const c=cur.result;if(!c)return resolve();
    const row=c.value,key=row.data?.audioKey||row.id;
    if(plans.has(key)){if(!refs.has(key))refs.set(key,[]);refs.get(key)!.push(row)}
    c.continue();
   };
  });
  for(const {key,digest,links} of plans.values()){
   const row=await idbResult(store.get(key)),current=refs.get(key)||[];
   if(!regenerable(key,row?.data)||current.length!==links.length||
     current.some(r=>!links.includes(r.id)||r.data.favorite||saved.has(r.id.slice(10))||!r.data.originalText?.trim()))continue;
   if(!await checkDigest(store,key,[row.data.blob],digest))continue;
   for(const r of current){
    const {audioKey,chatOwned,blob,recording,...text}=r.data;
    store.put({...r,data:text});
    if(isAudioKey(audioKey))store.delete('tts_ref_'+audioKey+'_'+r.id.slice(10));
   }
   if(isAudioKey(key))store.delete(key);
   bytes+=row.data.blob.size;
  }
  for(const {item,anchor,digest} of pairs){
   if(item.ref===anchor.ref||saved.has(String(item.id))||!item.ref.startsWith('blobref:')||!anchor.ref.startsWith('blobref:'))continue;
   const a=await idbResult(messages.get(item.id)),b=await idbResult(messages.get(anchor.id));
   if(a?.content!==item.ref||b?.content!==anchor.ref||a.type!=='audio'||b.type!=='audio'||a.charId!==b.charId||a.role!==b.role||a.metadata?.favorite)continue;
   const values=await Promise.all([item,anchor].map(async r=>(await idbResult(blobs.get(r.ref.slice(8))))?.blob));
   if(!values.every(v=>v instanceof Blob)||!await checkDigest(blobs,item.ref.slice(8),values,digest))continue;
   messages.put({...a,content:anchor.ref});loose.set(item.ref,item.bytes);
  }
  let removed=0;
  for(const r of recordings){
   if(saved.has(String(r.id))||(await idbResult(store.get('voice_msg_'+r.id)))?.data?.favorite)continue;
   const next=detachRecognized(await idbResult(messages.get(r.id)),r);
   if(!next)continue;
   messages.put(next);
   if(r.ref.startsWith('blobref:'))loose.set(r.ref,r.bytes);
   else bytes+=r.bytes;
   removed++;
  }
  await done;
  onRecordings?.(removed);
 }catch(e){try{tx.abort()}catch{}throw e}
 if(loose.size)for(const ref of await reclaimUnreferencedVoiceBlobs(loose.keys()))bytes+=loose.get(ref)||0;
 return bytes;
}
