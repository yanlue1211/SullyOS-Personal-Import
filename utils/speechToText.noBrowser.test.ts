import {afterEach, describe, expect, it, vi} from 'vitest';
const env=vi.hoisted(()=>({native:false,stop:vi.fn(),remove:vi.fn(),start:vi.fn(async()=>({matches:['系统识别结果']}))}));
vi.mock('@capacitor/core',()=>({Capacitor:{isNativePlatform:()=>env.native}}));
vi.mock('@capacitor-community/speech-recognition',()=>({SpeechRecognition:{checkPermissions:vi.fn(async()=>({speechRecognition:'granted'})),requestPermissions:vi.fn(),addListener:vi.fn(async()=>({remove:env.remove})),start:env.start,stop:env.stop.mockResolvedValue(undefined)}}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();vi.clearAllMocks();vi.resetModules();env.native=false;});
describe('browser STT removal and independent native bridge',()=>{
 it('ignores a real-looking web SpeechRecognition constructor and performs no mic/network operation without configured API',async()=>{
  const ctor=vi.fn(),mic=vi.fn(),fetcher=vi.fn();
  vi.stubGlobal('window',{SpeechRecognition:ctor,webkitSpeechRecognition:ctor});
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:mic}});vi.stubGlobal('fetch',fetcher);
  const stt=await import('./speechToText');
  const config:any={sttProvider:'browser',apiKey:'main-only',baseUrl:'https://dialogue.test/v1'};
  expect(stt.resolveSttProvider(config)).toBeNull();expect(stt.isSttProviderConfigured('browser',config)).toBe(false);
  expect(stt.STT_PROVIDER_OPTIONS.map(p=>p.id)).toEqual(['minimax','fishaudio','elevenlabs']);
  expect(stt.isSttSupported(config)).toBe(false);
  const onError=vi.fn(),onEnd=vi.fn();const session=await stt.startStt('zh-CN',{onError,onEnd},config);session.stop();session.stop();
  expect(onError).toHaveBeenCalledOnce();expect(onError.mock.calls[0][0]).toContain('配置');expect(onEnd).toHaveBeenCalledOnce();
  expect(ctor).not.toHaveBeenCalled();expect(mic).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();expect(env.start).not.toHaveBeenCalled();
 });
 it('retains old browser ID exclusively for the native App speech bridge',async()=>{
  env.native=true;const stt=await import('./speechToText');
  expect(stt.resolveSttProvider({sttProvider:'browser'})).toBe('browser');expect(stt.isSttSupported({})).toBe(true);
  expect(stt.STT_PROVIDER_OPTIONS.find(p=>p.id==='browser')?.label).toBe('App 系统语音识别');
  const onFinal=vi.fn(),onEnd=vi.fn();const session=await stt.startStt('zh-CN',{onFinal,onEnd},{sttProvider:'browser'});
  await vi.waitFor(()=>expect(onFinal).toHaveBeenCalledWith('系统识别结果'));expect(onEnd).toHaveBeenCalledOnce();expect(env.remove).toHaveBeenCalledOnce();session.stop();expect(env.stop).toHaveBeenCalledOnce();
 });
 it('keeps configured API selection and never retries a failed API through browser or another provider',async()=>{
  const ctor=vi.fn(),fetcher=vi.fn(async()=>new Response(JSON.stringify({error:'invalid key'}),{status:401}));
  vi.stubGlobal('window',{location:{protocol:'https:',hostname:'example.test'},SpeechRecognition:ctor});vi.stubGlobal('fetch',fetcher);
  const stt=await import('./speechToText');const config:any={sttProvider:'elevenlabs',elevenLabsApiKey:'configured',fishAudioApiKey:'other-configured'};
  expect(stt.resolveSttProvider(config)).toBe('elevenlabs');
  await expect(stt.transcribeAudioWithProvider(new Blob(['wav']), 'elevenlabs','zh-CN',config)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledOnce();expect(ctor).not.toHaveBeenCalled();expect(env.start).not.toHaveBeenCalled();
 });
});
