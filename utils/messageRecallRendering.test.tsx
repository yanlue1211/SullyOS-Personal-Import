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
 } finally { await act(async () => root.unmount()); host.remove(); }
});
