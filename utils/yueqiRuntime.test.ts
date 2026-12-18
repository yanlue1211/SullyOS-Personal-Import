import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {newSession} from '../features/yueqi/model';
import {BUILTIN_AMBIENCE} from '../features/yueqi/ambience';
import {DB} from './db';
vi.mock('./db',()=>({DB:{getAssetRaw:vi.fn(async (_key:string)=>null as unknown),saveAssetRaw:vi.fn(async (_key:string,_value:unknown)=>{})}}));
vi.mock('../features/yueqi/storage',()=>({storage:{save:vi.fn(async()=>{}),get:vi.fn(async()=>null),list:vi.fn(async()=>[]),clearAudio:vi.fn(async s=>s)}}));
vi.mock('../features/yueqi/generate',()=>({compact:vi.fn(async s=>s),generate:vi.fn(),synthesize:vi.fn(async s=>s),summarize:vi.fn(async s=>({...s,summary:'摘要'})),deliver:vi.fn(async s=>({...s,cardId:1})),addReply:(s:any,text:string)=>({...s,turns:[...s.turns,{id:'reply',role:'assistant',text,played:false}],clips:[...s.clips,{id:'clip-reply',turnId:'reply',audio:'data:test',text}]})}));
vi.mock('../utils/speechToText',()=>({startStt:vi.fn(async()=>({stop:vi.fn()}))}));
vi.mock('../features/yueqi/listen',()=>({handsFree:vi.fn(async()=>vi.fn())}));
import {moon} from '../features/yueqi/runtime';
import {generate} from '../features/yueqi/generate';
import {startStt} from '../utils/speechToText';
class FakeAudio {src:string;paused=true;volume=1;playbackRate=1;currentTime=0;onended:(()=>void)|null=null;ontimeupdate:(()=>void)|null=null;onerror:(()=>void)|null=null;constructor(src=''){this.src=src;}async play(){this.paused=false;}pause(){this.paused=true;}removeAttribute(){this.src='';}load(){}}
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('Audio',FakeAudio);vi.stubGlobal('requestAnimationFrame',(fn:any)=>0);vi.stubGlobal('cancelAnimationFrame',()=>{});moon.session=newSession('a','night',{status:'ready',clips:[{id:'one',turnId:'first',text:'第一句',audio:'data:test'}],turns:[{id:'first',role:'assistant',text:'第一句',at:0,source:'automatic',played:false}]});moon.configure({api:{},user:{},context:{groups:[],emojis:[],categories:[]}} as any);moon.busy=false;moon.handsFree=false;moon.pauseMusic();moon.music=null;moon.playlist=[];moon.musicIndex=0;moon.musicMode='loop';moon.setMusicStop(0);(moon as any).musicStopped=false;});
afterEach(async()=>{await moon.end();moon.pauseMusic();moon.music=null;moon.setMusicStop(0);vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();});
it('角色播放期间无法录音，按序播放结束才允许接话',async()=>{await moon.play();await moon.record();expect(startStt).not.toHaveBeenCalled();const first=moon.voice!;first.onended!(new Event('ended'));await Promise.resolve();await Promise.resolve();await moon.record();expect(moon.session?.cursor).toBe(1);expect(moon.session?.turns[0].played).toBe(true);expect(startStt).toHaveBeenCalledTimes(1);});
it('暂停和继续复用当前音频，不再调用生成',async()=>{await moon.play();const audio=moon.voice;moon.pause();await moon.play();expect(moon.voice).toBe(audio);expect(generate).not.toHaveBeenCalled();});
it('同一时刻禁止第二个回复，不重复加入用户消息',async()=>{await moon.play();moon.voice!.onended!(new Event('ended'));await Promise.resolve();await Promise.resolve();let resolve!:(value:string)=>void;vi.mocked(generate).mockImplementation(()=>new Promise(r=>{resolve=r;}));const first=moon.send('我想听海的声音');await Promise.resolve();await Promise.resolve();await expect(moon.send('又一句')).rejects.toThrow('正在准备回复');resolve('海风很轻。');await first;expect(moon.session?.turns.filter(t=>t.role==='user')).toHaveLength(1);});
it('结束后过期请求不能回写或重新播放',async()=>{moon.session!.status='active';let resolve!:(value:string)=>void;vi.mocked(generate).mockImplementation(()=>new Promise(r=>{resolve=r;}));const pending=moon.send('晚安');for(let i=0;i<20&&!resolve;i++)await Promise.resolve();expect(resolve).toBeTypeOf('function');await moon.end();resolve('过期回复');await pending;expect(moon.session?.status).toBe('ended');expect(moon.voice).toBeNull();expect(moon.session?.turns.some(t=>t.text==='过期回复')).toBe(false);});
it('历史重听暂停后继续，保留同一播放器与播放位置',async()=>{moon.session!.status='ended';await moon.play();const voice=moon.voice!;voice.currentTime=8;moon.pause();await moon.play();expect(moon.voice).toBe(voice);expect(moon.voice?.currentTime).toBe(8);});
it('用户消息落盘期间，也拒绝快速重复发送',async()=>{const {storage}=await import('../features/yueqi/storage');moon.session!.status='active';let release!:()=>void;vi.mocked(storage.save).mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;}));const first=moon.send('第一句');await expect(moon.send('重复句')).rejects.toThrow('正在准备回复');await moon.end();release();await first;expect(moon.session?.turns.filter(t=>t.role==='user')).toHaveLength(1);expect(generate).not.toHaveBeenCalled();});
it('暂停续播后，仍然正常衔接下一段',async()=>{moon.session!.clips.push({id:'two',turnId:'second',text:'第二句',audio:'data:second'});await moon.play();const first=moon.voice!;moon.pause();await moon.play();first.onended!(new Event('ended'));for(let i=0;i<8;i++)await Promise.resolve();expect(moon.session?.cursor).toBe(1);expect(moon.voice).toBe(first);expect(moon.voice?.src).toBe('data:second');});

