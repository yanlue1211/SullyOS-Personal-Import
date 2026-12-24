// Volcengine Seed TTS 3.0. This service uses a different account/API from Bailian.
// Browser preflight on the official host does not allow X-Api-Key. Use ONLY the
// owner's explicitly configured trusted relay; never fall back to a public proxy.
export const SEED_MODEL = 'doubao-seed-tts-3.0';
export const SEED_HOST = 'https://voice.cn-beijing.volces.com';
export const seedLanguageCodes = {'四川话':'zh-CN-x-sichuan','山东话':'zh-CN-x-shandong','河南话':'zh-CN-x-henan'} as const;
export type SeedDialect = keyof typeof seedLanguageCodes;
const seedSlot = 'personal.seedDialect.beijing.v1';
export type SeedCredentials = {key:string;proxyUrl:string;proxyKey:string};
function validProxy(value:string) {
    try {
        const u=new URL(value);
        return u.protocol==='https:' && !u.username && !u.password && !u.search && !u.hash && u.origin!==SEED_HOST;
    } catch {return false;}
}
export function seedCredentials():SeedCredentials {
    try {
        const x=JSON.parse(localStorage.getItem(seedSlot)||'{}');
        if(typeof x.key==='string'&&typeof x.proxyKey==='string'&&typeof x.proxyUrl==='string'&&validProxy(x.proxyUrl))
            return {key:x.key,proxyUrl:x.proxyUrl,proxyKey:x.proxyKey};
    }catch{}
    return {key:'',proxyUrl:'',proxyKey:''};
}
export function configureSeed(key:string,proxyUrl:string,proxyKey:string) {
    if(!key.trim()||!proxyKey.trim()||!validProxy(proxyUrl.trim()))throw Error('请填写火山 API Key、自己的 HTTPS 代理及代理密钥');
    localStorage.setItem(seedSlot, JSON.stringify({key:key.trim(),proxyUrl:proxyUrl.trim(),proxyKey:proxyKey.trim()}));
}
export function forgetSeedCredentials(){localStorage.removeItem(seedSlot);}
export function seedReady(){const c=seedCredentials();return !!(c.key&&c.proxyUrl&&c.proxyKey);}
const allowedId=/^[A-Za-z][A-Za-z0-9_-]{0,255}$/;
function assertId(id:string){if(!allowedId.test(id))throw Error('请检查火山音色 ID');return id;}
function customId(id:string){
    assertId(id);
    if(id.length<8||/^[a-z]{2}_/.test(id)||/^(?:BV|(?:s|icl|mix|dit|wvae|moon|mercury|venus|earth|mars|jupiter|saturn|uranus|neptune|pluto|umm)_)/i.test(id)||
       /_(?:bigtts|bigtts_cc|tob|cs_tob|streaming)$/i.test(id)||!/[^_-]$/.test(id))throw Error('自定义名称需 8–256 位字母、数字、下划线或连字符，不能使用系统保留名称');
    return id;
}
export function sampleFormat(blob:Blob,allowSeed=false){
    const raw=((blob as File).name||'').split('.').pop()?.toLowerCase();
    const mime=blob.type.toLowerCase().split(';')[0];
    const m:Record<string,string>={'audio/mpeg':'mp3','audio/mp3':'mp3','audio/wav':'wav','audio/wave':'wav','audio/x-wav':'wav','audio/mp4':'m4a','audio/x-m4a':'m4a','audio/m4a':'m4a','audio/aac':'aac','audio/ogg':'ogg','application/ogg':'ogg'};
    const format=raw&&['mp3','wav','m4a','aac','ogg'].includes(raw)?raw:m[mime];
    if(!format||(!allowSeed&&!['mp3','wav','m4a'].includes(format)))throw Error('请选择受支持的录音文件（WAV、MP3、M4A'+(allowSeed?'、AAC、OGG':'')+'）');
    if(!blob.size||blob.size>10_000_000)throw Error('录音必须小于等于 10 MB 且非空');
    return format;
}
export const blobDataUrl=(blob:Blob):Promise<string>=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(Error('样音读取失败'));
    reader.readAsDataURL(blob);
});
async function seedRequest(path:string,body:unknown,training:boolean=false){
    const {key,proxyUrl,proxyKey}=seedCredentials();
    if(!key||!proxyUrl||!proxyKey)throw Error('请配置火山 API Key 与自己控制的 HTTPS 代理');
    const target=SEED_HOST+path;
    const proxy=new URL(proxyUrl);
    proxy.searchParams.set('target',target);
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),training?180000:90000);
    try{
        const reqId=crypto.randomUUID();
        const requestIdHeader=path.startsWith('/api/v3/tts/')?'X-Api-Request-Id':'X-Request-Id';
        const res=await fetch(proxy.toString(),{method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal,
           headers:{'Content-Type':'application/json','X-Api-Key':key,[requestIdHeader]:reqId,'X-Proxy-Key':proxyKey,'X-MCP-Forward-Headers':'X-Api-Key,'+requestIdHeader},
           body:JSON.stringify(body)});
        const raw=await res.text();
        if(!res.ok)throw Error('火山请求失败 '+res.status+'，请检查代理、API Key、音色权限和额度；复刻失败后先查询音色状态，不要直接重试');
        return raw;
    } finally {clearTimeout(timer);}
}
type VoiceInfo={speaker_id?:string;status?:number;code?:number;speaker_status?:{model_type:number;demo_audio?:string}[]};
export function seedVoiceInfo(raw:string){
    let x:VoiceInfo;
    try{x=JSON.parse(raw);}catch{throw Error('火山未返回有效音色信息');}
    if(!x||!x.speaker_id||typeof x.status!=='number')throw Error('火山未确认音色状态，请先到控制台核对');
    const typed=x.speaker_status?.find(v=>v.model_type===5);
    let status:string;
    if(x.status===2||x.status===4){
        if(!typed)throw Error('此音色未确认可用于 Seed TTS 3.0；请检查模型版本');
        status='音色已就绪，可以使用';
    }else if(x.status===0){status='未找到音色，请核实控制台；不要自动重复复刻';}
    else status='音色状态待确认（'+x.status+'），请稍后查询';
    return {id:assertId(x.speaker_id),status,ready:!!typed&&(x.status===2||x.status===4)};
}
export async function enrollSeed(blob:Blob,id:string,createCustom=false,transcript=''){
    const format=sampleFormat(blob,true);
    if(createCustom)customId(id);else assertId(id);
    const data=(await blobDataUrl(blob)).split(',')[1];
    const extra_params=transcript.trim()?{prompt_text:transcript.trim()}:undefined;
    const result=seedVoiceInfo(await seedRequest('/api/v3/tts/voice_clone',{
        speaker_id:createCustom?'custom_speaker_id':id,...(createCustom?{custom_speaker_id:id}:{}),
        audio:{data,format},language:0,...(extra_params?{extra_params}:{}),
    },true));
    if(!result.ready)throw Error(result.status+'，请先查询 ID：'+result.id);
    return result.id;
}
export async function seedVoiceStatus(id:string){
    return seedVoiceInfo(await seedRequest('/api/v3/tts/get_voice',{speaker_id:assertId(id)}));
}
const inline = new Set('happy excited sad angry nervous fearful panicked surprised disgusted desperate frustrated sarcastic stammering whispering shouting muttering tired crying trembling laughs chuckles giggles sobs scoffs gasps sighs pants wheezing groans sniffs sneezes yawns'.split(' ').concat(['inhales deeply','exhales sharply','clears throat','coughs']));
const aliases:Record<string,string>={chuckle:'chuckles',laughing:'laughs',sighing:'sighs',cough:'coughs','clear-throat':'clears throat',gasp:'gasps',snorts:'scoffs',whispers:'whispering',amazed:'surprised'};
const directions:Record<string,string>={calm:'语气平静自然',fluent:'自然流畅',mischievously:'调皮',reluctantly:'有些不情愿',curious:'好奇',serious:'认真',bored:'有些无聊',scornful:'轻蔑',empathetic:'温和体贴',asmr:'轻声细语','very slowly':'慢一点','very fast':'快一点','deep and loud shouting':'低沉地大喊'};
export function seedInput(raw:string,lang:SeedDialect,rate=1,emotion?:string){
    const language_code=seedLanguageCodes[lang];
    if(!language_code)throw Error('当前模型不支持该方言');
    const instructions=['请讲'+lang+'。'];
    let text=raw.replace(/<#\s*(?:\d+(?:\.\d+)?|\.\d+)\s*#>/g,'，').replace(/<[^>]*>/g,'')
      .replace(/[\[【［(（]([^\]】］)）]*)[\]】］)）]/g,(_,cue:string)=>{
          const name=cue.trim().toLowerCase(), tag=aliases[name]||name;
          if(inline.has(tag))return '['+tag+']';
          if(directions[name])instructions.push(directions[name]);
          return '';
      }).trim();
    if(!text.replace(/\[[^\]]+\]/g,'').replace(/[\s，。！？、：；,.!?]/g,''))throw Error('方言语音缺少台词');
    if(emotion&&!/^\[/.test(text)){
        const label=aliases[emotion]||emotion;
        if(inline.has(label))text='['+label+']'+text;
        else if(directions[emotion])instructions.push(directions[emotion]);
    }
    return {text,model_id:SEED_MODEL,language_code,
        output_format:{format:'mp3',sample_rate:24000,bit_rate:64000},
        voice_settings:{speed:rate, instructions:[...new Set(instructions)].slice(0,4),dialect_boost:true},
        enable_inline_tag:true};
}
export function decodeSeedAudio(raw:string){
    const parts:ArrayBuffer[]=[];
    let done=false;
    for(const line of raw.split(/\r?\n/).filter(x=>x.trim())){
        let ev:any;
        try{ev=JSON.parse(line);}catch{throw Error('火山音频事件格式错误');}
        if(ev.event==='error')throw Error('火山合成失败，请检查音色、权限与额度');
        if(ev.event==='audio'&&typeof ev.audio==='string'&&ev.audio)
            parts.push(Uint8Array.from(atob(ev.audio),c=>c.charCodeAt(0)).buffer as ArrayBuffer);
        if(ev.event==='final'&&ev.is_final===true&&ev.reason==='TTS_STREAM_FINAL_REASON_CLOSED')done=true;
    }
    if(!parts.length||!done)throw Error('火山音频不完整，请重新生成');
    return new Blob(parts,{type:'audio/mpeg'});
}
export async function seedSpeech(id:string,input:ReturnType<typeof seedInput>){
    const raw=await seedRequest('/api/v3/text-to-speech/'+encodeURIComponent(assertId(id))+'/streaming',input);
    const blob=decodeSeedAudio(raw);
    return {url:URL.createObjectURL(blob),blob};
}
