import type {Song} from '../../context/MusicContext';

export type Performance={mode:'cover'}|{mode:'humming';first:number;last:number;stamp:string};
export type Line={at:number;words:string};
export function validPerformance(p:any):p is Performance{
  return p?.mode==='cover'?Object.keys(p).length===1:p?.mode==='humming'&&Object.keys(p).length===4&&
    Number.isSafeInteger(p.first)&&p.first>=1&&Number.isSafeInteger(p.last)&&p.last>=p.first&&p.last<=1000&&
    typeof p.stamp==='string'&&/^[a-f0-9]{64}$/.test(p.stamp);
}
export function timeline(raw:string,song?:Pick<Song,'lyricLineTimings'|'lyricTimingMode'>):Line[]{
  if(!raw||raw.length>200000)return [];
  const offset=Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0)/1000;
  const lines=raw.split(/\r?\n/);
  let rows=lines.flatMap(line=>{
    const words=line.replace(/\[[^\]]*\]/g,'').trim();
    const parsed=Array.from(line.matchAll(/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g),m=>({
      at:Math.round((Number(m[1])*60+Number(m[2])+Number('0.'+(m[3]||0))-offset)*1000)/1000,words
    }));
    return parsed;
  }).filter(x=>x.at>=0).sort((a,b)=>a.at-b.at);
  if(!rows.length&&song?.lyricTimingMode==='synced'){
    const texts=lines.map(l=>l.trim()).filter(Boolean),times=song.lyricLineTimings;
    if(times?.length===texts.length)rows=texts.map((words,i)=>({words,at:times[i]}));
  }
  if(rows.length>1000||rows.some((r,i)=>!Number.isFinite(r.at)||r.at<0||i>0&&rows[i-1].at>=r.at))return [];
  return rows.map(r=>/^(作词|作曲|编曲|制作人|混音|母带|录音)\s*[:：]/.test(r.words)?{...r,words:''}:r);
}
export async function stamp(rows:Line[]){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(rows)));
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
export function excerpt(rows:Line[],first:number,last:number,duration=Infinity){
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<1||last<first||last>=rows.length)
    throw Error('需要连续歌词和明确的结束时间');
  // LRC lines are timestamps, not necessarily whole sentences. Include clearly linked clauses.
  const joins=(left:string)=>/[,，、：:]$/.test(left);
  while(first>1&&joins(rows[first-2].words))first--;
  while(joins(rows[last-1].words)){
    if(!rows[last]?.words||last+1>=rows.length)throw Error('后半句没有可靠的结束时间，请换一句');
    last++;
  }
  const picked=rows.slice(first-1,last),start=picked[0].at,end=rows[last].at;
  if(!picked[0].words||!picked[picked.length-1].words||end>duration||end-start<0.3||end-start>300)
    throw Error('无法按完整乐句裁剪，请换一个起止位置');
  if(!rows.some((r,i)=>r.words&&(i<first-1||i>=last)))throw Error('整首请选带伴奏翻唱');
  return {start,end,lyrics:picked.map(r=>r.words).filter(Boolean).join('\n')};
}
export function performanceChoice(value:unknown,rows:Line[],fingerprint:string,trial:boolean,lyrics?:string):Performance|undefined{
  if(value===undefined||value===null)return;
  if(trial||!lyrics?.trim())throw Error('试听版或缺歌词时不能翻唱');
  if(value==='cover')return {mode:'cover'};
  const v=value as any;
  if(!v||Object.keys(v).length!==2||!fingerprint)throw Error('请只指定连续乐句的起止行');
  excerpt(rows,v.first,v.last);
  return {mode:'humming',first:v.first,last:v.last,stamp:fingerprint};
}
