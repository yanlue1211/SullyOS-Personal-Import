import {CollectionPatch, type PersonalTheme} from '../../features/personal/appearance';
import TokenImg from '../os/TokenImg';
import React, {useState} from 'react';
import type {SongSheet} from '../../types';
import {loadSongAudioBlob} from '../../utils/aceStepApi';
import {fetchSongFile} from '../../features/songwriting/download';
import {useHaimianCredentials} from './HaimianCredentials';
import TaskPlayer from './TaskPlayer';

export function RecordFilter({value,change,artists}:{
  value:string[]; change:(next:string[])=>void; artists:string[];
}) {
  const [query,artist] = value;
  return <div className="sw-find">
    <input type="search" placeholder="搜索歌名或角色" aria-label="搜索作品"
      value={query} onChange={e=>change([e.target.value,artist])}/>
    <select aria-label="筛选角色" value={artist} onChange={e=>change([query,e.target.value])}>
      <option value="">全部角色</option>
      {[...new Set(artists)].filter(Boolean).map(name=><option key={name}>{name}</option>)}
    </select>
  </div>;
}

export function matchesRecord(title:string, name:string, [query,artist]:string[]) {
  return (!artist || artist===name) &&
    (title+' '+name).normalize('NFKC').toLowerCase().includes(query.trim().normalize('NFKC').toLowerCase());
}

/** Read-only projection. A finished lyric sheet alone is not a recording. */
export function originals(songs:SongSheet[],characters:{id:string;name:string}[]) {
  const rows:{id:string;source:'local'|'haimian';title:string;artist:string;version:string;at:number;coverImage?:string}[]=[];
  for (const s of songs) {
    const artist=characters.find(c=>c.id===s.collaboratorId)?.name || '创作伙伴';
    const seen=new Set<string>();
    for (const [index,a] of [s.audio,...(s.audioVersions||[])].entries()) {
      if (!a?.assetKey || seen.has(a.assetKey)) continue;
      seen.add(a.assetKey);
      rows.push({id:a.assetKey,source:'local',title:s.title,artist,coverImage:s.coverImage,at:a.generatedAt||s.lastActiveAt,
        version:index?'本地版本 '+index:'本地录音'});
    }
    seen.clear();
    for (const [index,t] of [s.production?.task,...(s.production?.taskHistory||[])].entries()) {
      if (!t?.id || t.state!=='complete' || seen.has(t.id)) continue;
      seen.add(t.id);
      rows.push({id:t.id,source:'haimian',title:t.title||s.title,artist,coverImage:s.coverImage,at:s.lastActiveAt,
        version:index?'海绵历史版 '+index:'海绵原创'});
    }
  }
  return rows.sort((a,b)=>b.at-a.at);
}

export default function RecordShelf({songs,characters,theme='green'}:{theme?:PersonalTheme;songs:SongSheet[];characters:{id:string;name:string}[]}) {
  const {credentials}=useHaimianCredentials();
  const rows=React.useMemo(()=>originals(songs,characters),[songs,characters]);
  return <RecordingList cover={row=>row.coverImage ? <TokenImg value={row.coverImage} alt="" loading="lazy" style={{width:48,height:48,objectFit:'cover',borderRadius:6}}/> : <CollectionPatch theme={theme} size={48}/>} rows={rows} title="原创成品" empty="还没有录音。点右上角的＋开始写歌。"
    rowKey={row=>row.source+':'+row.id} subtitle={row=>'与 '+row.artist+' 创作　·　'+row.version}>
    {row=>
      <TaskPlayer id={row.id} reset={0} load={async()=>{
        if(row.source==='haimian') return fetchSongFile(row.id,credentials);
        const file=await loadSongAudioBlob(row.id);
        if(!file)throw Error('未找到本地音频，请检查原手帖');
        return file;
      }}/>
    }
  </RecordingList>;
}

export function RecordingList<T extends {title:string;artist:string}>({
  rows,title,empty,rowKey,subtitle,children,tools,cover
}:{
  rows:T[];title:string;empty:string;rowKey:(row:T)=>string;subtitle:(row:T)=>string;
  children:(row:T)=>React.ReactNode;tools?:React.ReactNode;cover?:(row:T)=>React.ReactNode;
}){
  const [filters,setFilters]=useState(['','']);
  const [limit,more]=useState(15);
  const visible=rows.filter(row=>matchesRecord(row.title,row.artist,filters));
  return <section className="sw-records">
    <RecordFilter value={filters} change={next=>{setFilters(next);more(15)}} artists={rows.map(r=>r.artist)}/>
    <div className="sw-record-title"><h2>{title}　{visible.length}</h2>{tools}</div>
    {!visible.length&&<p>{rows.length?'没有匹配的歌曲':empty}</p>}
    {visible.slice(0,limit).map(row=><article key={rowKey(row)}>
      <div className="sw-track">{cover ? cover(row) : <i className="sw-record"/>}<div><strong>{row.title || '无名'}</strong>
        <small>{subtitle(row)}</small></div></div>
      {children(row)}
    </article>)}
    {visible.length>limit&&<button className="sw-more" onClick={()=>more(limit+15)}>查看更多</button>}
  </section>;
}
