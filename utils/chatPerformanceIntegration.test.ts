// @vitest-environment jsdom
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import {useChatAI} from '../hooks/useChatAI';
import {DB} from './db';
import {safeFetchJson} from './safeApi';
const state = vi.hoisted(() => ({music: null as any, subscribed: vi.fn()}));
vi.mock('../context/MusicContext', () => ({useMusic: state.subscribed, loadMusicHooks: () => null, loadMusicPlaybackSnapshot: () => state.music}));
vi.mock('./keepAlive', () => ({KeepAlive:{start: vi.fn(), stop: vi.fn()}}));
vi.mock('./activeMsgRuntime', () => ({prepareInboxBeforeChat: vi.fn(async () => 'completed')}));
vi.mock('./safeApi', async original => ({...await original<typeof import('./safeApi')>(), safeFetchJson: vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {vi.restoreAllMocks();vi.clearAllMocks();localStorage.clear();});
it.each([false,true])('actual Chat request uses latest music and preserves streamed handover (short tail=%s)', async shortTail => {
 const char: any = {id:'perf-actual-'+shortTail, name:'测试', systemPrompt:'测试', emotionConfig:{enabled:false}, contextRangePolicyVersion:1, contextRangeMode:'manual', contextLimit:20};
 await DB.saveCharacter(char);
 await DB.saveMessage({charId:char.id,role:'user',type:'text',content:'继续说吧'});
 const playback = (name: string) => ({current:{id:1,name,artists:'歌手'},playing:true,lyric:[],activeLyricIdx:-1,listeningTogetherWith:[char.id],cfg:{}});
 state.music=playback('旧歌');
 let chat!:ReturnType<typeof useChatAI>;
 const changes:string[][]=[];
 const handover=vi.fn();
 const tailRead=vi.fn(async()=>DB.getRecentMessagesByCharId(char.id,1));
 function Probe(){
  chat=useChatAI({worldbookScene:'chat.private',char,userProfile:{name:'用户'} as any,apiConfig:{baseUrl:'https://test.invalid/v1',model:'test',stream:true},groups:[],emojis:[],categories:[],realtimeConfig:{weatherEnabled:false,newsEnabled:false} as any,addToast:vi.fn(),setMessages:vi.fn(),onStreamPreviewHandover:handover,loadRefreshMessages:shortTail?tailRead:undefined,updateCharacter:vi.fn(),updateUserProfile:vi.fn()});
  changes.push([...chat.streamingBubbles]); return null;
 }
 const root=createRoot(document.createElement('div'));
 let deliver!:()=>void;
 vi.mocked(safeFetchJson).mockImplementation(async (...args:any[])=>new Promise(resolve=>{
  const hooks=args[5];expect(hooks?.onDelta).toBeTypeOf('function');
  deliver=()=>{for(let i=1;i<=80;i++) hooks.onDelta('字','第一句话\n第二句'+ '字'.repeat(i));resolve({choices:[{message:{content:'第一句话\n第二句'+'字'.repeat(80)}}]});};
 }));
 vi.spyOn(console,'error').mockImplementation(()=>{});
 vi.spyOn(console,'log').mockImplementation(()=>{});
 try{
  await act(async()=>root.render(createElement(Probe)));
  expect(state.subscribed).not.toHaveBeenCalled();
  state.music=playback('发送时新歌');
  let reply!:Promise<void>;
  await act(async()=>{reply=chat.triggerAI([]);});
  await vi.waitFor(()=>expect(safeFetchJson).toHaveBeenCalledOnce());
  const request=JSON.parse(vi.mocked(safeFetchJson).mock.calls[0][1]!.body as string);
  expect(JSON.stringify(request.messages)).toContain('发送时新歌');
  expect(JSON.stringify(request.messages)).not.toContain('旧歌');
  await act(async()=>{deliver();await reply;});
  const saved=await DB.getMessagesByCharId(char.id,true);
  expect(saved.filter(m=>m.role==='assistant').map(m=>m.content).join('\n')).toContain('字'.repeat(80));
  expect(changes.filter(x=>x.length>0).length).toBeLessThan(10);
  if(shortTail)expect(tailRead).toHaveBeenCalled();
  expect(handover).toHaveBeenCalled();
  expect([...new Set(handover.mock.calls.flatMap(call=>call[1]))]).toEqual(saved.filter(m=>m.role==="assistant").map(m=>m.id));
  expect(chat.streamingBubbles).toEqual([]);
 }finally{act(()=>root.unmount());}
});
