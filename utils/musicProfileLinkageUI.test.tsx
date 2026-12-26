// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {DB} from './db';
import {savePersonalPlaylists,readPersonalPlaylists} from './personalMusicLibrary';
const mock=vi.hoisted(()=>({characters:[] as any[],update:vi.fn(),album:[] as any[],remove:vi.fn(),play:vi.fn(),manage:vi.fn(),tracks:vi.fn(),search:vi.fn(),raw:vi.fn(),index:vi.fn()}));
vi.mock('../context/OSContext',()=>({useOS:()=>({characters:mock.characters,updateCharacter:mock.update,userProfile:{name:'我'},addToast:vi.fn()})}));
vi.mock('../context/MusicContext',async original=>{const m:any=await original();return {...m,musicApi:{...m.musicApi,_raw:mock.raw,userPlaylist:mock.index,userRecord:vi.fn().mockResolvedValue({}),userCloud:vi.fn().mockResolvedValue({}),playlistTrackAll:mock.tracks,search:mock.search},useMusic:()=>({cfg:{cookie:'TEST'},profile:{userId:1,nickname:'我'},current:null,localAlbumSongs:mock.album,removeLocalSong:mock.remove,listeningTogetherWith:[],playSong:mock.play,setCfg:vi.fn(),setToastHandler:vi.fn()})};});
import Profile from '../apps/music/NeteaseProfilePage';
import Manager from '../apps/music/MusicLibraryManager';
let root:ReturnType<typeof createRoot>,host:HTMLDivElement;
beforeEach(async()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;await DB.deleteAsset('music-user-playlists');await DB.deleteAsset('music-netease-index:1');mock.manage.mockReset();mock.play.mockReset();mock.raw.mockReset();mock.raw.mockImplementation(async (_cfg,path)=>path==='/user/playlist'?mock.index():mock.tracks());mock.index.mockReset();mock.index.mockResolvedValue({playlist:[{id:1,name:'网易收藏',trackCount:2}]});mock.tracks.mockResolvedValue({songs:[{id:1,name:'一',ar:[{name:'歌手'}]},{id:2,name:'二',ar:[{name:'歌手'}]}]});host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(<Profile onBack={()=>{}} onOpenPlayer={()=>{}} onManage={mock.manage}/>));});
afterEach(async()=>{mock.characters=[];mock.update.mockReset();mock.album=[];mock.remove.mockReset();await act(async()=>root.unmount());host.remove();});
async function click(text:string){const b=[...host.querySelectorAll('button')].find(b=>b.textContent?.trim()===text||b.getAttribute('aria-label')===text);expect(b,text).toBeTruthy();await act(async()=>b!.click());}
it('places music management beside daily sign-in and shows local playlists beside the original NetEase cards',async()=>{
 const row=host.querySelector('[aria-label="音乐快捷操作"]');expect(row?.textContent).toContain('每日签到');expect(row?.textContent).toContain('音乐管理');await click('音乐管理');expect(mock.manage).toHaveBeenCalled();
 await act(async()=>savePersonalPlaylists([{id:'p',title:'实时歌单',songs:[{id:-1,name:'直链歌',artists:'A',album:'',albumPic:'',duration:1,fee:0,local:true,remoteAudioUrl:'https://cdn.test/a.mp3'}],description:'',coverStyle:'',createdAt:1,updatedAt:1}]));await vi.waitFor(()=>expect(host.textContent).toContain('实时歌单'));
 await click('展开歌单 实时歌单');await click('播放 直链歌');expect(mock.play.mock.calls[0][0].remoteAudioUrl).toContain('a.mp3');
});
it('saves the original NetEase card without duplicating it on repeated saves',async()=>{
 await vi.waitFor(()=>expect(host.textContent).toContain('网易收藏'));await click('同步网易云歌单');await vi.waitFor(async()=>expect((await readPersonalPlaylists())[0]?.songs).toHaveLength(2));await click('同步网易云歌单');await vi.waitFor(()=>expect((host.querySelector('[aria-label="同步网易云歌单"]') as HTMLButtonElement).disabled).toBe(false));expect((await readPersonalPlaylists())[0].songs).toHaveLength(2);expect(host.querySelectorAll('[aria-label="展开歌单 网易收藏"]')).toHaveLength(1);
});
it('a playlist created in management becomes visible when returning to the homepage',async()=>{
 await act(async()=>root.render(<Manager onClose={()=>{}}/>));await vi.waitFor(()=>expect(host.textContent).not.toContain('正在读取歌单'));
 const input=host.querySelector('[aria-label="歌单名称"]') as HTMLInputElement;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'我的新乐匣');input.dispatchEvent(new Event('input',{bubbles:true}));});await click('新建');await vi.waitFor(async()=>expect((await readPersonalPlaylists()).some(p=>p.title==='我的新乐匣')).toBe(true));
 await act(async()=>root.render(<Profile onBack={()=>{}} onOpenPlayer={()=>{}} onManage={mock.manage}/>));await vi.waitFor(()=>expect(host.textContent).toContain('我的新乐匣'));
});

