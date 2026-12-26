import {archivedCard} from './cardCleanup';
import {scanMoments,detachMoments,type MomentTarget} from '../moments/cleanup';
import {MOMENTS_CHANGED} from '../moments/schema';
import {CONTENT_FAVORITES_INDEX_ASSET_ID,imageFingerprint,type ContentFavorite} from '../../utils/contentFavorites';
function protectFavorites(raw:any){
 const ids=new Set<number>(),images=new Set<string>();
 const items:ContentFavorite[]=Array.isArray(raw)?raw:raw?.items??[];
 if(raw!=null&&!Array.isArray(raw)&&!Array.isArray(raw.items))throw Error('收藏索引异常，暂停清理');
 for(const f of items){
  if(f.kind==='image'){
   images.add(f.fingerprint);
   for(const r of f.references)if(r.source==='chat')ids.add(r.messageId);
  }else if(f.kind==='chat'){
   ids.add(f.messageId);for(const m of f.conversation||[])ids.add(m.messageId);
  }
 }
 return (m:Message)=>ids.has(m.id)||(m.type==='image'&&images.has(imageFingerprint(m.content)))||!!archivedCard(m)?.refs.some(ref=>images.has(imageFingerprint(ref)));
}
import {loadCharacterContextMessageIds,resolveContextRangeMode,clampManualContextLimit,computeContextRangeSnapshot} from '../../utils/chatContextRange';
import {DB,openDB} from '../../utils/db';
import type {CharacterProfile,Message} from '../../types';
import {getReliableMemoryPalaceHighWaterMark,getLocalMemoryPalaceHighWaterMark} from '../../utils/memoryPalace/highWaterMark';
import {MOMENTS_STORE} from '../moments/schema';
import {isBlobRef} from '../../utils/blobRef';
import {externalMediaRefs,mediaTransaction,reviewMedia,scanOrphanMedia,type MediaFile} from '../../utils/mediaReclaim';
import {withAssetReferenceLock} from '../../utils/assetReferenceLock';
import {idbResult,transactionDone} from '../workroom/schema';
import {tryAcquireMaintenanceLock,currentMaintenanceHolder,releaseMaintenanceLock} from '../../utils/maintenanceLock';
import {mediaText,readRealMedia} from './format';
export interface ArchivedMediaCandidate {recognizedVideo?:true;id:number;charId:string;kind:'image'|'video';signature:string;refs:string[];inlineBytes:number}
export interface ArchivedMediaPreview {protectedBytes?:number;protectedFiles?:number;history?:MediaFile[];moments?:MomentTarget[];issue?:string;unreadable?:number;orphans?:MediaFile[];rows:ArchivedMediaCandidate[];bytes:number;images:number;videos:number;characters:number}
// Strictly below the hidden-original boundary AND no newer than the successful memory waterline.
export function isArchivedMediaMessage(m:Message,char:CharacterProfile|undefined,hwm:number):boolean{return !!char&&!m.groupId&&Number.isFinite(hwm)&&hwm>0&&m.id<=hwm&&m.id<(char.hideBeforeMessageId||0)&&!m.metadata?.mediaCleared;}
function archivedStory(m:Message,entry:any):boolean{return !m.groupId&&m.metadata?.source==='story_theater'&&m.metadata?.theaterArchived===true&&!m.metadata?.mediaCleared&&m.metadata?.theaterId===entry?.id&&Array.isArray(entry?.archives)&&entry.archives.some((a:any)=>Number.isFinite(a.fromMessageId)&&Number.isFinite(a.toMessageId)&&m.id>=a.fromMessageId&&m.id<=a.toMessageId&&(a.strategy==='summary'?typeof a.summary==='string'&&!!a.summary.trim():a.strategy==='vector'));}
function signature(m:Message):string{const text=m.content+'\n'+JSON.stringify(m.metadata??null);let a=2166136261,b=2654435761;for(let i=0;i<text.length;i++){const n=text.charCodeAt(i);a=Math.imul(a^n,16777619);b=Math.imul(b^n,2246822519);}return `${text.length}:${a>>>0}:${b>>>0}`;}
function candidate(m:Message):ArchivedMediaCandidate|undefined{
 if(m.metadata?.visionPending || m.metadata?.mediaPending || m.metadata?.status==='pending')return;
 const card=archivedCard(m);
 if(card)return {id:m.id,charId:m.charId,kind:'image',signature:signature(m),refs:[...new Set(card.refs)],inlineBytes:0};
 if(m.type==='moments_card'||m.type==='friend_feed_share_card')return;

 const media=readRealMedia(m.metadata?.realMedia);if(!media&&m.type!=='image')return;if(!media&&(!m.content||(!isBlobRef(m.content)&&!m.content.startsWith('data:image/'))))return;
 const refs=new Set<string>();if(media){for(const ref of [media.originalRef,...media.frames.map(f=>f.image)])if(isBlobRef(ref))refs.add(ref);}else if(isBlobRef(m.content))refs.add(m.content);
 let inlineBytes=0;
 if(!media&&m.content.startsWith('data:image/')){
  if(!/^data:image\/[a-z0-9.+-]+;base64,/i.test(m.content))return;
  try{inlineBytes=atob(m.content.slice(m.content.indexOf(',')+1)).length;}catch{return;}
  if(!inlineBytes)return;
 }
 return {id:m.id,charId:m.charId,kind:media?.kind||'image',signature:signature(m),refs:[...refs],inlineBytes};
}
// Only expand the boundary on explicit selection. Story archives keep their own checks.
function recognizedVideo(m:Message){
 if(m.role!=='user'||m.metadata?.mediaCleared||m.metadata?.secretNoteIds?.length||m.metadata?.source==='story_theater')return false;
 const media=readRealMedia(m.metadata?.realMedia);
 return media?.kind==='video' && (!!media.understanding ||
   (typeof m.metadata?.visionDescription==='string' && !!m.metadata.visionDescription.trim()));
}
export async function scanArchivedMedia(charId?:string,onProgress?:(label:string)=>void,includeRecognized=false):Promise<ArchivedMediaPreview>{
 const favorites=await DB.getAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID);
 const protectedItem=protectFavorites(favorites);
 const moments=charId?[]:await scanMoments(favorites);
 const chars=(await DB.getAllCharacters()).filter(c=>!charId||c.id===charId),owners=new Map(chars.map(c=>[c.id,c])),water=new Map<string,number>();
 for(const char of chars)water.set(char.id,await getReliableMemoryPalaceHighWaterMark(char.id));
 const stories=new Map((await DB.getStoryTheaters()).map(e=>['story-theater:'+e.id,e]));
 const rows:ArchivedMediaCandidate[]=[];let after:IDBValidKey|null=null;
 for(;;){const page=await DB.getStoreRowsPage('messages',after,100);for(const m of page.rows as Message[])if((!charId||m.charId===charId)&&(isArchivedMediaMessage(m,owners.get(m.charId),water.get(m.charId)||0)||(includeRecognized&&recognizedVideo(m))||archivedStory(m,stories.get(m.charId)))){const value=candidate(m);if(value&&!protectedItem(m)){
   if(includeRecognized && value.kind==='video' && m.metadata?.source!=='story_theater'){
    if(!recognizedVideo(m))continue;
    value.recognizedVideo=true;
   }
   rows.push(value);
  }}if(page.lastKey===null||page.rows.length<100)break;after=page.lastKey;}
 for(const char of chars){const protectedIds=await loadCharacterContextMessageIds(char,rows.filter(r=>r.charId===char.id));for(let i=rows.length-1;i>=0;i--)if(rows[i].charId===char.id&&!rows[i].recognizedVideo&&protectedIds.has(rows[i].id))rows.splice(i,1);}
 const refs=new Set([...rows,...moments].flatMap(r=>r.refs));
 const byId=new Map(rows.map(r=>[r.id,r]));
 const projected=await scanOrphanMedia(await openDB(),onProgress,{refs,project:(store,row)=>{
  if(store==='messages'){
   const plan=byId.get(row.id);
   if(!plan||signature(row)!==plan.signature)return row;
   const card=archivedCard(row);
   if(card)return {...row,metadata:card.metadata};
   const metadata={...row.metadata};
  const understanding=metadata.realMedia?.understanding;
  if(understanding)Object.assign(metadata,{archivedVideoUnderstanding:understanding});
  delete metadata.realMedia;
   return {...row,metadata,content:row.type==='image'&&!row.metadata?.realMedia?'':row.content};
  }
  if(store===MOMENTS_STORE){
   const post=row.kind==='seen'?row.projection:row;
   if(!Array.isArray(post?.media))return row;
   const media=post.media.map((m:any)=>moments.some(t=>t.id===post.id&&t.signature===JSON.stringify(m))?{...m,ref:undefined,frames:undefined}:m);
   return post===row?{...post,media}:{...row,projection:{...post,media}};
  }
  return row;
 }});
 const bytes=rows.reduce((n,r)=>n+r.inlineBytes,0)+projected.history.reduce((n,f)=>n+f.bytes,0);
 return {rows,moments,...projected,orphans:charId?[]:projected.orphans,bytes,images:rows.filter(r=>r.kind==='image').length,videos:rows.filter(r=>r.kind==='video').length,characters:new Set(rows.map(r=>r.charId)).size};
}
/** One DB transaction covers detach, complete reference scan and deletion, so failures roll back together. */
export async function clearArchivedMedia(preview:ArchivedMediaPreview,onProgress?:(label:string)=>void):Promise<{releasedFiles:number;momentCount:number;unreadable:number;recovered:number;cleared:number;freedBytes:number;retainedFiles:number;skipped:number}>{
 if(!tryAcquireMaintenanceLock('归档图片与视频清理'))throw Error(`请等待「${currentMaintenanceHolder()}」完成`);
 try{
 return await withAssetReferenceLock('exclusive',async()=>{
 const db=await openDB(),mark=await externalMediaRefs(db);
 const tx=mediaTransaction(db,'readwrite'),done=transactionDone(tx);void done.catch(()=>{});
 let releasedFiles=0,momentCount=0,recovered=0,unreadable=0;
 const clearedIds:number[]=[];let cleared=0,freedBytes=0,retainedFiles=0,skipped=0;
 try{
 const refs=new Set<string>(),owners=new Map<string,CharacterProfile>(),water=new Map<string,number>();
 for(const id of new Set(preview.rows.map(r=>r.charId))){const char=await idbResult<CharacterProfile|undefined>(tx.objectStore('characters').get(id));if(char)owners.set(id,char);const row=await idbResult<any>(tx.objectStore('assets').get('mp_hwm_v1_'+id));const hwm=typeof row?.data==='number'?row.data:row?.data?.msgId;water.set(id,Math.max(getLocalMemoryPalaceHighWaterMark(id),Number(hwm)||0));}
 const protectedMessages=new Set<number>();
 for(const char of owners.values())if(resolveContextRangeMode(char)==='manual'){const refs:Message[]=[];await new Promise<void>((resolve,reject)=>{const request=tx.objectStore('messages').index('charId').openCursor(IDBKeyRange.only(char.id),'prev');request.onsuccess=()=>{const cursor=request.result;if(!cursor||refs.length>=clampManualContextLimit(char.contextLimit)){resolve();return;}const row=cursor.value;if(!row.groupId)refs.push({id:row.id,timestamp:row.timestamp} as Message);cursor.continue();};request.onerror=()=>reject(request.error);});computeContextRangeSnapshot(refs,char,water.get(char.id)||0).messages.forEach(m=>protectedMessages.add(m.id));}
 const favorites=(await idbResult<any>(tx.objectStore("assets").get(CONTENT_FAVORITES_INDEX_ASSET_ID)))?.data;
 const protectedItem=protectFavorites(favorites);
 if(preview.moments?.length){
  momentCount=await detachMoments(tx,preview.moments,favorites,refs);
  skipped+=preview.moments.length-momentCount;
 }
 let processed=0;
 for(const planned of new Map(preview.rows.map(r=>[r.id,r])).values()){
  if(processed<20||processed%20===0||processed===preview.rows.length-1)onProgress?.(`复核并清理归档附件（${processed+1}/${preview.rows.length}）`);
  processed++;
  const m=await idbResult<Message|undefined>(tx.objectStore('messages').get(planned.id));
  const story=m?.metadata?.source==='story_theater'?await idbResult<any>(tx.objectStore('story_theaters').get(m.metadata.theaterId)):undefined;
  const allowed=m && (planned.recognizedVideo
    ? recognizedVideo(m)
    : !protectedMessages.has(m.id)&&(isArchivedMediaMessage(m,owners.get(m.charId),water.get(m.charId)||0)||archivedStory(m,story)));
  if(!m||!allowed||protectedItem(m)||m.charId!==planned.charId||signature(m)!==planned.signature){skipped++;continue;}
  const current=candidate(m);if(!current||current.kind!==planned.kind){skipped++;continue;}current.refs.forEach(r=>refs.add(r));
  const card=archivedCard(m);
  if(card){
   await idbResult(tx.objectStore('messages').put({...m,metadata:card.metadata}));
   cleared++;clearedIds.push(m.id);continue;
  }
  const metadata:Record<string,any>={...m.metadata,mediaCleared:{kind:current.kind,at:Date.now()}};
  const understanding=metadata.realMedia?.understanding;
  if(understanding)Object.assign(metadata,{archivedVideoUnderstanding:understanding});
  delete metadata.realMedia;
  const description=typeof metadata.visionDescription==='string'?metadata.visionDescription.trim():'';
  const original=readRealMedia(m.metadata?.realMedia);
  let videoText=m.content;
  if(original?.understanding){
   const {visual,audio,audioStatus}=original.understanding;
   if(!videoText.trim())videoText=mediaText(original);
   else {
    if(!videoText.includes(visual))videoText+='\n完整视频理解：'+visual;
    if(audioStatus==='separate'&&audio&&!videoText.includes(audio))videoText+='\n音轨理解：'+audio;
   }
  }
  const content=current.kind==='video'?videoText+'\n【原视频与截帧已清理】':(readRealMedia(m.metadata?.realMedia)?m.content:'【历史图片】')+'\n【原图已清理】';
  await idbResult(tx.objectStore('messages').put({...m,type:'text',content:content+(description&&!content.includes(description)?'\n保留的画面描述：'+description:''),metadata}));cleared++;clearedIds.push(m.id);freedBytes+=current.inlineBytes;if(current.inlineBytes)releasedFiles++;
 }
 onProgress?.('正在检查共用文件引用…');
 const outcome=await reviewMedia(tx,mark,preview.orphans??[],refs,onProgress);
 releasedFiles+=outcome.eligible.length;retainedFiles=outcome.protectedCount;freedBytes+=outcome.freed;recovered=outcome.recovered;unreadable=outcome.unreadable;
 await done;
 }catch(error){try{tx.abort();}catch{}await done.catch(()=>{});throw error;}
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('archived-media-cleaned',{detail:{ids:clearedIds}}));
 if(momentCount && typeof window!=="undefined")window.dispatchEvent(new Event(MOMENTS_CHANGED));
 return {releasedFiles,momentCount,cleared,freedBytes,retainedFiles,skipped,recovered,unreadable};
 });
 }finally{releaseMaintenanceLock();}
}
