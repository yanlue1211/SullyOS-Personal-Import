import {hashBlob} from '@rei-standard/blob-store';
import {DB} from './db';
import {scanArchivedMedia,clearArchivedMedia} from '../features/experience/cleanup';
import {settingsMedia} from '../features/yiyu/settingsMedia';
import {inspectAllVoices} from './voiceCleanup';
import {scanDuplicateChatVoices,mergeDuplicateChatVoices,type VoiceScan} from './duplicateChatVoices';
import {inspectMusic,clearMusic,type MusicCandidate} from './downloadableMusic';
import type {MediaFile} from './mediaReclaim';

export type Entry={group:'图片与视频'|'语音'|'音乐';title:string;bytes:number;load:()=>Promise<unknown>;
 music?:MusicCandidate;voice?:VoiceScan['duplicates'][number];image?:MediaFile};
export const actionable=(r:Entry)=>!!(r.music||r.voice||r.image?.backup);
const asset=(id:string)=>()=>DB.getAssetRaw(id);
const blob=(id:string)=>()=>DB.getBlobAsset(id);
export async function scanSpace(report:(s:string)=>void){
 const rows:Entry[]=[];
 report('核对图片引用与收藏…');
 const plan=await scanArchivedMedia(undefined,report);
 const names=new Map((await DB.getAllCharacters()).map(c=>[c.id,c.name]));
 const labels=new Map(plan.rows.flatMap(r=>r.refs.map(ref=>[ref.slice(8),names.get(r.charId)||'归档聊天'] as const)));
 for(const r of plan.rows)if(r.inlineBytes)rows.push({group:'图片与视频',title:names.get(r.charId)||'聊天',bytes:r.inlineBytes,load:async()=> (await DB.getMessageById(r.id))?.content});
 const orphans=plan.orphans||[];
 const sizes=new Set(orphans.map(r=>r.bytes));
 const known=new Map<string,string>();
 // An unreferenced file alone is insufficient evidence. Keep one byte-identical copy.
 const possible=new Set(orphans.map(r=>r.id));
 let after:IDBValidKey|null=null;
 while(sizes.size){
  const page=await DB.getStoreRowsPage('blob_assets',after,16);
  for(const row of page.rows as {id:string;blob:Blob}[]){
   if(!possible.has(row.id)&&row.blob instanceof Blob&&sizes.has(row.blob.size)&&/^(image|video)\//.test(row.blob.type))
    known.set(row.blob.type+await hashBlob(row.blob),row.id);
  }
  if(page.lastKey===null||page.rows.length<16)break;
  after=page.lastKey;
 }
 for(const f of [...orphans,...plan.history||[]]){
  const entry:Entry={group:'图片与视频',title:labels.get(f.id)||'媒体文件',bytes:f.bytes,load:blob(f.id)};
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
 report('核对语音副本…');
 const voices=await inspectAllVoices(),dupes=await scanDuplicateChatVoices();
 const copies=new Map(dupes.duplicates.map(r=>[r.id,r]));
 for(const r of voices.assets)if(r.bytes)rows.push({group:'语音',title:r.id.startsWith('voice_msg_')?'聊天语音':'语音缓存',bytes:r.bytes,load:r.store==='assets'?asset(r.id):blob(r.id),voice:r.store==='assets'?copies.get(r.id):undefined});
 for(const r of voices.recordings)rows.push({group:'语音',title:(r.charName||'聊天')+' · 原始录音',bytes:r.bytes,load:blob(r.ref.slice(8))});
 for(const t of voices.yiyu?.targets||[])rows.push({group:'语音',title:'一隅',bytes:t.bytes,load:asset(t.key)});
 for(const r of voices.looseAudio)rows.push({group:'语音',title:'其他音频',bytes:r.bytes,load:blob(r.id)});
 report('读取音乐索引…');
 for(const m of await inspectMusic())rows.push({group:'音乐',title:m.title||m.key.split(':').pop()!,bytes:m.bytes,load:asset(m.key),music:m});
 return rows.sort((a,b)=>Number(actionable(b))-Number(actionable(a))||b.bytes-a.bytes);
}
export async function releaseSelected(rows:Entry[],report:(s:string)=>void){
 const orphans=rows.flatMap(r=>r.image?.backup?[r.image]:[]);
 const duplicates=rows.flatMap(r=>r.voice?[r.voice]:[]);
 const music=rows.flatMap(r=>r.music?[r.music]:[]);
 let bytes=0;
 if(orphans.length)bytes+=(await clearArchivedMedia({orphans,rows:[],moments:[],images:0,videos:0,characters:0,bytes:0},report)).freedBytes;
 if(duplicates.length)bytes+=(await mergeDuplicateChatVoices({duplicates,bytes:duplicates.reduce((a,b)=>a+b.size,0)})).bytes;
 if(music.length)bytes+=(await clearMusic(music,report)).bytes;
 return bytes;
}
