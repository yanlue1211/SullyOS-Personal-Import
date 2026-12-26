// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi,afterEach} from 'vitest';
import PlaylistSongButton from '../apps/music/PlaylistSongButton';
vi.mock('../context/MusicContext',()=>({useMusic:()=>({localAlbumSongs:[],queue:[],idx:-1})}));
vi.mock('../context/OSContext',()=>({useOS:()=>({characters:[]})}));
const setup=async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);
 const root=createRoot(host),play=vi.fn(),remove=vi.fn();
 await act(async()=>root.render(<PlaylistSongButton song={{id:1,name:'测试歌',artists:'歌手'} as any} onPlay={play} onRemove={remove}/>));
 return {host,play,remove,root};
};
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();document.body.replaceChildren()});
it('only the ellipsis opens actions, removal requires confirmation and never plays',async()=>{
 const {host,play,remove,root}=await setup();
 expect(host.textContent).not.toContain('分享给角色');
 const open=async()=>act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="更多操作 测试歌"]')!.click());
 const erase=async()=>act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role=dialog] button')].find(b=>b.textContent==='移出当前歌单')!.click());
 const answer=async(label:string)=>act(async()=>{
  const prompt=[...document.querySelectorAll('[role=dialog]')].find(el=>el.textContent?.includes('移除《测试歌》'));
  expect(prompt).toBeTruthy();
  [...prompt!.querySelectorAll('button')].find(b=>b.textContent===label)!.click();
 });
 await open();
 const dialog=document.querySelector('[role=dialog]')!;
 expect(dialog.textContent).toContain('分享给角色');expect(dialog.textContent).toContain('加入歌单');
 await erase();expect(remove).not.toHaveBeenCalled();
 await answer('取消');
 expect(remove).not.toHaveBeenCalled();
 expect(dialog.isConnected).toBe(true);
 await erase();expect(remove).not.toHaveBeenCalled();
 await answer('移除');
 expect(remove).toHaveBeenCalledTimes(1);expect(play).not.toHaveBeenCalled();
 expect(document.querySelector('[role=dialog]')).toBeNull();
 await act(async()=>root.unmount());
});
it('holding, context menu and dragging have no song action, a fresh tap plays',async()=>{
 const {host,play,remove,root}=await setup();
 vi.useFakeTimers();
 const button=host.querySelector('button')!;
 const send=(name:string,y=20)=>button.dispatchEvent(new MouseEvent(name,{bubbles:true,cancelable:true,detail:1,clientX:20,clientY:y}));
 await act(async()=>{
  send('pointerdown');vi.advanceTimersByTime(650);send('pointerup');send('click');
  send('pointerdown');send('pointermove',50);send('pointerup');send('click');
  send('contextmenu');
 });
 expect(document.querySelector('[role=dialog]')).toBeNull();
 expect(play).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();
 await act(async()=>{send('pointerdown');send('pointerup');send('click')});
 expect(play).toHaveBeenCalledTimes(1);
 await act(async()=>root.unmount());
});
