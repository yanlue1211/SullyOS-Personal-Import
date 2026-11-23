import type { DailySchedule } from '../types';

/**
 * 手动重排只替换角色所在地“现在”以后未开始的时段。
 * 已结束时段/旧小剧场保留；模型无有效新时段时，不覆盖原表。
 */
export function mergeRegeneratedSchedule(
    previous: DailySchedule | null,
    proposed: DailySchedule,
    wallClock: Date,
): DailySchedule | null {
    if (!previous || previous.date !== proposed.date) return proposed;
    const hhmm = `${String(wallClock.getHours()).padStart(2, '0')}:${String(wallClock.getMinutes()).padStart(2, '0')}`;
    const currentIndex = previous.slots.reduce(
        (last, slot, index) => slot.startTime <= hhmm ? index : last, -1,
    );
    const finished = previous.slots.slice(0, Math.max(0, currentIndex));
    const future = proposed.slots.filter(slot => slot.startTime >= hhmm);
    if (future.length === 0) return null;
    return { ...proposed, slots: [...finished, ...future], coverImage: previous.coverImage ?? proposed.coverImage };
}
