// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import MessageItem from '../components/chat/MessageItem';

it.each(['user','assistant'] as const)('同一条%s消息仅撤回元数据更新时立即刷新', async role => {
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
 const host = document.createElement('div'); document.body.append(host);
 const root = createRoot(host);
 const message = {id:1,charId:'c',role,type:'text',content:'原消息正文',timestamp:1};
 const props = {msg:message,isFirstInGroup:true,isLastInGroup:true,activeTheme:{id:'test',name:'test',user:{},ai:{}},charAvatar:'',charName:'角色',userAvatar:'',onLongPress:vi.fn(),onReply:vi.fn(),selectionMode:false,isSelected:false,onToggleSelect:vi.fn()};
 try {
  await act(async () => root.render(<MessageItem {...props as any}/>));
  expect(host.textContent).toContain('原消息正文');
  await act(async () => root.render(<MessageItem {...props as any} msg={{...message,metadata:{chatRecall:{at:2,read:true,replied:false}}} as any}/>));
  expect(host.textContent).toContain(role === 'user' ? '你撤回了一条消息' : '对方撤回了一条消息');
  const row = host.querySelector('.sully-chat-recall')!;
  const body = row.lastElementChild!;
  vi.useFakeTimers();
  const pointer = (type: string) => body.dispatchEvent(new MouseEvent(type, {bubbles:true, button:0}));
  await act(async () => {
   pointer('pointerdown');
   pointer('pointercancel');
   vi.advanceTimersByTime(650);
  });
  expect(props.onLongPress).not.toHaveBeenCalled();
  await act(async () => {
   pointer('pointerdown');
   vi.advanceTimersByTime(650);
   pointer('pointerup');
  });
  if (role === 'user') {
   expect(row.textContent).not.toContain(message.content);
   expect(props.onLongPress).not.toHaveBeenCalled();
   return;
  }
  expect(props.onLongPress).toHaveBeenCalledTimes(1);
  const recalled = props.onLongPress.mock.calls[0][0];
  expect(recalled).toMatchObject({...message,metadata:{chatRecall:{at:2}}});
  await act(async () => (body as HTMLElement).click());
  await act(async () => root.render(<MessageItem {...props as any} msg={{...recalled,content:'已修改'}} selectionMode/>));
  expect(row.textContent).toContain('已修改');
  expect(row.textContent).toContain('对方撤回了一条消息');
  await act(async () => row.querySelector('button')!.click());
  expect(props.onToggleSelect).toHaveBeenCalledWith(message.id);
  expect(props.onToggleSelect).toHaveBeenCalledTimes(1);
 } finally { vi.useRealTimers(); await act(async () => root.unmount()); host.remove(); }
});
