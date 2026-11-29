// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import DateSupplementField from '../components/date/DateSupplementField';
const mock=vi.hoisted(()=>({update:vi.fn()}));
vi.mock('../context/OSContext',()=>({useOS:()=>({updateCharacter:mock.update})}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
afterEach(()=>{vi.useRealTimers();mock.update.mockClear();});
const edit=async(host:HTMLElement,value:string)=>act(async()=>{
 const input=host.querySelector('textarea')!;
 Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,value);
 input.dispatchEvent(new Event('input',{bubbles:true}));
});
it('输入防抖、清空、切后台和退出均自动保存，只修改角色补充字段',async()=>{
 vi.useFakeTimers();const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const char={id:'c',name:'角色',dateStyleConfig:{extra:'旧补充',tone:'character'}} as any;
 try{
  await act(async()=>root.render(<DateSupplementField char={char}/>));
  await edit(host,'新补充');expect(mock.update).not.toHaveBeenCalled();
  await act(async()=>vi.advanceTimersByTime(500));
  let [id,fn]=mock.update.mock.calls.at(-1)!;expect(id).toBe('c');
  expect(fn({dateStyleConfig:{pov:'first-you',minReplyChars:345}})).toEqual({dateStyleConfig:{pov:'first-you',minReplyChars:345,extra:'新补充'}});
  await edit(host,'');await act(async()=>window.dispatchEvent(new Event('pagehide')));
  expect(mock.update.mock.calls.at(-1)![1]({dateStyleConfig:{extra:'旧补充'}})).toEqual({dateStyleConfig:{extra:''}});
  await edit(host,'离开前最后草稿');await act(async()=>root.unmount());
  expect(mock.update.mock.calls.at(-1)![1]({dateStyleConfig:{}}).dateStyleConfig.extra).toBe('离开前最后草稿');
  const count=mock.update.mock.calls.length;await act(async()=>vi.advanceTimersByTime(1000));expect(mock.update).toHaveBeenCalledTimes(count);
 }finally{host.remove();}
});
it('切换角色时把未到防抖时间的草稿写回原角色',async()=>{
 vi.useFakeTimers();const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<DateSupplementField key="a" char={{id:'a',dateStyleConfig:{extra:'A'}} as any}/>));
  await edit(host,'A的新补充');
  await act(async()=>root.render(<DateSupplementField key="b" char={{id:'b',dateStyleConfig:{extra:'B'}} as any}/>));
  expect(mock.update.mock.calls.at(-1)![0]).toBe('a');expect(host.querySelector('textarea')?.value).toBe('B');
  await edit(host,'B的新补充');await act(async()=>root.unmount());expect(mock.update.mock.calls.at(-1)![0]).toBe('b');
 }finally{host.remove();}
});
