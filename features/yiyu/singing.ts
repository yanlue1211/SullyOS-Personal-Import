import {encodeMonoWav} from '../personal/chatMedia/recording';
import {excerpt,stamp,timeline} from './performance';
import {guideWave,validGuide} from './guide';
import {getItem,getSpaceContext,transact,spaceIn} from './storage';
import {result,type Item} from './schema';
import {getScheduleDateKey} from '../../utils/scheduleTime';
import {loadVoiceClone} from '../songwriting/voiceClone';
import {haimianCall} from '../songwriting/production';
import {fetchSongFile} from '../songwriting/download';

export const prompt="日常随口清唱，使用指定专属音色，单人独唱。声音像近距离手机录下的未加工人声：纯干声、零人工混响、无回声、无延迟，不加空间或录音棚音效，不叠唱、不加和声、不重度修音、不添加伴奏、鼓点、乐器或其他人声。参考音频中的伴奏、混响和制作效果不是目标，只参考原有的主唱旋律。严格保留参考音频的原调（原Key）、绝对音高、旋律走向、节奏、速度、句间停顿与给定歌词；不升降调、不改变八度、不重新编曲、不改编旋律、不新增转音或即兴段落。即使参考音色与专属音色不同，也不因性别或音域自动移调；用所选专属音色自然演唱，不模仿原唱声线。保留自然呼吸和换气，声音轻松、真实，像日常唱给熟悉的人听。只唱指定连续片段，从第一句开头唱到最后一个字自然收音，保留自然尾音，不跳句、不改词、不重复副歌、不扩写成完整歌曲，不加前奏和尾奏，唱完最后一句就结束。";
export const trial={text:'阳台上有只小麻雀\n歪着脑袋等我唱完\n我才刚刚唱到一半\n它就抢着唱下一段',score:'12353532--0012356565--0035653212--0012353211--00'};
const identity=(item:Item)=>JSON.stringify([item.id,item.charId,item.at,item.type,item.text,item.music,item.performance,item.score]);
export async function voiceFor(charId:string){
  const voice=await loadVoiceClone(charId);
  if(voice?.state!=='ready'||!/^\d+$/.test(voice.id))throw Error('请先在写歌里为当前角色绑定可用的海绵音色');
  return voice.id;
}
export function credentials(){
  const saved=JSON.parse(localStorage.getItem('songwriting:haimian-credentials:v1')||'null');
  if(!saved?.cookie?.trim()||!saved?.token?.trim())throw Error('请先在写歌里保存海绵连接凭证');
  return {token:saved.token,cookie:saved.cookie};
}
async function songPhrase(item:Item,position:number,limit:number){
  const {loadMusicArchive,loadMusicPlayback}=await import('./musicPlayback');
  const {musicApi,loadMusicCfgStandalone}=await import('../../context/MusicContext');
  const {fetchBlobForShare}=await import('../../utils/shareExport');
  if(!item.music)throw Error('歌曲不存在');
  const archive=await loadMusicArchive(item.charId,item.id);
  if(!archive||archive.isTrial)throw Error('需要完整音迹，试听片段暂不裁剪');
  const library=item.music.source==='library'?(await (await import('./musicPreparation')).resolveLibraryRecording(item.charId,item.music)):undefined;
  const plan=item.performance;
  if(plan?.mode==='cover'){
    const {coverSource}=await import('../songwriting/cover');
    const file=await coverSource(library||{id:item.music.songId,name:item.title,artists:item.music.artists,album:item.music.album,albumPic:'',duration:0,fee:0});
    return {lyrics:file.lyrics,blob:file.blob,start:0,end:file.duration};
  }
  const lrc=library?library.localLyrics:(await musicApi.lyric(loadMusicCfgStandalone(),item.music.songId))?.lrc?.lyric;
  const rows=timeline(lrc||'',library);
  if(!rows.length)throw Error('没有可靠的逐句时间轴，暂不清唱');
  if(plan&&await stamp(rows)!==plan.stamp)throw Error('歌词时间轴已变化，无法确认原选段');
  const source=await loadMusicPlayback(item.charId,item.id);
  try{
    const blob=await fetchBlobForShare(source.url,'audio/mpeg');
    if(!blob.size||blob.size>32*1024*1024)throw Error('音频为空或超过32MB');
    const decoder=new OfflineAudioContext(1,1,48000);
    const audio=await decoder.decodeAudioData(await blob.arrayBuffer());
    const first=plan?.first??(rows.findIndex(r=>r.at>=position&&r.words)+1);
    const fallback=rows.findIndex((r,i)=>i>=first&&(!r.words));
    let last=plan?.last??Math.min(first+limit-1,rows.length-1,fallback<0?rows.length:fallback);
    if(!plan&&first>0&&last>first&&!rows.some((r,i)=>r.words&&(i<first-1||i>=last)))last--;
    const phrase=excerpt(rows,first,last,audio.duration);
    const renderer=new OfflineAudioContext(1,Math.floor((phrase.end-phrase.start)*48000),48000);
    const node=renderer.createBufferSource();
    node.buffer=audio;node.connect(renderer.destination);node.start(0,phrase.start,phrase.end-phrase.start);
    const clip=await renderer.startRendering();
    return {...phrase,blob:encodeMonoWav(clip.getChannelData(0),48000)};
  }finally{if(source.revoke)URL.revokeObjectURL(source.url);}
}
export async function prepare(charId:string,itemId?:string,position=0,limit=2){
  const space=await getSpaceContext(charId);
  if(!space)throw Error('请先开启一隅');
  const voice=await voiceFor(charId);
  const item=itemId?await getItem(charId,itemId):undefined;
  if(item&&item.author!=='char')throw Error('仅支持角色作品');
  const clip=item?.music?await songPhrase(item,position,limit):(()=>{
    const score=item?item.score:trial.score;
    if(!validGuide(score)||item&&item.type!=='singing')throw Error('缺少旋律');
    return {lyrics:item?.text??trial.text,blob:guideWave(score),start:0,end:score.length*.3};
  })();
  if(!clip.lyrics.trim()||clip.lyrics.length>5000||clip.blob.size>28800044)throw Error('片段或歌词超长');
  return {...clip,cover:item?.performance?.mode==="cover",charId,itemId,voice,generation:space.generation,identity:item&&identity(item),score:item?item.score:trial.score};
}
export type Sample=Awaited<ReturnType<typeof prepare>>;
export function authTask(id:unknown):id is string{return typeof id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(id)}
export async function submit(sample:Sample,confirmed:boolean,current=()=>true){
  if(!confirmed)throw Error('未确认上传和积分消费');
  const {charId,itemId,lyrics,blob,generation}=sample;
  const auth=credentials();
  const payload=await referenceBody(blob,{voiceId:sample.voice,
    lyrics,prompt:sample.cover?(await import('../songwriting/cover')).coverPrompt:prompt+(sample.score?'电子导唱仅标示人声，请用歌声替换。C大调，100 BPM，每格八分音符，0休止，-延音。简谱：'+sample.score:''),genre:'Custom',title:sample.cover?'一隅 · 翻唱':'一隅 · 清唱'});
  const voiceId=await voiceFor(charId);
  if(voiceId!==sample.voice)throw Error('专属音色已变化，请重新选段');
  const marker=crypto.randomUUID();
  await transact(charId,true,async s=>{
    const sp=await spaceIn(s,charId);
    const row=itemId?await result<Item|undefined>(s.get(itemId)):sp;
    const char=await result<any>(s.transaction.objectStore('characters').get(charId));
    const day=getScheduleDateKey(char);
    if(!sp.enabled||!sp.current||sp.generation!==generation||!row||row.charId!==charId||
      (row.kind==='item'&&identity(row)!==sample.identity)||row.singingTask)throw Error('空间、歌曲或任务已变化');
    if(!current())throw Error('播放已取消');
    if(row.kind==='item'&&row.singingPending)throw Error('上次提交结果待核对，请查看海绵任务');
    if(row.kind==='item')s.put({...row,singingPending:marker});
    if(sp.singingDay===day)throw Error('今天已提交过清唱或翻唱，请先核对海绵任务');
    s.put({...sp,singingDay:day,singingMarker:marker,revision:sp.revision+1});
  });
  const data=await haimianCall('/music/reference-sing',auth,payload);
  const id=data.songTaskId;
  if(!authTask(id))throw Error('任务编号未确认，请先核对海绵任务');
  await transact(charId,true,async s=>{
    const sp=await spaceIn(s,charId);
    const row=itemId?await result<Item|undefined>(s.get(itemId)):sp;
    if(sp.generation!==generation||sp.singingMarker!==marker||!row||row.charId!==charId||
      (row.kind==='item'&&identity(row)!==sample.identity)||row.singingTask)throw Error('原曲记录已变化');
    const saved={...row,singingTask:id};
    if(saved.kind==='item')delete saved.singingPending;
    s.put(saved);
  }).catch(()=>{throw Error('已提交，保存失败，请记下任务号 '+id)});
  return {id,credit:data.deductedCredit};
}
export async function query(songTaskId:string,progress?:(text:string)=>void,current=()=>true){
  if(!authTask(songTaskId))throw Error('任务编号无效');
  const auth=credentials();
  const state=await haimianCall('/music/original-status',auth,{songTaskId});
  if(state.state==='failed')throw Error('海绵生成失败，请到官网查看任务');
  if(!current())throw Error('播放已取消');
  if(state.state!=='complete'){
    progress?.('演唱中'+(Number.isFinite(state.progress)?' '+Math.floor(state.progress)+'%':'…'));
    return;
  }
  progress?.('下载中…');
  return fetchSongFile(songTaskId,auth);
}

