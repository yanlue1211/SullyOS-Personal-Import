import {DB,openDB} from './db';
import {scanPictures,valueAt,handleFor,type Picture} from './spaceManagerInventory';
import {listMusicCovers} from './spaceManagerMusic';
import {scanSpace,actionable,type Entry} from './spaceReview';
import type {CharacterProfile} from '../types';

export const selectable=(p:Picture)=>!!p.entry&&!p.protected&&actionable(p.entry);
export function readOnlyReason(p:Picture):string{
 const s=p.source,e=p.entry;
 if(selectable(p))return '';
 if(p.protected)return '收藏保护：此文件或同一份原件已被收藏。';
 if(p.missing)return '原件缺失：没有可移除的本地文件。';
 if(e?.reason)return e.reason;
 if(e?.title==='一隅'||e?.title==='一隅语音')return '一隅附件：此处不提供单独删除。';
 if(e?.group==='语音')return e.app==='其他音频'?'来源待核实：无法确认音频用途或是否可以重建。':'不可重建：未找到符合重新合成条件的本地缓存。';
 if(e?.group==='图片与视频')return '无相同副本：未找到可保留的相同文件，不能删除唯一原件。';
 if(p.pair)return '相册共用：这张照片同时关联聊天消息，不能单独清理。';
 if(s.hasNotes)return '关联纸条：消息还有秘密纸条引用。';
 if(p.context==='active')return '聊天使用中：仍在当前聊天上下文中。';
 if(s.store==='messages'){
  if(s.group)return '群聊附件：此处不提供群聊附件的单独清理。';
  if(s.storyArchived===false)return '剧情未归档：消息没有剧场归档标记，记忆总结不能替代该标记。';
  if(s.storyArchived)return '剧情附件：未匹配到可清理的剧场归档附件或对应原件。';
  if(p.context==='unknown')return '范围未知：无法核实这条消息是否已退出聊天上下文。';
  if(s.path.includes('realMedia'))return '消息附件：识别原件和截帧按消息一起处理，当前项不能单独清理。';
  return '聊天附件：未匹配到可清理的归档消息和对应原件。';
 }
 if(s.action==='gallery')return '相册照片：请在相册中管理，空间管家不删除相册原件。';
 if(s.action==='cover'||s.action==='music'||s.action==='card')return '封面引用：请在对应应用中管理封面。';
 return '应用引用：仍关联「'+p.title+'」，此处不提供单独删除。';
}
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
