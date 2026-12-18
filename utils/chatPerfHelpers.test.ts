import {afterEach, describe, expect, it, vi} from 'vitest';
import {createCoalescedRunner} from './chatPerfHelpers';

describe('流式预览合并更新', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('一个间隔内来多少次都只跑一次，之后的新内容再跑一次', () => {
        vi.useFakeTimers();
        const run = vi.fn();
        const pump = createCoalescedRunner(run, 60);
        for (let i = 0; i < 10; i++) pump.schedule();
        expect(run).not.toHaveBeenCalled();
        vi.advanceTimersByTime(60);
        expect(run).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(600);
        expect(run).toHaveBeenCalledTimes(1);
        pump.schedule();
        vi.advanceTimersByTime(60);
        expect(run).toHaveBeenCalledTimes(2);
    });

    it('收尾时同步补上最后一次，定时器不再重复跑', () => {
        vi.useFakeTimers();
        const run = vi.fn();
        const pump = createCoalescedRunner(run, 60);
        pump.schedule();
        pump.flush();
        expect(run).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(600);
        expect(run).toHaveBeenCalledTimes(1);
        pump.flush();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('停掉后不再定时，挂起的内容仍能靠收尾补上', () => {
        vi.useFakeTimers();
        const run = vi.fn();
        const pump = createCoalescedRunner(run, 60);
        pump.schedule();
        pump.stop();
        pump.schedule();
        vi.advanceTimersByTime(600);
        expect(run).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
        pump.flush();
        expect(run).toHaveBeenCalledTimes(1);
    });

});