export async function referenceBody(blob:Blob,fields:Record<string,unknown>){
  if(!blob.size||blob.size>28800044)throw Error('参考音频最多5分钟');
  const meta={...fields,confirmUpload:true,confirmSpend:true};
  if(blob.size>2880044){
    const caps=await fetch('https://nuomi-haimian.yanlue.workers.dev/music/reference-limits',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!caps.ok||(await caps.json()).binary!==1)throw Error('海绵服务还未支持长音频，本次未提交');
    const header=new TextEncoder().encode(JSON.stringify(meta));
    const size=new DataView(new ArrayBuffer(4));
    size.setUint32(0,header.length);
    return new Blob([size.buffer,header,blob],{type:'application/octet-stream'});
  }
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let raw='';
  for(let n=0;n<bytes.length;n+=16384)raw+=String.fromCharCode(...bytes.subarray(n,n+16384));
  const audioBase64=btoa(raw);
  return {...meta,audioBase64};
}
export async function freshLink(songTaskId:string){
  if(!authTask(songTaskId))throw Error('任务编号无效');
  const data=await haimianCall('/music/original-download',credentials(),{songTaskId});
  if(!/^https:\/\//.test(data.mediaUrl))throw Error('暂无有效链接');
  return String(data.mediaUrl);
}
