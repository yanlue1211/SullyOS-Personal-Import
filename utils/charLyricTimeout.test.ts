// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { getCharLyricSnippet } from './charLyricCache';
import { clearAll } from './musicCache';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    clearAll();
    localStorage.clear();
});

it.each(['headers', 'body'])('听歌房共享歌词等待 %s 超时后释放，两人可继续且下次能重试', async phase => {
    vi.useFakeTimers();
    const cfg = { workerUrl: 'https://example.test', cookie: '', quality: 'standard' as const };
    const song = phase === 'headers' ? 1000001 : 1000002;
    const request = vi.fn(async (_url: string, init: RequestInit) => {
        const hang = () => new Promise<never>((_, reject) =>
            init.signal!.addEventListener('abort', () => reject(new Error('timeout')), { once: true }));
        if (phase === 'headers') return hang();
        return { ok: true, json: hang as () => Promise<unknown> };
    });
    vi.stubGlobal('fetch', request);
    const listen = (id: string) => getCharLyricSnippet(cfg, song, id);
    const both = Promise.all([listen('a'), listen('b')]);
    await vi.advanceTimersByTimeAsync(4999);
    expect(request).toHaveBeenCalledTimes(1);
    const signal = request.mock.calls[0][1].signal;
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect(await both).toEqual([[], []]);
    request.mockResolvedValueOnce({ ok: true, json: async () => ({ code: 200, lrc: { lyric: '[00:01]模拟歌词' } }) });
    expect(await listen('a')).toEqual(['模拟歌词']);
    expect(request).toHaveBeenCalledTimes(2);
});
