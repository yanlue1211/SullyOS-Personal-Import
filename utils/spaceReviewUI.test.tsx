// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import SpaceReview from '../components/settings/SpaceReview';
import {scanSpace,releaseSelected} from './spaceReview';
vi.mock('./spaceReview',()=>({scanSpace:vi.fn(),releaseSelected:vi.fn(),actionable:(r:any)=>!!r.music}));
it('only releases selected entries after explicit confirmation',async()=>{
 vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 const host=document.createElement('div'),root=createRoot(host);
 const song={title:'成品',group:'音乐' as const,load:async()=>null,bytes:10,music:{key:'first',bytes:10}};
 vi.mocked(scanSpace).mockResolvedValue([song,{...song,title:'原始录音',music:undefined},{...song,title:'另一首'}]);
 vi.mocked(releaseSelected).mockResolvedValue(10);
 const click=async(label:string)=>act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent===label)!.click());
 try{
  await act(async()=>root.render(<SpaceReview onChanged={()=>{}}/>));
  await click('扫描本机');
  expect(host.querySelectorAll('input')[1].disabled).toBe(true);
  await act(async()=>host.querySelector('input')!.click());
  await click('核对所选项目');await click('取消');
  expect(releaseSelected).not.toHaveBeenCalled();
  await click('核对所选项目');await click('确认清理');
  expect(releaseSelected).toHaveBeenCalledWith([song],expect.any(Function));
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals()}
});
