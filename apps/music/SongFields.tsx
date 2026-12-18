import React from 'react';
import {parseLyric,useMusic,type Song} from '../../context/MusicContext';
import {lyricFields} from '../../utils/lyricCompletion';
import LyricCompletionPanel from './LyricCompletionPanel';

export function lyricSource(s:Song){
 return (s.localLyrics||'').split('\n').map((line,i)=>{
  const t=s.lyricLineTimings?.[i];
  if(t==null)return line;
  const ms=Math.round(t*1000);
  return '['+Math.floor(ms/60000)+':'+((ms%60000)/1000).toFixed(3)+']'+line;
 }).join('\n');
}
export function readLyrics(text:string):Partial<Song>{
 const timed=parseLyric(text);
 return {localLyrics:timed.length?timed.map(l=>l.text).join('\n'):text.trim(),lyricLineTimings:timed.length?timed.map(l=>l.t):undefined,lyricTimingMode:timed.length?'synced':'plain'};
}
export default function SongFields({song,text,setText,patch,disabled}:{song:Song;text:string;setText:(s:string)=>void;patch:(fields:Partial<Song>)=>void;disabled:boolean}){
 const {cfg}=useMusic();
 const [match,setMatch]=React.useState(false);
 const [error,setError]=React.useState('');
 const count=React.useMemo(()=>parseLyric(text).length,[text]);
 const input='block w-full rounded-xl bg-white border p-2 text-sm';
 return <fieldset disabled={disabled} className="min-w-0 space-y-2 text-xs">
 <input className={input} aria-label="封面链接" placeholder="封面链接（选填）" value={song.albumPic||''} onChange={e=>patch({albumPic:e.target.value})}/>
 <textarea rows={5} maxLength={200000} className={input} aria-label="编辑歌词" placeholder="粘贴歌词或带时间轴的 LRC" value={text} onChange={e=>setText(e.target.value)}/>
 <div className="flex gap-3 flex-wrap items-center">
 <label className="bg-white rounded-xl p-2 cursor-pointer">导入歌词<input hidden type="file" accept=".txt,.lrc,text/plain" onChange={async e=>{
 const file=e.target.files?.[0];e.target.value='';if(!file)return;
 try{if(file.size>200000)throw Error();setText(await file.text());setError('')}catch{setError('读取失败，请选择 200 KB 以内的歌词文件')}
 }}/></label>
 <button type="button" onClick={()=>setMatch(!match)}>{match?'收起匹配':'自动匹配'}</button>
 {text&&<button type="button" onClick={()=>setText('')}>清空歌词</button>}
 <span>{count?count+' 行时间轴':text?'纯文字':'暂无歌词'}</span></div>
 {error&&<p role="alert">{error}</p>}
 {match&&<LyricCompletionPanel cfg={cfg} tracks={[{id:String(song.id),name:song.name,artists:song.artists,album:song.album,duration:song.duration,lyrics:text}]} onSave={async(_,candidate)=>{
 const fields=lyricFields(candidate);if(!fields.localLyrics)return false;
 setText(lyricSource({...song,...fields}));setMatch(false);return true;
 }}/>}
 </fieldset>
}
