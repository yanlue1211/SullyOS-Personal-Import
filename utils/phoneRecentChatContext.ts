import type { Message } from '../types';
import { hasReliableMessageTimestamp } from './storyTheaterTimeline';
import { nowInTimeZone } from './timezone';

/** Share the character's wall clock with the private chat timestamp renderer. */
export const formatPhoneContextClock = (timestamp: number, timezone?: string): string => {
    const d = nowInTimeZone(timezone, new Date(timestamp));
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Phone agents used to flatten all recent private chat to undated "speaker: text".
 * Keep chronological messages and their original content; only add existing send dates
 * when time awareness is enabled, never infer an event date from a chat timestamp.
 */
export const formatPhoneRecentChat = (
    messages: readonly Message[],
    userName: string,
    characterName: string,
    options: { timeAwarenessEnabled: boolean; timezone?: string },
): string => messages.map(m => {
    const speaker = m.role === 'user' ? userName : characterName;
    const content = m.type === 'text' ? m.content : `[${m.type}]`;
    const validTimestamp = typeof m.timestamp === 'number' && Number.isFinite(m.timestamp) && m.timestamp > 0;
    const timestamp = options.timeAwarenessEnabled && validTimestamp && hasReliableMessageTimestamp(m)
        ? `[${formatPhoneContextClock(m.timestamp, options.timezone)}] ` : '';
    return `${timestamp}${speaker}: ${content}`;
}).join('\n');

/** One actual observation time, not a synthetic chat boundary or assumed sleep time. */
export const phoneObservationTimeNote = (
    observedAt: number,
    options: { timeAwarenessEnabled: boolean; timezone?: string },
): string => options.timeAwarenessEnabled
    ? `【本次查看的实际时间】${formatPhoneContextClock(observedAt, options.timezone)}（24小时制，18:00是下午6点）。历史聊天的“刚才/今晚/明天/没睡”只对应各条记录当时的时间，不能直接当成本次查看时的现况。延续旧话题不代表事件仍在发生；生成当前新活动时必须符合本次时段。\n`
    : '';
