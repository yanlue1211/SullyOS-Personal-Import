// @vitest-environment jsdom
import { watchChatWallpaper } from './chatWallpaper';
import { act, createElement as h, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatImage from '../components/chat/ChatImage';
import EmojiImage from '../components/chat/EmojiImage';
import BlobRefStyle from '../components/chat/BlobRefStyle';
import { webcrypto } from 'node:crypto';
import { Blob as NodeBlob } from 'node:buffer';
import silver from '../presets/chat/silver-halo.css.txt?raw';
import { resolveHaloDisplayCss } from './silverHaloCompatibility';
import { acquireChatCssImage, ChatTokenImg } from '../components/chat/chatMedia';
import { getBlobForRef } from './blobRef';
import { loadEmojiOriginal } from './emojiOriginals';

vi.mock('./blobRef', () => ({
    isBlobRef: (value?: string) => value?.startsWith('blobref:'),
    getBlobForRef: vi.fn(async () => new Blob(['gif'], { type: 'image/gif' })),
    useBlobRefUrl: (value?: string) => value,
}));
vi.mock('./emojiOriginals', () => ({
    hasEmojiCacheStorage: () => true,
    isRemoteEmoji: (value: string) => value.startsWith('https:'),
    loadEmojiOriginal: vi.fn(async () => ({ blob: new Blob(['gif'], { type: 'image/gif' }) })),
}));

const create = vi.fn(() => 'blob:chat-' + ++sequence);
const revoke = vi.fn();
const disconnect = vi.fn();
const frames: FrameRequestCallback[] = [];
let sequence = 0;
let root: Root, list: HTMLDivElement;
let intersections: (changes: { target: Element; isIntersecting: boolean }[]) => void;
const near = async (target: Element, isIntersecting: boolean) => {
    await act(async () => intersections([{ target, isIntersecting }]));
};
const photo = (value: string, eager = false) => h(ChatImage, { value, eager, selectionMode: false });

beforeEach(() => {
    vi.clearAllMocks();
    frames.length = 0;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: typeof intersections) { intersections = callback; }
        observe() {}
        unobserve() {}
        disconnect = disconnect;
    });
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    list = document.createElement('div');
    list.dataset.chatScrollport = '';
    document.body.append(list);
    root = createRoot(list);
});
afterEach(() => {
    act(() => root.unmount());
    list.remove();
    vi.unstubAllGlobals();
});

