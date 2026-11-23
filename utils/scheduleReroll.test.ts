import { describe, expect, it } from 'vitest';
import type { DailySchedule } from '../types';
import { mergeRegeneratedSchedule } from './scheduleReroll';

const previous: DailySchedule = {
    id: 'char_2026-11-23', charId: 'char', date: '2026-11-23', generatedAt: 1, coverImage: 'saved-cover',
    slots: [
        { startTime: '08:00', activity: '晨练', theater: { lines: [{ speaker: 'char', text: '旧的实录' }] } as any },
        { startTime: '12:00', activity: '午餐' },
        { startTime: '18:00', activity: '排练' },
    ],
};
const proposed: DailySchedule = {
    id: previous.id, charId: 'char', date: previous.date, generatedAt: 2,
    slots: [
        { startTime: '09:00', activity: '错误的过去安排' },
        { startTime: '15:30', activity: '最新聊天约好的通告' },
        { startTime: '20:00', activity: '看电影' },
    ],
};

describe('重新生成今日剩余日程', () => {
    it('已结束时段和小剧场、封面保留，当前和未来使用新安排', () => {
        const actual = mergeRegeneratedSchedule(previous, proposed, new Date(2026, 10, 23, 15, 0));
        expect(actual?.slots.map(slot => slot.activity)).toEqual(['晨练', '最新聊天约好的通告', '看电影']);
        expect(actual?.slots[0].theater).toEqual(previous.slots[0].theater);
        expect(actual?.coverImage).toBe('saved-cover');
        expect(previous.slots).toHaveLength(3);
    });
    it('模型没给未来安排时拒绝覆盖旧日程', () => {
        expect(mergeRegeneratedSchedule(previous, { ...proposed, slots: [proposed.slots[0]] }, new Date(2026, 10, 23, 16))).toBeNull();
    });
    it('首次或不同日期不误合并昨天的时段', () => {
        expect(mergeRegeneratedSchedule(null, proposed, new Date(2026, 10, 23, 15))).toBe(proposed);
    });
});
