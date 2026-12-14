// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import VoiceCleanupPanel from '../components/settings/VoiceCleanupPanel';
const mocks=vi.hoisted(()=>({inspect:vi.fn(),clear:vi.fn()}));
vi.mock('./voiceCleanup',()=>({inspectAllVoices:mocks.inspect,clearAllVoices:mocks.clear}));
it('shows the full scope and estimate, cancellation never deletes speech and uses no native confirm',async()=>{
 mocks.inspect.mockResolvedValue({assets:[],recordings:[],inlineSessions:[],estimatedBytes:1024});
 const native=vi.spyOn(window,'confirm').mockImplementation(()=>{throw Error('broken host confirm');});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 await act(async()=>root.render(<VoiceCleanupPanel/>));
 expect(host.textContent).toContain('角色语音');expect(host.textContent).toContain('音乐与 BGM 保留');
 await act(async()=>host.querySelector('button')!.click());
 expect(host.textContent).toContain('1.0 KB');expect(host.textContent).toContain('手动收藏的语音会完整保留');
 const cancel=[...host.querySelectorAll('button')].find(b=>b.textContent==='取消')!;
 await act(async()=>cancel.click());expect(mocks.clear).not.toHaveBeenCalled();expect(native).not.toHaveBeenCalled();
 await act(async()=>root.unmount());host.remove();native.mockRestore();
});

it('shows indeterminate scanning then counted progress and refreshes storage without reloading',async()=>{
 const host=document.createElement('div');document.body.append(host);
 const root=createRoot(host),changed=vi.fn();
 let resolveScan!:(p:unknown)=>void, finish!:(p:unknown)=>void;
 mocks.inspect.mockImplementationOnce(()=>new Promise(resolve=>{resolveScan=resolve}));
 mocks.clear.mockImplementationOnce((_,report)=>{report('语音（2/5）');return new Promise(resolve=>{finish=resolve})});
 try{
  await act(async()=>root.render(<VoiceCleanupPanel onChanged={changed}/>));
  await act(async()=>host.querySelector('button')!.click());
  expect(host.querySelector('progress')?.position).toBe(-1);
  await act(async()=>resolveScan({estimatedBytes:5}));
  await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='确认清理全部语音')!.click());
  expect(host.querySelector('progress')?.position).toBe(0.4);
  await act(async()=>finish({files:2,freedBytes:5}));
  expect(changed).toHaveBeenCalledTimes(1);
  expect(host.querySelector('progress')).toBeNull();
  expect(host.textContent).toContain('已清理 2 项语音');
 }finally{await act(async()=>root.unmount());host.remove()}
});
