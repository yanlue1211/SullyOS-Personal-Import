// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {describe, expect, it, vi} from 'vitest';
import {readFileSync} from 'node:fs';
import type {Message} from '../types';
import MessageItem from '../components/chat/MessageItem';
import ChatAvatarImage from '../components/chat/ChatAvatarImage';
import {appendPendingChatText,chatTextRenderId} from './pendingChatText';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const message = (id:number):Message => ({id,charId:'c',role:'user',type:'text',content:'一条普通消息',timestamp:1});
const props = {isFirstInGroup:true,isLastInGroup:true,activeTheme:{id:'test',name:'test',user:{},ai:{}},charAvatar:PNG,charName:'角色',userAvatar:PNG,onLongPress:vi.fn(),onReply:vi.fn(),selectionMode:false,isSelected:false,onToggleSelect:vi.fn()};
describe('chat text handoff and avatar rendering',()=>{
    it('plays the original row entrance once and retains the same row, bubble and avatar through save',async()=>{
        const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
        const identity=new Map<number,number>();
        const render=(rows:Message[])=>root.render(<>{rows.map(m=>{const key=chatTextRenderId(m.id,identity);const isOptimisticTextRow=key<0;return <div key={key} id={`chat-msg-${m.id}`} className={isOptimisticTextRow?'animate-fade-in':''}><MessageItem {...props as any} msg={m} suppressEntranceAnimation={isOptimisticTextRow}/></div>;})}</>);
        try {
            await act(async()=>render(appendPendingChatText([],[{message:message(-1000000)}],'c')));
            const row=host.firstElementChild,avatar=host.querySelector('.sully-chat-message-avatar-img');
            expect(row).not.toBeNull();expect(avatar).not.toBeNull();
            const bubble=host.querySelector('.sully-bubble-user');
            expect(bubble).not.toBeNull();
            expect(row!.classList.contains('animate-fade-in')).toBe(true);
            expect(bubble!.classList.contains('animate-fade-in')).toBe(false);
            expect(host.querySelectorAll('.animate-fade-in')).toHaveLength(1);
            const mutations: MutationRecord[]=[];
            const observer=new MutationObserver(records=>mutations.push(...records));
            observer.observe(row!,{attributes:true,attributeFilter:['class'],subtree:true,attributeOldValue:true});
            identity.set(42,-1000000);
            await act(async()=>render(appendPendingChatText([message(42)],[{message:message(-1000000),savedId:42}],'c')));
            expect(host.firstElementChild).toBe(row);expect(host.querySelector('.sully-chat-message-avatar-img')).toBe(avatar);
            expect(host.children).toHaveLength(1);expect(row?.id).toBe('chat-msg-42');
            await act(async()=>render([message(42)]));
            expect(host.firstElementChild).toBe(row);expect(host.querySelector('.sully-chat-message-avatar-img')).toBe(avatar);
            expect(host.querySelector('.sully-bubble-user')).toBe(bubble);
            expect(host.querySelectorAll('.animate-fade-in')).toHaveLength(1);
            expect(host.querySelector('.animate-fade-in')).toBe(row);
            // Neither the existing row nor its bubble may toggle the animation class on save.
            expect([...mutations,...observer.takeRecords()].filter(record=>record.target===row||record.target===bubble)).toHaveLength(0);
            observer.disconnect();
        } finally {await act(async()=>root.unmount());host.remove();}
    });
    it('renders direct data URL immediately, hides unresolved or failed legacy sources',async()=>{
        const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
        try {
            await act(async()=>root.render(<ChatAvatarImage value={undefined} className="avatar-box" alt="avatar"/>));
            const img=host.querySelector('img')!;
            expect(img.getAttribute('src')).toBeNull();expect(img.style.visibility).toBe('hidden');expect(img.alt).toBe('');
            await act(async()=>root.render(<ChatAvatarImage value={PNG} className="avatar-box" alt="avatar"/>));
            expect(host.querySelector('img')).toBe(img);expect(img.getAttribute('src')).toBe(PNG);expect(img.style.visibility).toBe('');expect(img.alt).toBe('avatar');
            await act(async()=>img.dispatchEvent(new Event('error')));
            expect(img.style.visibility).toBe('hidden');expect(img.alt).toBe('');expect(img.getAttribute('src')).toBeNull();
            await act(async()=>root.render(<ChatAvatarImage value={PNG+'#new'} className="avatar-box" alt="avatar"/>));
            expect(img.style.visibility).toBe('');expect(img.alt).toBe('avatar');
        } finally {await act(async()=>root.unmount());host.remove();}
    });
    it('wires the stable identity and animation guard in production Chat',()=>{
        const code=readFileSync('apps/Chat.tsx','utf8');
        expect(code).toContain('previewIdentityRef.current.set(savedUserMsgId, previewId)');
        expect(code).toContain('key={renderId || i}');
        expect(code).toContain('const isOptimisticTextRow = renderId < 0;');
        expect(code).toContain('const suppressEntranceAnimation = isOptimisticTextRow || streamPreviewHandoverIdsRef.current.has(m.id);');
        expect(code).toContain("isOptimisticTextRow || (animatingIds.has(m.id) && !suppressEntranceAnimation) ? 'animate-fade-in' : ''");
        expect(code).toContain('!previewIdentityRef.current.has(m.id)');
        expect(code).toContain('chatTextRenderId(actualLastId, previewIdentityRef.current)');
    });
});
