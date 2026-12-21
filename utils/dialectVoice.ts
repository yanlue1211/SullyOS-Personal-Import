import type { CharacterProfile } from '../types';

export const dialects = ['重庆话','四川话','山东话','河南话'] as const;
export type Dialect = typeof dialects[number];
export type SecondVoice = {
    enabled?: boolean;
    language?: Dialect;
    voiceId?: string;
    rates?: Partial<Record<Dialect, number>>;
};
const model = 'qwen-audio-3.1-tts-flash';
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
export function dialectPrompt(char: CharacterProfile) {
    const d = char.secondVoice;
    if (!d?.enabled || !d.language || !dialects.includes(d.language) || !d.voiceId?.trim() || !credentials().key || char.chatVoiceLang) return '';
    return '\n第二语言是'+d.language+'。仍按平时习惯决定要不要发语音，普通语音格式不变。只有自己想讲'+d.language+'时才用 <语音 dialect="'+d.language+'">方言口语台词</语音>，不必轮换或刻意展示。方言条只写自然口语和标点，保留嗯、哎等口头语，不用表演标签、情绪属性、停顿代码或括号动作。';
}
export function markedDialect(text: string): Dialect | undefined {
    const tag = text?.match(/<[语語]音[^>]*>/)?.[0];
    const value = tag?.match(/\sdialect\s*=\s*["'“”]?([^"'“”\s>]+)/i)?.[1];
    return dialects.find(x=>x===value);
}
export function dialectText(raw: string) {
    return raw.replace(/<[^>]*>|\[[^\]]*\]/g,'')
        .replace(/[（(]([^()（）]*)[）)]/g, (_,cue:string)=>{
            switch(cue.trim().toLowerCase()){
                case 'laughs': return '[laughing]';
                case 'sighs': return '[sighing]';
                default: return '';
            }
        }).trim();
}
export function punctuate(text: string) {
    const chunks = text.split(/([，,、：:；;。！？!?…\n]+[”’」』]*|\.+(?![.\d]))/);
    return '<speak>'+chunks.map((s,i)=>{
        if(i%2===0)return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        if(!chunks.slice(i+1).join('').trim() || (/^[,:]$/.test(s)&&/\d$/.test(chunks[i-1])&&/^\d/.test(chunks[i+1])))return s;
        return s+'<break time="'+(/[。！？!?…\n.]/.test(s)?240:110)+'ms"/>';
    }).join('')+'</speak>';
}
async function request(input: Record<string,unknown>, speech=false) {
    const {workspace,key}=credentials();
    if(!key)throw Error('请在神经连接的第二语言中配置百炼');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),90000);
    try {
        const res=await fetch('https://'+workspace+'.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/'+(speech?'SpeechSynthesizer':'customization'),{
            method:'POST', redirect:'error',signal:controller.signal,
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,...(speech?{'X-DashScope-SSE':'enable'}:{})},
            body:JSON.stringify({model:speech?model:'voice-enrollment',input})
        });
        const raw=(await res.text()).trim();
        if(!res.ok)throw Error('百炼请求失败 '+res.status+'，请检查密钥、音色与额度');
        return raw;
    } finally { clearTimeout(timer); }
}
export async function enrollVoice(blob: Blob) {
    const audio=await new Promise<string>((ok,fail)=>{
        const reader=new FileReader();
        reader.onload=()=>ok(String(reader.result).replace(/^data:[^,]*,/, 'data:audio/mpeg;base64,'));
        reader.onerror=()=>fail(Error('样音读取失败'));
        reader.readAsDataURL(blob);
    });
    const id=JSON.parse(await request({action:'create_voice',target_model:model,prefix:'sully',audio,language_hints:['zh']})).output?.voice_id;
    if(typeof id!=='string'||!id)throw Error('未收到音色 ID，请先到百炼核实');
    return id;
}
export async function voiceStatus(id:string){
    const out=JSON.parse(await request({action:'query_voice',voice_id:id})).output;
    if(out?.target_model && out.target_model!==model)throw Error('请使用千问 3.1 Flash 音色');
    return out?.status==='OK'?'音色已就绪':'音色状态：'+(out?.status||'待确认');
}
export async function dialectSpeech(raw:string,lang:Dialect,d?:SecondVoice) {
    if(!d?.enabled||!d.voiceId?.trim())throw Error('请先启用第二语言并绑定千问音色');
    const text=dialectText(raw);
    if(!text)throw Error('方言语音缺少台词');
    const rate=Math.max(.5,Math.min(1.5,d.rates?.[lang]||1));
    const data=await request({voice:d.voiceId.trim(),text:punctuate(text),enable_ssml:true,rate,instruction:'请讲'+lang+'。',format:'mp3',sample_rate:24000},true);
    const events=data.startsWith('{')?[data]:data.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trim()).filter(x=>x&&x!=='[DONE]');
    const parts: ArrayBuffer[]=[];
    let done=false,url='';
    for(const event of events){
        const o=JSON.parse(event).output;
        if(!o)throw Error('千问未返回有效音频');
        if(o.audio?.data)parts.push(Uint8Array.from(atob(o.audio.data),c=>c.charCodeAt(0)).buffer as ArrayBuffer);
        if(o.audio?.url)url=o.audio.url;
        if(o.finish_reason==='stop')done=true;
    }
    if(parts.length&&(done||url||data.startsWith('{'))){
        const blob=new Blob(parts,{type:'audio/mpeg'});
        return {url:URL.createObjectURL(blob),blob};
    }
    if(/^https?:\/\//i.test(url))return {url:url.replace(/^http:/i,'https:'),blob:null};
    throw Error('千问音频不完整，请重新生成');
}
