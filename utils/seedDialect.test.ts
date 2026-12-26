import {describe,it,expect,vi,afterEach,beforeEach} from 'vitest';
import {configureSeed,seedCredentials,seedInput,decodeSeedAudio,seedVoiceInfo,seedSpeech,seedVoiceStatus,seedReady,forgetSeedCredentials,enrollSeed} from './seedDialect';
import {dialectProfile,selectedDialects,dialectPrompt,routedDialect,dialectSpeech,configure,credentials,enrollVoice} from './dialectVoice';
import relay from '../public/seed-tts-relay.js';
const store=new Map<string,string>();
const storage={getItem:(x:string)=>store.get(x)??null,setItem:(x:string,y:string)=>store.set(x,y),removeItem:(x:string)=>store.delete(x)};
const audio=JSON.stringify({event:'ready'})+'\n'+JSON.stringify({event:'audio',audio:'AAEC'})+'\n'+JSON.stringify({event:'final',is_final:true,reason:'TTS_STREAM_FINAL_REASON_CLOSED'});
beforeEach(()=>{store.clear();vi.stubGlobal('localStorage',storage)});
afterEach(()=>vi.unstubAllGlobals());
describe('Seed dialect and lab',()=>{
 it('separate keys, selections, id and speed; no seed credential fallback',()=>{
    configure('test','ali-secret');const d={enabled:true,model:'seed',seedVoiceId:'S_test',languages:['重庆话','四川话','青岛话','河南话','山东话'],seedRates:{四川话:.9},voiceId:'flash-old'} as const;
    const config={...d,languages:[...d.languages]};
    expect(selectedDialects(config)).toEqual(['四川话','河南话','山东话']);
    expect(dialectPrompt({secondVoice:config} as any)).toBe('');
    expect(()=>configureSeed('seed-secret','https://proxy.example.org?secret=1','pk')).toThrow();
    configureSeed('seed-secret','https://proxy.example.org','pk');
    expect(credentials().key).toBe('ali-secret');expect(seedReady()).toBe(true);
    expect(seedCredentials().key).toBe('seed-secret');
    expect(routedDialect('<语音 dialect="重庆话">嘿</语音>',config)).toBeUndefined();
    expect(routedDialect('<语音 dialect="四川话">嘿</语音>',config)).toBe('四川话');
    expect(dialectProfile({...config,model:'flash'}).id).toBe('flash-old');
    expect(selectedDialects({...config,seedLanguages:[]})).toEqual([]);
    forgetSeedCredentials();expect(seedReady()).toBe(false);expect(credentials().key).toBe('ali-secret');
 });
 it('drops all performance cues while preserving interjections and accent',()=>{
   expect(seedInput('嗯，[sarcastic]哎(laughs)好嘛<#0.5#>（旁白）','四川话',.9)).toMatchObject({text:'嗯，哎好嘛，',enable_inline_tag:false,model_id:'doubao-seed-tts-3.0',language_code:'zh-CN-x-sichuan',voice_settings:{speed:.9,dialect_boost:true}});
   expect(seedInput('[curious]哎','山东话',1,'happy')).toMatchObject({text:'哎',voice_settings:{instructions:['请讲山东话。']}});
   expect(()=>seedInput('[happy](sighs)','山东话')).toThrow('缺少台词');
   expect(seedInput('啥','河南话').language_code).toBe('zh-CN-x-henan');
   expect(()=>seedInput('嗯','青岛话' as any)).toThrow();
 });
 it('rejects missing final and model mismatches',()=>{
   expect(decodeSeedAudio(audio).size).toBe(3);
   expect(()=>decodeSeedAudio('{"event":"audio","audio":"AAA="}')).toThrow('不完整');
   expect(()=>decodeSeedAudio(audio+'\n{"event":"error"}')).toThrow();
   expect(()=>seedVoiceInfo('{"speaker_id":"S_test","status":2,"speaker_status":[{"model_type":2}]}')).toThrow('3.0');
   expect(seedVoiceInfo('{"speaker_id":"S_test","status":4,"speaker_status":[{"model_type":5}]}').ready).toBe(true);
 });
 it('sends only to explicitly configured user relay with fixed official target; no fallback and no old voice mix',async()=>{
   configureSeed('seed-secret','https://proxy.example.org','pk');
   const mock=vi.fn(async (_url:string,_init:RequestInit)=>new Response(audio));vi.stubGlobal('fetch',mock);
   const x=await dialectSpeech('早上好嘛','四川话',{enabled:true,model:'seed',seedVoiceId:'S_test',seedRates:{四川话:.8}});
   expect(x.blob?.size).toBe(3);URL.revokeObjectURL(x.url);
   expect(mock).toHaveBeenCalledTimes(1);
   const [url,init]=mock.mock.calls[0];expect(new URL(url).searchParams.get('target')).toBe('https://voice.cn-beijing.volces.com/api/v3/text-to-speech/S_test/streaming');
   expect(new Headers(init.headers).get('X-Api-Key')).toBe('seed-secret');expect(JSON.parse(String(init.body)).voice_settings.speed).toBe(.8);expect(url).not.toContain('seed-secret');
   await expect(dialectSpeech('嗯','青岛话',{enabled:true,model:'seed',seedVoiceId:'S_test'})).rejects.toThrow();expect(mock).toHaveBeenCalledTimes(1);
 });
 it('training returns actual provider ID, uses correct MIME and actual Chinese sample language; no generated audio',async()=>{
   vi.stubGlobal('FileReader',class{result='data:audio/wav;base64,AAEC';onload?:()=>void;readAsDataURL(){this.onload?.();}});
   configureSeed('seed-secret','https://proxy.example.org','pk');configure('ali','abc');
   const output={speaker_id:'S_returned',status:2,speaker_status:[{model_type:5}]};
   const mock=vi.fn(async(url:string,_init:RequestInit)=>new Response(JSON.stringify(url.includes('aliyuncs')?{output:{voice_id:'qwen_returned'}}:output)));
   vi.stubGlobal('fetch',mock);
   const blob=new Blob(['abc'],{type:'audio/wav'});
   expect(await enrollSeed(blob,'StudioVoice_01',true,'实际文本')).toBe('S_returned');
   expect(JSON.parse(String(mock.mock.calls[0][1].body))).toEqual({speaker_id:'custom_speaker_id',custom_speaker_id:'StudioVoice_01',audio:{format:'wav',data:'AAEC'},language:0,extra_params:{prompt_text:'实际文本'}});
   expect((await seedVoiceStatus('S_returned')).ready).toBe(true);
   expect(await enrollVoice(blob,{model:'cosyPlus'})).toBe('qwen_returned');
   expect(JSON.parse(String(mock.mock.calls[2][1].body))).toMatchObject({model:'voice-enrollment',input:{audio:'data:audio/wav;base64,AAEC',target_model:'cosyvoice-v3.5-plus',language_hints:['zh']}});
 });
 it('relay fixed allowlist, key mandatory and no credential leakage or redirect',async()=>{
   const target='https://voice.cn-beijing.volces.com/api/v3/tts/get_voice';
   const link='https://own.example.org/?target=';
   const auth={'X-Api-Key':'seed','X-Proxy-Key':'pk'};
   const req=(t:string,h=auth)=>new Request(link+encodeURIComponent(t),{method:'POST',headers:h,body:'{}'});
   expect((await relay.fetch(req(target),{})).status).toBe(403);
   expect((await relay.fetch(req('https://evil.example/api/v3/tts/get_voice'),{PROXY_KEY:'pk'})).status).toBe(400);
   const mock=vi.fn(async (_url:string,_init:RequestInit)=>new Response('{"status":2}'));vi.stubGlobal('fetch',mock);
   const res=await relay.fetch(req(target),{PROXY_KEY:'pk'});expect(res.status).toBe(200);
   expect(mock.mock.calls[0][0]).toBe(target);
   expect(new Headers(mock.mock.calls[0][1].headers).get('X-Proxy-Key')).toBeNull();expect(mock.mock.calls[0][1].redirect).toBe('error');
 });
});
