import {RecordFilter,matchesRecord} from './RecordShelf';
import { PersonalMotif } from "../../features/personal/appearance";
import {studioColors} from './StudioTheme';
import type {StudioTheme} from '../../features/songwriting/model';
import TaskPlayer from './TaskPlayer';
import React,{useState,useEffect,useRef} from 'react';
import CoverPicker from './CoverPicker';
import type {Song} from '../../context/MusicContext';
import {cover,coverSource,takes,forget} from '../../features/songwriting/cover';
import {freshLink,query,voiceFor} from '../../features/yiyu/singing';
import {shareOrDownloadBlob} from '../../utils/shareExport';

type Props={initial?:'new'|'history';theme?:StudioTheme;characters:{name:string;id:string}[];returnLabel?:string;back:()=>void;colors:Record<'primary'|'bg'|'text'|'soft'|'muted',string>};
export default function CoverStudio({theme='moon-sheep',initial='new',returnLabel='手帖',characters,back,colors:c}:Props){

  const [tab,setTab]=useState(initial);
  const [filters,setFilters]=useState(['','']);
  const [limit,more]=useState(15);
  const [reset,setReset]=useState(0);
  const [song,setSong]=useState<Song>(),[artist,setArtist]=useState('');
  const char=characters.find(x=>x.id===artist);
  const [preview,setPreview]=useState<Awaited<ReturnType<typeof coverSource>>>();
  const [lyrics,setLyrics]=useState(''),[src,setSrc]=useState(''),[link,setLink]=useState({id:'',url:''});
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[history,setHistory]=useState(takes);
  const locked=useRef(false);
  useEffect(()=>{
    if(!preview){setSrc('');return}
    const url=URL.createObjectURL(preview.blob);setSrc(url);
    return ()=>URL.revokeObjectURL(url);
  },[preview]);
  useEffect(()=>{setPreview(undefined);setLyrics('');setMessage('')},[song]);
  async function run(fn:()=>Promise<string>){
    if(locked.current)return;
    locked.current=true;setBusy(true);setMessage('');
    try{setMessage(await fn())}catch(e){setMessage(e instanceof Error?e.message:'操作未完成')}
    finally{locked.current=false;setBusy(false);setHistory(takes())}
  }
  const visible=history.filter(row=>matchesRecord(row.title,row.artist,filters));
  const field='w-full min-w-0 rounded-xl px-3 py-3 text-sm bg-white border border-black/5';
  const btn='px-3 py-2 rounded-xl text-xs bg-white active:scale-95 disabled:opacity-50';
  return <div data-thread={studioColors[theme]} className="sw-cover-room h-full flex flex-col" style={{background:c.bg,color:c.text,paddingTop:'var(--safe-top)'}}>
    <header className="flex items-center justify-between p-4">
      <button onClick={back} className="text-sm">‹ {returnLabel}</button><strong>翻唱</strong>
      <button disabled={busy} className="text-xs" onClick={()=>{setReset(n=>n+1);setPreview(undefined);setLink({id:'',url:''});setMessage('已清理试听和链接，原歌单及任务保留')}}>清理缓存</button>
    </header>
    <nav className="sw-library-nav" aria-label="翻唱页面">
      <button disabled={busy} aria-pressed={tab==='history'} onClick={()=>setTab('history')}>翻唱记录 · {history.length}</button>
      <button disabled={busy} aria-pressed={tab==='new'} onClick={()=>setTab('new')}>＋ 新建翻唱</button>
    </nav>
    {(busy||message)&&<p role="status" className="px-5 pb-2 text-sm break-words">{busy?'处理中，请稍候…':message}</p>}
    <main hidden={tab!=='new'} className="overflow-y-auto flex-1 px-4 pb-16 space-y-4">
      <section className="rounded-3xl p-4 space-y-3" style={{background:c.soft}}>
        <div className="sw-album">
          <div><small>COVER　/　STUDIO</small><h2>选一首歌，让 TA 唱</h2></div>
          <PersonalMotif weight={0.26} theme={studioColors[theme]} className="sw-mascot"/>
        </div>
        <h3>01　选择原曲</h3>
        <CoverPicker busy={busy} song={song} choose={setSong} color={c.primary}/>
        <h3>02　选择声音</h3>
        <select aria-label="翻唱角色" className={field} disabled={busy} value={artist} onChange={e=>setArtist(e.target.value)}>
          <option value="">选择翻唱角色</option>{characters.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <p className="text-xs leading-5">保留伴奏 · 使用写歌里的专属音色<br/>原曲最长 5 分钟，试听不消耗积分。</p>
        {!preview?<button className={btn+' sw-load'} disabled={busy||!song||!char} onClick={()=>run(async()=>{
          await voiceFor(char!.id);
          const clip=await coverSource(song!);setLyrics(clip.lyrics);setPreview(clip);return '请核对歌词和原曲';
        })}>载入原曲与歌词</button>:<>
          {src&&tab==='new'&&<audio className="w-full" controls src={src} preload="metadata"/>}
          <textarea aria-label="翻唱歌词" className={field} rows={7} value={lyrics} disabled={busy} onChange={e=>setLyrics(e.target.value)} placeholder="缺少歌词时可手动填写"/>
          <button className="w-full text-white text-sm py-3 rounded-xl disabled:opacity-50" style={{background:c.primary}} disabled={busy||!lyrics.trim()||!char||!song}
            onClick={()=>{if(song&&char&&window.confirm('将《'+song.name+'》原曲和歌词上传海绵，使用'+char.name+'的专属音色翻唱一次，会消耗积分。确认提交？'))void run(async()=>{
              await cover(song,char,preview.blob,lyrics);setPreview(undefined);setLyrics('');setFilters(['','']);setTab('history');return '已提交，可在翻唱记录里查询成品';
            })}}>确认翻唱 · 消耗积分</button>
        </>}
      </section>
    </main>
    {tab==='history'&&<main className="sw-records overflow-y-auto flex-1 px-4 pb-16">
      <RecordFilter value={filters} change={next=>{setFilters(next);more(15)}} artists={history.map(r=>r.artist)}/>
      <p>仅保存任务信息。链接过期可重新获取，请自行保管下载的文件。</p>
      {!visible.length&&<p>{history.length?'没有匹配的翻唱':'还没有记录，点「新建翻唱」选一首歌。'}</p>}
      {visible.slice(0,limit).map(row=><article key={row.key} className="break-words">
        <div className="sw-track"><i className="sw-record"/><div><strong>{row.title}</strong>
        <small>{row.artist}　·　{new Date(row.at).toLocaleDateString('zh-CN')}</small></div></div>
        {!row.id&&<p>未收到编号，请先核对海绵任务，勿重复提交</p>}
        {row.id&&<TaskPlayer id={row.id} reset={reset}/>}
        <details><summary>下载与任务管理</summary>
        {row.id&&<p>任务号　{row.id}</p>}
        <div className="flex gap-2 flex-wrap">
          {row.id&&<>
            <button className={btn} disabled={busy} onClick={()=>run(async()=>{
              setLink({id:row.id!,url:await freshLink(row.id!)});return '已获取临时链接';
            })}>查询并获取链接</button>
            <button className={btn} disabled={busy} onClick={()=>run(async()=>{
              const file=await query(row.id!);if(!file)return '暂未取到成品，已保留任务';
              await shareOrDownloadBlob({blob:file.blob,fileName:row.title.replace(/[^\p{L}\p{N} -]/gu,'_')+'-翻唱.'+file.extension,shareTitle:'翻唱',nativeChunked:true});return '已打开保存选项';
            })}>下载成品</button>
          </>}
          <button className={btn} disabled={busy} onClick={()=>{if(confirm('仅移除本机记录，原曲和海绵任务仍保留。请先记下任务号，重新翻唱会再次扣费。'))void run(async()=>{await forget(row);return '已移除本机记录'})}}>移除记录</button>
        </div>
        {row.id&&link.id===row.id&&<><a className="text-xs underline" target="_blank" rel="noreferrer" href={link.url} download>打开临时下载链接</a></>}
        </details>
      </article>)}
      {visible.length>limit&&<button className="sw-more" onClick={()=>more(limit+15)}>查看更多</button>}
    </main>}
  </div>
}
