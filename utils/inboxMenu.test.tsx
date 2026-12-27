// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { it, expect, vi } from 'vitest';
import { AppID } from '../types';
import Inbox from '../apps/Inbox';

const openInboxTool = vi.fn();
const getRecentMessagesWithCount = vi.fn(async () => ({messages:[]}));
vi.mock('../context/OSContext', () => ({useOS: () => ({
  characters:[{id:'menu-test',name:'测试'}],groups:[],theme:{},unreadMessages:{'menu-test':120},openInboxTool
})}));
vi.mock('./db', () => ({DB: {getRecentMessagesWithCount: (...args:[]) => getRecentMessagesWithCount(...args)}}));
vi.mock('../components/os/TokenImg', () => ({default:()=>null}));
it('opens three inbox actions and keeps previews on focus and remount',async()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
  const host=document.createElement('div');
  const root=createRoot(host);
  const click=async(label:string) => {
    const button=[...host.querySelectorAll('button')].find(b=>b.textContent===label||b.getAttribute('aria-label')===label)!;
    await act(async()=>button.click());
  };
  try {
    await act(async()=>root.render(<Inbox/>));
    expect(host.querySelector('header')?.textContent).not.toContain('美化');
    const meta = host.querySelector('.sully-inbox-meta')!;
    expect(meta.firstElementChild?.tagName).toBe('TIME');
    expect(meta.querySelector('.sully-inbox-badge')?.textContent).toBe('99+');
    expect(host.querySelector('.sully-inbox-avatar .sully-inbox-badge')).toBeNull();
    for (const [title,app] of [['添加朋友',AppID.Character],['创建群聊',AppID.GroupChat]]) {
      await click('更多操作');
      expect(host.querySelectorAll('nav button')).toHaveLength(3);
      await click(title);
      expect(openInboxTool).toHaveBeenCalledWith(app);
      expect(host.querySelector('nav')).toBeNull();
    }
    await click('更多操作');
    await click('美化设置');
    expect(host.querySelector('textarea[aria-label="消息列表 CSS"]')).not.toBeNull();
    await act(async()=>root.render(null));
    await act(async()=>root.render(<Inbox/>));
    window.dispatchEvent(new Event('focus'));
    expect(getRecentMessagesWithCount).toHaveBeenCalledTimes(1);
  } finally {await act(async()=>root.unmount());}
});
