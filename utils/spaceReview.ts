import type {MomentTarget} from '../features/moments/cleanup';
import {hashBlob} from '@rei-standard/blob-store';
import {DB} from './db';
import {scanArchivedMedia,clearArchivedMedia} from '../features/experience/cleanup';
import {settingsMedia} from '../features/yiyu/settingsMedia';
import {inspectAllVoices} from './voiceCleanup';
import {voiceIndex,recognizedRecording,regenerable,clearAudioFiles,type RecordingPair,type VoiceFile} from './spaceAudio';
import type {UserRecording} from '../features/personal/chatMedia/cleanup';
import type {ArchivedMediaCandidate} from '../features/experience/cleanup';
import {inspectMusic,clearMusic,type MusicCandidate} from './downloadableMusic';
import type {MediaFile} from './mediaReclaim';

export type Entry={group:'图片与视频'|'语音'|'音乐';title:string;bytes:number;load:()=>Promise<unknown>;
 recording?:UserRecording;reason?:string;music?:MusicCandidate;app?:string;charId?:string;timestamp?:number;protected?:boolean;video?:boolean;ref?:string;archive?:ArchivedMediaCandidate;moment?:MomentTarget;tts?:VoiceFile;pair?:RecordingPair;image?:MediaFile};
export const actionable=(r:Entry)=>!r.protected&&!!(r.recording||r.music||r.tts||r.pair||r.moment||r.archive||r.image?.backup);
const asset=(id:string)=>()=>DB.getAssetRaw(id);
const blob=(id:string)=>()=>DB.getBlobAsset(id);
export async function scanSpace(report:(s:string)=>void,group?:Entry["group"],signal?:AbortSignal){
 const rows:Entry[]=[];
 if(!group||group==='图片与视频'){
 report('核对图片引用与收藏…');
 const plan=await scanArchivedMedia(undefined,report,true);
 const names=new Map((await DB.getAllCharacters()).map(c=>[c.id,c.name]));
 const labels=new Map(plan.rows.flatMap(r=>r.refs.map(ref=>[ref.slice(8),names.get(r.charId)||'归档聊天'] as const)));
 const history=new Map(plan.history?.map(f=>['blobref:'+f.id,f]));
 for(const moment of plan.moments??[]){
  signal?.throwIfAborted();
  const ref=moment.refs[0];
  const original=history.get(ref)?.bytes ?? (await DB.getBlobAsset(ref.slice(8)))?.size;
  if(!original)continue;
  rows.push({group:'图片与视频',title:moment.kind==='video'?'朋友圈视频':'朋友圈原图',
    app:'朋友圈',moment,video:moment.kind==='video',ref,bytes:original,load:blob(ref.slice(8))});
 }
 for(const r of plan.rows){
  signal?.throwIfAborted();
  const ref=r.refs[0];
  if(!r.recognizedVideo&&!r.inlineBytes&&(!ref||!history.has(ref)))continue;
  const message=await DB.getMessageById(r.id);
  if(!message||message.metadata?.secretNoteIds?.length||!['image','video'].includes(message.type)&&!message.metadata?.realMedia)continue;
  rows.push({group:'图片与视频',title:r.recognizedVideo?'已识别视频':r.kind==='video'?'归档视频':'归档图片',archive:r,charId:r.charId,timestamp:message.timestamp,
    app:'聊天记录',ref,video:r.kind==='video',bytes:r.inlineBytes+r.refs.reduce((sum,key)=>sum+(history.get(key)?.bytes||0),0),
    load:ref?blob(ref.slice(8)):async()=> (await DB.getMessageById(r.id))?.content});
 }
 const orphans=plan.orphans||[];
 const sizes=new Set(orphans.map(r=>r.bytes));
 const known=new Map<string,string>();
 // An unreferenced file alone is insufficient evidence. Keep one byte-identical copy.
 const possible=new Set(orphans.map(r=>r.id));
 let after:IDBValidKey|null=null;
 while(sizes.size){
  signal?.throwIfAborted();
  const page=await DB.getStoreRowsPage('blob_assets',after,16);
  for(const row of page.rows as {id:string;blob:Blob}[]){
   if(!possible.has(row.id)&&row.blob instanceof Blob&&sizes.has(row.blob.size)&&/^(image|video)\//.test(row.blob.type))
    known.set(row.blob.type+await hashBlob(row.blob),row.id);
  }
  if(page.lastKey===null||page.rows.length<16)break;
  after=page.lastKey;
 }
 for(const f of orphans){
  signal?.throwIfAborted();
  const entry:Entry={group:'图片与视频',title:labels.get(f.id)||'无引用媒体',video:f.type.startsWith('video/'),ref:'blobref:'+f.id,bytes:f.bytes,load:blob(f.id)};
  if(possible.has(f.id)){
   const value=await DB.getBlobAsset(f.id);
   if(value){
    const digest=await hashBlob(value),key=value.type+digest,id=known.get(key);
    if(id)entry.image={...f,backup:{id,digest}};
    else known.set(key,f.id);
   }
  }
  rows.push(entry);
 }
 for(const t of (await settingsMedia('photo')).targets)rows.push({group:'图片与视频',title:'一隅',bytes:t.bytes,load:asset(t.key)});
 }
 if(!group||group==='语音'){
 report('核对语音副本…');
 const voices=await inspectAllVoices(),{links,saved}=await voiceIndex();
 for(const r of voices.assets){
  signal?.throwIfAborted();
  if(!r.bytes)continue;
  const load=r.store==='assets'?asset(r.id):blob(r.id),data=await load() as any;
  const ids=links.get(r.id)||[],protectedVoice=ids.some(id=>saved.has(id.slice(10)));
  const message=ids[0]?await DB.getMessageById(Number(ids[0].slice(10))):null;
  const meta=ids[0]&&await DB.getAssetRaw(ids[0]);
  const tts=r.store==='assets'&&!protectedVoice&&regenerable(r.id,data)?{key:r.id,links:ids,digest:await hashBlob(data.blob)}:undefined;
  rows.push({group:'语音',app:ids.length?'聊天语音':r.id.startsWith('yueqi:')?'月栖':'合成与试听',title:meta?.originalText||'语音缓存',bytes:r.bytes,load,tts,protected:protectedVoice,charId:message?.charId,timestamp:message?.timestamp||data?.createdAt});
 }
 const copies=new Map<string,UserRecording>();
 for(const r of voices.recordings){
  signal?.throwIfAborted();
  const load=r.ref.startsWith('blobref:')?blob(r.ref.slice(8)):async()=>r.ref;
  const entry:Entry={group:'语音',app:'聊天录音',title:r.transcript||r.description||r.analysis||'聊天录音',bytes:r.bytes,load,charId:r.charId,timestamp:r.timestamp,ref:r.ref,protected:!!r.favorite||saved.has(String(r.id))};
  if(recognizedRecording(r)&&!entry.protected){
   entry.recording=r;

  }
  entry.reason=r.role==='user'?'未识别：没有可保留的识别文字，也未找到可合并的副本。':'角色原声：仅可合并同一角色的重复录音。';
  const value=await load();
  if(value instanceof Blob&&value.size){
   const digest=await hashBlob(value),key=r.role+':'+r.charId+':'+digest,anchor=copies.get(key);
   if(!anchor)copies.set(key,r);
   else if(!entry.recording&&anchor.ref!==r.ref)entry.pair={item:r,anchor,digest};
  }
  rows.push(entry);
 }
 for(const t of voices.yiyu?.targets||[])rows.push({group:'语音',app:'一隅',title:'一隅语音',bytes:t.bytes,load:asset(t.key)});
 for(const r of voices.looseAudio)rows.push({group:'语音',app:'其他音频',title:'其他音频',bytes:r.bytes,load:blob(r.id)});
 }
 if(!group||group==='音乐'){
 report('读取音乐索引…');
 for(const m of await inspectMusic())rows.push({group:'音乐',app:'海绵音乐',title:m.title||m.key.split(':').pop()!,bytes:m.bytes,load:asset(m.key),music:m});
 }
 return rows.sort((a,b)=>Number(actionable(b))-Number(actionable(a))||b.bytes-a.bytes);
}
export async function releaseSelected(rows:Entry[],report:(s:string)=>void,musicResult?:(cleared:number,failed:number,changed:number)=>void,onRecordings?:(removed:number)=>void){
 rows=rows.filter(actionable);
 const orphans=rows.flatMap(r=>r.image?.backup?[r.image]:[]);
 const moments=rows.flatMap(r=>r.moment?[r.moment]:[]);
 const archives=rows.flatMap(r=>r.archive?[r.archive]:[]);
 const music=rows.flatMap(r=>r.music?[r.music]:[]);
 let bytes=0;
 if(orphans.length||archives.length||moments.length)bytes+=(await clearArchivedMedia({orphans,rows:archives,moments,images:0,videos:0,characters:0,bytes:0},report)).freedBytes;
 bytes+=await clearAudioFiles(rows.flatMap(r=>r.tts?[r.tts]:[]),rows.flatMap(r=>r.pair?[r.pair]:[]),rows.flatMap(r=>r.recording?[r.recording]:[]),onRecordings);
 if(music.length){
   const result=await clearMusic(music,report);
   bytes+=result.bytes;
   const failed=result.retained.filter(item=>item.reason==='link').length;
   musicResult?.(music.length-result.skipped,failed,result.skipped-failed);
 }
 return bytes;
}
