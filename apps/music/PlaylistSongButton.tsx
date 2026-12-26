import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import {DownloadSimple,SkipForward,Queue,Playlist,ShareNetwork,PencilSimple,MinusCircle} from '@phosphor-icons/react';
import React,{useState} from 'react';
import {createPortal} from 'react-dom';
import {useMusic,type Song} from '../../context/MusicContext';
import {useOS} from '../../context/OSContext';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {readPersonalPlaylists,updatePersonalPlaylists,mergePlaylistSongs,type PersonalPlaylist} from '../../utils/personalMusicLibrary';
import MusicCover from '../../components/os/MusicCover';
import ShareSongPanel from './ShareSongPanel';
import SongFields,{lyricSource,readLyrics} from './SongFields';
import {C} from './MusicUI';

const contains=(list:PersonalPlaylist,song:Song)=>list.songs.some(s=>mergePlaylistSongs([s],[song]).length===1);
export default function PlaylistSongButton({song,onPlay,onRemove}:{song:Song;onPlay:()=>void;onRemove?:()=>void}){
 const [open,setOpen]=useState(false);
 const down=React.useRef<{at:number;x:number;y:number}>();
 const moved=React.useRef(false);
 return <div className="flex items-center gap-2 min-w-0 w-full">
 <button type="button" className="flex flex-1 items-center gap-3 min-w-0 py-2 text-left" aria-label={'播放 '+song.name} onPointerDown={e=>{down.current={at:Date.now(),x:e.clientX,y:e.clientY};moved.current=false}}
 onPointerMove={e=>{const start=down.current;if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)moved.current=true}}
 onPointerCancel={()=>{down.current=undefined;moved.current=true}}
 onContextMenu={e=>{e.preventDefault();moved.current=true}}
 onClick={e=>{
  const held=down.current&&Date.now()-down.current.at>=550;
  down.current=undefined;
  if(e.detail>0&&(held||moved.current))return;
  onPlay();
 }}>
 <MusicCover value={song.albumPic} loading="lazy" className="rounded-xl w-11 h-11 object-cover shrink-0"/>
 <span className="min-w-0"><span className="block truncate text-sm" style={{color:C.text}}>{song.name}</span><small className="block truncate text-xs" style={{color:C.muted}}>{song.artists}</small></span></button>
 <button type="button" aria-label={'更多操作 '+song.name} className="w-11 h-11 shrink-0 rounded-full text-lg tracking-widest" style={{color:C.muted}} onClick={()=>setOpen(true)}>···</button>
 {open&&<SongMenu song={song} onRemove={onRemove} close={()=>setOpen(false)}/>}
 </div>
}
function SongMenu({song,onRemove,close}:{song:Song;onRemove?:()=>void;close:()=>void}){
 const {requestConfirm,confirmDialog}=useConfirmDialog({portal:true,zIndex:11000});
 const latest=React.useRef({song,onRemove});
 React.useLayoutEffect(()=>{latest.current={song,onRemove};});
 const confirmRemoval=async()=>{
  const ok=await requestConfirm({
   title:`移除《${song.name}》？`,
   message:onRemove?'仅从当前歌单移出。':'从我的曲库移除，歌单和源文件保留。',
   confirmText:'移除',
  });
  if(!ok||latest.current.song!==song)return;
  if(onRemove)latest.current.onRemove?.();
  else removeLocalSong(song.id);
  close();
 };
 const {queue=[],idx=-1,setQueue,patchSongLyrics,localAlbumSongs,removeLocalSong}=useMusic();
 const {characters,updateCharacter,addToast}=useOS();
 const [page,go]=useState('main'),[lists,setLists]=useState<PersonalPlaylist[]>([]),[selected,pick]=useState<string[]>([]),[title,name]=useState('');
 const [draft,setDraft]=useState(song),[lyrics,write]=useState(()=>lyricSource(song)),[sync,setSync]=useState(false);
 const [busy,setBusy]=useState(false),[error,fail]=useState('');
 const back=()=>{if(!busy){fail('');if(page==='main')close();else go('main')}return true};
 useLocalBackHandler(back,90,true);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);fail('');try{await fn()}catch(e){fail(e instanceof Error?e.message:'操作失败，请重试')}finally{setBusy(false)}};
 const download=()=>run(async()=>{
  const {shareOrDownloadBlob}=await import('../../utils/shareExport');
  let blob:Blob;
  if(song.remoteAudioUrl){
   if(new URL(song.remoteAudioUrl).protocol!=='https:')throw Error('请检查下载地址');
   const response=await fetch(song.remoteAudioUrl,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(90000)});
   if(!response.ok||response.headers.get('content-type')?.includes('text/'))throw Error('无法下载歌曲，请检查链接');
   blob=await response.blob();
  }else{
   const {musicAsset}=await import('../../utils/downloadableMusic');
   const raw=await musicAsset(song.localAssetKey!);blob=raw instanceof Blob?raw:raw?.blob;
  }
  if(!blob?.size)throw Error('没有找到音频');
  const ext=/(flac|ogg|wav|aac|opus)/i.exec(blob.type)?.[1]||(/mp4|m4a/i.test(blob.type)?'m4a':'mp3');
  await shareOrDownloadBlob({blob,fileName:song.name.replace(/[\\/:*?"<>|]/g,'_')+'.'+ext});
 });
 const saveLists=()=>run(async()=>{
  await updatePersonalPlaylists(current=>{
   if(selected.some(id=>!current.some(p=>p.id===id)))throw Error('歌单已变更，请重新选择');
   const now=Date.now();
   const result=current.map(p=>selected.includes(p.id)?{...p,songs:mergePlaylistSongs(p.songs,[song]),updatedAt:now}:p);
   if(title.trim())result.push({id:crypto.randomUUID(),title:title.trim(),description:'',coverStyle:'gradient-01',createdAt:now,updatedAt:now,songs:[song]});
   return result;
  });addToast('已加入歌单','success');close();
 });
 const saveEdit=()=>run(async()=>{
  if(!draft.name.trim())throw Error('请填写歌名');
  if(draft.albumPic!==song.albumPic&&draft.albumPic&&!/^https:\/\//i.test(draft.albumPic))throw Error('封面请使用 HTTPS 链接');
  const fields={name:draft.name.trim(),artists:draft.artists.trim()||'未知歌手',albumPic:draft.albumPic,...(lyrics===lyricSource(song)?{}:readLyrics(lyrics))};
  const patch=<T extends Song>(s:T)=>mergePlaylistSongs([song],[s]).length===1?{...s,...fields}:s;
  await updatePersonalPlaylists(ls=>ls.map(p=>({...p,songs:p.songs.map(patch)})));
  if(sync)for(const c of characters)if(c.musicProfile?.playlists.some(p=>contains(p,song)))await updateCharacter(c.id,latest=>latest.musicProfile?{musicProfile:{...latest.musicProfile,playlists:latest.musicProfile.playlists.map(p=>({...p,songs:p.songs.map(patch)})),updatedAt:Date.now()}}:{});
  patchSongLyrics(song,fields,true);addToast('歌曲已更新','success');close();
 });

 const enqueue=(next:boolean)=>{
  const q=queue.slice();if(next)q.splice(idx+1,0,song);else q.push(song);
  setQueue(q,idx<0);addToast(next?'已设为下一首':'已加入播放队列','success');close();
 };
 const btn='flex items-center gap-2 w-full rounded-2xl bg-white/90 px-4 py-3 text-left text-sm disabled:opacity-50';
 const local=localAlbumSongs.some(s=>s.id===song.id);
 const inChar=characters.some(c=>c.musicProfile?.playlists.some(p=>contains(p,song)));
 return createPortal(<div className="fixed inset-0 flex items-center justify-center bg-slate-900/30 backdrop-blur-sm p-5" style={{zIndex:10000}} onClick={back}>
 <section role="dialog" aria-modal="true" aria-label="歌曲操作" className="w-full max-w-sm rounded-[28px] p-5 shadow-2xl max-h-[80dvh] overflow-y-auto overscroll-contain space-y-2" style={{background:C.bg,color:C.text}} onClick={e=>e.stopPropagation()}>
 {confirmDialog}
 <header className="flex items-center gap-3 pb-3"><MusicCover value={draft.albumPic} className="rounded-2xl w-14 h-14 object-cover"/><div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{song.name}</h3><p className="truncate text-xs" style={{color:C.muted}}>{song.artists}</p></div><button aria-label="关闭" disabled={busy} className="w-10 h-10" onClick={close}>×</button></header>
 {page==='share'?<ShareSongPanel song={song} onClose={back}/>:page==='add'?<>
 {lists.map(p=>{const has=contains(p,song);return <button key={p.id} disabled={busy||has} className={btn} onClick={()=>pick(ids=>ids.includes(p.id)?ids.filter(id=>id!==p.id):[...ids,p.id])}>{has?'✓ 已收录 · ':selected.includes(p.id)?'☑ ':'☐ '}{p.title}</button>})}
 <input className={btn} maxLength={100} placeholder="＋ 新建歌单并加入" value={title} onChange={e=>name(e.target.value)}/>
 <button className={btn} style={{background:C.soft}} disabled={busy||(!selected.length&&!title.trim())} onClick={saveLists}>确认加入</button>
 </>:page==='edit'?<>
 <input className={btn} aria-label="歌名" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/>
 <input className={btn} aria-label="歌手" value={draft.artists} onChange={e=>setDraft({...draft,artists:e.target.value})}/>
 <SongFields song={draft} text={lyrics} setText={write} patch={f=>setDraft({...draft,...f})} disabled={busy}/>
 <p className="text-xs">保存到我的曲库及个人歌单中的同一首歌</p>
 {inChar&&<label className="block text-xs"><input type="checkbox" checked={sync} onChange={e=>setSync(e.target.checked)}/> 同步角色歌单中的同一首歌</label>}
 <button className={btn} style={{background:C.soft}} disabled={busy||(!sync&&!local&&!lists.some(p=>contains(p,song)))} onClick={saveEdit}>保存修改</button>
 </>:<>
 <div className="space-y-2"><button className={btn} onClick={()=>enqueue(true)}><SkipForward size={18} weight="duotone" color={C.primary}/>下一首播放</button><button className={btn} onClick={()=>enqueue(false)}><Queue size={18} weight="duotone" color={C.primary}/>加入队列</button></div>
 <button className={btn} disabled={busy} onClick={()=>run(async()=>{setLists(await readPersonalPlaylists());go('add')})}><Playlist size={18} weight="duotone" color={C.primary}/>加入歌单</button>
 <button className={btn} onClick={()=>go('share')}><ShareNetwork size={18} weight="duotone" color={C.primary}/>分享给角色</button>
 <button className={btn} disabled={busy} onClick={()=>run(async()=>{setLists(await readPersonalPlaylists());go('edit')})}><PencilSimple size={18} weight="duotone" color={C.primary}/>编辑歌曲与歌词</button>
 {(song.remoteAudioUrl||song.localAssetKey)&&<button className={btn} disabled={busy} onClick={download}><DownloadSimple size={18} color={C.primary}/>{busy?'处理中…':'下载歌曲'}</button>}
 {onRemove&&<button className={btn} style={{color:C.danger}} onClick={confirmRemoval}><MinusCircle size={18} weight="duotone" color={C.primary}/>移出当前歌单</button>}
 {local&&!onRemove&&<button className={btn} style={{color:C.danger}} onClick={confirmRemoval}><MinusCircle size={18} weight="duotone" color={C.primary}/>从曲库移除</button>}
 </>}
 {error&&<p role="alert" className="text-xs">{error}</p>}
 </section></div>,document.body);
}
