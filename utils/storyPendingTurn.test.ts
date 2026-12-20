import { it, expect, vi } from 'vitest';
import { beginStoryTurn, pendingStoryTurn, releaseStoryTurn, watchStoryTurns } from './storyPendingTurn';
import { acceptMeetingReply, openPreview, consumePreview, MeetingStoppedError } from './meetingGeneration';

it('暂离不取消，接回不重发，保存期间继续锁定，最终通知新画面', async () => {
    const detach = watchStoryTurns(() => {});
    const first = beginStoryTurn('story', 17)!;
    const reply = acceptMeetingReply(first, async () => '原回复');
    detach();
    expect(first.signal.aborted).toBe(false);
    const refresh = vi.fn();
    const close = watchStoryTurns(refresh);
    expect(pendingStoryTurn('story')?.rerollingId).toBe(17);
    expect(beginStoryTurn('story', null)).toBeUndefined();
    expect(await reply).toBe('原回复');
    expect(first.stop('停止')).toBe(false);
    expect(beginStoryTurn('story', null)).toBeUndefined();
    releaseStoryTurn('story', first);
    expect(refresh).toHaveBeenCalledTimes(1);
    close();
    expect(pendingStoryTurn('story')).toBeUndefined();
});

it('重进主动停止只影响当前剧情，旧清理不释放新任务', async () => {
    const a = beginStoryTurn('a', null)!;
    const b = beginStoryTurn('b', null)!;
    const reply = acceptMeetingReply(a, () => new Promise(() => {}));
    pendingStoryTurn('a')!.generation.stop('停止');
    await expect(reply).rejects.toBeInstanceOf(MeetingStoppedError);
    expect(b.signal.aborted).toBe(false);
    releaseStoryTurn('a', a);
    const next = beginStoryTurn('a', null)!;
    releaseStoryTurn('a', a);
    expect(pendingStoryTurn('a')?.generation).toBe(next);
    releaseStoryTurn('a', next);
    releaseStoryTurn('b', b);
});

it('开场完成后可接回一次，已消费的开场不会重放', async () => {
    vi.useFakeTimers();
    try {
        const ask = vi.fn(async () => '开场');
        const a = openPreview('a', 'invite', ask);
        await a.result;
        expect(openPreview('a', 'invite', ask)).toBe(a);
        expect(ask).toHaveBeenCalledTimes(1);
        consumePreview('a', a);
        const next = openPreview('a', 'invite', ask);
        expect(next).not.toBe(a);
        await next.result;
        vi.advanceTimersByTime(300001);
        const fresh = openPreview('a', 'invite', ask);
        expect(fresh).not.toBe(next);
        consumePreview('a', fresh);
    } finally { vi.useRealTimers(); }
});
