import React,{useEffect,useRef,useState} from 'react';
import type {Emoji} from '../../types';
import {suggestStickerNames} from '../../utils/stickerNaming';
import {DB} from '../../utils/db';
import EmojiImage from './EmojiImage';

export default function StickerNames({items,api,independent,refresh,done}:{
    items:Emoji[]; api:Parameters<typeof suggestStickerNames>[1]; independent:boolean;
    refresh:()=>Promise<void>; done:()=>void;
}) {
    const [rows]=useState(()=>items.slice());
    const [names,setNames]=useState<string[]>();
    const [error,setError]=useState('');
    const [busy,setBusy]=useState(false);
    const pending=useRef<AbortController|null>(null);
    useEffect(()=>()=>pending.current?.abort(),[]);
    async function suggest(){
        if(pending.current)return;
        if(independent && !api.apiKey?.trim()){setError('请先补全独立识图 API 配置');return;}
        const request=new AbortController();
        pending.current=request;
        setBusy(true);setError('');
        try {
            const suggestions=await suggestStickerNames(rows,api,request.signal);
            if(!request.signal.aborted)setNames(rows.map((_,i)=>suggestions.get(i+1) || ''));
        }catch(e){if(!request.signal.aborted)setError(e instanceof Error?e.message:'识图失败');}
        finally{pending.current=null;setBusy(false);}
    }
    async function save(){
        if(!names||busy)return;
        setBusy(true);
        const remaining=names.slice();
        const failed:string[]=[];
        for(const [i,row] of rows.entries()){
            const name=names[i].trim();
            if(!name||name===row.name)continue;
            try{await DB.renameEmoji(row.name,name,row.url);remaining[i]='';}
            catch(e){failed.push(row.name+'：'+(e instanceof Error?e.message:'未保存'));}
        }
        try{await refresh();}catch{failed.push('刷新失败，请重新打开表情库');}
        setBusy(false);
        if(!failed.length)done();
        else{setNames(remaining);setError(failed.join('；'));}
    }
    return <>
        <h2>看图起名</h2>
        <p>{names?'只保存填写的名称。清空输入框可跳过该张。':`将把 ${rows.length} 张图片发送给${independent?'独立识图':'对话'}模型 ${api.model || '（未配置）'}，可能产生费用。GIF 使用静帧，确认后才改名。`}</p>
        {rows.map((row,i)=><label key={row.name} className="st-import-row">
            <EmojiImage value={row.url} alt={row.name} className="w-10 h-10 object-contain"/>
            {names?<input className="min-w-0 flex-1" disabled={busy} maxLength={30} aria-label={row.name} placeholder={row.name} value={names[i]} onChange={e=>{const next=names.slice();next[i]=e.target.value;setNames(next);}}/>:<span>{row.name}</span>}
        </label>)}
        {error && <p role="alert">{error}</p>}
        <button className="st-primary" disabled={busy} onClick={names?save:suggest}>{busy?'处理中…':names?'确认保存':'发送识图'}</button>
    </>;
}
