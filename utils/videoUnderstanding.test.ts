import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({fetch:vi.fn(),url:vi.fn(),extract:vi.fn(),payload:vi.fn(),audio:vi.fn()}));
vi.mock('./safeApi',()=>({safeFetchJson:mocks.fetch,extractContent:(r:any)=>r.choices?.[0]?.message?.content??''}));
vi.mock('./companion/capture',()=>({blobDataUrl:mocks.url}));
vi.mock('./videoAudio',()=>({extractVideoAudio:mocks.extract}));
vi.mock('./audioApi',()=>({audioBlobToPayload:mocks.payload,describeVideoAudioWithAudioApi:mocks.audio}));
import {selectedVideoApi,requestVideoUnderstanding,understandUploadedVideo,videoUnderstandsAudio} from './videoUnderstanding';
import {mediaText,readRealMedia,realMediaContent} from '../features/experience/format';
const api={provider:'custom' as const,baseUrl:'https://video.invalid/v1',apiKey:'video-test',model:'video-model'};
const audioApi={enabled:true,baseUrl:'https://audio.invalid/v1',apiKey:'audio-test',model:'audio-model'};
beforeEach(()=>{vi.clearAllMocks();mocks.url.mockResolvedValue('data:video/mp4;base64,YQ==');mocks.fetch.mockResolvedValue({choices:[{message:{content:'画面变化'}}]});mocks.extract.mockResolvedValue(new Blob(['wav'],{type:'audio/wav'}));mocks.payload.mockResolvedValue({base64:'audio',format:'wav',bytes:3});mocks.audio.mockResolvedValue('声音轻快，说了你好');});
afterEach(()=>vi.restoreAllMocks());
it('does not automatically activate paid video from an existing TTS key',()=>{expect(selectedVideoApi({minimaxApiKey:'tts-key'} as any)).toBeUndefined();});
it('transmits the complete original once with the author video_url protocol and no image frames',async()=>{
 const blob=new Blob(['original'],{type:'video/mp4'}),signal=new AbortController().signal;
 await requestVideoUnderstanding({blob,api,signal,prompt:'客观描述'});
 expect(mocks.url).toHaveBeenCalledWith(blob,signal);expect(await blob.text()).toBe('original');expect(mocks.fetch).toHaveBeenCalledTimes(1);
 const [url,request,retries]=mocks.fetch.mock.calls[0];expect(url).toBe(api.baseUrl+'/chat/completions');expect(retries).toBe(0);expect(request.redirect).toBe('error');expect(request.credentials).toBe('omit');
 const body=JSON.parse(request.body);expect(body.messages[0].content.map((v:any)=>v.type)).toEqual(['video_url','text']);expect(body.messages[0].content[0].video_url.url).toBe('data:video/mp4;base64,YQ==');
});
it.each([35*1024*1024,50_000_000])('allows %i original bytes for full video',async size=>{
 const blob={size} as Blob;
 await requestVideoUnderstanding({blob,api,signal:new AbortController().signal,prompt:'x'});
 expect(mocks.url.mock.calls[0][0]).toBe(blob);
 expect(mocks.fetch).toHaveBeenCalledTimes(1);
});
it('does not read, compress or request oversized originals',async()=>{const huge={size:50_000_001} as Blob;await expect(requestVideoUnderstanding({blob:huge,api,signal:new AbortController().signal,prompt:'x'})).rejects.toThrow('预算');expect(mocks.url).not.toHaveBeenCalled();expect(mocks.fetch).not.toHaveBeenCalled();});
it('a confirmed audio-capable endpoint needs exactly one inference',async()=>{const result=await understandUploadedVideo(new Blob(['v']),{...api,audioTrack:'supported'},audioApi,new AbortController().signal);expect(result.audioStatus).toBe('included');expect(mocks.fetch).toHaveBeenCalledTimes(1);expect(mocks.extract).not.toHaveBeenCalled();expect(mocks.audio).not.toHaveBeenCalled();});
it.each([undefined,'unsupported'] as const)('unconfirmed audio uses the existing personal audio understanding only once (%s)',async(audioTrack)=>{const result=await understandUploadedVideo(new Blob(['v']),{...api,audioTrack},audioApi,new AbortController().signal);expect(result).toEqual({visual:'画面变化',audio:'声音轻快，说了你好',audioStatus:'separate'});expect(mocks.fetch).toHaveBeenCalledTimes(1);expect(mocks.audio).toHaveBeenCalledTimes(1);expect(mocks.audio.mock.calls[0][1]).toBe(audioApi);});
it('video support and a provider label never imply soundtrack capability',()=>{expect(videoUnderstandsAudio({...api,provider:'doubao'})).toBe(false);expect(videoUnderstandsAudio({...api,provider:'minimax',audioTrack:'supported'})).toBe(false);});
it('audio failure keeps successful visual evidence without retrying or inventing silence',async()=>{mocks.extract.mockRejectedValue(Error('cannot decode'));const result=await understandUploadedVideo(new Blob(['v']),api,audioApi,new AbortController().signal);expect(result.visual).toBe('画面变化');expect(result.audioStatus).toBe('unavailable');expect(result.audioNote).toContain('不能据此认定无声');expect(mocks.fetch).toHaveBeenCalledTimes(1);expect(mocks.audio).not.toHaveBeenCalled();});
it('video failure does not fall back to paid main/audio models',async()=>{mocks.fetch.mockRejectedValue(Error('401'));await expect(understandUploadedVideo(new Blob(['v']),api,audioApi,new AbortController().signal)).rejects.toThrow('401');expect(mocks.fetch).toHaveBeenCalledTimes(1);expect(mocks.audio).not.toHaveBeenCalled();});
it('cancellation prevents soundtrack inference',async()=>{const run=new AbortController();mocks.extract.mockImplementation(async()=>{run.abort();return new Blob(['wav']);});await expect(understandUploadedVideo(new Blob(['v']),api,audioApi,run.signal)).rejects.toMatchObject({name:'AbortError'});expect(mocks.audio).not.toHaveBeenCalled();});
it('stores readable visual/sound evidence in normal history without replaying frames',()=>{const media={kind:'video' as const,originalRef:'blobref:original',name:'原视频.mp4',inPerson:false,frames:[],understanding:{visual:'跳跃',audio:'笑声',audioStatus:'separate' as const}};expect(readRealMedia(media)).toEqual(media);const content=mediaText(media);expect(content).toContain('跳跃');expect(content).toContain('笑声');expect(realMediaContent({content,metadata:{realMedia:media}})).toBe(content);expect(readRealMedia({...media,understanding:undefined})).toBeUndefined();expect(readRealMedia({...media,understanding:{audioStatus:'separate',visual:'画面'}})).toBeUndefined();});

