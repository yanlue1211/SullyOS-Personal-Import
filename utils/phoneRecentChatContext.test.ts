import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { formatPhoneContextClock, formatPhoneRecentChat, phoneObservationTimeNote } from './phoneRecentChatContext';

const msg = (content: string, time: string, role: 'user' | 'assistant' = 'user') => ({
    id: Math.random(), type: 'text', content, role, timestamp: Date.parse(time),
}) as Message;

describe('查手机：最近私聊的真实日期与本轮时钟', () => {
    const early = msg('凌晨聊过的事', '2026-11-24T02:57:00+08:00');
    const evening = msg('下班后又提起', '2026-11-24T18:07:00+08:00', 'assistant');

    it('keeps midnight and evening as different timestamped messages without splitting sessions', () => {
        const text = formatPhoneRecentChat([early, evening], '用户', '角色', {
            timeAwarenessEnabled: true, timezone: 'Asia/Shanghai',
        });
        expect(text).toBe('[2026-11-24 02:57] 用户: 凌晨聊过的事\n[2026-11-24 18:07] 角色: 下班后又提起');
        expect(phoneObservationTimeNote(Date.parse('2026-11-24T18:23:00+08:00'), {
            timeAwarenessEnabled: true, timezone: 'Asia/Shanghai',
        })).toContain('2026-11-24 18:23');
        expect(phoneObservationTimeNote(Date.parse('2026-11-24T18:23:00+08:00'), {
            timeAwarenessEnabled: true, timezone: 'Asia/Shanghai',
        })).toContain('延续旧话题不代表事件仍在发生');
    });

    it('uses the character timezone for all times rather than the device timezone', () => {
        expect(formatPhoneContextClock(Date.parse('2026-11-24T18:00:00+08:00'), 'Asia/Tokyo'))
            .toBe('2026-11-24 19:00');
    });

    it('honors the time-awareness-off setting for both history and current clock', () => {
        const options = { timeAwarenessEnabled: false, timezone: 'Asia/Shanghai' };
        expect(formatPhoneRecentChat([early, evening], '用户', '角色', options))
            .toBe('用户: 凌晨聊过的事\n角色: 下班后又提起');
        expect(phoneObservationTimeNote(Date.now(), options)).toBe('');
    });

    it('never gives an unverified theater mirror a fabricated real-world timestamp', () => {
        const mirror = { ...early, metadata: { source: 'story_theater_memory' } } as Message;
        expect(formatPhoneRecentChat([mirror], '用户', '角色', {
            timeAwarenessEnabled: true, timezone: 'Asia/Shanghai',
        })).toBe('用户: 凌晨聊过的事');
    });

    it('preserves the old non-text placeholders without inferring their media timestamps', () => {
        const sticker = { ...early, type: 'emoji', content: 'blobref:secret' } as Message;
        expect(formatPhoneRecentChat([sticker], '用户', '角色', { timeAwarenessEnabled: true, timezone: 'Asia/Shanghai' }))
            .toContain('[2026-11-24 02:57] 用户: [emoji]');
        expect(formatPhoneRecentChat([sticker], '用户', '角色', { timeAwarenessEnabled: true, timezone: 'Asia/Shanghai' }))
            .not.toContain('blobref:');
    });
});