describe('聊天历史的图片加载', () => {
    it('最新图立即读，旧图和表情靠近后才读，离屏和卸载各自释放', async () => {
        await act(async () => root.render(h(Fragment, null, photo('blobref:old'),
            h(EmojiImage, { value: 'blobref:old', inMessage: true }), photo('blobref:tail', true))));
        const [old, sticker, latest] = list.querySelectorAll('img');
        expect(getBlobForRef).toHaveBeenCalledTimes(1);
        expect(getBlobForRef).toHaveBeenCalledWith('blobref:tail');
        expect(latest.loading || latest.getAttribute('loading')).toBe('eager');
        expect(old.src).toMatch(/^data:image\/svg/);
        await near(old, true);
        await near(sticker, true);
        const url = old.src;
        expect(sticker.src).toBe(url);
        expect(getBlobForRef).toHaveBeenCalledTimes(2);
        await near(old, false);
        expect(revoke).not.toHaveBeenCalled();
        await near(sticker, false);
        expect(revoke).toHaveBeenCalledWith(url);
        act(() => root.render(null));
        expect(revoke).toHaveBeenCalledTimes(2);
        expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it('同一令牌的头像与原图预览复用在途请求，切换时不显示旧值', async () => {
        let resolve!: (blob: Blob) => void;
        vi.mocked(getBlobForRef).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
        await act(async () => root.render(h(Fragment, null,
            h(ChatTokenImg, { value: 'blobref:same' }), photo('blobref:same', true))));
        await act(async () => list.querySelector('button')!.click());
        expect(getBlobForRef).toHaveBeenCalledTimes(1);
        await act(async () => resolve(new Blob(['original'], { type: 'image/png' })));
        const url = list.querySelector('img')!.src;
        expect(create).toHaveBeenCalledTimes(1);
        expect(document.querySelector('dialog.fullscreen-layer img')?.getAttribute('src')).toBe(url);
        expect(document.querySelector<HTMLButtonElement>('dialog.fullscreen-layer [aria-label="保存图片"]')?.disabled).toBe(false);
        expect(getBlobForRef).toHaveBeenCalledTimes(1);
        act(() => root.render(h(ChatTokenImg, { value: 'blobref:next' })));
        expect(list.querySelector('img')!.getAttribute('src')).toBeNull();
        expect(revoke).toHaveBeenCalledWith(url);
        await act(async () => {});
    });

    it('滚过仍未读完的文件时不补建 URL，无观察器时仍可看图', async () => {
        let resolve!: (blob: Blob) => void;
        vi.mocked(getBlobForRef).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
        await act(async () => root.render(photo('blobref:slow')));
        const img = list.querySelector('img')!;
        await near(img, true);
        await near(img, false);
        await act(async () => resolve(new Blob(['original'], { type: 'image/png' })));
        expect(create).not.toHaveBeenCalled();
        act(() => root.render(null));
        vi.stubGlobal('IntersectionObserver', undefined);
        await act(async () => root.render(photo('blobref:slow')));
        expect(list.querySelector('img')!.src).toMatch(/^blob:/);
    });

    it('保持外链表情的缓存和片段标识，离屏时回收原地址', async () => {
        const value = 'https://example.test/a.gif#left';
        await act(async () => root.render(h(EmojiImage, { value, inMessage: true })));
        const img = list.querySelector('img')!;
        expect(loadEmojiOriginal).not.toHaveBeenCalled();
        await near(img, true);
        expect(loadEmojiOriginal).toHaveBeenCalledWith(value);
        const url = img.src;
        expect(url).toMatch(/^blob:chat-\d+#left$/);
        await near(img, false);
        expect(revoke).toHaveBeenCalledWith(url.split('#')[0]);
    });

    it.each([20, 400])('图片加载时仅在原来贴底时跟随，初始位置 %i', async top => {
        Object.defineProperties(list, { scrollHeight: { value: 600 }, clientHeight: { value: 200 } });
        list.scrollTop = top;
        await act(async () => root.render(photo('blobref:tail', true)));
        const img = list.querySelector('img')!;
        Object.defineProperties(img, { naturalWidth: { value: 80 }, naturalHeight: { value: 120 } });
        act(() => { img.dispatchEvent(new Event('load')); });
        frames.forEach(frame => frame(1));
        expect(img.dataset.chatPending).toBeUndefined();
        expect(list.scrollTop).toBe(top === 400 ? 600 : top);
    });
    it('半透明聊天只固定键盘后的壁纸，旋转、失焦后窗口变小和退出时恢复正常', async () => {
        let resize!: (width: number, height: number) => void;
        const stop = vi.fn();
        vi.stubGlobal('ResizeObserver', class {
            constructor(cb: ResizeObserverCallback) {
                resize = (width, height) => cb([{ contentRect: { width, height } } as ResizeObserverEntry], this);
            }
            observe() {}
            disconnect = stop;
            unobserve() {}
        });
        await act(async () => root.render(h(Fragment, null, h('div'),
            h('div', {className: 'sully-chat-inputbar'}, h('textarea')))));
        const wallpaper = list.firstElementChild as HTMLElement;
        const release = watchChatWallpaper(wallpaper);
        resize(390, 844);
        list.querySelector('textarea')!.focus();
        resize(390, 541);
        expect(wallpaper.style.minHeight).toBe('844px');
        expect(list.style.minHeight).toBe('');
        resize(732, 390);
        expect(wallpaper.style.minHeight).toBe('390px');
        list.querySelector('textarea')!.blur();
        resize(732, 350);
        expect(wallpaper.style.minHeight).toBe('350px');
        release!();
        expect(stop).toHaveBeenCalledOnce();
        expect(wallpaper.style.minHeight).toBe('');
    });
});

describe('银晕比例与纹理', () => {
    it('只替换原版渐变，保留中间矢量轨道和作者改色、后续覆盖', () => {
        const result = resolveHaloDisplayCss(silver);
        expect(result.match(/data:image\/webp;base64,/g)).toHaveLength(2);
        expect(result).toContain('var(--halo-orbits) top center');
        expect(result).not.toContain('ellipse 17% 6%');
        const edited = silver.replace('#999bb529', '#11223344');
        expect(resolveHaloDisplayCss(edited)).not.toContain('data:image/webp');
        const override = '.sully-chat-root { background: transparent !important; }';
        expect(resolveHaloDisplayCss(silver + override)).toContain(override);
        expect(silver).toContain('ellipse 17% 6%');
    });

    it('键盘只缩短消息视口，两份银晕共用原有比例，窄屏及横屏仍能适配', async () => {
        let resize!: (width: number, height: number) => void;
        const observe = vi.fn(), stop = vi.fn();
        vi.stubGlobal('ResizeObserver', class {
            constructor(cb: ResizeObserverCallback) {
                resize = (width, height) => cb([{ contentRect: { width, height } } as ResizeObserverEntry], this);
            }
            observe = observe;
            disconnect = stop;
            unobserve() {}
        });
        list.className = 'sully-chat-root';
        const skin = (count: number) => h(Fragment, null,
            ...Array.from({length: count}, (_, key) => h(BlobRefStyle, { css: silver, key })),
            h('div', {className: 'sully-chat-inputbar'}, h('textarea')));
        await act(async () => root.render(skin(2)));
        expect(observe).toHaveBeenCalledTimes(1);
        const height = () => list.style.getPropertyValue('--sully-halo-height');
        expect(list.querySelector('style')!.textContent!.split('var(--sully-halo-height, 100cqh)')).toHaveLength(3);
        resize(390, 844);
        list.querySelector('textarea')!.focus();
        resize(390, 541);
        expect(height()).toBe('844px');
        await act(async () => root.render(skin(1)));
        expect(stop).not.toHaveBeenCalled();
        resize(390, 350);
        expect(height()).toBe('350px');
        resize(390, 844);
        resize(732, 460);
        expect(height()).toBe('460px');
        list.querySelector('textarea')!.blur();
        resize(732, 445);
        expect(height()).toBe('445px');
        await act(async () => root.render(skin(0)));
        expect(stop).toHaveBeenCalledTimes(1);
        expect(height()).toBe('');
    });

    it('仅为完全相同的银晕纹理使用预绘图，普通图片和改过的 SVG 仍然用原图', async () => {
        vi.stubGlobal('crypto', webcrypto);
        const surfaces = [...silver.matchAll(/--halo-(night|psyche|pay):\s*url\("data:image\/svg\+xml,([^"]+)"\)/g)];
        expect(surfaces).toHaveLength(3);
        for (const [, name, data] of surfaces) {
            const source = decodeURIComponent(data);
            const mockSvg = (text: string) => vi.mocked(getBlobForRef).mockResolvedValueOnce(
                new NodeBlob([text], { type: 'image/svg+xml' }) as unknown as Blob);
            const key = 'blobref:' + name;
            mockSvg(source);
            const [original, displayed] = await Promise.all([acquireChatCssImage(key), acquireChatCssImage(key, true)]);
            expect(displayed.url).toMatch(/^data:image\/webp;base64,/);
            expect(original.url).toMatch(/^blob:chat-/);
            original.release(); displayed.release();
            mockSvg(source.replace('seed="18"', 'seed="19"'));
            const changed = await acquireChatCssImage(key, true);
            expect(changed.url).toMatch(/^blob:chat-/);
            changed.release();
        }
        expect(revoke).toHaveBeenCalledTimes(6);
    });

    it('白框、头像框、成员气泡共享同一份本地图片，最后一个卸载后才释放', async () => {
        const value = 'blobref:frame';
        const avatar = h(ChatTokenImg, {value});
        const css = (selector: string) => h(BlobRefStyle, {css: selector + '{background:url("' + value + '")}'});
        await act(async () => root.render(h(Fragment, null, avatar,
            css('.sully-chat-avatar-wrap::after'), css('.sully-group-member-theme-1 .sully-bubble-ai'))));
        expect(getBlobForRef).toHaveBeenCalledTimes(1);
        expect(create).toHaveBeenCalledTimes(1);
        const url = list.querySelector('img')!.src;
        for (const style of list.querySelectorAll('style')) expect(style.sheet!.cssRules[0].cssText).toContain(url);
        await act(async () => root.render(h(Fragment, null, avatar)));
        expect(revoke).not.toHaveBeenCalled();
        await act(async () => root.render(null));
        expect(revoke).toHaveBeenCalledTimes(1);
        expect(revoke).toHaveBeenCalledWith(url);
    });
});