it('an explicitly selected incomplete video service fails instead of silently using main-model image understanding',()=>{expect(()=>selectedVideoApi({companionVideoProvider:'minimax',companionVideoApi:{provider:'minimax',baseUrl:'https://api.minimax.cn/v1',model:'MiniMax-M3.1-Flash',apiKey:''}} as any)).toThrow('不会改走主模型');expect(mocks.fetch).not.toHaveBeenCalled();});

it('does not save the screenshot refusal as successfully heard music',async()=>{
 mocks.audio.mockResolvedValue('您未在消息中附加或提供任何视频或音频文件，因此无法听取并记录原音轨的内容。请您上传或提供相应的音视频文件。');
 const result=await understandUploadedVideo(new Blob(['v']),api,audioApi,new AbortController().signal);
 expect(result).toMatchObject({visual:'画面变化',audioStatus:'unavailable'});
 expect(result.audio).toBeUndefined();expect(result.audioNote).toContain('服务未返回有效');
 expect(mocks.audio).toHaveBeenCalledTimes(1);
});
it('an explicitly audio-capable endpoint reporting missing audio gets one independent soundtrack request',async()=>{
 mocks.fetch.mockResolvedValue({choices:[{message:{content:'画面变化。没有收到音频文件。'}}]});
 const result=await understandUploadedVideo(new Blob(['v']),{...api,audioTrack:'supported'},audioApi,new AbortController().signal);
 expect(result.audioStatus).toBe('separate');expect(mocks.audio).toHaveBeenCalledTimes(1);
});
it('a successful soundtrack request with music and no speech remains valid',async()=>{
 mocks.audio.mockResolvedValue('没有人声，只有钢琴配乐。');
 expect((await understandUploadedVideo(new Blob(['v']),api,audioApi,new AbortController().signal)).audioStatus).toBe('separate');
});
