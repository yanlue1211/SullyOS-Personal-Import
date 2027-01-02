import React, { useState, useRef } from 'react';
import type { APIConfig, CharacterProfile } from '../types';
import { configure, credentials, dialectProfile, dialects, enrollVoice, forgetCredentials, voiceStatus, selectedDialects, supportsDialect, type SecondVoice } from '../utils/dialectVoice';
import { synthesizeSpeechDetailed } from '../utils/minimaxTts';
import { configureSeed, seedCredentials, forgetSeedCredentials, seedReady } from '../utils/seedDialect';

export function DialectSettings({char,config,change}:{
    char:CharacterProfile; config:APIConfig; change:(value:SecondVoice)=>void;
}){
    const d=char.secondVoice||{};
    const languages=selectedDialects(d);
    const profile=dialectProfile(d);
    const voicePatch=(id:string):SecondVoice=>({[profile.idKey]:id});
    const [workspace,setWorkspace]=useState(()=>credentials().workspace);
    const [secret,setSecret]=useState('');
    const [ready,setReady]=useState(()=>!!credentials().key);
    const [status,setStatus]=useState('');
    const [seedSecret,setSeedSecret]=useState('');
    const [seedProxy,setSeedProxy]=useState(()=>seedCredentials().proxyUrl);
    const [seedProxyKey,setSeedProxyKey]=useState('');
    const [seedConfigured,setSeedConfigured]=useState(()=>seedReady());
    const [busy,setBusy]=useState(false);
    const lock=useRef(false);
    const patch=(p:SecondVoice)=>change({...d,...p});
    const field='w-full bg-slate-50 rounded-2xl px-3 py-2 text-xs border border-slate-200';
    async function bind(){
        if(lock.current)return;
        lock.current=true;setBusy(true);
        try {
            if(profile.seed){
                if(!seedReady()||!profile.id)throw Error('请先完成豆包配置并填写音色 ID');
                setStatus(await voiceStatus(profile.id,d));
                return;
            }
            if(!credentials().key)throw Error('请先配置百炼');
            let id=profile.id;
            if(!id){
                if(!char.voiceProfile?.voiceId?.trim())throw Error('请先填写 MiniMax 音色');
                setStatus('正在用当前 MiniMax 音色生成样音…');
                const sample=await synthesizeSpeechDetailed('今天出门的时候，楼下那家小店刚好开门。我买了两个热乎乎的包子，还带了一杯豆浆。你要是已经醒了，就过来一起吃吧，趁热吃才好吃。',
                    {...char,voiceProfile:{...char.voiceProfile,speed:1}},config,{groupId:config.minimaxGroupId,noRetry:true,skipSharedCacheWrite:true});
                try {
                    let blob=sample.blob;
                    if(!blob){
                        const res=await fetch(sample.url);
                        if(!res.ok)throw Error('样音下载失败');
                        blob=await res.blob();
                    }
                    setStatus('正在复刻，请留在本页…');
                    id=await enrollVoice(blob,d);
                    patch(voicePatch(id));
                } finally {if(sample.url.startsWith('blob:'))URL.revokeObjectURL(sample.url);}
            }
            setStatus(await voiceStatus(id,d));
        }catch(e){setStatus(e instanceof Error?e.message:'请求失败，请检查网络');}
        finally{lock.current=false;setBusy(false);}
    }
    return <fieldset disabled={busy} className="min-w-0 space-y-2 text-xs text-slate-500">
        <label className="flex justify-between items-center font-bold">第二语言 · 方言
            <input type="checkbox" className="accent-primary w-5 h-5" checked={!!d.enabled} onChange={e=>patch({enabled:e.target.checked})}/>
        </label>
        {d.enabled && <>
            <label>方言模型
                <select className={field} value={d.model||'flash'} onChange={e=>{setStatus('');patch({model:e.target.value as SecondVoice['model']});}}>
                    <option value="flash">千问 3.1 Flash · 快速</option>
                    <option value="plus">千问 3.1 Plus · 高音质</option>
                    <option value="cosyPlus">CosyVoice 3.5 Plus · 高音质</option>
                    <option value="cosyFlash">CosyVoice 3.5 Flash · 快速</option>
                    <option value="seed">豆包 Seed TTS 3.0</option>
                </select>
            </label>
            <p>音色与语速分开保存。私聊、语音和视频通话共用所选模型。</p>
            <a className="block text-primary py-2" href="./dialect-lab.html" target="_blank" rel="noopener noreferrer">方言复刻 / 三句试听测试台 ↗</a>
            <p>角色方言 · 可多选，同一模型共用一个音色</p>
            {(profile.cosy||profile.seed) && <p>灰色方言暂不可选，切回千问会恢复原来的勾选。</p>}
            <div className="grid grid-cols-2 gap-2">
                {dialects.filter(lang=>lang!=='武汉话'||d.model==='plus').map(lang=><label key={lang} className={field+' flex items-center gap-2'+(supportsDialect(d,lang)?'':' opacity-50 cursor-not-allowed')}>
                    <input type="checkbox" className="accent-primary w-4 h-4" disabled={!supportsDialect(d,lang)} checked={languages.includes(lang)}
                        onChange={e=>{
                            const next=e.target.checked?[...languages,lang]:languages.filter(x=>x!==lang);
                            // 两款千问共用选择列表，编辑 Flash 时保留 Plus 专属项。
                            if((d.model??'flash')==='flash' && selectedDialects({...d,model:'plus'}).includes('武汉话'))next.push('武汉话');
                            patch(profile.seed?{seedLanguages:next}:profile.cosy?{cosyLanguages:next}:{languages:next,language:next[0]});
                        }}/>
                    {lang}{lang==='武汉话'?'（试验）':''}
                </label>)}
            </div>
            {languages.includes('四川话') && languages.includes('重庆话') && <p>川渝用词可混用，每条语音选一种主口音。</p>}
            {!languages.length && <p>请勾选方言，未选择时沿用普通语音。</p>}
            {languages.length>0 && <>
                {languages.map(lang=><div key={lang} className="space-y-1">
                <label className="flex justify-between">{lang}语速<span>{(profile.rates?.[lang]??1).toFixed(2)}×</span></label>
                <input aria-label={lang+'语速'} type="range" className="w-full accent-primary" min={0.5} max={1.5} step={0.05} value={profile.rates?.[lang]??1} onChange={e=>patch({[profile.ratesKey]:{...profile.rates,[lang]:Number(e.target.value)}})}/>
                </div>)}
                <p>普通话沿用 MiniMax。{char.chatVoiceLang?'私聊已设外语。':!char.chatVoiceEnabled?'私聊需开启语音。':''}通话选择外语时不启用方言。</p>
                {profile.seed?<details open={!seedConfigured} className="space-y-2">
                    <summary>火山引擎 · 豆包语音 3.0（{seedConfigured?'本机已配置':'待配置'}）</summary>
                    <input className={field} type="password" autoComplete="new-password" placeholder="豆包语音 API Key" value={seedSecret} onChange={e=>setSeedSecret(e.target.value)}/>
                    <input className={field} placeholder="自己的 HTTPS CORS 代理 URL" value={seedProxy} onChange={e=>setSeedProxy(e.target.value)}/>
                    <input className={field} type="password" autoComplete="new-password" placeholder="自己的代理密钥" value={seedProxyKey} onChange={e=>setSeedProxyKey(e.target.value)}/>
                    <p>火山鉴权与百炼不同，网页无法直连其鉴权头。只用你自己控制的支持自定义头的 MCP 代理；录音和密钥会经过该代理发往火山，不使用公共代理。</p>
                    <button type="button" className="mr-4 text-primary" onClick={()=>{try{configureSeed(seedSecret,seedProxy,seedProxyKey);setSeedSecret('');setSeedProxyKey('');setSeedConfigured(true);setStatus('已保存豆包配置');}catch(e){setStatus(e instanceof Error?e.message:'保存配置失败');}}}>保存配置</button>
                    {seedConfigured&&<button type="button" onClick={()=>{forgetSeedCredentials();setSeedConfigured(false);setSeedSecret('');setSeedProxyKey('');setStatus('已清除本机豆包配置');}}>清除配置</button>}
                </details>:<details open={!ready} className="space-y-2">
                    <summary>百炼 · 北京（{ready?'本机已配置':'待配置'}）</summary>
                    <input className={field} placeholder="业务空间 ID 或 Base URL" value={workspace} onChange={e=>setWorkspace(e.target.value)}/>
                    <input className={field} type="password" autoComplete="new-password" placeholder="百炼 API Key" value={secret} onChange={e=>setSecret(e.target.value)}/>
                    <p>仅保存在当前浏览器，所有角色共用。请在可信设备上使用。</p>
                    <button type="button" className="mr-4 text-primary" onClick={()=>{try{configure(workspace,secret);setSecret('');setReady(true);setStatus('已保存百炼配置');}catch{setStatus('请检查业务空间、密钥和浏览器存储');}}}>保存配置</button>
                    {ready&&<button type="button" onClick={()=>{forgetCredentials();setReady(false);setSecret('');setStatus('已清除本机百炼配置');}}>清除配置</button>}
                </details>}
                <details key={profile.model} open className="space-y-2">
                    <summary>{profile.name} 音色 · {profile.id?'已填 ID':'待绑定'}</summary>
                    <input className={field} placeholder={'已有'+profile.name+' 音色 ID 可直接填'} value={profile.id||''} onChange={e=>{patch(voicePatch(e.target.value.trim()));setStatus('');}}/>
                    {!profile.id&&(profile.seed?<p>在方言试听台使用火山音色槽位或后付费自定义名称复刻后，把返回的 Seed 3.0 音色 ID 粘贴在这里。</p>:<p>用当前 MiniMax 音色生成样音并提交百炼，可能计费。仅使用有权复刻的声音。</p>)}
                    <button type="button" className="text-primary py-2" disabled={busy||(profile.seed?(!seedConfigured||!profile.id):!ready)} onClick={bind}>{profile.id?'检查音色状态':profile.seed?'请填入复刻后的音色 ID':'从 MiniMax 一键复刻'}</button>
                </details>
                <p role="status">{status}</p>
            </>}
        </>}
    </fieldset>;
}
