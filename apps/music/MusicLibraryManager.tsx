import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import LyricCompletionPanel from './LyricCompletionPanel';
import {lyricFields,type LyricTrack,type LyricCandidate} from '../../utils/lyricCompletion';
import BulkSongImport from './BulkSongImport';
import PlaylistSongButton from './PlaylistSongButton';
import React, {useState} from 'react';
import {useOS} from '../../context/OSContext';
import {useMusic, musicApi, parseLyric, type Song} from '../../context/MusicContext';
import {putImageBlob} from '../../utils/blobRef';
import {usePersonalPlaylists} from '../../hooks/usePersonalPlaylists';
import {savePersonalPlaylistEdits,mergePlaylistSongs,updatePersonalPlaylists} from '../../utils/personalMusicLibrary';
import {DB} from '../../utils/db';
import type {CharMusicProfile, CharPlaylist} from '../../types';
import {C, MizuHeader, BokehBg, MiniPlayer, Sparkle} from './MusicUI';
import {Plus, MusicNote, Playlist, TextAlignLeft} from '@phosphor-icons/react';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import './musicLibrary.css';

export default function MusicLibraryManager({onClose, initialOwner='',initialPlaylist='',onOpenPlayer}:{onClose:()=>void;initialOwner?:string;initialPlaylist?:string;onOpenPlayer?:()=>void}) {
 const {characters,updateCharacter,addToast,userProfile}=useOS();
 const {localAlbumSongs,addLocalSong,patchSongLyrics,current,cfg,playSong,playing,togglePlay,nextSong,prevSong,listeningTogetherWith,removeListeningPartner}=useMusic();
 const [panel,setPanel]=useState<'songs'|'import'|'playlists'|'lyrics'>(initialPlaylist||initialOwner?'playlists':'songs');
 useLocalBackHandler(()=>{if(busy)return true;if(panel!=='songs')setPanel('songs');else onClose();return true;},50);
 const [owner,setOwner]=useState(initialOwner),[playlist,setPlaylist]=useState(initialPlaylist);
 const [title,setTitle]=useState(''),[artist,setArtist]=useState(''),[cover,setCover]=useState(''),[lyrics,setLyrics]=useState('');
 const [source,setSource]=useState<'file'|'url'>('url'),[audioUrl,setAudioUrl]=useState('');
 const [coverFile,setCoverFile]=useState<File|null>(null);
 const [audio,setAudio]=useState<File|null>(null),[busy,setBusy]=useState(false),[query,setQuery]=useState(''),[found,setFound]=useState<Song[]>([]);
 const [extra,setExtra]=useState<string[]>([]);
 const [playlistName,setPlaylistName]=useState('');
 const {playlists:userPlaylists,ready,error:playlistError}=usePersonalPlaylists();
 const character=characters.find(c=>c.id===owner);
 const profile:CharMusicProfile=character?.musicProfile||{bio:'',genreTags:[],signatureArtists:[],playlists:character?[]:userPlaylists,likedSongIds:[],recentPlays:[],initializedAt:Date.now(),updatedAt:Date.now()};
 const selected=profile.playlists.find(p=>p.id===playlist);
 const {requestConfirm,confirmDialog}=useConfirmDialog({portal:true,zIndex:11000});
 const target=React.useRef({owner,selected,playlists:profile.playlists});
 React.useLayoutEffect(()=>{target.current={owner,selected,playlists:profile.playlists};});
 const deletePlaylist=async()=>{
  if(!selected)return;
  const ok=await requestConfirm({title:`删除歌单「${selected.title}」？`,message:'只删除歌单，歌曲文件会保留。',confirmText:'删除'});
  if(!ok)return;
  if(target.current.owner!==owner||target.current.selected!==selected||target.current.playlists!==profile.playlists){
   addToast('歌单已变化，请重新确认。','info');return;
  }
  if(await save({...profile,playlists:profile.playlists.filter(p=>p.id!==playlist)}))setPlaylist('');
 };

 const save=async(next:CharMusicProfile)=>{try{if(character)await updateCharacter(character.id,{musicProfile:{...next,updatedAt:Date.now()}});else await savePersonalPlaylistEdits(profile.playlists,next.playlists);return true}catch{addToast('歌单保存失败','error');return false}};
 const add=async(song:Song)=>{
  if(!selected)return;
  if(mergePlaylistSongs(selected.songs,[song]).length===selected.songs.length){addToast('这首歌已经在歌单里','info');return;}
  if(await save({...profile,playlists:profile.playlists.map(p=>p.id===selected.id?{...p,songs:mergePlaylistSongs(p.songs,[{...song,source:'user' as const,addedAt:Date.now()}]),updatedAt:Date.now()}:p)}))
  addToast('已加入歌单','success');
 };
 const importSong=async()=>{
  if((source==='file'?!audio:!audioUrl.trim())||!title.trim()||busy)return;setBusy(true);
  const key='music-import-'+crypto.randomUUID();
  try{
   const timed=parseLyric(lyrics);
   let remote='';
   if(source==='url'){const url=new URL(audioUrl.trim());if(url.protocol!=='https:')throw Error('请输入 HTTPS 音频直链');remote=url.href;}
   else await DB.saveAssetRaw(key,{blob:audio,mimeType:audio?.type||'audio/mpeg'});
   const albumPic=coverFile?await putImageBlob(coverFile):cover.trim();
   const song:Song={id:-(Date.now()*1000+Math.floor(Math.random()*1000)),name:title.trim(),artists:artist.trim()||'未知歌手',album:'导入的歌曲',albumPic,duration:0,fee:0,local:true,localAssetKey:source==='file'?key:undefined,remoteAudioUrl:remote||undefined,localMimeType:audio?.type||'audio/mpeg',localLyrics:timed.length?timed.map(l=>l.text).join('\n'):lyrics.trim(),lyricLineTimings:timed.length?timed.map(l=>l.t):undefined,lyricTimingMode:timed.length?'synced':'plain'};
   addLocalSong(song);if(selected){await add(song);}setTitle('');setArtist('');setLyrics('');setCover('');setCoverFile(null);setAudio(null);setAudioUrl('');if(!selected)addToast('歌曲已保存','success');
  }catch(e){addToast('导入失败：'+String(e),'error');}finally{setBusy(false);}
 };
 const attachLyrics=async(song:Song,file?:File)=>{
  if(!file)return;if(file.size>200000){addToast('歌词文件过大','error');return;}
  try{const text=await file.text(),timed=parseLyric(text),updated={...song,localLyrics:timed.length?timed.map(l=>l.text).join('\n'):text.trim(),lyricLineTimings:timed.length?timed.map(l=>l.t):undefined,lyricTimingMode:(timed.length?'synced':'plain') as 'synced'|'plain'};
   if(character)await Promise.resolve(updateCharacter(character.id,{musicProfile:{...profile,playlists:profile.playlists.map(p=>({...p,songs:p.songs.map(s=>s.id===song.id?{...s,...updated}:s)})),updatedAt:Date.now()}}));
   else {await updatePersonalPlaylists(lists=>lists.map(p=>({...p,songs:p.songs.map(s=>s.id===song.id?{...s,...updated}:s)})));addLocalSong(updated);}
   addToast('歌词已更新','success');
  }catch(e){addToast('歌词导入失败：'+String(e),'error');}
 };
 const lyricControl=(song:Song)=><label className="shrink-0 whitespace-nowrap rounded-xl border px-3 py-2 text-xs bg-white cursor-pointer">导入歌词<input aria-label={'导入歌词 '+song.name} type="file" accept=".lrc,.txt,text/plain" className="hidden" onChange={e=>{const f=e.target.files?.[0];e.target.value='';void attachLyrics(song,f);}}/></label>;
 const lyricSongs=[...new Map([...localAlbumSongs,...profile.playlists.flatMap(p=>p.songs)].filter(s=>s.local||s.remoteAudioUrl||s.localAssetKey).map(s=>[s.id,s])).values()];
 const lyricTracks:LyricTrack[]=lyricSongs.map(s=>({id:String(s.id),name:s.name,artists:s.artists,album:s.album,duration:s.duration,url:s.remoteAudioUrl,assetKey:s.localAssetKey,lyrics:s.localLyrics}));
 const saveMatchedLyrics=async(track:LyricTrack,candidate:LyricCandidate,overwrite:boolean)=>{
  const song=lyricSongs.find(s=>String(s.id)===track.id);if(!song)return false;
  const fields=lyricFields(candidate);if(!fields.localLyrics)return false;
  const same=(s:Song)=>s.id===song.id||!!song.remoteAudioUrl&&s.remoteAudioUrl===song.remoteAudioUrl||!!song.localAssetKey&&s.localAssetKey===song.localAssetKey;
  const patch=<T extends Song>(s:T):T=>same(s)&&(overwrite||!s.localLyrics?.trim())?{...s,...fields}:s;
  await updatePersonalPlaylists(lists=>lists.map(p=>({...p,songs:p.songs.map(patch)})));
  if(characters.some(c=>c.musicProfile?.playlists.some(p=>p.songs.some(same)))&&confirm('同时同步到角色歌单中的这首歌？'))for(const c of characters){if(!c.musicProfile?.playlists.some(p=>p.songs.some(same)))continue;
   updateCharacter(c.id,latest=>latest.musicProfile?{musicProfile:{...latest.musicProfile,playlists:latest.musicProfile.playlists.map(p=>({...p,songs:p.songs.map(patch)})),updatedAt:Date.now()}}:{});
  }
  patchSongLyrics(song,fields,overwrite);return true;
 };
 const input='w-full min-w-0 rounded-xl border p-2 text-sm bg-white';
 const button='shrink-0 whitespace-nowrap rounded-xl border px-3 py-2 text-sm bg-white disabled:opacity-40';
 const choices=[...new Map([...localAlbumSongs,...(selected?found:[])].map(s=>[s.id,s])).values()];
 const companions=(listeningTogetherWith||[]).flatMap(id=>{const c=characters.find(c=>c.id===id);return c?[{id:c.id,name:c.name,avatar:c.avatar}]:[];});
 const titles={songs:'本地音乐',import:'导入歌曲',playlists:'歌单管理',lyrics:'歌词管理'};
 return <div role="dialog" aria-modal="true" aria-label="音乐管理" className="music-library absolute inset-0 z-50 flex flex-col overflow-hidden" style={{background:`linear-gradient(180deg,#ffffff 0%,${C.bg} 50%,${C.bgDeep} 100%)`,color:C.text}}>
 {confirmDialog}
  <BokehBg/>
  <MizuHeader title={titles[panel]} onBack={()=>panel==='songs'?onClose():setPanel('songs')} right={<button type="button" aria-label="打开歌曲导入" disabled={busy} className="music-library-plus" onClick={()=>setPanel('import')}><Plus size={18} weight="bold"/></button>}/>
  <main className="relative flex-1 overflow-y-auto px-3 pt-3 shizuku-scrollbar" style={{paddingBottom:current?'180px':'28px'}}>
   <div hidden={panel!=='songs'}>
    <section className="music-library-intro shizuku-glass">
     <div className="music-library-icon"><MusicNote size={25} weight="duotone"/><Sparkle size={11}/></div>
     <div><p className="music-library-eyebrow">MY MUSIC</p><h2>我的曲库</h2><p className="music-library-caption">{choices.length} 首歌曲 · 链接与文件都在这里</p></div>
    </section>
    <nav aria-label="曲库快捷操作" className="music-library-actions">
     <button disabled={busy} onClick={()=>setPanel('import')}><Plus size={19}/><span>导入歌曲</span></button>
     <button disabled={busy} onClick={()=>setPanel('playlists')}><Playlist size={19}/><span>歌单管理</span></button>
     <button disabled={busy} onClick={()=>setPanel('lyrics')}><TextAlignLeft size={19}/><span>歌词管理</span></button>
    </nav>
   </div>
   <div hidden={panel==='songs'||panel==='lyrics'} className="music-library-owner">
   {playlistError&&<p role="alert">{playlistError}</p>}
   {!ready&&!playlistError&&<p>正在读取歌单…</p>}
   <label className="block text-sm">管理账号<select aria-label="管理音乐账号" className={input} value={owner} disabled={busy} onChange={e=>{setExtra([]);setOwner(e.target.value);setFound([]);setPlaylist('');setPlaylistName('');}}><option value="">我的歌单与歌曲</option>{characters.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   <div hidden={panel!=='playlists'}>{ready&&<section className="space-y-2 rounded-2xl bg-white/60 p-3">
    <div className="flex gap-2"><input aria-label="歌单名称" className={input} value={playlistName} onChange={e=>setPlaylistName(e.target.value)} placeholder="歌单名称" maxLength={100}/><button className={button} disabled={!playlistName.trim()} onClick={()=>{const id=crypto.randomUUID();save({...profile,playlists:[...profile.playlists,{id,title:playlistName.trim(),description:'',coverStyle:'gradient-01',songs:[],createdAt:Date.now(),updatedAt:Date.now()}]});setPlaylist(id);setPlaylistName('');}}>新建</button></div>
    <select aria-label="选择歌单" className={input} value={playlist} onChange={e=>(setExtra([]),setPlaylist(e.target.value))}><option value="">选择歌单</option>{profile.playlists.map(p=><option key={p.id} value={p.id}>{p.title}（{p.songs.length}）</option>)}</select>
    {selected&&<><button className={button} disabled={!playlistName.trim()} onClick={()=>{save({...profile,playlists:profile.playlists.map(p=>p.id===playlist?{...p,title:playlistName.trim(),updatedAt:Date.now()}:p)});setPlaylistName('');}}>用上方名称改名</button>
    <button className={button} onClick={deletePlaylist}>删除歌单</button>
    {selected.songs.map((s,index)=><PlaylistSongButton key={s.id} song={s} onPlay={()=>playSong(s,{alsoSetQueue:true,replaceQueue:selected.songs,startIdx:index})} onRemove={()=>save({...profile,playlists:profile.playlists.map(p=>p.id===playlist?{...p,songs:p.songs.filter(x=>x.id!==s.id),updatedAt:Date.now()}:p)})}/> )}</>}
   </section>}</div>
   {panel==='import'&&ready&&<select aria-label="导入目标歌单" className={input} value={playlist} onChange={e=>(setExtra([]),setPlaylist(e.target.value))}><option value="">{character?'请选择角色歌单':'仅加入我的曲库'}</option>{profile.playlists.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>}
   </div>
   <div hidden={panel!=='lyrics'}>
   <LyricCompletionPanel tracks={lyricTracks} cfg={cfg} onSave={saveMatchedLyrics}/>
   <section className="space-y-2 mt-4"><h2 className="text-sm font-bold">导入歌词文件</h2>{lyricSongs.map(song=><div key={song.id} className="music-library-track flex items-center gap-2"><span className="flex-1 min-w-0 truncate text-sm">{song.name}</span>{lyricControl(song)}</div>)}</section>
   </div>
   <div hidden={panel!=='import'}>
   <BulkSongImport key={owner} destination={<div><label className="text-sm">保存到<select className={input} aria-label="导入目标" value={playlist} onChange={e=>(setExtra([]),setPlaylist(e.target.value))}><option value="">仅我的曲库</option>{profile.playlists.map(p=><option key={p.id} value={p.id}>我的曲库 ＋ {character?.name||'我的歌单'} · {p.title}</option>)}</select></label>{!character&&selected&&userPlaylists.length>1&&<details className="mt-2 text-xs"><summary>同时加入其他歌单 · {extra.length}</summary>{userPlaylists.filter(p=>p.id!==selected.id).map(p=><label key={p.id} className="block py-2"><input type="checkbox" checked={extra.includes(p.id)} onChange={e=>setExtra(e.target.checked?[...extra,p.id]:extra.filter(id=>id!==p.id))}/> {p.title}</label>)}</details>}</div>} readDetail={id=>musicApi._raw(cfg,'/song/detail',{ids:id})} onConfirm={async songs=>{
    if(mergePlaylistSongs(localAlbumSongs,songs).length<mergePlaylistSongs(localAlbumSongs,[]).length+songs.length)throw Error('存在重复歌曲，请移除重复项后确认。已入库的歌可从三个点加入歌单。');
    if(selected){
      const next=profile.playlists.map(p=>(p.id===selected.id||(!character&&extra.includes(p.id)))?{...p,songs:mergePlaylistSongs(p.songs,songs.map(song=>({...song,source:'user' as const,addedAt:Date.now()}))),updatedAt:Date.now()}:p);
      if(character)await Promise.resolve(updateCharacter(character.id,{musicProfile:{...profile,playlists:next,updatedAt:Date.now()}}));
      else await savePersonalPlaylistEdits(profile.playlists,next);
    }
    songs.forEach(song=>addLocalSong(song));setExtra([]);
    addToast(`已导入 ${songs.length} 首歌曲`,'success');
   }}/>
<details><summary className="text-sm p-3">更多导入方式 · 本地文件与单曲</summary>   <section className="rounded-2xl bg-white/60 p-3 space-y-2"><h2 className="text-sm font-bold">导入歌曲{selected?' · '+selected.title:''}</h2>
    <div className="flex gap-2"><button className={button} aria-pressed={source==='url'} onClick={()=>setSource('url')}>链接导入</button><button className={button} aria-pressed={source==='file'} onClick={()=>setSource('file')}>文件导入</button></div>
    {source==='url'?<><input aria-label="歌曲音频链接" className={input} value={audioUrl} onChange={e=>setAudioUrl(e.target.value)} placeholder="https://…/歌曲.mp3"/><p className="text-xs opacity-60">只保存链接，在线播放，不下载到本地歌曲缓存。</p></>:<input aria-label="歌曲文件" type="file" accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f){setAudio(f);if(!title)setTitle(f.name.replace(/\.[^.]+$/,''));}}}/>}{source==='file'&&audio&&<p className="text-xs">{audio.name}</p>}
    <input aria-label="歌名" className={input} value={title} onChange={e=>setTitle(e.target.value)} placeholder="歌名" maxLength={200}/>
    <input aria-label="歌手" className={input} value={artist} onChange={e=>setArtist(e.target.value)} placeholder="歌手" maxLength={200}/>
    <input aria-label="歌曲封面链接" className={input} value={cover} onChange={e=>setCover(e.target.value)} placeholder="封面图片链接"/>
    <label className="block text-xs">或上传封面<input aria-label="上传歌曲封面" type="file" accept="image/*" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>5*1024*1024){addToast('封面请小于5MB','error');return;}setCoverFile(file);}}/></label>
    {coverFile&&<p className="text-xs">封面：{coverFile.name}</p>}
    <textarea aria-label="歌曲歌词" className={input} rows={5} value={lyrics} onChange={e=>setLyrics(e.target.value)} placeholder="粘贴 LRC 时间轴歌词或纯文字歌词" maxLength={100000}/>
    <label className="block text-xs">导入歌词文件<input type="file" accept=".lrc,.txt,text/plain" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>200000){addToast('歌词文件过大','error');return;}try{setLyrics(await f.text());}catch{addToast('歌词读取失败','error');}}}/></label>
    <p className="text-xs opacity-60">LRC 按时间定位当前句。纯文字仅作全曲参考，可在播放页手动对轴。</p>
    <button className={button} disabled={!ready||busy||(source==='file'?!audio:!audioUrl.trim())||!title.trim()||!!character&&!selected} onClick={()=>void importSong()}>{busy?'保存中…':selected?'导入并加入此歌单':'导入到本地歌曲'}</button>
   </section></details>
   </div>
   <section hidden={panel!=='songs'} className="music-library-tracks space-y-2"><h2 className="text-sm font-bold">{selected?'往歌单添加歌曲':'本地歌曲'}</h2>{selected&&<button className={button} onClick={()=>{setPlaylist('');setFound([]);setQuery('');setOwner('')}}>退出添加 · {selected.title}</button>}
    {selected&&<form className="flex gap-2" onSubmit={async e=>{e.preventDefault();if(busy||!query.trim())return;setBusy(true);try{const r=await musicApi.search(cfg,query.trim());setFound((r?.result?.songs||[]).map((s:any)=>({id:s.id,name:s.name,artists:(s.ar||s.artists||[]).map((a:any)=>a.name).join(' / '),album:s.al?.name||s.album?.name||'',albumPic:s.al?.picUrl||s.album?.picUrl||'',duration:(s.dt||s.duration||0)/1000,fee:s.fee||0})));}catch(e){addToast('搜索失败：'+String(e),'error');}finally{setBusy(false);}}}><input aria-label="搜索添加歌曲" className={input} value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索歌曲"/><button className={button} disabled={busy}>搜索</button></form>}
    {!choices.length&&<div className="music-library-empty"><Sparkle size={24}/><p>把喜欢的歌放进来</p><button className="music-library-empty-import" onClick={()=>setPanel('import')}>导入歌曲</button></div>}
    {choices.map((s,index)=><div key={s.id} className="music-library-track flex gap-2 items-center" data-active={current?.id===s.id}><span className="music-library-track-index">{current?.id===s.id&&playing?'♫':String(index+1).padStart(2,'0')}</span><div className="flex-1 min-w-0"><PlaylistSongButton song={s} onPlay={()=>playSong(s,{alsoSetQueue:true,replaceQueue:choices,startIdx:index})}/></div>{selected&&<button className={button} disabled={mergePlaylistSongs(selected.songs,[s]).length<=selected.songs.length} onClick={()=>add(s)}>加入</button>}</div>)}
   </section>
  </main>
  {current&&onOpenPlayer&&<MiniPlayer name={current.name} artists={current.artists} albumPic={current.albumPic} playing={playing} onTap={onOpenPlayer} onPrev={prevSong} onToggle={togglePlay} onNext={nextSong} userAvatar={userProfile?.avatar} userName={userProfile?.name} companions={companions} onKickCompanion={removeListeningPartner}/>}
 </div>;
}
