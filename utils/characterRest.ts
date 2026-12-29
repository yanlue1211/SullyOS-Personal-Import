import type { CharacterProfile, DailySchedule, ScheduleSlot } from "../types";
import {
  nowInTimeZone,
  resolveCharTimeZone,
  wallClockToTimestamp,
} from "./timezone";
import { getLocalDateKey } from "./localDate";
import { isScheduleFeatureOn } from "./scheduleFeature";
import {
  parseQuietClockMinutes,
  isQuietClockMinute,
  type AwayMessageQuietHours,
} from "./awayMessageQuietHours";
import { getLastRealCharMessageAt } from "./amsg2ExpireGuard";
import { fatigueAt, normalizeSleepDuration } from "../features/anyu/rhythm";
import { key } from "../features/anyu/rollback";

const clock = (m: number) =>
  [Math.floor(m / 60), m % 60].map((n) => String(n).padStart(2, "0")).join(":");
const time = (s: ScheduleSlot) => parseQuietClockMinutes(s.startTime) ?? 1440;
const fixed = (s: ScheduleSlot) =>
  /航班|飞机|机场|高铁|火车|出发|赶车|开工|上班|上课|拍摄|工作|通告|集合|考试|约好|有约|见面|约会|彩排|集训|录制|录音|排练|演出|妆发|会议|就诊|复查|约定|预约|接机|叫醒/.test(
    s.activity + " " + (s.description || ""),
  );
const flexible = (s: ScheduleSlot) =>
  !fixed(s) &&
  /起床|醒|晨|早餐|早饭|洗漱|赖床|补觉|休息|健身|自由|散步|自主|游戏|闲逛|看电影|早午餐|睡眠|睡觉|睡懒觉/.test(
    s.activity,
  );
