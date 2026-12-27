// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import MessageItem from '../components/chat/MessageItem';
import { cleanCallKeepsake } from '../features/personal/chatMedia/callFormat';

it.each(['user','system'] as const)('renders %s annual reports and opens the saved pages', async role => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const scoreCard = {type:'year_review_card', year:2026, summary:'摘要', pages:[{name:'封面',data:['报告内容'],speech:[]}]};
    const msg = {id:1, charId:'c', role, type:'score_card', content:'2026 年度报告', timestamp:1, metadata:{scoreCard}};
    const props = {msg,isFirstInGroup:true,isLastInGroup:true,activeTheme:{id:'test',name:'test',user:{},ai:{}},charAvatar:'',charName:'角色',userAvatar:'',onLongPress:vi.fn(),onReply:vi.fn(),selectionMode:false,isSelected:false,onToggleSelect:vi.fn()};
    try {
        await act(async () => root.render(<MessageItem {...props as any}/>));
        expect(host.textContent).not.toContain('乐谱分享');
        const card = host.querySelector<HTMLElement>('[aria-label="查看 2026 年度报告"]')!;
        await act(async () => {
            card.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true}));
            card.dispatchEvent(new MouseEvent('pointerup',{bubbles:true}));
            card.click();
        });
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain('报告内容');
    } finally {
        await act(async () => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});

it('cleans only call markup in stored excerpts', () => {
    expect(cleanCallKeepsake('“<语音 emotion="sad">啊？</语音>” —— 甲')).toBe('“啊？” —— 甲');
    expect(cleanCallKeepsake('“语音 emotion="sad">啊？” —— 甲')).toBe('“啊？” —— 甲');
    expect(cleanCallKeepsake('“旁白>他抬头。 ” —— 甲')).toBe('“他抬头。 ” —— 甲');
    expect(cleanCallKeepsake('“语音消息收到了吗？1 < 2” —— 甲')).toBe('“语音消息收到了吗？1 < 2” —— 甲');
});
