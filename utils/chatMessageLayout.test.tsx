// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import ChatMessageLayout from '../components/chat/ChatMessageLayout';
it('为美化后的心声预留实际高度，并响应尺寸变化及清理监听',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 let resized=()=>{}; const disconnect=vi.fn();
 const Original=globalThis.ResizeObserver;
 (globalThis as any).ResizeObserver=class {constructor(fn:()=>void){resized=fn;}observe(){}disconnect=disconnect;};
 let footerBottom=150, normalBottom=100;
 const rect=vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){return {bottom:this.classList.contains('sully-chat-message-meta')?footerBottom:this.classList.contains('sully-chat-message-layout')?normalBottom:100} as DOMRect;});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<ChatMessageLayout hasFooter><div className="sully-chat-message-content"><div className="sully-chat-message-meta">心声</div></div></ChatMessageLayout>));
  const wrapper=host.firstElementChild as HTMLElement;
  expect(wrapper.style.getPropertyValue('--sully-chat-meta-clearance')).toBe('50px');
  footerBottom=173.2;resized();expect(wrapper.style.getPropertyValue('--sully-chat-meta-clearance')).toBe('74px');
  normalBottom=124;footerBottom=120;resized();expect(wrapper.style.getPropertyValue('--sully-chat-meta-clearance')).toBe('0px');
  footerBottom=135;resized();expect(wrapper.style.getPropertyValue('--sully-chat-meta-clearance')).toBe('11px');
  await act(async()=>root.render(<ChatMessageLayout><div>没有心声</div></ChatMessageLayout>));
  expect(wrapper.style.paddingBottom).toBe('');expect(disconnect).toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();rect.mockRestore();globalThis.ResizeObserver=Original;}
});