it('removes redundant playlist actions and exposes sync in the original tab row',async()=>{
 await vi.waitFor(()=>expect(host.textContent).toContain('网易收藏'));
 expect(host.textContent).not.toContain('一键保存已有歌单');expect(host.textContent).not.toContain('新建歌单');
 expect([...host.querySelectorAll('button')].some(b=>b.textContent==='加歌')).toBe(false);
 const sync=host.querySelector('[aria-label="同步网易云歌单"]');expect(sync?.parentElement?.textContent).toContain('最近');
});
it('reopening reads the saved playlist index instead of requesting it again',async()=>{
 await vi.waitFor(()=>expect(host.textContent).toContain('网易收藏'));expect(mock.index).toHaveBeenCalledTimes(1);
 await act(async()=>root.render(<div/>));await act(async()=>root.render(<Profile onBack={()=>{}} onOpenPlayer={()=>{}} onManage={mock.manage}/>));await vi.waitFor(()=>expect(host.textContent).toContain('网易收藏'));expect(mock.index).toHaveBeenCalledTimes(1);
});

it('renders a thousand-song playlist in batches while retaining the full playback queue',async()=>{
 const songs=Array.from({length:1001},(_,i)=>({id:10000+i,name:'长歌单'+i,artists:'歌手',album:'',albumPic:'',duration:1,fee:0}));
 await act(async()=>savePersonalPlaylists([{id:'large',title:'千首歌单',songs,description:'',coverStyle:'',createdAt:1,updatedAt:1}]));
 await vi.waitFor(()=>expect(host.textContent).toContain('千首歌单'));await click('展开歌单 千首歌单');
 expect(host.querySelectorAll('[aria-label^="播放 长歌单"]')).toHaveLength(50);
 await click('播放 长歌单0');expect(mock.play.mock.calls.at(-1)?.[1].replaceQueue).toHaveLength(1001);
 await click('继续显示（已显示 50 / 1001 首）');expect(host.querySelectorAll('[aria-label^="播放 长歌单"]')).toHaveLength(100);
});

it('专辑移除先确认，取消不动原曲，确认只移除目标', async () => {
  await vi.waitFor(() => expect(host.textContent).toContain('网易收藏'));
  mock.album = [{id:-9,name:'测试曲',artists:'我'}];
  await act(async()=>root.render(<Profile onBack={()=>{}} onOpenPlayer={()=>{}} onManage={mock.manage}/>));
  const album = [...host.querySelectorAll('button')].find(b=>b.textContent?.includes('我的歌曲'))!;
  if (!host.querySelector('[title="移除"]')) await act(async()=>album.click());
  const remove = () => act(async()=>host.querySelector<HTMLButtonElement>('[title="移除"]')!.click());
  const answer = (label:string) => act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(b=>b.textContent===label)!.click());
  await remove();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('测试曲');
  await answer('取消');
  expect(mock.remove).not.toHaveBeenCalled();
  await remove();
  await answer('移除');
  expect(mock.remove).toHaveBeenCalledTimes(1);
  expect(mock.remove).toHaveBeenCalledWith(-9);
});

import Visit from '../apps/music/CharVisitPage';
vi.mock('./dailySchedule',()=>({getDailyScheduleForChar:vi.fn().mockRejectedValue(new Error('offline'))}));
it('角色音乐人格取消重建，歌单确认后仅移除所选曲目',async()=>{
  mock.characters = [{id:'c',name:'小蓝',musicProfile:{initializedAt:1,signatureArtists:[{name:'歌手'}],
    likedSongIds:[],recentPlays:[],playlists:[{id:'p',title:'听雨',songs:[{id:1,name:'雨一'},{id:2,name:'雨二'}]}]}}];
  await act(async()=>root.render(<Visit charId="c" onBack={()=>{}} onOpenPlayer={()=>{}}/>));
  const answer = (label:string) => act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(b=>b.textContent===label)!.click());
  const contains = (label:string) => act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent?.includes(label))!.click());
  await contains('重新生成音乐人格');
  await answer('取消');
  expect(mock.update).not.toHaveBeenCalled();
  await contains('听雨');
  await click('选择');
  await contains('雨一');
  await click('删除');
  expect(mock.update).not.toHaveBeenCalled();
  await answer('移除');
  expect(mock.update.mock.calls[0][1].musicProfile.playlists[0].songs.map((s:any)=>s.id)).toEqual([2]);
});
