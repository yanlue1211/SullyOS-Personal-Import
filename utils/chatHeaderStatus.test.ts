// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatHeaderShell from '../components/chat/ChatHeaderShell';

let container: HTMLDivElement, root: Root;
type Props = React.ComponentProps<typeof ChatHeaderShell>;
const render = (patch: Partial<Props>) => act(() => root.render(React.createElement(ChatHeaderShell, {
    activeCharacter: { id: 'qa', name: '测试角色', avatar: '' },
    selectionMode: false, selectedCount: 0, onCancelSelection() {},
    isTyping: false, isSummarizing: false, lastTokenUsage: null,
    onClose() {}, onTriggerAI() {}, onShowCharsPanel() {}, ...patch,
})));
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div'); document.body.append(container);
    root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const styles: NonNullable<Props['headerStyle']>[] = ['default', 'minimal', 'gradient', 'wechat', 'telegram', 'discord', 'pixel'];
const aligns: NonNullable<Props['headerAlign']>[] = ['left', 'center'];
const statuses: NonNullable<Props['statusStyle']>[] = ['subtle', 'pill', 'dot'];
describe('chat header online appearance', () => {
    it.each(styles.flatMap(headerStyle => aligns.flatMap(headerAlign => statuses.map(statusStyle => ({ headerStyle, headerAlign, statusStyle })))))
   ('$headerStyle / $headerAlign respects $statusStyle', options => {
        render({ ...options, headerDensity: 'compact' });
        const status = container.querySelector('.sully-chat-status')!;
        expect(status).not.toBeNull();
        expect(status.textContent?.toLowerCase()).toBe('online');
        expect(status.querySelector('.bg-emerald-400') !== null).toBe(options.statusStyle === 'dot');
        expect(status.querySelector('.rounded-full.font-semibold') !== null).toBe(options.statusStyle === 'pill');
    });
    it.each(aligns)('keeps group status text and custom CSS hook with %s alignment', headerAlign => {
        render({ headerAlign, headerStyle: 'telegram', statusStyle: 'dot', statusText: '3 成员' });
        expect(container.querySelector('.sully-chat-status')?.textContent).toBe('3 成员');
        expect(container.textContent).not.toContain('Online');
    });
});

it.each(aligns)('puts the life status before emotion chips with %s alignment', headerAlign => {
    const activeCharacter = { id: 'qa', name: '角色', avatar: '',
        activeBuffs: [{ id: 'happy', label: '开心', intensity: 1 }] } as Props['activeCharacter'];
    render({ activeCharacter, headerAlign, lifeStatusText: '正在录制' });
    const row = container.querySelector('.sully-chat-buffs')!;
    expect(row.querySelector('.sully-chat-life-status')?.nextElementSibling?.textContent).toBe('开心');
    render({ activeCharacter, headerAlign, lifeStatusText: '正在录制', hideBuffs: true });
    expect(container.querySelector('.sully-chat-buffs')?.textContent).toBe('正在录制');
});

it('limits long life status labels while keeping the full text accessible', () => {
    const status = '在名创优品直播后台刚做完妆造';
    render({ lifeStatusText: status });
    const chip = container.querySelector('.sully-chat-life-status')!;
    expect(chip.textContent?.trim()).toBe('在名创优品直播…');
    expect(chip.getAttribute('title')).toBe(status);
});

it.each(aligns)('opens complete life status without opening the character panel (%s)', headerAlign => {
    const onShowCharsPanel = vi.fn();
    const status = '在名创优品直播后台刚做完妆造';
    render({ headerAlign, lifeStatusText: status, onShowCharsPanel });
    const chip = container.querySelector('.sully-chat-life-status') as HTMLButtonElement;
    expect(chip.tagName).toBe('BUTTON');
    expect(chip.textContent?.trim()).toBe('在名创优品直播…');
    act(() => chip.click());
    const panel = container.querySelector('[role="dialog"][aria-label="完整生活状态"]');
    expect(panel?.textContent).toContain(status);
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(onShowCharsPanel).not.toHaveBeenCalled();
    act(() => chip.click());
    expect(container.querySelector('[role="dialog"][aria-label="完整生活状态"]')).toBeNull();
});

it('keeps exactly eight status characters visible without shortening the saved text', () => {
    const status = '前往直播场地途中';
    render({ lifeStatusText: status });
    expect(container.querySelector('.sully-chat-life-status')?.textContent?.trim()).toBe(status);
});