export { contactRule } from "./contactRule";
export function habit(c: CharacterProfile) {
  const bio = c.systemPrompt || "";
  if (/作息规律|早睡早起|习惯早起|规律早起/.test(bio)) return 510;
  if (/晚睡晚起|夜猫子|习惯睡懒觉/.test(bio)) return 655;
  if (c.name === "马嘉祺") return 530;
  if (c.name === "丁程鑫") return 590;
  return /时代少年团|时代峰峻|男团|女团|爱豆|偶像歌手|艺人|\bidol\b/iu.test(
    bio,
  ) || /^(宋亚轩|刘耀文|张真源|严浩翔|贺峻霖)$/.test(c.name)
    ? 640
    : 0;
}
export function planRest(
  c: CharacterProfile,
  at: number,
  last: number,
  schedule: DailySchedule | null,
  fatigue = 0,
  continuedNight = false,
  confirmedAwake = false,
) {
  const tz = resolveCharTimeZone(c),
    local = nowInTimeZone(tz, new Date(at)),
    key = getLocalDateKey(local);
  const prev = nowInTimeZone(tz, new Date(last)),
    same = last > 0 && last <= at && getLocalDateKey(prev) === key;
  const lastMin = same ? prev.getHours() * 60 + prev.getMinutes() : -1;
  const late = !confirmedAwake && lastMin >= 60 && (lastMin <= 360 || continuedNight);
  const base = habit(c);
  const slots = schedule?.date === key ? schedule.slots : [];
  const planned = slots.find(
    (s) => /起床|醒来|睡醒|晨起/.test(s.activity) && time(s) < 840,
  );
  if (!base && !late && !planned) return null;
  const seed = Array.from(c.id + key).reduce(
    (h, v) => (31 * h + v.charCodeAt(0)) >>> 0,
    17,
  );
  const jitter = seed % 46;
  const hard = slots.find(
    (s) => time(s) >= (fixed(s) ? 180 : 300) && time(s) < 900 && !flexible(s),
  );
  const limit = hard ? Math.max(0, time(hard) - 60) : 840;
  const awake = !late && (confirmedAwake || lastMin >= 360) && lastMin < 900;
  const normal = Math.max(
    base ? base + jitter : 0,
    planned ? time(planned) : 0,
  );
  const extra = Math.round(Math.max(0, fatigue - 35) * 1.45);
  const wake = awake
    ? Math.min(lastMin, normal || lastMin)
    : Math.min(
        limit,
        Math.max(normal, late ? lastMin + 450 + jitter : 0) + extra,
      );
  const ready = wake + 15 + ((seed >>> 6) % 46);
  const stamp = (v: number) =>
    wallClockToTimestamp(key + "T" + clock(v) + ":00", tz);
  const wakeAt = stamp(wake),
    readyAt = stamp(ready);
  return {
    wake,
    wakeAt,
    readyAt,
    awake,
    late,
    hard,
    day: key,
    midnight: stamp(0),
  };
}
// Only merge overlapping quiet periods on the user's clock. Never shorten an
// existing window, bridge a daytime gap or mutate the saved user preference.
export function sleepWindow(
  q: AwayMessageQuietHours | undefined,
  p: ReturnType<typeof planRest>,
  now: number,
) {
  if (
    !p ||
    p.awake ||
    !Number.isFinite(p.readyAt) ||
    p.readyAt <= now ||
    p.readyAt - now > 15 * 3600000
  )
    return q;
  const end = new Date(p.readyAt),
    endMin = end.getHours() * 60 + end.getMinutes();
  const start = new Date(p.midnight),
    begin = start.getHours() * 60 + start.getMinutes();
  if (!q?.enabled)
    return { enabled: true, startTime: clock(begin), endTime: clock(endMin) };
  const a = parseQuietClockMinutes(q.startTime),
    z = parseQuietClockMinutes(q.endTime);
  if (
    a == null ||
    z == null ||
    a === z ||
    isQuietClockMinute((endMin + 1439) % 1440, a, z)
  )
    return q;
  if (!isQuietClockMinute((z + 1439) % 1440, begin, endMin) && z !== begin)
    return q;
  if ((endMin - a + 1440) % 1440 <= (z - a + 1440) % 1440) return q;
  return { ...q, endTime: clock(endMin) };
}
export function restedSchedule(
  s: DailySchedule,
  p: ReturnType<typeof planRest>,
) {
  if (!p || p.day !== s.date || !p.wake) return s;
  const replaced = s.slots.filter((x) => time(x) < p.wake && flexible(x));
  if (!replaced.length) return s;
  const first = replaced[0];
  const slots: ScheduleSlot[] = s.slots.filter((x) => !replaced.includes(x));
  slots.push({
    startTime: first.startTime,
    activity: "睡觉",
    description: "仍在休息，醒后再安排自由活动",
    emoji: "🌙",
  });
  if (!slots.some((x) => Math.abs(time(x) - p.wake) < 15))
    slots.push({
      startTime: clock(p.wake),
      activity: "自然醒与洗漱",
      emoji: "☀️",
    });
  const flowNarrative = { ...s.flowNarrative };
  for (const x of replaced) delete flowNarrative[x.startTime];
  delete flowNarrative.morning;
  return {
    ...s,
    flowNarrative,
    slots: slots.sort((a, b) => time(a) - time(b)),
  };
}
export async function readRest(
  c: CharacterProfile,
  at: number,
  last?: number,
  schedule?: DailySchedule | null,
) {
  const tz = resolveCharTimeZone(c),
    local = nowInTimeZone(tz, new Date(at));
  if (local.getHours() >= 15 && schedule === undefined) return null;
  try {
    const { DB } = await import("./db");
    if (last == null) {
      const rows = await DB.getRecentMessagesByCharId(c.id, 60, true).catch(
        () => [],
      );
      last = getLastRealCharMessageAt(rows) ?? 0;
      for (const m of rows)
        if (
          m.role === "assistant" &&
          ["date", "call", "companion", "story_theater_memory"].includes(
            m.metadata?.source || "",
          ) &&
          !m.metadata?.hidden
        )
          last = Math.max(last, m.timestamp);
    }
    if(!last){
      const fallback=await DB.getRecentMessagesByCharId(c.id,500,true,m=>!!getLastRealCharMessageAt([m])).catch(()=>[]);
      last=getLastRealCharMessageAt(fallback)??0;
    }
    if (schedule === undefined && isScheduleFeatureOn(c))
      schedule = await DB.getDailySchedule(c.id, getLocalDateKey(local)).catch(
        () => null,
      );
    let continued=false,confirmedAwake=false;
    if(last && local.getHours()<15){
      const prev=nowInTimeZone(tz,new Date(last));
      if(prev.getHours()>=4 && prev.getHours()<9 && getLocalDateKey(prev)===getLocalDateKey(local)){
        const rows=await DB.getRecentMessagesByCharId(c.id,120,true).catch(()=>[]);
        let cursor=last;
        for(const row of rows.slice().reverse()){
          if(row.timestamp>cursor || !getLastRealCharMessageAt([row]))continue;
          if(cursor-row.timestamp>90*60000)break;
          if(/起床了|刚醒|睡醒了|早安|早上好/.test(row.content) && !/没醒|没起床|没睡|晚安|通宵/.test(row.content)){confirmedAwake=true;break;}
          cursor=row.timestamp;
          if(nowInTimeZone(tz,new Date(cursor)).getHours()<6)continued=true;
        }
      }
    }
    if (!planRest(c, at, last, schedule ?? null,0,continued,confirmedAwake)) return null;
    let f = 0;
    try {
      const raw = await DB.getAsset(key(c.id));
      if (raw) {
        const b = JSON.parse(raw);
        if (b.enabled)
          f = fatigueAt(b, last && at - last < 12 * 3600000 ? last : at);
      }
    } catch {}
    return planRest(c, at, last, schedule ?? null, f,continued,confirmedAwake);
  } catch {
    return planRest(c, at, last || 0, schedule ?? null);
  }
}
export async function forDisplay(
  char: CharacterProfile,
  schedule: DailySchedule | null,
) {
  if (!schedule || char.timeAwarenessEnabled === false) return schedule;
  return restedSchedule(
    schedule,
    await readRest(char, Date.now(), undefined, schedule),
  );
}

