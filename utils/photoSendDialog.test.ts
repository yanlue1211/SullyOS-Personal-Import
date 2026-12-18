// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AlbumPhotoPicker from '../components/chat/AlbumPhotoPicker';
import { trackEvent } from './analytics';
vi.mock('../hooks/useLocalBackHandler', () => ({ useLocalBackHandler: vi.fn() }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const photo = (name: string) => new File(['photo'], name, { type: 'image/png' });
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.mocked(trackEvent).mockClear();
    host = document.createElement('div'); document.body.append(host);
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

it('caps a selection at ten photos and sends them in order without uploading analytics', async () => {
    const ref = React.createRef<HTMLInputElement>();
    const sent: string[] = [];
    const select = vi.fn(async (file: File) => { sent.push(file.name); });
    await act(async () => root.render(React.createElement(AlbumPhotoPicker, { inputRef: ref, onImageSelect: select })));
    const input = ref.current!;
    expect(input.multiple).toBe(true);
    Object.defineProperty(input, 'files', { configurable: true, value: Array.from({ length: 12 }, (_, i) => photo(`${i}.png`)) });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(window.alert).toHaveBeenCalledOnce();
    expect(sent).toEqual(Array.from({ length: 10 }, (_, i) => `${i}.png`));
    expect(select).toHaveBeenLastCalledWith(expect.any(File));
    expect(trackEvent).not.toHaveBeenCalled();
});

it('sends each later photo through the latest handler so a reply quote is not repeated', async () => {
    const ref = React.createRef<HTMLInputElement>();
    let finishFirst!: () => void;
    const first = vi.fn(() => new Promise<void>(resolve => { finishFirst = resolve; }));
    const latest = vi.fn(async () => {});
    await act(async () => root.render(React.createElement(AlbumPhotoPicker, { inputRef: ref, onImageSelect: first })));
    Object.defineProperty(ref.current!, 'files', { configurable: true, value: [photo('a.png'), photo('b.png')] });
    await act(async () => { ref.current!.dispatchEvent(new Event('change', { bubbles: true })); });
    // 第一张发完前父组件已重渲染（引用回复被清空），第二张应当走新的发送函数
    await act(async () => root.render(React.createElement(AlbumPhotoPicker, { inputRef: ref, onImageSelect: latest })));
    await act(async () => finishFirst());
    expect(first).toHaveBeenCalledTimes(1);
    expect(latest).toHaveBeenCalledWith(expect.objectContaining({ name: 'b.png' }));
});

it('stops dispatching the remaining photos when the active conversation changes', async () => {
    const ref = React.createRef<HTMLInputElement>();
    let finish!: () => void;
    const first = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const next = vi.fn();
    await act(async () => root.render(React.createElement(AlbumPhotoPicker, { key: 'a', inputRef: ref, onImageSelect: first })));
    Object.defineProperty(ref.current!, 'files', { value: [photo('a.png'), photo('b.png')] });
    await act(async () => { ref.current!.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => root.render(React.createElement(AlbumPhotoPicker, { key: 'b', inputRef: ref, onImageSelect: next })));
    await act(async () => finish());
    expect(first).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
});
