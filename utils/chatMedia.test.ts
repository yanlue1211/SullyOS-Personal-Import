// @vitest-environment jsdom
import { watchChatWallpaper } from './chatWallpaper';
import { act, createElement as h, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatImage from '../components/chat/ChatImage';
import EmojiImage from '../components/chat/EmojiImage';
import { ChatTokenImg } from '../components/chat/chatMedia';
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
        expect(document.querySelector('.chat-image-viewer img')?.getAttribute('src')).toBe(url);
        expect(document.querySelector<HTMLButtonElement>('.chat-image-viewer [aria-label="保存图片"]')?.disabled).toBe(false);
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