it('slow or failed persistence cannot block the next cached clip',async()=>{
 const {storage}=await import('../features/yueqi/storage');
 moon.session!.clips.push({id:'two',turnId:'second',text:'第二句',audio:'data:second'});
 await moon.play();const first=moon.voice!;
 vi.mocked(storage.save).mockImplementationOnce(()=>new Promise(()=>{}));
 first.onended!(new Event('ended'));
 expect(moon.voice).toBe(first);expect(moon.voice?.src).toBe('data:second');expect(moon.session?.cursor).toBe(1);
});
it('long stories carry distinct continuation instructions through all six parts',async()=>{
 moon.session=newSession('a','story',{targetMinutes:30});
 vi.mocked(generate).mockResolvedValue('新内容');await moon.prepare();
 const tasks=vi.mocked(generate).mock.calls.map(c=>c[2]);
 expect(tasks).toHaveLength(7);expect(tasks[0]).toContain('情节互不重叠');
 expect(tasks[3]).toContain('第3/6');expect(tasks[6]).toContain('第6/6');
 expect(tasks[6]).toContain('前面5部分已经讲完');
 expect(vi.mocked(generate).mock.calls[6][0].turns).toHaveLength(5);
});

it('audio API input preserves tone and ignores callbacks after pause',async()=>{
 const {handsFree}=await import('../features/yueqi/listen');
 moon.configure({api:{audioApi:{enabled:true,baseUrl:'https://audio.test',apiKey:'test',model:'test'}},user:{},context:{groups:[],emojis:[],categories:[]}} as any);
 moon.recognitionMode='audio';moon.session!.status='active';moon.session!.runningSince=Date.now();moon.voice=null;
 await moon.record();expect(startStt).not.toHaveBeenCalled();const cb=vi.mocked(handsFree).mock.calls.at(-1)![1];
 moon.pause();cb.text('迟到的结果','温柔');await Promise.resolve();expect(moon.session!.turns.some(t=>t.text==='迟到的结果')).toBe(false);
 moon.recognitionMode='auto';
});
it('voice observations are stored separately when sending a recognized utterance',async()=>{
 moon.session!.status='active';moon.session!.runningSince=Date.now();moon.voice=null;
 vi.mocked(generate).mockResolvedValueOnce('盖好被子。');await moon.send('我盖好了。','声音轻柔。','audio');
 const user=moon.session!.turns.find(t=>t.role==='user');expect(user?.text).toBe('我盖好了。');expect(user?.voiceAnalysis).toBe('声音轻柔。');expect(user?.inputKind).toBe('audio');
});

it('finishing a hands-free moon turn keeps the feature enabled and forwards visible progress',async()=>{
 const {handsFree}=await import('../features/yueqi/listen');const finish=vi.fn(),cancel=Object.assign(vi.fn(),{finish});
 vi.mocked(handsFree).mockResolvedValueOnce(cancel);moon.session!.status='active';moon.session!.runningSince=Date.now();moon.voice=null;
 moon.setHandsFree(true);await vi.advanceTimersByTimeAsync(801);
 const options=vi.mocked(handsFree).mock.calls.at(-1)![2]!;
 options.progress?.({state:'pausing',remainingMs:1200});expect(moon.captureProgress?.state).toBe('pausing');
 await moon.record();expect(finish).toHaveBeenCalledOnce();expect(cancel).not.toHaveBeenCalled();expect(moon.handsFree).toBe(true);
 moon.stopListening();expect(moon.captureProgress).toBeUndefined();
});