// The deployed Worker already enforces one repeating quiet interval per owner.
// Send a fresh projection with each fire pack; the saved preference is untouched.
export async function cloudQuiet(
  c: CharacterProfile,
  now: number,
  last: number | undefined,
) {
  const q = c.awayMessage?.quietHours;
  if (!c.awayMessage?.enabled) return q;
  let p = await readRest(c, now, last);
  if (!p || p.awake || now >= p.readyAt) {
    if (!habit(c)) return q;
    const tz = resolveCharTimeZone(c);
    const tomorrow = nowInTimeZone(tz, new Date(now));
    tomorrow.setDate(tomorrow.getDate() + 1);
    const midnight = wallClockToTimestamp(
      getLocalDateKey(tomorrow) + "T00:00:00",
      tz,
    );
    p = await readRest(c, midnight, 0);
    return sleepWindow(q, p, midnight);
  }
  return sleepWindow(q, p, now);
}

// A future intention can pause activity but never credits recovery.
export function plannedSleepMinutes(text: string, hour: number) {
  const line = text.trim().replace(/[。！!~～…]+$/u, "");
  if (/才怪|骗你的|开玩笑|睡不着|没睡|不睡|不去睡|睡不成|睡不了|如果|要是|[?？]/.test(line)) return 0;
  const intent = line.match(/我(?:先|再)?(?:去)?(?:睡觉|午睡|补觉|睡|眯)|睡个回笼觉/);
  if (!intent || /昨天|昨晚|刚才|之前/.test(line.slice(0,intent.index))) return 0;
  const tail = line.slice(intent.index! + intent[0].length).trim();
  if (/^(?:一会儿?|一下|个觉)?[了啦咯啊哦哈吧]*(?:[，, ]*晚安)?$/.test(tail))
    return hour >= 20 || hour < 4 ? 450 : 90;
  const duration = normalizeSleepDuration(tail).match(/^(\d+(?:\.\d+)?)个?(小时|分钟)(?:(\d+)分(?:钟)?)?(?:后|再|就|吧|哈|哦|$|[，,])/);
  if (!duration) return 0;
  const minutes = Number(duration[1]) * (duration[2] === "小时" ? 60 : 1) + Number(duration[3] || 0);
  return minutes <= 840 ? minutes : 0;
}

// 自主活动与主动消息共用同一个起床窗口。这里只读，不写病程或日程。
export async function restingForActivity(c: CharacterProfile, at: number, customWindow = false) {
  if (c.timeAwarenessEnabled === false) return false;
  const { DB } = await import("./db");
  const local = nowInTimeZone(resolveCharTimeZone(c), new Date(at));
  const minute = local.getHours() * 60 + local.getMinutes();
  const schedule = isScheduleFeatureOn(c)
    ? await DB.getDailySchedule(c.id, getLocalDateKey(local)).catch(() => null)
    : null;
  const slot = schedule?.slots.filter(s => time(s) <= minute)
    .sort((a, b) => time(b) - time(a))[0];
  const sleeping = slot && !/睡醒|醒来|起床|睡前/.test(slot.activity)
    && /睡觉|入睡|睡眠|午睡|午觉|回笼觉|补觉|小睡|就寝|睡懒觉/.test(slot.activity);
  const rows = await DB.getRecentMessagesByCharId(c.id, 60, true, m => !!getLastRealCharMessageAt([m])).catch(() => []);
  const last = getLastRealCharMessageAt(rows);
  const reply = rows.find(m => m.timestamp === last && getLastRealCharMessageAt([m]));
  const age = last ? (at - last) / 60000 : Infinity;
  // 角色自己明确去睡时才兜底，用户的“晚安”和系统卡片都不算。
  if (reply && age >= 0) {
    const hour = nowInTimeZone(resolveCharTimeZone(c), new Date(reply.timestamp)).getHours();
    const planned = plannedSleepMinutes(reply.content, hour);
    const changed = slot && minute - time(slot) < age && (!flexible(slot) || /起床|醒来|睡醒/.test(slot.activity));
    if (age < planned && !changed) return true;
  }
  if (sleeping && minute - time(slot) < age &&
      (minute < 360 || time(slot) >= 1200 || minute - time(slot) < 120)) return true;
  if (customWindow || minute >= 900) return false;
  const plan = await readRest(c, at, last ?? undefined, schedule);
  return !!plan && !plan.awake && at < plan.readyAt;
}
