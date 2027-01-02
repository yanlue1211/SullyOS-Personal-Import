import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowClockwise, Check, ImageBroken, MagnifyingGlass, ShieldCheck, Trash, X, Images, Microphone, MusicNotes } from '@phosphor-icons/react';
import BackButton from '../os/BackButton';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import {inventory,preview as loadPreview,selectable,readOnlyReason} from '../../utils/spaceFiles';
import {releaseSelected,type Entry} from '../../utils/spaceReview';
import { formatBytes } from '../../utils/storageStats';
import {groupScheduleCovers,pictureBytes,titleOf,type Picture} from '../../utils/spaceManagerInventory';
import sullySpaceManager from '../../assets/sully-space-manager.png';
import '../../apps/spaceManager.css';

const tabs = {all:'全部',suggest:'建议查看',missing:'已失效',favorite:'收藏保护'};
type Tab = keyof typeof tabs;
const size = (p:Picture)=>p.missing?'文件缺失':formatBytes(p.bytes);
const date = (p:Picture)=>p.scheduleDays?'':p.source.scheduleDate || (p.source.timestamp?new Date(p.source.timestamp).toLocaleDateString('zh-CN'):'');
function scheduleStorage(p: Picture) {
    if (p.missing) return;
    if (p.inlineScheduleDays) {
        const shared = (p.scheduleDays ?? 1) - p.inlineScheduleDays;
        const days = p.scheduleDays ? `有 ${p.inlineScheduleDays} 天` : '这天';
        return `${days}的日程单独保存了完整图片。${shared ? `其余 ${shared} 天使用共享文件。` : ''}可在「设置 → 使用情况 → 存储用量」点「一键优化」转为共享文件。`;
    }
    if (p.scheduleDays) return `这 ${p.scheduleDays} 天共用一份图片文件，每天的日程只保存图片编号。`;
}
const where = (p:Picture)=>p.pair?'相册和私聊':titleOf(p);
const actionText=(item:Picture)=>!selectable(item)?readOnlyReason(item):item.entry?.recording?'移除我的录音原件，保留识别文字。清理后不能回听。':item.entry?.music?'清理前会重新核对下载地址，保留成品索引和任务号。':item.entry?.tts?'仅移除合成缓存，再次生成可能消耗额度。':item.entry?.pair?'合并相同录音，原消息仍能回听。':item.entry?.moment?'移除朋友圈原件与截帧，保留动态、评论和识别文字。':item.entry?.archive?.recognizedVideo?'移除原视频和截帧，保留视频理解文字。':item.entry?.archive?'清理归档附件，保留原消息和已识别的文字。':'移除未引用的重复副本。';
function Thumb({item,large=false}:{item:Picture;large?:boolean}){
 const [src,set]=useState(''),[broken,fail]=useState(false);
 const audio=item.entry&&item.entry.group!=='图片与视频';
 useEffect(()=>{
  if(audio&&!large)return;
  let alive=true,url='';
  set('');fail(false);
  void loadPreview(item).then(value=>{
   if(!alive)return;
   if(value instanceof Blob)set(url=URL.createObjectURL(value));
   else if(typeof value==='string'&&/^data:(image|audio|video)\//.test(value))set(value);
   else fail(true);
  }).catch(()=>{if(alive)fail(true)});
  return ()=>{alive=false;if(url)URL.revokeObjectURL(url)};
 },[item,large,audio]);
 if(broken||item.missing)return <span className="sp-broken"><ImageBroken/>无法预览</span>;
 if(audio&&!large)return item.entry?.music?<MusicNotes size={38} weight="duotone"/>:<Microphone size={38} weight="duotone"/>;
 if(!src)return null;
 if(audio)return <audio controls preload="metadata" src={src} className="w-full"/>;
 if(item.video)return <video playsInline muted={!large} controls={large} preload="metadata" src={src} className="w-full h-full object-contain"/>;
 return <img src={src} alt={item.title} loading="lazy" onError={()=>fail(true)}/>;
}

function AlbumArt() {
    return <img className="sp-art" src={sullySpaceManager} width={276} height={190} alt="" draggable={false} />;
}

export default function SpaceReview({onClose}:{onClose:()=>void}){
    const {characters}=useOS();
    const [group,change]=useState<Entry['group']>('图片与视频');
    const audio=group!=='图片与视频';
    const {requestConfirm,confirmDialog}=useConfirmDialog({portal:true});
    const [data,setData]=useState<Picture[]|null>(null);
    const [busy,setBusy]=useState<'scan'|'clean'|null>(null);
    const [progress,setProgress]=useState(0);
    const [notice,setNotice]=useState('');
    const [tab,setTab]=useState<Tab>('all');
    const [app,setApp]=useState(''),[owner,setOwner]=useState('');
    const [order,setOrder]=useState('size');
    const [file,setFile]=useState('');
    const [selected,setSelected]=useState(new Set<string>());
    const [preview,setPreview]=useState<string|null>(null);
    const [page,setPage]=useState(0);
    const scan=useRef<AbortController|null>(null);
    const scroll=useRef<HTMLDivElement>(null);
    const names=useMemo(()=>new Map(characters.map(c=>[c.id,c.name])),[characters]);
    const ownerKey=(p:Picture)=>p.source.charId?.startsWith('story-theater:')?'#story':p.source.charId==='user'?'#user':!p.source.charId?(p.source.group?'#group':'#none'):names.has(p.source.charId)?p.source.charId:'#gone';
    const ownerLabel=(id:string)=>id==='#none'?'无角色归属':id==='#story'?'剧情模式':id==='#user'?'本人':id==='#group'?'群聊':id==='#gone'?'归属未匹配':names.get(id);
    const photos=useMemo(()=>data || [],[data]);
    const sourceList=useMemo(()=>file?photos.filter(p=>p.identity===file):groupScheduleCovers(photos),[photos,file]);
    const apps=[...new Set(sourceList.flatMap(p=>p.pair?[titleOf(p),'聊天记录']:[titleOf(p)]))];
    const scoped=sourceList.filter(p=>!app || app===titleOf(p) || p.pair && app==='聊天记录');
    const owners=[...new Set(scoped.map(ownerKey))];
    const matches=scoped.filter(p=>!owner || ownerKey(p)===owner);
    const lists={all:matches,suggest:matches.filter(selectable),missing:matches.filter(p=>p.missing),favorite:matches.filter(p=>p.protected)};
    const rows=[...lists[tab]].sort((a,b)=>order==='size'?b.bytes-a.bytes:((a.source.timestamp||0)-(b.source.timestamp||0))*(order==='old'?1:-1));
    const currentPage=Math.min(page,Math.max(0,Math.ceil(rows.length/36)-1));
    const shown=rows.slice(currentPage*36,currentPage*36+36);
    const chosen=rows.filter(p=>selected.has(p.id)&&selectable(p));
    const eligible=shown.filter(selectable);
    const full=eligible.every(p=>selected.has(p.id));
    const detail=preview && sourceList.find(p=>p.id===preview);
    const storageNote=detail && scheduleStorage(detail);
    const top=()=>{scroll.current?.scrollTo?.(0,0);scroll.current?.parentElement?.scrollTo?.(0,0);};
    const reset=()=>{setPage(0);setSelected(new Set());setPreview(null);top();};
    const toggle=(p:Picture)=>{
        if(!selectable(p))return;
        const next=new Set(selected);if(next.has(p.id))next.delete(p.id);else next.add(p.id);setSelected(next);
    };
    useEffect(()=>()=>scan.current?.abort(),[]);
    const back=()=>{
        if(busy==='clean')return;
        if(busy==='scan'){scan.current?.abort();return;}
        if(detail){setPreview(null);return;}
        if(chosen.length){setSelected(new Set());return;}
        if(file){setFile('');setOwner('');setApp('');reset();return;}
        if(data){setData(null);setNotice('');reset();return;}
        onClose();
    };
    useLocalBackHandler(()=>{back();return true;},60,true);
    const refresh=async(note='',kind=group)=>{
        change(kind);
        scan.current?.abort();
        const controller=new AbortController();scan.current=controller;
        setProgress(0);setBusy('scan');setNotice(note);reset();
        try{
            const items=await inventory(kind,characters,controller.signal,setProgress);
            controller.signal.throwIfAborted();
            setData(items);setTab('all');setApp('');setOwner('');setFile('');

        }catch{
            if(!controller.signal.aborted){setData(null);setNotice(note+' 扫描未完成，请重试。');}

        }finally{if(scan.current===controller)setBusy(null);}
    };
    const remove=async()=>{
        if(!chosen.length||busy)return;
        const recordings=chosen.filter(p=>p.entry?.recording).length;
        const archived=chosen.filter(p=>p.entry?.archive).length;
        const moments=chosen.filter(p=>p.entry?.moment).length;
        if(!await requestConfirm({title:'清理选中的 '+chosen.length+' 项？',variant:'danger',confirmText:'确认清理',
          message:<div className="text-left">
           {archived>0&&<p>将移除 {archived} 条消息的媒体附件（含视频抽帧），保留消息和识别文字。附件无法撤销。</p>}
           {moments>0&&<p>将移除朋友圈的 {moments} 份原件及截帧，保留动态、评论和识别文字。此操作无法撤销。</p>}
           {recordings>0&&<p>移除你发出的 {recordings} 条录音，保留识别文字和声音分析。清理后不能回听，无法撤销。共用文件仍会保留。</p>}
           {chosen.some(p=>p.entry?.pair)&&<p>重复录音会合并，仍能回听。</p>}
           {chosen.some(p=>p.entry?.tts)&&<p>移除选中的合成语音缓存。再次合成可能消耗额度。</p>}
           {group==='音乐'&&<p>保留任务号和歌单。清理前只核对下载链接，文件以后仍可能失效。重要歌曲请先另存。</p>}
           <p>已变化的文件会跳过。</p></div>}))return;
        setBusy('clean');setPreview(null);
        let note='';
        try{
          let music='',removed=0;
          const bytes=await releaseSelected(chosen.map(p=>p.entry!),()=>{},(cleared,failed,changed)=>{
            music='音乐已清理 '+cleared+' 首，链接未确认 '+failed+' 首，文件变化或受保护 '+changed+' 首。';
          },count=>{removed=count});
          note=(recordings?'录音已移除 '+removed+' 条，跳过 '+(recordings-removed)+' 条。':'')+'已释放 '+formatBytes(bytes)+'。'+(music||'未通过复核的文件已保留。');
        }catch{note='清理未完成，请核对重新扫描的结果。'}
        window.dispatchEvent(new Event('space-cleaned'));
        await refresh(note);
    };
    const changePage=(by:number)=>{setPage(currentPage+by);top();};
    return <div className={'sp-root '+(!data || busy?'sp-welcome':'sp-results')}>
        <header><BackButton onClick={back} className="text-slate-600"/>
            <b>{data?group:'空间管家'}</b>
            <button aria-label="重新扫描" disabled={!data || !!busy} onClick={()=>void refresh()}>{data&&!busy&&<ArrowClockwise size={21}/>}</button>
        </header>
        {(!data || busy)?<div className="sp-intro">
            <AlbumArt/>
            <h1>{busy==='clean'?'正在清理':busy?'正在扫描'+group:'空间管家'}</h1>
            {busy==='scan' && <progress value={progress} max={1}/>}
            {!busy&&<div className="sp-actions">
             <button className="sp-primary" onClick={()=>void refresh('','语音')}><Microphone size={21}/>清理语音与录音</button>
             <button className="sp-primary" onClick={()=>void refresh('','音乐')}><MusicNotes size={21}/>清理可下载音乐</button>
             <button className="sp-primary" onClick={()=>void refresh('','图片与视频')}><Images size={21}/>清理图片和视频</button>
            </div>}
            {busy==='scan'&&<button className="sp-link" onClick={back}>取消扫描</button>}
            {!busy&&notice&&<p role="alert">{notice}</p>}
        </div>:<>
            <div className="sp-workspace">
            <div className="sp-summary"><div><strong>{formatBytes(pictureBytes(matches))}</strong><span>{matches.length} {file?'个文件位置':'项'} · 共享文件只计一次</span></div>
                <AlbumArt/>
            </div>
            <div className="sp-filters">
                <select aria-label="按应用筛选" value={app} onChange={e=>{setApp(e.target.value);setOwner('');reset();}}>
                    <option value="">全部应用</option>{apps.map(a=><option key={a}>{a}</option>)}</select>
                <select aria-label="按角色筛选" value={owner} onChange={e=>{setOwner(e.target.value);reset();}}>
                    <option value="">全部角色</option>{owners.map(k=><option key={k} value={k}>{ownerLabel(k)}</option>)}</select>
                <select aria-label="排序" value={order} onChange={e=>{setOrder(e.target.value);reset();}}>
                    <option value="size">{audio?'大文件优先':'大图优先'}</option><option value="old">最早优先</option><option value="new">最新优先</option></select>
            </div>
            <nav>{(Object.keys(tabs) as Tab[]).map(t=><button key={t} aria-pressed={t===tab} onClick={()=>{setTab(t);reset();}}>{tabs[t]} <small>{lists[t].length}</small></button>)}</nav>
            <div className="sp-scroll" ref={scroll}>
                {file&&<button className="sp-note" onClick={()=>{setFile('');setApp('');setOwner('');setTab('all');reset();}}>正在查看同一文件的使用位置<X size={16}/></button>}
                {notice&&<button className="sp-note" onClick={()=>setNotice('')}><span role="status">{notice}</span><X/></button>}
                <p className="sp-hint">{audio?'点卡片查看原因或试听。「留文字」清理后不能回听。':'点开查看详情和无法清理的原因，点右上角勾选。'}</p>
                {!!shown.length?<div className="sp-grid">{shown.map(item=><article key={item.id} data-selected={selected.has(item.id)}>
                    <button className="sp-tile" onClick={()=>setPreview(item.id)}>
                        <span className="sp-thumb"><Thumb item={item}/>{!item.missing&&<small>{size(item)}</small>}</span>
                        <b>{item.entry?.recording?'留文字 · ':''}{audio?item.title:item.video?'视频 · '+where(item):item.source.action==='music'||item.source.action==='cover'?item.title:where(item)}</b>
                        {item.scheduleDays&&<span className="sp-guard">{item.protected&&<ShieldCheck weight="fill" size={18}/>}{item.scheduleDays} 天</span>}
                        <span>{ownerLabel(ownerKey(item))} {item.source.scheduleDate && file?<time className="block">{date(item)}</time>:date(item)}</span>
                    </button>
                    {selectable(item)?<button className="sp-check" aria-label={'选择'+item.title} aria-pressed={selected.has(item.id)} onClick={()=>toggle(item)}><span>{selected.has(item.id)&&<Check weight="bold" size={15}/>}</span></button>
                    :!item.scheduleDays&&<span className="sp-guard">{item.protected?<ShieldCheck weight="fill" size={18}/>:readOnlyReason(item).split('：')[0]}</span>}
                </article>)}</div>:<div className="sp-empty"><ShieldCheck size={36}/>{photos.length?'这个范围没有符合条件的文件':'当前用户没有可显示的本机文件'}</div>}
                {rows.length>36&&<div className="sp-pages"><button disabled={!currentPage} onClick={()=>changePage(-1)}>上一页</button>{currentPage+1} / {Math.ceil(rows.length/36)}<button disabled={(currentPage+1)*36>=rows.length} onClick={()=>changePage(1)}>下一页</button></div>}
            </div></div>
            <footer>
                <button className="sp-link" disabled={!eligible.length} onClick={()=>{const next=new Set(selected);eligible.forEach(p=>full?next.delete(p.id):next.add(p.id));setSelected(next);}}>{eligible.length>0&&full?'取消本页':'全选本页'}</button>
                <span aria-live="polite">已选 {chosen.length} 项</span>
                <button className="sp-primary" disabled={!chosen.length} onClick={()=>void remove()}><Trash size={17}/>清理</button>
            </footer>
        </>}
        {detail&&<div className="sp-detail" role="dialog" aria-modal="true" aria-label="文件详情">
            <header><button autoFocus aria-label="关闭详情" onClick={()=>setPreview(null)}><X size={20}/></button><b>{where(detail)}</b><span/></header>
            <div className={'sp-large'+(detail.missing?' sp-lost':'')}><Thumb item={detail} large/></div>
            <section><h2>{detail.title}{detail.scheduleDays && ' · 使用 '+detail.scheduleDays+' 天'}</h2>
            <small>{[ownerLabel(ownerKey(detail)),date(detail),detail.inlineScheduleDays && detail.scheduleDays?'单张 '+size(detail):size(detail),detail.uses>1?detail.uses+' 处使用':''].filter(Boolean).join(' · ')}</small>
            {storageNote && <p>{storageNote}</p>}
            {detail.context&&<p>{detail.context==='active'?'仍在当前聊天上下文中':detail.context==='outside'?'已退出当前聊天上下文':'无法确定当前聊天范围'}</p>}
            {detail.missing&&<p>找不到原文件。</p>}
            <p>{!selectable(detail)&&<strong>无法清理 · </strong>}{actionText(detail)}</p>
            {detail.uses>1&&!file&&<button className={detail.scheduleDays?'sp-primary':'sp-note'} onClick={()=>{
                setFile(detail.identity);setApp('');setOwner('');setTab('all');reset();
            }}>查看此文件的 {detail.uses} 个使用位置 <MagnifyingGlass size={17}/></button>}
            {!detail.scheduleDays&&<button className="sp-primary" onClick={()=>{if(selectable(detail))toggle(detail);setPreview(null);}}>{selectable(detail)?selected.has(detail.id)?'取消选择':'选中此项':'知道了'}</button>}
            </section>
        </div>}
        {confirmDialog}
    </div>;
}
