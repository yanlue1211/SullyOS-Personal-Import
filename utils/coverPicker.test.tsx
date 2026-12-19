// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import CoverPicker from '../components/song/CoverPicker';
import SongArchiveApp from '../apps/SongArchiveApp';
const {search,save}=vi.hoisted(()=>({search:vi.fn(),save:vi.fn()}));
vi.mock('../context/MusicContext',()=>({loadMusicCfgStandalone:()=>({}),musicApi:{search}}));
vi.mock('../context/OSContext',()=>({useOS:()=>({})}));
vi.mock('../hooks/useConfirmDialog',()=>({useConfirmDialog:()=>({})}));
vi.mock('../features/personal/songArchive/storage',()=>({listSongSoundRecords:async()=>[]}));
vi.mock('../features/personal/songArchive/keywords',()=>({songKeywordsEnabled:async()=>true,setSongKeywordsEnabled:save}));
vi.mock('../features/personal/songArchive/lookup',()=>({songLookupEnabled:async()=>true,setSongLookupEnabled:save}));
vi.mock('../hooks/usePersonalPlaylists',()=>({usePersonalPlaylists:()=>({ready:true,playlists:[
  {id:'one',title:'第一张',songs:[{id:1,name:'六月',artists:'甲'}]},
  {id:'two',title:'第二张',songs:[{id:2,name:'雨中雨',artists:'乙',remoteAudioUrl:'local'}]},
]})}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const host=document.createElement('div');
document.body.append(host);
let root:ReturnType<typeof createRoot>;
const pick=vi.fn();
async function mount(view=<CoverPicker color="green" busy={false} choose={pick}/>){
  root=createRoot(host);
  await act(async()=>root.render(view));
}
afterEach(async()=>{await act(async()=>root.unmount());vi.clearAllMocks()});
async function click(label:string){
  await act(async()=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.startsWith(label))!.click());
}
async function input(q:string){
  const el=host.querySelector('input')!;
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,q);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  });
}
it('filters across playlists without networking and preserves the original link',async()=>{
  await mount();await input('雨中');
  expect(host.textContent).not.toContain('六月');
  await click('雨中雨');
  expect(pick).toHaveBeenCalledWith(expect.objectContaining({remoteAudioUrl:'local'}));
  expect(search).not.toHaveBeenCalled();
});
it('searches the full catalogue explicitly, pages and selects by NetEase id',async()=>{
  search.mockResolvedValueOnce({result:{songs:[{id:88,name:'外部',ar:[{name:'丙'}]}],songCount:2}})
    .mockResolvedValueOnce({result:{songs:[{id:89,name:'另版',artists:[{name:'丁'}]}],songCount:2}});
  await mount();await click('网易云搜索');await input('外部');
  expect(search).not.toHaveBeenCalled();
  await click('搜索');await click('加载更多');
  expect(search).toHaveBeenLastCalledWith({},'外部',1);
  await click('另版');expect(pick).toHaveBeenCalledWith(expect.objectContaining({id:89,artists:'丁'}));
});
it('ignores a late reply after a source switch',async()=>{
  let finish!:(x:unknown)=>void;
  search.mockImplementationOnce(()=>new Promise(r=>{finish=r}));
  await mount();await click('网易云搜索');await input('旧版');await click('搜索');await click('本地歌单');
  await act(async()=>finish({result:{songs:[{id:99,name:'旧结果'}]}}));
  await click('网易云搜索');expect(host.textContent).not.toContain('旧结果');
});
it('shows existing settings only inside the note dialog and saves on toggle',async()=>{
  await mount(<SongArchiveApp/>);
  const dialog=host.querySelector('dialog')!;
  expect(dialog.open).toBe(false);
  dialog.showModal=()=>{dialog.open=true};
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="音迹设置"]')!.click());
  expect(dialog.open).toBe(true);
  expect(dialog.querySelectorAll('input:checked')).toHaveLength(2);
  expect(save).not.toHaveBeenCalled();
  await act(async()=>dialog.querySelector('input')!.click());
  expect(save).toHaveBeenCalledWith(false);
});
