import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {configure,credentials,forgetCredentials,dialectProfile,dialects,supportsDialect,enrollVoice,voiceStatus,dialectSpeech,type SecondVoice,type Dialect} from './utils/dialectVoice';
import {configureSeed,forgetSeedCredentials,seedCredentials,seedReady,enrollSeed,sampleFormat} from './utils/seedDialect';
import './dialect-lab.css';

const models=['flash','plus','cosyPlus','cosyFlash','seed'] as const;
type Model=typeof models[number];
const examples:Record<Dialect,[string,string,string]>={
    四川话:['你在做啥子嘛？我早就等起你咯。','哎呀，莫慌嘛，等我把这个弄完就来。','哈哈，你啷个晓得我没吃饭喃？'],
    重庆话:['你在搞啥子哦？我在这点等你好久了。','莫慌嘛，我马上就过来，等我哈。','哈哈，你啷个楞个好耍哦！'],
    山东话:['哎，你这是上哪儿去啊？等我会儿呗。','俺今儿个可高兴了，咱一块吃点儿好的。','你可别急眼啊，我这就过去找你。'],
    青岛话:['你上哪儿逛荡来？等我一块儿走呗。','俺今儿去海边溜达，好不自在。','哎呀你可真行，别磨蹭了哈。'],
    武汉话:['你过早了冒？我去买碗热干面。','你在搞么事咧？我在楼底下等你。','外头蛮热，等太阳下山了再去江滩走哈子。'],
    河南话:['你搁哪儿嘞？俺等你半天了。','中！俺这就过去，你甭慌。','哎呀，你咋恁会逗我笑嘞？'],
};
const storageKey='personal.dialectLab.ids.v1';
function readIds():Partial<Record<Model,string>>{try{const p=JSON.parse(sessionStorage.getItem(storageKey)||'{}');return Object.fromEntries(models.filter(m=>typeof p[m]==='string').map(m=>[m,p[m]]));}catch{return {};}}
type Clip={url:string;error?:string};
function Lab(){
    const [model,setModel]=useState<Model>('flash');
    const [ids,setIds]=useState(readIds);
    const [lang,setLang]=useState<Dialect>('四川话');
    const [lines,setLines]=useState<string[]>(examples['四川话']);
    const [speed,setSpeed]=useState(1);
    const [workspace,setWorkspace]=useState(()=>credentials().workspace);
    const [key,setKey]=useState('');
    const [seedKey,setSeedKey]=useState('');
    const [proxy,setProxy]=useState(()=>seedCredentials().proxyUrl);
    const [proxyKey,setProxyKey]=useState('');
    const [ready,setReady]=useState(()=>!!credentials().key);
    const [volcReady,setVolcReady]=useState(seedReady);
    const [file,setFile]=useState<File>();
    const [slot,setSlot]=useState('');
    const [newName,setNewName]=useState(false);
    const [transcript,setTranscript]=useState('');
    const [consent,setConsent]=useState(false);
    const [overwrite,setOverwrite]=useState(false);
    const [status,setStatus]=useState('');
    const [busy,setBusy]=useState(false);
    const [clips,setClips]=useState<Clip[]>([]);
    const clipRef=useRef<Clip[]>([]);
    const lock=useRef(false);
    const id=ids[model]||'';
    const profile=dialectProfile({model});
    const config:SecondVoice={model,enabled:true,[profile.idKey]:id,[profile.ratesKey]:{[lang]:speed}};
    const canRequest=model==='seed'?volcReady:ready;
    function clearClips(){clipRef.current.forEach(c=>{if(c.url.startsWith('blob:'))URL.revokeObjectURL(c.url)});clipRef.current=[];setClips([]);}
    useEffect(()=>()=>clipRef.current.forEach(c=>{if(c.url.startsWith('blob:'))URL.revokeObjectURL(c.url)}),[]);
    function updateId(value:string){const updated={...ids,[model]:value};setIds(updated);try{sessionStorage.setItem(storageKey,JSON.stringify(updated))}catch{}}
    function changeLang(x:Dialect){setLang(x);setLines([...examples[x]]);clearClips();setStatus('');}
    async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);try{await fn()}catch(e){setStatus(e instanceof Error?e.message:'请求失败')}finally{lock.current=false;setBusy(false)}}
    async function enroll(){
        if(!file||!consent||!canRequest)throw Error('请先保存配置、选择授权录音并确认使用权');
        if(model==='seed'&&(!slot.trim()||(!newName&&!overwrite)))throw Error('请输入已有槽位 ID 并确认重训，或选择后付费自定义名称');
        sampleFormat(file,model==='seed');
        setStatus('正在提交录音复刻…');
        const trained=model==='seed'?await enrollSeed(file,slot.trim(),newName,transcript):await enrollVoice(file,{model});
        clearClips();updateId(trained);
        setStatus('已获取音色 ID：'+trained+'；可复制，查询审核状态后试听。');
        // ID is shown immediately even if the follow-up check fails.
    }
    async function check(){if(!id.trim())throw Error('请填写音色 ID');setStatus(await voiceStatus(id.trim(),{model}));}
    async function play(){
        if(!id.trim()||!lines.every(l=>l.trim()))throw Error('请填写音色 ID 和三句试听台词');
        if(!supportsDialect(config,lang))throw Error('该模型不支持此方言');
        clearClips();setStatus('准备三句试听，可能产生合成费用。');
        const result:Clip[]=[];
        for(let index=0;index<3;index++){
            try{setStatus('正在合成第 '+(index+1)+' 句…');const x=await dialectSpeech(lines[index],lang,config);result.push({url:x.url});}
            catch(e){result.push({url:'',error:e instanceof Error?e.message:'合成失败'});}
            clipRef.current=[...result];setClips([...result]);
            if(result[index].error)break; // stop on first failure instead of silently spending more
        }
        setStatus(result.some(c=>c.error)?'试听中断，已成功部分仍可播放。':'三句试听已完成');
    }
    return <main>
       <header><a href="./">← 返回糯米机</a><h1>方言音色复刻测试台</h1><p>选择模型，用自己有权使用的说话录音创建音色。复制 ID，再用同一模型试听四川、山东、河南等口音。不会自动修改角色配置。</p></header>
       <fieldset disabled={busy}>
          <section><h2>1. 模型及凭据</h2>
            <label>模型<select aria-label="模型" value={model} onChange={e=>{const next=e.target.value as Model;setModel(next);setStatus('');clearClips();setConsent(false);setOverwrite(false);if(!supportsDialect({model:next},lang))changeLang('四川话')}}>{models.map(m=><option key={m} value={m}>{dialectProfile({model:m}).name}</option>)}</select></label>
            {model==='seed'?<>
                <p><b>火山引擎 · 豆包语音 3.0</b>（{volcReady?'本机已配置':'未配置'}）</p>
                <label>火山 API Key<input type="password" autoComplete="off" value={seedKey} onChange={e=>setSeedKey(e.target.value)}/></label>
                <label>自己的 HTTPS 代理<input value={proxy} placeholder="https://你的代理.workers.dev" onChange={e=>setProxy(e.target.value)}/></label>
                <label>代理密钥<input type="password" autoComplete="off" value={proxyKey} onChange={e=>setProxyKey(e.target.value)}/></label>
                <p>仅使用你控制且支持自定义头透传的 MCP CORS 代理；如还没有，可使用 <a href="./seed-tts-relay.js" download>专用代理脚本</a>（需本人部署并配置 PROXY_KEY）。官方鉴权头的浏览器跨域请求暂不兼容。不要填公共第三方代理。</p>
                <div className="row"><button onClick={()=>{try{configureSeed(seedKey,proxy,proxyKey);setSeedKey('');setProxyKey('');setVolcReady(true);setStatus('豆包配置已保存到本机')}catch(e){setStatus((e as Error).message)}}}>保存豆包配置</button><button className="secondary" onClick={()=>{forgetSeedCredentials();setVolcReady(false);setStatus('已清除豆包配置')}}>清除</button></div>
            </>:<>
                <p><b>百炼北京业务空间</b>（{ready?'本机已配置':'未配置'}）</p>
                <label>业务空间 ID 或 Base URL<input value={workspace} onChange={e=>setWorkspace(e.target.value)}/></label>
                <label>百炼 API Key<input type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)}/></label>
                <div className="row"><button onClick={()=>{try{configure(workspace,key);setKey('');setReady(true);setStatus('百炼配置已保存到本机')}catch(e){setStatus((e as Error).message)}}}>保存百炼配置</button><button className="secondary" onClick={()=>{forgetCredentials();setReady(false);setStatus('已清除百炼配置')}}>清除</button></div>
            </>}
            <p className="small">沿用角色方言设置中当前浏览器的凭据；不会上传到糯米机后台、网址或测试记录。新输入只有点保存才写入本机。</p>
          </section>
          <section><h2>2. 上传音频复刻</h2>
            <label>样本录音<input type="file" accept=".wav,.mp3,.m4a,.aac,.ogg,audio/*" onChange={e=>{setFile(e.target.files?.[0]);setConsent(false);setOverwrite(false)}}/></label>
            <p className="small">{model==='seed'?'豆包：10–60 秒，WAV/MP3/M4A/AAC/OGG，10 MB 内。':'百炼：推荐 10–20 秒，不超过 60 秒、10 MB，WAV（16-bit）/MP3/M4A，≥16 kHz。'} 单人、自然讲话、无音乐和杂音。方言样本可能保留原口音和语调；并非所有音色必然比普通话样本更自然。</p>
            {model==='seed'&&<>
                <label className="check"><input type="checkbox" checked={newName} onChange={e=>{setNewName(e.target.checked);setSlot('');setOverwrite(false)}}/>使用后付费自定义音色名称（需账号开通）</label>
                <label>{newName?'新音色名称':'已购音色槽位 ID'}<input value={slot} onChange={e=>{setSlot(e.target.value);setOverwrite(false)}} placeholder={newName?'StudioVoice_01':'S_…'}/></label>
                {!newName&&<label className="check"><input type="checkbox" checked={overwrite} onChange={e=>setOverwrite(e.target.checked)}/>确认在此槽位训练；若已有音色，可能覆盖它。</label>}
                <label>样本转写文本（可选）<textarea rows={2} value={transcript} onChange={e=>setTranscript(e.target.value)} placeholder="只填录音里的实际台词"/></label>
                <p className="small">音色槽位需提前开通；首次合成自定义音色可能激活收费。录音语种（中文或中文方言）使用 language=0，不以试听方言替换样本实际语种。</p>
            </>}
            <label className="check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>我有此录音及声音的使用/复刻授权，并同意将样本发送到选定服务商进行复刻，了解可能产生费用。</label>
            <button disabled={!file||!consent||!canRequest||(model==='seed'&&(!slot.trim()||(!newName&&!overwrite)))} onClick={()=>void run(enroll)}>开始复刻</button>
            <label>当前模型音色 ID<input aria-label="音色 ID" value={id} onChange={e=>{clearClips();setStatus('');updateId(e.target.value)}} placeholder="复刻后自动显示，也可粘贴已有 ID"/></label>
            <div className="row"><button disabled={!id||!canRequest} className="secondary" onClick={()=>void run(check)}>查询音色状态</button><button disabled={!id} className="secondary" onClick={()=>void run(async()=>{await navigator.clipboard.writeText(id);setStatus('音色 ID 已复制')})}>复制 ID</button></div>
          </section>
          <section><h2>3. 三句方言试听</h2>
            <label>方言<select aria-label="方言" value={lang} onChange={e=>changeLang(e.target.value as Dialect)}>{dialects.filter(d=>d!=='武汉话'||model==='plus').map(d=><option value={d} key={d} disabled={!supportsDialect(config,d)}>{d}{d==='武汉话'?'（试验）':''}{!supportsDialect(config,d)?'（不支持）':''}</option>)}</select></label>
            <label>语速 {speed.toFixed(2)}×<input type="range" min=".5" max="1.5" step=".05" value={speed} onChange={e=>{clearClips();setStatus('');setSpeed(Number(e.target.value))}}/></label>
            {lines.map((line,i)=><div key={i}><label>第 {i+1} 句<textarea aria-label={'第 '+(i+1)+' 句'} rows={2} value={line} onChange={e=>{const value=e.target.value;clearClips();setStatus('');setLines(old=>old.map((x,j)=>j===i?value:x))}}/></label>{clips[i]?.url&&<audio controls preload="metadata" src={clips[i].url}/>}
                {clips[i]?.error&&<p className="error">{clips[i].error}</p>}</div>)}
            <button disabled={!id.trim()||!canRequest||!lines.every(l=>l.trim())} onClick={()=>void run(play)}>合成三句（可能计费）</button>
          </section>
       </fieldset>
       <aside role="status" aria-live="polite">{busy?'处理中 · ':''}{status||'就绪'}</aside>
    </main>;
}
createRoot(document.getElementById('root')!).render(<Lab/>);