it('story completion fades and stops music even when animation frames never run',async()=>{
 moon.session!.mode='story';
 const bg=new FakeAudio('music') as any;await bg.play();bg.volume=.35;moon.music=bg;moon.musicAfter='stop';
 await moon.play();moon.voice!.onended!(new Event('ended'));
 await vi.advanceTimersByTimeAsync(900);expect(bg.volume).toBeLessThan(.35);expect(bg.paused).toBe(false);
 await vi.advanceTimersByTimeAsync(1000);expect(bg.volume).toBe(0);expect(bg.paused).toBe(true);
});
it('replayed historical audio uses the same stop-after-voice option',async()=>{
 moon.session!.status='ended';
 const bg=new FakeAudio('music') as any;await bg.play();moon.music=bg;moon.musicAfter='stop';
 await moon.play();moon.voice!.onended!(new Event('ended'));
 await vi.advanceTimersByTimeAsync(1900);expect(bg.paused).toBe(true);
});
it('keeps music playing if continue was explicitly selected',async()=>{
 moon.session!.mode='story';
 const bg=new FakeAudio('music') as any;await bg.play();moon.music=bg;moon.musicAfter='continue';
 await moon.play();moon.voice!.onended!(new Event('ended'));
 await vi.advanceTimersByTimeAsync(1900);expect(bg.paused).toBe(false);expect(bg.volume).toBeCloseTo(moon.musicVolume);
 moon.musicAfter='stop';
});
it('independent stop deadline catches up and prevents auto-resume',async()=>{
 const bg=new FakeAudio('music') as any;await bg.play();moon.music=bg;moon.musicAfter='stop';
 moon.setMusicStop(1);vi.setSystemTime(Date.now()+61000);
 (moon as any).checkMusicClock();await vi.advanceTimersByTimeAsync(1900);
 expect(bg.paused).toBe(true);expect(bg.volume).toBe(0);
 await moon.play();expect(bg.paused).toBe(true);
});
it('a stopped or replaced music source cannot be changed by an old fade',async()=>{
 const bg=new FakeAudio('old') as any;await bg.play();moon.music=bg;moon.musicAfter='stop';
 await moon.end();moon.pauseMusic();
 const next=new FakeAudio('new') as any;await next.play();next.volume=.5;moon.music=next;
 await vi.advanceTimersByTimeAsync(3000);expect(next.paused).toBe(false);expect(next.volume).toBe(.5);
});


it('内置声只在播放时打开文件，选择 ID 可恢复，音频不写入歌单',async()=>{
 const rain=BUILTIN_AMBIENCE[0];
 vi.mocked(DB.getAssetRaw).mockImplementation(async key=>key==='yueqi:preferences'?{musicId:rain.id}:[]);
 await moon.loadMusic();
 expect(moon.music).toBeNull();expect(moon.playlist).toEqual([]);
 await moon.musicPlay();
 expect(moon.music?.src).toBe(rain.audio);expect(moon.music?.loop).toBe(true);
 await vi.waitFor(()=>expect(DB.saveAssetRaw).toHaveBeenCalledWith('yueqi:preferences',expect.objectContaining({musicId:rain.id})));
 expect(vi.mocked(DB.saveAssetRaw).mock.calls.some(([k])=>k==='yueqi:playlist')).toBe(false);
 vi.mocked(DB.getAssetRaw).mockReset();
});
it('导入或删除用户歌单的条目，不会切走正在播放的内置环境声',async()=>{
 await moon.musicPlay(2);
 const current=moon.music;
 const a={id:'custom-a',name:'A',audio:'data:custom-a'},b={id:'custom-b',name:'B',audio:'data:custom-b'};
 await moon.replaceImportedMusic([a,b]);
 expect(moon.music).toBe(current);expect(moon.musicIndex).toBe(4);
 expect(DB.saveAssetRaw).toHaveBeenCalledWith('yueqi:playlist',[a,b]);
 await moon.replaceImportedMusic([b]);
 expect(moon.music).toBe(current);expect(moon.musicIndex).toBe(3);
 expect(moon.music?.src).toBe(BUILTIN_AMBIENCE[2].audio);
 expect(DB.saveAssetRaw).toHaveBeenCalledWith('yueqi:playlist',[b]);
});
it('顺序循环不会在导入歌单和内置环境声之间串组',async()=>{
 moon.musicMode='sequence';
 moon.playlist=[{id:'custom',name:'导入曲目',audio:'data:custom'}];
 await moon.musicPlay();
 moon.music!.onended!(new Event('ended'));
 await Promise.resolve();
 expect(moon.music?.src).toBe('data:custom');
 await moon.musicPlay(moon.playlist.length+3);
 moon.music!.onended!(new Event('ended'));
 await Promise.resolve();
 expect(moon.music?.src).toBe(BUILTIN_AMBIENCE[0].audio);
 expect(moon.playlist).toHaveLength(1);
});
