import { expect, it, vi } from 'vitest';
import { startGroupTiming, recordGroupTime, groupReport, clearGroupTiming, lazyLibrary, timedGroup, groupInputTiming, yieldForGroupInput } from './performance';
import { subscribeGroupMessages, notifyGroupMessagesSaved } from './roundRegistry';

it('skips only a sender that already appended the committed message', async () => {
    const owner = {}, local = vi.fn(), other = vi.fn(), unowned = vi.fn();
    const stops = [subscribeGroupMessages(local, owner), subscribeGroupMessages(other, {}), subscribeGroupMessages(unowned)];
    try {
        await notifyGroupMessagesSaved('g', owner);
        expect(local).not.toHaveBeenCalled();
        expect(other).toHaveBeenCalledWith('g');
        expect(unowned).toHaveBeenCalledWith('g');
        await notifyGroupMessagesSaved('g');
        await notifyGroupMessagesSaved('g', {});
        expect(local).toHaveBeenCalledTimes(2);
    } finally { stops.forEach(stop => stop()); }
});

it('does not read stickers on construction and retries a failed shared request', async () => {
    let reads = 0;
    const read = lazyLibrary(async () => {
        if (++reads === 1) throw new Error('offline');
        return ['ok'];
    });
    expect(reads).toBe(0);
    await expect(read()).rejects.toThrow('offline');
    expect(await Promise.all([read(),read()])).toEqual([['ok'],['ok']]);
    expect(reads).toBe(2);
});

it('keeps timings bounded and scoped, yields while editing and releases on hide', async () => {
    const doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', doc);
    vi.stubGlobal('requestAnimationFrame', undefined);
    const stop = startGroupTiming();
    try {
        expect(yieldForGroupInput()).toBeUndefined();
        for (let i = 0; i < 500; i++) recordGroupTime('读取消息', performance.now(), 50, i);
        expect(groupReport()).toContain('读取消息 ×400');
        expect(groupReport()).toContain('最大 499');
        clearGroupTiming();
        expect(groupReport()).not.toContain('读取消息');
        expect(await timedGroup('保存文字', async () => 'private text')).toBe('private text');
        expect(groupReport()).not.toContain('private text');
        groupInputTiming(performance.now());
        const pending = yieldForGroupInput();
        expect(pending).toBeDefined();
        doc.hidden = true;
        doc.dispatchEvent(new Event('visibilitychange'));
        await pending;
        expect(yieldForGroupInput()).toBeUndefined();
        stop();
        expect(groupReport()).not.toContain('保存文字');
    } finally { stop(); vi.unstubAllGlobals(); }
});
