import {musicAsset} from '../../utils/downloadableMusic';
import {loadMusicCfgStandalone,musicApi,type Song} from '../../context/MusicContext';
import {DB} from '../../utils/db';
import {encodeMonoWav} from '../personal/chatMedia/recording';
import {authTask,credentials,referenceBody,voiceFor} from '../yiyu/singing';
import {haimianCall} from './production';

export const coverPrompt='使用所选专属音色独唱，按照参考原曲逐句翻唱。保留原曲伴奏、结构、节奏、调性和人声旋律，用所选音色替换原唱，按给定歌词演唱。';
export function plainLyrics(text:string){
  return text.split(/\r?\n/).map(line=>line.replace(/\[(?:\d+:\d+[^\]]*|[a-z]+:[^\]]*)\]/gi,'').trim()).filter(Boolean).join('\n');
}
export async function coverSource(song:Song){
  let url=song.remoteAudioUrl,blob:Blob|undefined,lyrics=song.localLyrics||'';
  if(!url&&song.localAssetKey){
    const raw=await musicAsset(song.localAssetKey);
    blob=raw instanceof Blob?raw:raw?.blob;
  }else if(!url&&!song.local&&song.id>0){
    const cfg=loadMusicCfgStandalone();
    const answer=await musicApi.songUrlFresh(cfg,song.id);
    const row=answer?.data?.find((x:any)=>x.id===song.id);
    if(row?.freeTrialInfo)throw Error('这首歌只有试听片段，请选完整音源');
    url=row?.url;
    if(!lyrics)try{lyrics=(await musicApi.lyric(cfg,song.id))?.lrc?.lyric||''}catch{/* allow manual lyrics */}
  }
  if(url){
    const source=new URL(url.replace(/^http:\/\//i,'https://'));
    if(source.protocol!=='https:'||source.username||source.password)throw Error('音源地址无效');
    const r=await fetch(source.href,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(90000)});
    if(!r.ok||Number(r.headers.get('Content-Length'))>64*1024**2)throw Error('音源不可下载或超过64 MB');
    blob=await r.blob();
  }
  if(!(blob instanceof Blob)||!blob.size||blob.size>64*1024**2)throw Error('没有可用音源或文件超过64 MB');
  const audio=await new OfflineAudioContext(1,1,48000).decodeAudioData(await blob.arrayBuffer());
  if(audio.duration>300)throw Error('原曲超过5分钟，未截断或上传');
  if(song.duration>0&&(song.duration>10000?song.duration/1000:song.duration)>audio.duration+8)throw Error('音源疑似试听片段，未上传');
  const samples=audio.getChannelData(0);
  if(audio.numberOfChannels>1){
    const right=audio.getChannelData(1);
    for(let i=0;i<samples.length;i++)samples[i]=(samples[i]+right[i])/2;
  }
  return {blob:encodeMonoWav(samples,48000),lyrics:plainLyrics(lyrics),duration:audio.duration};
}

const prefix='songwriting:cover:v1:';
export type Take={key:string;title:string;artist:string;at:number;id?:string};
export function takes(){
  const rows:Take[]=[];
  for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(!key?.startsWith(prefix))continue;
    try{
      const row=JSON.parse(localStorage.getItem(key)||'null');
      if(row?.key===key&&typeof row.title==='string'&&typeof row.artist==='string'&&(!row.id||authTask(row.id)))rows.push(row);
    }catch{/* skip corrupted metadata */}
  }
  return rows.sort((a,b)=>b.at-a.at);
}
export async function cover(song:Song,char:{id:string;name:string},blob:Blob,lyrics:string){
  const auth=credentials();
  const voiceId=await voiceFor(char.id);
  lyrics=lyrics.trim();
  if(!lyrics||lyrics.length>5000)throw Error('请填写1至5000字歌词');
  const payload=await referenceBody(blob,{voiceId,lyrics,genre:'Custom',title:(song.name+' · '+char.name+'翻唱').slice(0,100),
    prompt:coverPrompt});
  const key=prefix+JSON.stringify([char.id,song.id]);
  const submit=async()=>{
    if(localStorage.getItem(key))throw Error('已有翻唱记录，请先核对下方任务');
    if(await voiceFor(char.id)!==voiceId)throw Error('音色有变化，请重新选择');
    const row:Take={key,title:song.name,artist:char.name,at:Date.now()};
    localStorage.setItem(key,JSON.stringify(row));
    const data=await haimianCall('/music/reference-sing',auth,payload);
    if(!authTask(data.songTaskId))throw Error('未收到任务号，请核对海绵记录');
    try{localStorage.setItem(key,JSON.stringify({...row,id:data.songTaskId}))}
    catch{throw Error('已提交，请记下任务号 '+data.songTaskId)}
  };
  if(navigator.locks)await navigator.locks.request(key,submit);
  else await submit();
}
export async function forget(row:Take){
  const remove=()=>{
    const current=JSON.parse(localStorage.getItem(row.key)||'null');
    if(current?.at!==row.at||current?.id!==row.id)throw Error('任务已更新，请重新查看');
    localStorage.removeItem(row.key);
  };
  if(navigator.locks)await navigator.locks.request(row.key,{ifAvailable:true},lock=>{
    if(!lock)throw Error('仍在提交，请稍后');remove();
  });
  else remove();
}
