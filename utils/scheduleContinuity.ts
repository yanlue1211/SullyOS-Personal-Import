import type { DailySchedule } from '../types';
import { DB } from './db';
import { addLocalDays, getCalendarDayDifference } from './localDate';

/** Only read existing calendar keys. No legacy migration, writes or full-store scans. */
export async function loadRecentSchedulePlans(charId: string, today: string): Promise<DailySchedule[]> {
    const dates = Array.from({ length: 7 }, (_, i) => addLocalDays(today, i - 7)).filter(Boolean);
    const rows = await Promise.all(dates.map(async date => {
        try {
            const row = await DB.getDailySchedule(charId, date);
            return row?.charId === charId && row.date === date && Array.isArray(row.slots) ? row : null;
        } catch {
            return null;
        }
    }));
    return rows.filter((row): row is DailySchedule => row !== null);
}

function stableHash(value: string): number {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
    return hash >>> 0;
}

const EVENT_DIRECTIONS = [
    '偶然发现一个想去的地方或感兴趣的新东西',
    '原有关系中的朋友或同事临时邀约、偶遇或顺路相聚',
    '生活琐事或天气变化带来一个小插曲',
    '忽然想尝试一个符合自己兴趣的活动，或重新捡起很久没做的事',
    '临时改变主意，给自己留出一段意料之外的休闲时间',
    '遇到一个值得处理的小机会或小任务，符合自己的生活与职业',
];

/** Character-specific 3/4-day cadence, with a stable pseudo-random direction per date.
 * Reopening or retrying the same day cannot roll a new direction. Not an event execution.
 */
export function getScheduleEventDirection(charId: string, today: string): string | null {
    const day = getCalendarDayDifference('2000-01-01', today);
    if (day === null) return null;
    const phase = ((day + stableHash(charId) % 7) % 7 + 7) % 7;
    if (phase !== 0 && phase !== 3) return null;
    return EVENT_DIRECTIONS[stableHash(charId + '|' + today) % EVENT_DIRECTIONS.length];
}

export function buildScheduleContinuityPrompt(
    charId: string, today: string, history: DailySchedule[], isReplanning: boolean,
): string {
    const historyLines = history
        .filter(row => row.charId === charId && row.date >= addLocalDays(today, -7) && row.date < today)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-7)
        .map(row => {
            const activities = row.slots.slice(0, 12).map(slot =>
                String(slot.activity || '').replace(/\s+/g, ' ').trim().slice(0, 80)
            ).filter(Boolean);
            return activities.length ? row.date + '：' + activities.join('、') : '';
        }).filter(Boolean);
    const direction = isReplanning ? null : getScheduleEventDirection(charId, today);
    return [
        '【跨日生活连续性｜减少日程复读】',
        '下面是最近7个角色当地日历日的已存日程（不是实际发生证明）。缺失日期表示无记录；实际发生、已确认的工作、约定、训练计划和角色设定以聊天及记忆为准，优先于以下多样性目标。',
        ...(historyLines.length ? historyLines : ['暂无可用历史日程。']),
        '先比较最近几天的工作、爱好、休息与外出节奏。不要把职业和有某项习惯等同于每天必做；没有确切安排的健身、录音、练习、社交等应按本人习惯、近期负荷和恢复需求自然间隔。若近几天已反复安排某项非每日必需活动，今天优先休息或换成其他符合人设的事。',
        '对可自由安排的非例行时段，尽量至少一半与昨天的同类活动不同，并避免连续三天整体安排高度相似。换名字、换时间、同一件事拆成多个时段都不算变化。睡觉、吃饭、照顾宠物、固定上班等必要日常及确实连续的工作或训练不受此目标限制；不要为了凑比例违背人设或承诺。',
        '允许忙碌日、半天工作、完整休息日、宅家或自由活动，也允许什么特别的事都没有发生。不要为了多样性强行社交、消费、制造事故或虚构真实世界的具体通告。',
        ...(isReplanning
            ? ['本次只重排尚未开始的时段，按已有事实与用户最新要求，不额外抽取随机事件。']
            : direction
                ? ['【今日可选生活小插曲】在未确定、可自由调整的时段中优先安排一件自然的小变化，方向：' + direction + '。可根据人设改写或在已有安排不允许时跳过；只能作为今天的可能计划，不冒充已发生事实，不额外制造与用户的共同经历。']
                : ['今天没有额外的随机事件方向，不必硬凑插曲；自然的临时变化仍然允许。']),
    ].join('\n');
}
