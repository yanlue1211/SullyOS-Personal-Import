import {DB} from '../../../utils/db';
import {getReliableMemoryPalaceHighWaterMark} from '../../../utils/memoryPalace/highWaterMark';
import {loadLocalAlbumStandalone,type Song} from '../../../context/MusicContext';
import {normalizeSongIdentity,searchNeteaseSongCandidates} from '../../../utils/songSearch';
import {getOrAnalyzeSongSound,isSongListeningAvailable} from '../../../utils/songListening';
import {getSongSoundRecord,listSongSoundRecords,type SongSoundRecord} from './storage';
import {songArchiveMatch,songArchiveCardContent,SONG_RECALL_UPDATED} from './keywords';

export const SONG_LOOKUP_KEY='personal-song-archive-lookup-v1';
export const SONG_LOOKUP_GUIDE='【音迹歌曲检索】User提到想听或聊某首具体歌曲，而当前资料没有可靠的歌曲声音信息，或你确实需要了解该歌时，输出一条独立指令 [[SONG_LOOKUP:歌名 | 歌手]]（歌手不知道可省略，不要编造）。先等待真实检索结果再回复；每轮最多一首。已有足够的音迹资料时直接聊天，不重复检索；仅提到歌手或歌名不必搜索。此工具只获取歌曲声音资料，不点播、不切换播放器、不写听歌日记。只有明确要操作共享播放器才用点歌工具。';
export const songLookupEnabled=async()=> (await DB.getAsset(SONG_LOOKUP_KEY))==='true';
export const setSongLookupEnabled=async(enabled:boolean)=>{await DB.saveAsset(SONG_LOOKUP_KEY,String(enabled));};
const token=/\[\[\s*SONG_LOOKUP\s*[:：]/gi;
export function parseSongLookupDirective(raw:string):{requested:boolean;query?:string;text:string}{
 const starts=[...raw.matchAll(token)];
 if(!starts.length)return {requested:false,text:raw};
 const actionText=raw.replace(/<(心声|语音|字幕|翻译)\s*>[\s\S]*?(?:<\/\1\s*>|$)/g,'').replace(/\[html\][\s\S]*?(?:\[\/html\]|$)/gi,'');
 const matches=[...actionText.matchAll(/\[\[\s*SONG_LOOKUP\s*[:：]\s*([^\]\r\n]+?)\s*\]\]/gi)];
 const query=matches.length===1&&starts.length===1?matches[0][1].trim():undefined;
 return {requested:true,query:query&&query.length<=200?query:undefined,text:raw.replace(/\[\[\s*SONG_LOOKUP\s*[:：][\s\S]*?(?:\]\]|$)/gi,'').trim()};
}
export function hasSongLookupGuide(messages:Array<{role:string;content:any}>):boolean{
 return messages.some(m=>m.role==='system'&&typeof m.content==='string'&&m.content.includes(SONG_LOOKUP_GUIDE));
}
/** A lookup gets one continuation, never a second round of paid actions. Preserve ordinary presentation tags. */
export function songLookupReplyText(raw:string):string{
 return raw.replace(/\[\[(?!\s*(?:SEND_EMOJI|QUOTE)\s*[:：])[\s\S]*?(?:\]\]|$)/gi,'')
  .replace(/<(一隅|星愿瓶|造物间|逛商城|生活状态|回应状态)\s*>[\s\S]*?(?:<\/\1\s*>|$)/g,'')
  .replace(/\[(?:ACTION\s*:|schedule_message\b|[记記][录錄]\s*[:：])[^\]\n]*\]/gi,'').trim();
}
type NamedSong={name:string;artists:string};
const artistNames=(artists:string)=>String(artists||'').split(/\s*[/、,，;&＆]\s*/).map(normalizeSongIdentity).filter(Boolean).sort();
const artistKey=(artists:string)=>artistNames(artists).join('|');
const matches=(item:NamedSong,title:string,artist:string)=>normalizeSongIdentity(item.name)===normalizeSongIdentity(title)&&(!artist||artistNames(item.artists).includes(normalizeSongIdentity(artist)));
const ambiguous=(items:NamedSong[],artist:string)=>!artist&&new Set(items.map(item=>artistKey(item.artists))).size>1;
export interface SongLookupResult {status:'found'|'ambiguous'|'missing'|'unavailable'|'failed';content:string;cardId?:number}
const failure=(status:Exclude<SongLookupResult['status'],'found'>,content:string):SongLookupResult=>({status,content});
/** Same recall identity and message shape as existing keyword cards. No new memory path. */
export async function persistLookupCard(charId:string,record:SongSoundRecord,signal?:AbortSignal):Promise<number>{
 const match=songArchiveMatch(record),content=songArchiveCardContent(match);
 const hwm=await getReliableMemoryPalaceHighWaterMark(charId);
 const rows=await DB.getMessagesByCharId(charId,true);
 const previous=rows.filter(m=>m.metadata?.source==='song-archive-recall'&&m.metadata.recallKey===match.key).sort((a,b)=>b.id-a.id)[0];
 if(previous&&previous.id>hwm&&previous.content===content)return previous.id;
 signal?.throwIfAborted();
 const id=await DB.saveMessageOnce(`song-archive-recall:${match.key}:after:${previous?.id||0}`,{
  charId,role:'system',type:'text',content,metadata:{source:'song-archive-recall',recallKey:match.key,recallKind:'song',recallTitle:match.title},
 });
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(SONG_RECALL_UPDATED,{detail:{charId}}));
 return id;
}
export async function lookupSongForChat(query:string,charId:string,signal?:AbortSignal):Promise<SongLookupResult>{
 signal?.throwIfAborted();
 if(!await songLookupEnabled())return failure('unavailable','本轮未能检索歌曲；不要假装已听到。');
 const [title,artist='']=query.trim().split(/\s*\|\s*|\s+[-—–]\s+/);
 if(!title||!normalizeSongIdentity(title)||query.length>200)return failure('missing','歌名不明确，请自然确认歌名或歌手。');
 const ask=()=>failure('ambiguous','找到多位歌手的同名歌曲，尚未选择版本或识别音频。请自然确认是哪位歌手的版本。');
 try{
  const [archives,local]=await Promise.all([listSongSoundRecords(),Promise.resolve(loadLocalAlbumStandalone())]);
  signal?.throwIfAborted();
  const saved=archives.filter(row=>matches({name:row.songName,artists:row.artists},title,artist));
  const localMatches=local.filter(song=>matches(song,title,artist));
  if(ambiguous([...saved.map(row=>({name:row.songName,artists:row.artists})),...localMatches],artist))return ask();
  let record:SongSoundRecord|null=saved[0]??null;
  if(!record){
   let song:Song|undefined=localMatches[0];
   if(!song){
    const results=await searchNeteaseSongCandidates(query);
    signal?.throwIfAborted();
    if(ambiguous(results,artist))return ask();
    song=results[0];
   }
   if(!song)return failure('missing','未找到匹配的歌曲，不要假装听到；可以确认歌手或歌名。');
   record=await getSongSoundRecord(song.id);
   if(!record){
    if(!isSongListeningAvailable())return failure('unavailable','找到了《'+song.name+'》，但没有可用的真实声音资料，不要编造声音细节。');
    signal?.throwIfAborted();
    if(!await songLookupEnabled())return failure('unavailable','本轮未能检索歌曲。');
    await getOrAnalyzeSongSound(song,false,async()=>{
     signal?.throwIfAborted();
     if(!await songLookupEnabled())throw Error('歌曲检索已关闭');
    });
    signal?.throwIfAborted();
    record=await getSongSoundRecord(song.id);
   }
  }
  if(!record)return failure('failed','未获得真实歌曲声音资料，不要编造听到的内容。');
  signal?.throwIfAborted();
  if(!await songLookupEnabled())return failure('unavailable','本轮未能检索歌曲。');
  const cardId=await persistLookupCard(charId,record,signal);
  return {status:'found',cardId,content:songArchiveCardContent(songArchiveMatch(record))};
 }catch(error){
  signal?.throwIfAborted();
  return failure('failed','本次歌曲检索或声音资料获取失败，不要假装已听到，也不要再次调用工具；自然回应User或请对方提供歌名、歌手。');
 }
}
