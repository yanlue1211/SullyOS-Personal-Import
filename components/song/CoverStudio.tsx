import TaskPlayer from './TaskPlayer';
import React,{useState,useEffect,useRef} from 'react';
import {usePersonalPlaylists} from '../../hooks/usePersonalPlaylists';
import {cover,coverSource,takes,forget} from '../../features/songwriting/cover';
import {credentials,freshLink,query,voiceFor} from '../../features/yiyu/singing';
import {haimianCall} from '../../features/songwriting/production';
import {shareOrDownloadBlob} from '../../utils/shareExport';

type Props={characters:{name:string;id:string}[];back:()=>void;colors:Record<'primary'|'bg'|'text'|'soft'|'muted',string>};
export default function CoverStudio({characters,back,colors:c}:Props){
  const {playlists,ready,error}=usePersonalPlaylists();
  const [reset,setReset]=useState(0);
  const [list,setList]=useState(''),[track,setTrack]=useState(''),[artist,setArtist]=useState('');
  const songs=playlists.find(p=>p.id===list)?.songs||[];
  const song=songs.find(s=>String(s.id)===track),char=characters.find(x=>x.id===artist);
  const [preview,setPreview]=useState<Awaited<ReturnType<typeof coverSource>>>();
  const [lyrics,setLyrics]=useState(''),[src,setSrc]=useState(''),[link,setLink]=useState({id:'',url:''});
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[history,setHistory]=useState(takes);
  const locked=useRef(false);
  useEffect(()=>{
    if(!preview){setSrc('');return}
    const url=URL.createObjectURL(preview.blob);setSrc(url);
    return ()=>URL.revokeObjectURL(url);
  },[preview]);
  useEffect(()=>{setPreview(undefined);setLyrics('');setMessage('')},[list,track,song?.remoteAudioUrl,song?.localAssetKey,song?.name]);
  async function run(fn:()=>Promise<string>){
    if(locked.current)return;
    locked.current=true;setBusy(true);setMessage('');
    try{setMessage(await fn())}catch(e){setMessage(e instanceof Error?e.message:'操作未完成')}
    finally{locked.current=false;setBusy(false);setHistory(takes())}
  }
  const field='w-full min-w-0 rounded-xl px-3 py-3 text-sm bg-white border border-black/5';
  const btn='px-3 py-2 rounded-xl text-xs bg-white active:scale-95 disabled:opacity-50';
  return <div className="h-full flex flex-col" style={{background:c.bg,color:c.text,paddingTop:'var(--safe-top)'}}>
    <header className="flex items-center justify-between p-4">
      <button onClick={back} className="text-sm">‹ 手帖</button><strong>翻唱</strong>
      <button disabled={busy} className="text-xs" onClick={()=>{setReset(n=>n+1);setPreview(undefined);setLink({id:'',url:''});setMessage('已清理试听和链接，原歌单及任务保留')}}>清理缓存</button>
    </header>
    <main className="overflow-y-auto flex-1 px-4 pb-16 space-y-4">
      <section className="rounded-3xl p-4 space-y-3" style={{background:c.soft}}>
        <h2 className="text-lg font-bold">选一首歌，让 TA 唱</h2>
        <select aria-label="我的歌单" className={field} disabled={busy} value={list} onChange={e=>{setList(e.target.value);setTrack('')}}>
          <option value="">我的歌单</option>{playlists.map(p=><option key={p.id} value={p.id}>{p.title} · {p.songs.length} 首</option>)}
        </select>
        {error||ready&&!playlists.length&&<p className="text-xs">先在音乐里新建或同步歌单。</p>}
        <select aria-label="原曲" className={field} disabled={!list||busy} value={track} onChange={e=>setTrack(e.target.value)}>
          <option value="">选择原曲</option>{songs.map(s=><option key={s.id} value={s.id}>{s.name} · {s.artists}</option>)}
        </select>
        <select aria-label="翻唱角色" className={field} disabled={busy} value={artist} onChange={e=>setArtist(e.target.value)}>
          <option value="">选择翻唱角色</option>{characters.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <p className="text-xs leading-5">保留伴奏 · 使用写歌里的专属音色<br/>原曲最长 5 分钟，试听不消耗积分。</p>
        {!preview?<button className={btn} disabled={busy||!song||!char} onClick={()=>run(async()=>{
          await voiceFor(char!.id);
          const clip=await coverSource(song!);setLyrics(clip.lyrics);setPreview(clip);return '请核对歌词和原曲';
        })}>载入原曲与歌词</button>:<>
          {src&&<audio className="w-full" controls src={src} preload="metadata"/>}
          <textarea aria-label="翻唱歌词" className={field} rows={7} value={lyrics} disabled={busy} onChange={e=>setLyrics(e.target.value)} placeholder="缺少歌词时可手动填写"/>
          <button className="w-full text-white text-sm py-3 rounded-xl disabled:opacity-50" style={{background:c.primary}} disabled={busy||!lyrics.trim()||!char||!song}
            onClick={()=>{if(song&&char&&window.confirm('将《'+song.name+'》原曲和歌词上传海绵，使用'+char.name+'的专属音色翻唱一次，会消耗积分。确认提交？'))void run(async()=>{
              await cover(song,char,preview.blob,lyrics);setPreview(undefined);setLyrics('');return '已提交，可在下方查询成品';
            })}}>确认翻唱 · 消耗积分</button>
        </>}
      </section>
      <p role="status" className="text-sm break-words sticky top-0 py-1" style={{background:c.bg}}>{busy?'处理中，请稍候…':message}</p>
      <h3 className="font-bold">翻唱记录</h3>
      <p className="text-xs" style={{color:c.muted}}>本机只存任务信息。链接失效可重新获取，下载的文件由你保管。</p>
      {history.map(row=><article className="p-4 rounded-2xl space-y-2 break-words" key={row.key} style={{background:c.soft}}>
        <strong>{row.title} · {row.artist}</strong>
        <div className="text-xs">{new Date(row.at).toLocaleString()} · {row.id||'未收到编号，请先核对海绵任务，勿重复提交'}</div>
        {row.id&&<TaskPlayer id={row.id} reset={reset}/>}
        <div className="flex gap-2 flex-wrap">
          {row.id&&<>
            <button className={btn} disabled={busy} onClick={()=>run(async()=>{
              const state=await haimianCall('/music/original-status',credentials(),{songTaskId:row.id});
              if(state.state!=='complete')return state.state==='failed'?'生成失败，请核对海绵任务':'仍在生成，请稍后再查';
              setLink({id:row.id!,url:await freshLink(row.id!)});return '已获取临时链接';
            })}>查询并获取链接</button>
            <button className={btn} disabled={busy} onClick={()=>run(async()=>{
              const file=await query(row.id!);if(!file)return '仍在生成';
              await shareOrDownloadBlob({blob:file.blob,fileName:row.title.replace(/[^\p{L}\p{N} -]/gu,'_')+'-翻唱.'+file.extension,shareTitle:'翻唱',nativeChunked:true});return '已打开保存选项';
            })}>下载成品</button>
          </>}
          <button className={btn} disabled={busy} onClick={()=>{if(confirm('仅移除本机记录，原曲和海绵任务仍保留。请先记下任务号，重新翻唱会再次扣费。'))void run(async()=>{await forget(row);return '已移除本机记录'})}}>移除记录</button>
        </div>
        {row.id&&link.id===row.id&&<><a className="text-xs underline" target="_blank" rel="noreferrer" href={link.url} download>打开临时下载链接</a></>}
      </article>)}
    </main>
  </div>
}
