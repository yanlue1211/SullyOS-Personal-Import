import React, {useEffect, useMemo, useRef, useState} from 'react';
import {loadMusicCfgStandalone, musicApi, type Song} from '../../context/MusicContext';
import {usePersonalPlaylists} from '../../hooks/usePersonalPlaylists';

const field='w-full min-w-0 rounded-xl px-3 py-3 text-sm bg-white border border-black/5';
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');

function cloudSong(row:any):Song {
  return {
    id:Number(row.id), name:row.name, artists:(row.ar||row.artists||[]).map((a:any)=>a.name).join(' / '),
    album:row.al?.name||row.album?.name||'', albumPic:row.al?.picUrl||row.album?.picUrl||'',
    duration:(row.dt||row.duration||0)/1000, fee:row.fee??0,
  };
}

export default function CoverPicker({busy,song,choose,color}:{
  busy:boolean; song?:Song; choose:(s?:Song)=>void; color:string;
}){
  const {playlists,ready,error}=usePersonalPlaylists();
  const [cloud,setCloud]=useState(false), [list,setList]=useState('');
  const [local,setLocal]=useState(''), [query,setQuery]=useState('');
  const [results,setResults]=useState<Song[]>([]), [offset,setOffset]=useState(0);
  const [loading,setLoading]=useState(false), [hint,setHint]=useState('');
  const [limit,setLimit]=useState(30);
  const sequence=useRef(0);
  useEffect(()=>()=>{sequence.current++},[]);
  const matches=useMemo(()=>{
    const term=normalize(local);
    return playlists.filter(p=>!list||p.id===list).flatMap(p=>p.songs
      .filter(s=>!term||normalize(s.name+' '+s.artists).includes(term))
      .map(s=>({song:s,detail:list?'':p.title})));
  },[local,list,playlists]);
  const rows=cloud?results.map(s=>({song:s,detail:s.album})):matches.slice(0,limit);
  function clearCloud(){
    sequence.current++; setResults([]);setOffset(0);setLoading(false);setHint('');
  }
  async function search(start=0){
    if(!query.trim()||loading||busy)return;
    const id=++sequence.current;
    setLoading(true);setHint('');
    if(!start){setResults([]);setOffset(0)}
    try{
      const data=await musicApi.search(loadMusicCfgStandalone(),query.trim(),start);
      if(id!==sequence.current)return;
      if(!data?.result || (data.code!=null && Number(data.code)!==200))throw Error();
      const raw:any[]=data.result.songs||[];
      const page=raw.filter(s=>s?.id>0&&s.name).map(cloudSong);
      const next=new Map((start?results:[]).map(s=>[s.id,s]));
      page.forEach(s=>next.set(s.id,s));
      setResults([...next.values()]);
      if(!next.size)setHint('没有找到歌曲，试试歌名或歌手');
      const end=start+raw.length;
      setOffset(raw.length && next.size>(start?results.length:0) &&
        (data.result.songCount!=null?end<data.result.songCount:raw.length===30)?end:0);
    }catch{
      if(id===sequence.current)setHint('搜索失败，请检查音乐里的网易云配置或重试');
    }finally{if(id===sequence.current)setLoading(false)}
  }
  if(song)return <div className={field+' flex items-center gap-2'}>
    <div className="flex-1 min-w-0"><strong className="block break-words">{song.name}</strong>
      <div className="text-xs opacity-70 break-words">{song.artists} · {cloud?'网易云':'本地歌单'}</div></div>
    <button disabled={busy} className="shrink-0 py-2 font-semibold" style={{color}} onClick={()=>choose()}>换歌</button>
  </div>;
  return <div className="space-y-2">
    <div className="flex bg-white/60 rounded-xl p-1 text-sm">
      {['本地歌单','网易云搜索'].map((label,i)=><button key={label} type="button" disabled={busy}
        aria-pressed={cloud===!!i} className="flex-1 py-2 rounded-lg font-medium"
        style={cloud===!!i?{background:color,color:'white'}:{}}
        onClick={()=>{if(cloud!==!!i){clearCloud();setCloud(!!i)}}}>{label}</button>)}
    </div>
    {!cloud&&<select aria-label="我的歌单" className={field} disabled={busy} value={list}
      onChange={e=>{setList(e.target.value);setLimit(30)}}>
      <option value="">全部本地歌单</option>
      {playlists.map(p=><option key={p.id} value={p.id}>{p.title} · {p.songs.length} 首</option>)}
    </select>}
    <form className="flex gap-2" onSubmit={e=>{e.preventDefault();if(cloud)void search()}}>
      <input type="search" aria-label={cloud?'搜索网易云':'搜索本地歌单'} disabled={busy}
        className={field+' flex-1'} placeholder="搜索歌名或歌手" value={cloud?query:local}
        onChange={e=>{if(cloud){clearCloud();setQuery(e.target.value)}else{setLocal(e.target.value);setLimit(30)}}}/>
      {cloud&&<button className="px-3 text-sm text-white rounded-xl disabled:opacity-50" style={{background:color}}
        disabled={busy||loading||!query.trim()}>搜索</button>}
    </form>
    <p role="status" className="text-xs opacity-80">{cloud?(loading?'搜索中…':hint):
      error?'歌单读取失败，请重试':!ready?'读取中…':!playlists.length?'还没有本地歌单，可以切到网易云搜索':!matches.length?'没有匹配的歌曲':''}</p>
    {!!rows.length&&<div className="rounded-xl bg-white/80 divide-y divide-black/5 max-h-56 overflow-y-auto overscroll-contain">
      {rows.map(({song:s,detail},i)=><button type="button" key={s.id+'-'+i} disabled={busy||loading}
        onClick={()=>choose(s)} className="block w-full text-left px-3 py-2.5 active:bg-black/5">
        <span className="block text-sm font-medium break-words">{s.name}</span>
        <span className="block text-xs opacity-70 break-words">{[s.artists,detail].filter(Boolean).join(' · ')}</span>
      </button>)}
      {(cloud?offset>0:matches.length>limit)&&<button disabled={busy||loading} className="w-full py-3 text-xs"
        onClick={()=>cloud?void search(offset):setLimit(n=>n+30)}>加载更多</button>}
    </div>}
  </div>;
}
