// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import {hint,markHint,mentionFor,privateDraft} from './inboxHints';
import {groupDraft} from '../hooks/useChatDraft';
import {preview} from './inbox';
import {labels,showResult,takeRedial,type Result} from '../features/personal/calls/results';
import ResultOverlay from '../features/personal/calls/ResultOverlay';
import {AppID,type Message} from '../types';
const os=vi.hoisted(()=>({characters:[{id:'a',name:'甲'}],openApp:vi.fn(),setActiveCharacterId:vi.fn(),enterConversation:vi.fn()}));
vi.mock('../context/OSContext',()=>({useOS:()=>os}));

it('keeps group addresses until read without matching quoted examples or similar names',()=>{
  const tag=(content:string)=>mentionFor({role:'assistant',type:'text',groupId:'b',content} as Message,'小白');
  for (const t of ['说一下@全体成员','@小白兔 来看','“@小白”','@全体成员工']) expect(tag(t)).toBe('');
  expect(tag('＠小白，来看')).toBe('有人@我');
  const key='group:b';
  for (const text of ['@全体成员 明天见','别迟到','@小白！','@全体成员 还有人吗']) {
    const value=tag(text);
    if(value)markHint(key,value);
  }
  expect(hint(key)).toBe('有人@我');
  expect(hint('group:c')).toBe('');
  markHint(key);
  expect(hint(key)).toBe('');
});
it('isolates group and private drafts with identical IDs',()=>{
  localStorage.setItem('chat_draft_a','  私聊草稿 ');
  const group=groupDraft('a');
  group.set('群草稿');
  expect(groupDraft('a').read()).toBe('群草稿');
  group.set('');
  expect(privateDraft('a')).toBe('私聊草稿');
  localStorage.removeItem('chat_draft_a');
  expect(privateDraft('a')).toBe('');
});
it('renders all results, returns to chat or hands off a single redial with its original mode',async()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
  const root=createRoot(document.createElement('div'));
  await act(async()=>root.render(<ResultOverlay/>));
  try {
    for(const outcome of Object.keys(labels) as Result['outcome'][]){
      const result:Result={charId:'a',mode:'video',outcome};
      await act(async()=>showResult(result));
      expect(document.querySelector('[role=dialog]')?.textContent).toContain(labels[outcome]);
      expect(preview({metadata:{callResult:result}} as Message)).toContain(labels[outcome]);
    }
    await act(async()=>document.querySelectorAll('button')[0].click());
    expect(os.openApp).toHaveBeenCalledWith(AppID.Call);
    expect(takeRedial()).toEqual({charId:'a',mode:'video'});
    expect(takeRedial()).toBeUndefined();
    await act(async()=>showResult({charId:'a',mode:'voice',outcome:'missed'}));
    await act(async()=>document.querySelectorAll('button')[1].click());
    expect(os.enterConversation).toHaveBeenCalledWith('a',false);
  } finally {await act(async()=>root.unmount());}
});
