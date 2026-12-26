import {DB,openDB} from './db';
import {scanPictures,valueAt,handleFor,type Picture} from './spaceManagerInventory';
import {listMusicCovers} from './spaceManagerMusic';
import {scanSpace,actionable,type Entry} from './spaceReview';
import type {CharacterProfile} from '../types';

export const selectable=(p:Picture)=>!!p.entry&&!p.protected&&actionable(p.entry);
export async function inventory(group:Entry['group'],characters:CharacterProfile[],signal:AbortSignal,progress:(n:number)=>void){
 const pics=group==='图片与视频'?await scanPictures(characters,signal,(n,total)=>progress(n/total*.7)):[];
 signal.throwIfAborted();
 const extra=await scanSpace(()=>{},group,signal);
 const byMsg=new Map<number,Picture>(),byRef=new Map<string,Picture>(),blocked=new Set<number>();
 for(const p of pics)if(p.source.store==='messages'&&typeof p.source.key==='number'){
  byMsg.set(p.source.key,p);
  byRef.set(p.source.key+':'+p.handle,p);
  if(p.protected||p.pair||p.context==='active')blocked.add(p.source.key);
 }
 for(const [i,entry] of extra.entries()){
  const a=entry.archive;
  if(a){
   const original=byMsg.get(a.id);
   if(!original||blocked.has(a.id))continue;
   const found=a.refs.length?byRef.get(a.id+':'+entry.ref):original;
   if(found&&!found.protected&&!found.pair&&(a.recognizedVideo||found.context!=='active')){
    found.entry=entry;found.video=entry.video;
    if(a.recognizedVideo)found.title=entry.title;
   }
   continue;
  }
  const id='review:'+i;
  pics.push({entry,id,source:{store:'assets',action:'inspect',key:id,path:[],charId:entry.charId,timestamp:entry.timestamp},title:entry.title,
    category:group==='音乐'?'songArchive':group==='语音'?'ttsCache':'media',handle:id,identity:entry.ref||id,
    bytes:entry.bytes,protected:!!entry.protected,missing:!entry.bytes,uses:1,video:entry.video});
 }
 progress(1);return pics;
}
export async function preview(p:Picture){
 if(p.missing)return;
 if(p.entry){const v:any=await p.entry.load();return v?.blob??v?.audio??v}
 if(p.handle.startsWith('blobref:'))return DB.getBlobAsset(p.handle.slice(8));
 const {store,key,path}=p.source;
 let v:unknown;
 if(store==='music')v=(await listMusicCovers()).find(c=>c.key===key)?.value;
 else if(store==='local')v=valueAt({data:JSON.parse(localStorage.getItem(String(key))||'null')},path);
 else {
  const db=await openDB();
  v=await new Promise((resolve,reject)=>{
   const req=db.transaction(store).objectStore(store).get(key);
   req.onsuccess=()=>resolve(valueAt(req.result,path));req.onerror=()=>reject(req.error);
  });
 }
 if(typeof v==='string'&&v.startsWith('data:image/')&&handleFor(v)===p.handle)return v;
}
