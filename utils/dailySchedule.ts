import { CharacterProfile, DailySchedule, ScheduleSlot } from '../types';
import { DB } from './db';
import { getLocalDateKey } from './localDate';
import { nowInTimeZone, resolveCharTimeZone } from './timezone';

/**
 * Load a schedule for the requested calendar timezone (device time by default).
 *
 * Older builds keyed schedules by UTC date or by the phone's date. If the target
 * key is absent, a legacy record is reused only when its generatedAt belongs to
 * today in the requested timezone. Historical records are deliberately untouched.
 */
export async function getLocalDailySchedule(
    charId: string,
    at: Date = new Date(),
    timeZone?: string,
): Promise<DailySchedule | null> {
    const localKey = getLocalDateKey(nowInTimeZone(timeZone, at));
    /** 这份日程是不是「今天」在角色当地生成的。 */
    const belongsToToday = (record: DailySchedule): boolean =>
        Number.isFinite(record.generatedAt)
        && getLocalDateKey(nowInTimeZone(timeZone, new Date(record.generatedAt))) === localKey;

    const current = await DB.getDailySchedule(charId, localKey);
    // 命中也要验 generatedAt：开启自定义时区之前按手机日写下的记录，
    // 其 key 可能正好等于今天的角色当地日，但内容是角色那边前一天的。
    // 不验就会把昨天的日程当成今天的接着用，而且当天不会再重新生成。
    if (current && belongsToToday(current)) return sortedSchedule(current);

    // 兼容两类旧 key：
    // 1) 更早版本按 UTC 日写入；
    // 2) 角色时区支持接入前按手机日写入。
    // 只有 generatedAt 在角色当地确实属于“今天”时才迁移，历史日程绝不挪动。
    const legacyKeys = [
        getLocalDateKey(at),
        at.toISOString().slice(0, 10),
    ].filter((key, index, all) => key !== localKey && all.indexOf(key) === index);

    for (const legacyKey of legacyKeys) {
        const legacy = await DB.getDailySchedule(charId, legacyKey);
        if (!legacy || !belongsToToday(legacy)) continue;

        const migrated: DailySchedule = {
            ...legacy,
            id: `${charId}_${localKey}`,
            charId,
            date: localKey,
        };
        await DB.saveDailySchedule(migrated);
        // 搬走而不是复制：留着旧 key 的话，等角色当地日历翻到那个日期时会被
        // 上面的命中分支再取一次，同一份日程就被当成两天用了。
        await DB.deleteDailySchedule(charId, legacyKey);
        return sortedSchedule(migrated);
    }
    return null;
}

/** 按角色自己的日历日读取日程；未开启自定义时区时保持原本的手机时间行为。 */
export function getDailyScheduleForChar(
    char: Pick<CharacterProfile, 'id' | 'customTimezoneEnabled' | 'customTimezone'>,
    at: Date = new Date(),
): Promise<DailySchedule | null> {
    return getLocalDailySchedule(char.id, at, resolveCharTimeZone(char));
}

function sortedSchedule(schedule: DailySchedule): DailySchedule {
    const minutes = (slot: ScheduleSlot) => {
        const [h, m] = slot.startTime.split(':').map(Number);
        return Number.isFinite(h + m) ? h * 60 + m : Infinity;
    };
    if (!schedule.slots?.some((slot, i, slots) => i > 0 && minutes(slot) < minutes(slots[i - 1]))) return schedule;
    return { ...schedule, slots: [...schedule.slots].sort((a, b) => minutes(a) - minutes(b)) };
}

// Manual slots share the same local order as generated slots. Never shadow an existing time.
export function addDailyScheduleSlot(schedule:DailySchedule,slot:ScheduleSlot):DailySchedule|null{
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.startTime) || !slot.activity.trim())return null;
    const minute=(t:string)=>Number(t.split(':')[0])*60+Number(t.split(':')[1]);
    if(schedule.slots.some(s=>minute(s.startTime)===minute(slot.startTime)))return null;
    return sortedSchedule({...schedule,slots:[...schedule.slots,{...slot,activity:slot.activity.trim()}]});
}

export function editDailyScheduleSlot(schedule: DailySchedule, index: number, edits: ScheduleSlot): DailySchedule {
    const previous = schedule.slots[index];
    if (!previous) return schedule;
    const slot = { ...previous, ...edits };
    if (slot.activity !== previous.activity || slot.description !== previous.description
        || slot.location !== previous.location || slot.homePosition !== previous.homePosition) {
        delete slot.innerThought;
        delete slot.theater;
    }
    const slots = [...schedule.slots];
    slots[index] = slot;
    return sortedSchedule({ ...schedule, slots });
}

// 用安排本身定位，不能用等待生成前的数组下标。改过地点或家园房间也算不同安排。
export function scheduleSlotKey(slot: ScheduleSlot) {
    const home = slot.homePosition;
    return JSON.stringify([slot.startTime, slot.activity, slot.description, slot.location,
        home?.kind, home?.kind === 'home' ? home.roomId : null]);
}

export function sameSchedule(a: DailySchedule | null, b: DailySchedule) {
    return a?.id === b.id && a.generatedAt === b.generatedAt;
}

export function updateShownSchedule(shown: DailySchedule, change: (latest: DailySchedule) => DailySchedule | null) {
    return DB.updateDailySchedule(shown.charId, shown.date, current =>
        sameSchedule(current, shown) ? change(sortedSchedule(current)) : null);
}

export function changeShownSlot(shown: DailySchedule, target: ScheduleSlot,
    change: (latest: DailySchedule, index: number) => DailySchedule) {
    const key = scheduleSlotKey(target);
    return updateShownSchedule(shown, latest => {
        const index = latest.slots.findIndex(slot => scheduleSlotKey(slot) === key);
        return index < 0 ? null : change(latest, index);
    });
}
