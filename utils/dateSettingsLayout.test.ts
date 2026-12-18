// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import DateSettings from '../components/date/DateSettings';
import DateSession from '../components/date/DateSession';

vi.mock('../context/OSContext', () => ({ useOS: () => ({ updateCharacter: vi.fn(), addToast: vi.fn(), userProfile: { name: '用户' }, apiConfig: {}, registerBackHandler: () => () => {} }) }));
vi.mock('../components/date/MeetingAppearanceControl', () => ({ default: () => React.createElement('div', null, '当前美化') }));
vi.mock('../components/date/ObserveSettings', () => ({ default: () => null }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

it('opens settings from an active date without measuring the entrance animation as zero height', async () => {
    vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), {scale: 1, offsetTop: 0, height: 800}));
    // Model the browser geometry at the first frame of slideUp (translateY(100%)).
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return {top: this.closest('.animate-slide-up') ? 800 : 0, bottom: 800, height: 800} as DOMRect;
    });
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    const char = {id: 'test', name: '角色', avatar: ''};
    try {
        await act(async () => root.render(React.createElement(DateSession, {char, userProfile: {name: '用户'}, messages: [], peekStatus: '',
            onSendMessage: async () => '', onReroll: async () => '', onExit: vi.fn(), onEditMessage: vi.fn(), onDeleteMessage: vi.fn(), onDeleteMessages: async () => {}, onSettings: vi.fn()} as any)));
        await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="打开见面菜单"]')!.click());
        await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.includes('布置场景'))!.click());
        const scroll = host.querySelector('[data-testid="date-settings-scroll"]')!;
        expect((scroll.parentElement as HTMLElement).style.maxHeight).toBe('800px');
        expect(scroll.textContent).toContain('当前美化');
        await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.includes('保存当前布置'))!.click());
        expect(host.querySelector('[data-testid="date-settings-scroll"]')).toBeNull();
    } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); }
});

it('scrolls the preview with the editor, collapses it, and keeps focused input above a reduced viewport', async () => {
    const viewport = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, height: 380 });
    vi.stubGlobal('visualViewport', viewport);
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => root.render(React.createElement(DateSettings, { char: { id: 'test', name: '角色' } as any, onBack: vi.fn() })));
        const scroll = host.querySelector('[data-testid="date-settings-scroll"]') as HTMLElement;
        const toggle = [...host.querySelectorAll('button')].find(el => el.textContent === '收起场景预览')!;
        expect(scroll.contains(toggle)).toBe(true);
        expect(scroll.textContent).toContain('预览 (Preview)');
        await act(async () => toggle.click());
        expect(scroll.textContent).not.toContain('预览 (Preview)');
        expect(toggle.textContent).toBe('展开场景预览');
        const textarea = host.querySelector('textarea[aria-label="自定义补充"]') as HTMLTextAreaElement;
        vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue({ top: 64, bottom: 380, height: 316 } as DOMRect);
        vi.spyOn(textarea, 'getBoundingClientRect').mockReturnValue({ top: 500, bottom: 580, height: 80 } as DOMRect);
        await act(async () => {
            textarea.focus(); viewport.dispatchEvent(new Event('resize'));
            await new Promise(resolve => requestAnimationFrame(resolve));
        });
        expect((host.firstElementChild as HTMLElement).style.maxHeight).toBe('380px');
        expect(scroll.scrollTop).toBe(208);
    } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); }
});

it('陪伴只显示头像跨背景、立绘和恢复存档生效，缩放位移与切回套装即时更新', async () => {
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    const char = { id: 'portrait', name: '角色', avatar: '/avatar.png', dateBackground: '/bg.png',
        sprites: { normal: '/normal.png' }, spriteConfig: { scale: 1.2, x: 20, y: -10 },
        dateSkinSets: [{ id: 'empty', name: '留空', sprites: {} }] };
    const render = async (patch: object) => act(async () => root.render(React.createElement(DateSession, {
        char: { ...char, ...patch }, userProfile: {}, messages: [], initialState: { currentSpriteKey: 'normal' },
        onSendMessage: vi.fn(), onReroll: vi.fn(), onExit: vi.fn(), onSettings: vi.fn(),
    } as any)));
    try {
        await render({ dateAvatarOnly: true });
        const avatar = host.querySelector<HTMLImageElement>('img[src="/avatar.png"]');
        expect(avatar?.style.transform).toBe('translate(20%, -10%) scale(1.2)');
        expect(host.querySelector('img[src="/normal.png"]')).toBeNull();
        await render({ dateAvatarOnly: false });
        expect(host.querySelector('img[src="/normal.png"]')).toBeTruthy();
        await render({ activeSkinSetId: 'empty' });
        expect(host.querySelector('img[src="/normal.png"], img[src="/avatar.png"]')).toBeNull();
        await render({ activeSkinSetId: 'empty', dateBackground: '' });
        expect(host.querySelector('img[src="/avatar.png"]')).toBeTruthy();
        await render({});
        expect(host.querySelector('img[src="/normal.png"]')).toBeTruthy();
    } finally { act(() => root.unmount()); host.remove(); }
});
