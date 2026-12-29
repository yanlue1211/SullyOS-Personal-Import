// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import SpaceReview from '../components/settings/SpaceReview';
import {scanSpace,releaseSelected} from './spaceReview';
const confirm=vi.hoisted(()=>vi.fn());
vi.mock('../hooks/useConfirmDialog',()=>({useConfirmDialog:()=>({requestConfirm:confirm})}));
vi.mock('../context/OSContext',()=>({useOS:()=>({characters:[]})}));
vi.mock('./spaceReview',()=>({scanSpace:vi.fn(),releaseSelected:vi.fn(),actionable:(r:any)=>!!r.music}));
it('scans only requested category and respects confirmation, read-only entries and selection',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.createElement('div'),root=createRoot(host);
 const song={title:'成品',group:'音乐' as const,load:async()=>null,bytes:10,music:{key:'first',bytes:10}};
 vi.mocked(scanSpace).mockResolvedValue([song,{...song,title:'未知来源',music:undefined},{...song,title:'另一首'}]);
 vi.mocked(releaseSelected).mockResolvedValue(10);
 const click=async(label:string)=>act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent===label)!.click());
 try{
  await act(async()=>root.render(<SpaceReview onClose={()=>{}}/>));
  expect(host.querySelectorAll('.sp-actions button')).toHaveLength(3);
  expect(scanSpace).not.toHaveBeenCalled();
  await click('清理可下载音乐');
  expect(scanSpace).toHaveBeenCalledWith(expect.any(Function),'音乐',expect.anything());
  expect(host.querySelectorAll('.sp-check')).toHaveLength(2);
  await act(async()=>host.querySelector<HTMLButtonElement>('.sp-check')!.click());
  confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await click('清理');
  expect(releaseSelected).not.toHaveBeenCalled();
  await click('清理');
  expect(releaseSelected).toHaveBeenCalledWith([song],expect.any(Function),expect.any(Function));
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals()}
});
