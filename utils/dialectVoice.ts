import {spokenSchedule} from './dialectParentheses';
import type { CharacterProfile } from '../types';
import { seedReady, seedInput, seedSpeech, seedVoiceStatus, seedLanguageCodes, SEED_MODEL, blobDataUrl, sampleFormat, type SeedDialect } from './seedDialect';

export const dialects = ['重庆话','四川话','山东话','青岛话','河南话','武汉话'] as const;
export type Dialect = typeof dialects[number];
export type SecondVoice = {
    enabled?: boolean;
    language?: Dialect; // 旧版单选及回退读取
    languages?: Dialect[];
    model?: 'flash' | 'plus' | 'cosyPlus' | 'cosyFlash' | 'seed';
    seedLanguages?: Dialect[];
    seedVoiceId?: string;
    seedRates?: Partial<Record<Dialect, number>>;
    cosyLanguages?: Dialect[];
    cosyPlusVoiceId?: string;
    cosyFlashVoiceId?: string;
    cosyPlusRates?: Partial<Record<Dialect, number>>;
    cosyFlashRates?: Partial<Record<Dialect, number>>;
    voiceId?: string; // 旧配置始终属于 Flash
    plusVoiceId?: string;
    plusRates?: Partial<Record<Dialect, number>>;
    rates?: Partial<Record<Dialect, number>>;
};
export function dialectProfile(d?: SecondVoice) {
    if(d?.model==='seed')return {seed:true,cosy:false,name:'豆包 Seed TTS 3.0',model:SEED_MODEL,id:d.seedVoiceId?.trim()||'',rates:d.seedRates,idKey:'seedVoiceId',ratesKey:'seedRates'} as const;
    if (d?.model === 'cosyPlus' || d?.model === 'cosyFlash') {
        const plus = d.model === 'cosyPlus';
        return {
            seed:false,cosy: true,
            name: plus ? 'CosyVoice 3.5 Plus' : 'CosyVoice 3.5 Flash',
            model: plus ? 'cosyvoice-v3.5-plus' : 'cosyvoice-v3.5-flash',
            id: (plus ? d.cosyPlusVoiceId : d.cosyFlashVoiceId)?.trim() || '',
            rates: plus ? d.cosyPlusRates : d.cosyFlashRates,
            idKey: plus ? 'cosyPlusVoiceId' : 'cosyFlashVoiceId',
            ratesKey: plus ? 'cosyPlusRates' : 'cosyFlashRates',
        } as const;
    }
    const plus = d?.model === 'plus';
    return {
        seed:false,cosy: false,
        idKey: plus ? 'plusVoiceId' : 'voiceId',
        ratesKey: plus ? 'plusRates' : 'rates',
        name: plus ? '千问 3.1 Plus' : '千问 3.1 Flash',
        model: plus ? 'qwen-audio-3.1-tts-plus' : 'qwen-audio-3.1-tts-flash',
        id: (plus ? d?.plusVoiceId : d?.voiceId)?.trim() || '',
        rates: plus ? d?.plusRates : d?.rates,
    };
}
const slot = 'personal.qwenDialect.beijing.v1';
export function credentials(): { workspace: string; key: string } {
    try {
        const { workspace, key } = JSON.parse(localStorage.getItem(slot) || '{}');
        if (/^[a-z0-9-]+$/i.test(workspace || '') && typeof key === 'string') return { workspace, key };
    } catch {}
    return { workspace: '', key: '' };
}
export function configure(workspace: string, key: string) {
    workspace = workspace.trim().replace(/^https?:\/\//i,'').split('.')[0];
    if (!/^[a-z0-9-]+$/i.test(workspace) || !key.trim()) throw Error('请填写北京业务空间 ID 和百炼密钥');
    localStorage.setItem(slot, JSON.stringify({workspace, key:key.trim()}));
}
export function forgetCredentials() { localStorage.removeItem(slot); }
const cosyDialects: readonly Dialect[] = ['四川话','山东话','河南话'];
export function supportsDialect(d:SecondVoice|undefined,lang:Dialect) {
    if(lang==='武汉话')return d?.model==='plus';
    const p=dialectProfile(d);
    return p.seed ? Object.prototype.hasOwnProperty.call(seedLanguageCodes,lang) : (p.cosy ? cosyDialects : dialects).includes(lang);
}
export function selectedDialects(d?: SecondVoice): Dialect[] {
    const list = Array.isArray(d?.languages) ? d.languages : d?.language ? [d.language] : [];
    const p=dialectProfile(d);
    const chosen=p.seed ? (d?.seedLanguages??list) : p.cosy && Array.isArray(d?.cosyLanguages) ? d.cosyLanguages : list;
    return [...new Set(chosen.filter(x=>supportsDialect(d,x)))];
}
export function availableDialects(d?: SecondVoice): Dialect[] {
    const p=dialectProfile(d);
    return d?.enabled && p.id && (p.seed?seedReady():credentials().key) ? selectedDialects(d) : [];
}
export function routedDialect(raw:string,d?:SecondVoice,foreign?:string) {
    if(foreign)return;
    const tag=markedDialect(raw);
    return tag && availableDialects(d).includes(tag) ? tag : undefined;
}
export function dialectPrompt(char: CharacterProfile, call=false) {
    const langs = availableDialects(char.secondVoice);
    if (!langs.length || (!call && char.chatVoiceLang)) return '';
    const mixed = langs.includes('四川话') && langs.includes('重庆话');
    return '\n可用方言：'+langs.join('、')+'。平时照常说普通话，想说方言时随语境自然选择，不必轮换或刻意展示。每条语音只选一种主口音，用 <语音 dialect="'+langs[0]+'">方言口语台词</语音>，dialect 填本条实际选用的方言全名。'
        +(langs.includes('青岛话')?'选择青岛话时，用青岛本地人日常聊天的说法，口头语随语境自然带出。':'')
        +(dialectProfile(char.secondVoice).cosy?'自然换气处用标点断句。':'')
        +(mixed?'四川话和重庆话的口头语、用词可以在同一句里自然混用，仍只标一个主口音，不拆句。':'')
        +(call?'一次回复只选一种口音，选方言时只把说出口的台词放在一个语音标签里，不重复台词，旁白留在外面。':'仍按平时习惯决定要不要发语音，普通语音格式不变。')
        +'仅方言语音不加情绪属性、情绪标签或拟声标记。直接写说出口的话，保留嗯、哎等口头语和自然标点。';
}
export function markedDialect(text: string): Dialect | undefined {
    const tag = text?.match(/<[语語]音[^>]*>/)?.[0];
    const value = tag?.match(/\sdialect\s*=\s*["'“”]?([^"'“”\s>]+)/i)?.[1];
    return dialects.find(x=>x===value);
}
const styles = new Set('sad|amazed|deep and loud shouting|trembling|angry|excited|sarcastic|curious|like dracula|bored|tired|scornful|shouting|asmr|panicked|mischievously|empathetic|whispers|reluctantly|crying|serious|very slowly|very fast'.split('|'));
const sounds = new Map(Object.entries({
    chuckle:'giggles', laughs:'laughing', sighs:'sighing', coughs:'cough',
    'clear-throat':'clears throat', gasps:'gasp', snorts:'snorts',
}));
const reverseSounds = new Map([...sounds].map(([key,value])=>[value,key] as const));
const emotions = new Map(Object.entries({
    happy:'开心自然，带点笑意。', calm:'平静自然地说。', fluent:'自然流畅地说。',
    fearful:'语气有些害怕。', disgusted:'语气有点嫌弃。', surprised:'语气惊讶。', sad:'语气难过。', angry:'语气生气。',
}));
const cuePattern = /[\[【［]\s*([a-z][a-z -]{0,44}?)\s*[\]】］]/gi;
export function adaptDialectCues(text:string, mini=false) {
    return text.replace(cuePattern,(whole,raw:string)=>{
        const tag=raw.trim().toLowerCase();
        const sound=reverseSounds.get(tag) || (sounds.has(tag)?tag:'');
        if(sound)return mini?'('+sound+')':'';
        return styles.has(tag)||emotions.has(tag)?'':whole;
    });
}
export function dialectText(raw: string) {
    return spokenSchedule(raw).replace(/<[^>]*>/g,'')
        .replace(/[\[【［(（][^\]】］)）]*[\]】］)）]/g,'').trim();
}
// 方言只按标点和显式停顿断句，旧消息中的表演标记不转成指令或停顿。
function cosyScript(raw:string,lang:Dialect) {
    const parts:string[]=[];
    let pause=0,explicit=0,spoken=false;
    const tokens=spokenSchedule(raw).split(/(<#\s*(?:\d+(?:\.\d+)?|\.\d+)\s*#>|<[^>]*>|[\[【［(（][^\]】］)）]*[\]】］)）]|[，,、：:；;。！？!?…\n.]+[”’」』]*|[ \t]+)/);
    for(const [i,s] of tokens.entries()){
        if(!s)continue;
        if(i%2===0){
            const ms=explicit||pause;
            if(spoken&&ms)parts.push('<break time="'+ms+'ms"/>');
            pause=explicit=0;
            parts.push(s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'));
            spoken=true;
        }else if(s.startsWith('<')){
            const m=s.match(/^<#\s*([\d.]+)\s*#>$/);
            if(m)explicit=Math.max(explicit,Math.min(5000,Math.round(Number(m[1])*1000)));
        }else if(/^[\[【［(（]/.test(s)){
            continue;
        }else{
            parts.push(s);
            if(/^[ \t]+$/.test(s)||(/^[.,:]$/.test(s)&&/\d$/.test(tokens[i-1])&&/^\d/.test(tokens[i+1])))continue;
            pause=Math.max(pause,/[。！？!?…\n.]/.test(s)?280:140);
        }
    }
    return {text:'<speak>'+parts.join('')+'</speak>',enable_ssml:true,
        instruction:'请讲'+lang+'。'};
}
export function dialectInput(raw:string,lang:Dialect,d:SecondVoice,_emotion?:string) {
    const profile=dialectProfile(d);
    if(profile.seed||!supportsDialect(d,lang))throw Error('当前模型不支持该方言');
    const text=dialectText(raw);
    if(!text.replace(/[\s，。！？、：；,.!?]/g,''))throw Error('方言语音缺少台词');
    const rate=Math.max(.5,Math.min(1.5,profile.rates?.[lang]||1));
    if(profile.cosy){
        return {voice:profile.id,rate,...cosyScript(raw,lang),format:'mp3',sample_rate:24000};
    }
    return {voice:profile.id,rate,instruction:lang==='武汉话'?'请讲湖北话，用武汉市区本地口音，像武汉人平时聊天一样自然。':lang==='青岛话'?'请讲地道的青岛话，青岛本地口音明显一些，像街坊日常聊天。':'请讲'+lang+'。',
        text:punctuate(text),enable_ssml:true,format:'mp3',sample_rate:24000};
}
export function punctuate(text: string) {
    const chunks = text.split(/([，,、：:；;。！？!?…\n]+[”’」』]*|\.+(?![.\d]))/);
    return '<speak>'+chunks.map((s,i)=>{
        if(i%2===0)return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        if(!chunks.slice(i+1).join('').trim() || (/^[,:]$/.test(s)&&/\d$/.test(chunks[i-1])&&/^\d/.test(chunks[i+1])))return s;
        return s+'<break time="'+(/[。！？!?…\n.]/.test(s)?240:110)+'ms"/>';
    }).join('')+'</speak>';
}
async function request(input: Record<string,unknown>, model?:string) {
    const {workspace,key}=credentials();
    if(!key)throw Error('请在神经连接的第二语言中配置百炼');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),90000);
    try {
        const res=await fetch('https://'+workspace+'.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/'+(model?'SpeechSynthesizer':'customization'),{
            method:'POST', redirect:'error',signal:controller.signal,
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,...(model?{'X-DashScope-SSE':'enable'}:{})},
            body:JSON.stringify({model:model||'voice-enrollment',input})
        });
        const raw=(await res.text()).trim();
        if(!res.ok)throw Error('百炼请求失败 '+res.status+'，请检查密钥、音色与额度');
        return raw;
    } finally { clearTimeout(timer); }
}
export async function enrollVoice(blob: Blob,d?:SecondVoice) {
    const {model,seed}=dialectProfile(d);
    if(seed)throw Error('豆包需要在试听台指定音色 ID');
    const format=sampleFormat(blob);
    const mime=format==='mp3'?'audio/mpeg':format==='m4a'?'audio/mp4':'audio/wav';
    const audio=(await blobDataUrl(blob)).replace(/^data:[^,]*,/, 'data:'+mime+';base64,');
    const id=JSON.parse(await request({action:'create_voice',target_model:model,prefix:'sully',audio,language_hints:['zh']})).output?.voice_id;
    if(typeof id!=='string'||!id)throw Error('未收到音色 ID，请先到百炼核实');
    return id;
}
export async function voiceStatus(id:string,d?:SecondVoice){
    const {model,name,seed}=dialectProfile(d);
    if(seed)return (await seedVoiceStatus(id)).status;
    const out=JSON.parse(await request({action:'query_voice',voice_id:id})).output;
    if(out?.target_model && out.target_model!==model)throw Error('请使用'+name+' 音色');
    return voiceStatusText(out?.status);
}
export function voiceStatusText(status?:string) {
    switch(status){
        case 'OK': return '音色已就绪，可以使用';
        case 'DEPLOYING': return '音色正在审核或处理中，稍后再检查即可，无需重复复刻';
        case 'UNDEPLOYED': return '音色未通过审核，暂不可用，请到百炼查看';
        default: return '音色状态待确认，请稍后再检查'+(status?'（'+status+'）':'');
    }
}
export async function dialectSpeech(raw:string,lang:Dialect,d?:SecondVoice,_emotion?:string) {
    const {model,id,seed,rates}=dialectProfile(d);
    if(!d?.enabled||!id)throw Error('请先启用第二语言并绑定所选模型音色');
    if(seed){
        if(!supportsDialect(d,lang))throw Error('当前模型不支持该方言');
        return seedSpeech(id,seedInput(raw,lang as SeedDialect,Math.max(.5,Math.min(1.5,rates?.[lang]||1))));
    }
    const data=await request(dialectInput(raw,lang,d),model);
    const events=data.startsWith('{')?[data]:data.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trim()).filter(x=>x&&x!=='[DONE]');
    const parts: ArrayBuffer[]=[];
    let done=false,url='';
    for(const event of events){
        const o=JSON.parse(event).output;
        if(!o)throw Error('百炼未返回有效音频');
        if(o.audio?.data)parts.push(Uint8Array.from(atob(o.audio.data),c=>c.charCodeAt(0)).buffer as ArrayBuffer);
        if(o.audio?.url)url=o.audio.url;
        if(o.finish_reason==='stop')done=true;
    }
    if(parts.length&&(done||url||data.startsWith('{'))){
        const blob=new Blob(parts,{type:'audio/mpeg'});
        return {url:URL.createObjectURL(blob),blob};
    }
    if(/^https?:\/\//i.test(url))return {url:url.replace(/^http:/i,'https:'),blob:null};
    throw Error('百炼音频不完整，请重新生成');
}
