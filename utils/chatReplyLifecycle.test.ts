// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { useChatAI } from '../hooks/useChatAI';
import { KeepAlive } from './keepAlive';

vi.mock('../context/MusicContext', () => ({ loadMusicPlaybackSnapshot: () => null, loadMusicHooks: () => null }));
vi.mock('./keepAlive', () => ({ KeepAlive: { start: vi.fn(), stop: vi.fn() } }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let current: ReturnType<typeof useChatAI>;
const container = document.createElement('div');
let root = createRoot(container);
function Probe({ charId = 'reply-test' }: { charId?: string }) {
    current = useChatAI({
        worldbookScene: 'chat.private',
        char: { id: charId, name: '甲' } as any, userProfile: { name: '用户' } as any,
        apiConfig: { baseUrl: 'https://example.test/v1' }, groups: [], emojis: [], categories: [],
        realtimeConfig: {} as any, addToast: vi.fn(), setMessages: vi.fn(), updateCharacter: vi.fn(), updateUserProfile: vi.fn(),
    });
    return null;
}
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });

describe('useChatAI 请求生命周期', () => {
    it('连点/卸载再进入只保留一轮，初始化失败后释放占位可重试', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        let rejectStart!: (error: Error) => void;
        vi.mocked(KeepAlive.start).mockImplementation(() => new Promise((_, reject) => { rejectStart = reject; }));
        await act(async () => { root.render(createElement(Probe)); });
        const sameRenderTrigger = current!.triggerAI;
        let first!: Promise<void>;
        await act(async () => {
            first = sameRenderTrigger([]);
            await sameRenderTrigger([]);
        });
        expect(KeepAlive.start).toHaveBeenCalledTimes(1);
        expect(current!.isTyping).toBe(true);
        await act(async () => { root.render(createElement(Probe, { charId: 'other' })); });
        expect(current!.isTyping).toBe(false);
        expect(current!.streamingBubbles).toEqual([]);
        await act(async () => { root.render(createElement(Probe)); });
        expect(current!.isTyping).toBe(true);
        act(() => root.unmount());
        root = createRoot(container);
        await act(async () => { root.render(createElement(Probe)); });
        expect(current!.isTyping).toBe(true);
        await act(async () => { await current!.triggerAI([]); });
        expect(KeepAlive.start).toHaveBeenCalledTimes(1);
        await act(async () => { rejectStart(new Error('初始化失败')); await first; });
        expect(current!.isTyping).toBe(false);
        vi.mocked(KeepAlive.start).mockRejectedValue(new Error('再次失败'));
        await act(async () => { await current!.triggerAI([]); });
        expect(KeepAlive.start).toHaveBeenCalledTimes(2);
        expect(current!.isTyping).toBe(false);
    });
});

it('停止正在等待的初始化会立即解除占位，不留下错误消息', async () => {
    const { stopReplyRuns } = await import('./chatReplyCancellation');
    const { DB } = await import('./db');
    root = createRoot(container);
    vi.mocked(KeepAlive.start).mockImplementation(() => new Promise(() => {}));
    await act(async () => { root.render(createElement(Probe, { charId: 'stop-lifecycle' })); });
    let pending!: Promise<void>;
    await act(async () => { pending = current.triggerAI([]); });
    expect(current.isTyping).toBe(true);
    await act(async () => { stopReplyRuns('stop-lifecycle'); await pending; });
    expect(current.isTyping).toBe(false);
    expect(await DB.getRecentMessagesByCharId('stop-lifecycle', 20)).toEqual([]);
});

it('两位角色同时生成，停止甲不应清掉乙的状态或允许乙重复提交', async () => {
    const { stopReplyRuns } = await import('./chatReplyCancellation');
    root = createRoot(container);
    vi.mocked(KeepAlive.start).mockClear().mockImplementation(() => new Promise(() => {}));
    const show = async (charId: string) => {
        await act(async () => { root.render(createElement(Probe, { charId })); });
    };
    let first!: Promise<void>, second!: Promise<void>;
    await show('left');
    await act(async () => { first = current.triggerAI([]); });
    await show('right');
    await act(async () => { second = current.triggerAI([]); });
    await act(async () => { stopReplyRuns('left'); await first; });
    expect(current.isTyping).toBe(true);
    await act(async () => { await current.triggerAI([]); });
    expect(KeepAlive.start).toHaveBeenCalledTimes(2);
    await show('left');
    expect(current.isTyping).toBe(false);
    await show('right');
    expect(current.isTyping).toBe(true);
    await act(async () => { stopReplyRuns('right'); await second; });
    expect(current.isTyping).toBe(false);
});
