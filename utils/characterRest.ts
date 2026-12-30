import { profile, minutes, span } from './restProfile';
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
  const pref=profile(c.restProfile);
  if(pref)return minutes(pref.riseFrom);
  const bio = c.systemPrompt || "";
  if (/作息规律|早睡早起|习惯早起|规律早起/.test(bio)) return 510;
  if (/晚睡晚起|夜猫子|习惯睡懒觉/.test(bio)) return 655;
  return /时代少年团|时代峰峻|男团|女团|爱豆|偶像歌手|艺人|\bidol\b/iu.test(bio)?640:0;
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
  const status=c.lifeStatus;
  const known=status && status.occurredAt<=at && status.occurredAt>=last && at-status.occurredAt<12*3600000 ? status : undefined;
  if(known && /刚醒|起床了|已醒|睡醒|还醒|失眠|睡不着|没睡|熬夜|通宵|游戏中|工作中/.test(known.text)){
    last=known.occurredAt;
    if(/刚醒|起床了|已醒|睡醒/.test(known.text))confirmedAwake=true;
  }
  const prev = nowInTimeZone(tz, new Date(last)),
    same = last > 0 && last <= at && getLocalDateKey(prev) === key;
  const lastMin = same ? prev.getHours() * 60 + prev.getMinutes() : -1;
  const late = !confirmedAwake && lastMin >= 60 && (lastMin <= 360 || continuedNight);
  const pref=profile(c.restProfile), base = habit(c);
  const slots = schedule?.date === key ? schedule.slots : [];
  const planned = slots.find(
    (s) => /起床|醒来|睡醒|晨起/.test(s.activity) && time(s) < 840,
  );
  // No biography or planned wake-up is needed to acknowledge a real morning reply.
  const morningReply = !late && lastMin >= 360 && lastMin < 900;
  if (!pref && !base && !late && !planned && !morningReply && !confirmedAwake) return null;
  const seed = Array.from(c.id + key).reduce(
    (h, v) => (31 * h + v.charCodeAt(0)) >>> 0,
    17,
  );
  const jitter = seed % (pref?span(pref.riseFrom,pref.riseTo)+1:46);
  const minute=local.getHours()*60+local.getMinutes();
  const bedEnd=pref?minutes(pref.bedTo):base>=630?210:120;
  const bed=bedEnd>=1080?bedEnd-1440:bedEnd;
  // An estimated bedtime is a fallback, never evidence of an earlier sleep.
  const nightSlot=slots.filter(x=>time(x)<=minute).at(-1);
  const upLate=nightSlot && /没睡|未睡|失眠|睡不着|熬夜|还醒|值班|通宵|还在玩|打游戏/.test(nightSlot.activity);
  // A conversation that ran through dawn may end in a catch-up sleep.
  // Fresh activity keeps it open; an hour of silence after a continuous night does not.
  const grace=continuedNight && lastMin>=360 ? 60 : 90;
  const active=last>0 && at>=last && at-last<grace*60000;
  const onset=Math.max(bed,late?lastMin+grace:bed,upLate && minute<240?240:0);
  const stillUp=minute<onset || (upLate && minute<Math.max(bed,240)) || active;

  const hard = slots.find(
    (s) => time(s) >= (fixed(s) ? 180 : 300) && time(s) < 900 && !flexible(s),
  );
  const limit = hard ? Math.max(0, time(hard) - 60) : pref?Math.min(1439,Math.max(840,minutes(pref.riseTo)+90)):840;
  const awake = !!stillUp || confirmedAwake || morningReply;
  const normal = Math.max(
    base || pref ? (base + jitter)%1440 : 0,
    planned ? time(planned) : 0,
  );
  const extra = Math.round(Math.max(0, fatigue - 35) * 1.45);
  const wake = awake && !stillUp
    ? Math.min(lastMin, normal || lastMin)
    : Math.min(
        limit,
        Math.max(normal, late ? lastMin + Math.round((pref?.hours??7.5)*60) + (pref?0:jitter) : 0) + extra,
      );
  const ready = Math.min(hard?time(hard):1439,wake + 15 + ((seed >>> 6) % 46));
  const stamp = (v: number) =>
    wallClockToTimestamp(key + "T" + clock(v) + ":00", tz);
  const wakeAt = stamp(wake),
    readyAt = stamp(ready);
  return {
    onset,
    wake,
    wakeAt,
    readyAt,
    awake,
    late,
    hard,
    day: key,
    midnight: stamp(0),
    sleepFrom: onset<0 ? stamp(0)+onset*60000 : stamp(onset),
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
  if (!p || p.awake || p.day !== s.date || !p.wake) return s;
  const replaced = s.slots.filter((x) => time(x) >= p.onset && time(x) < p.wake && flexible(x) && !/没睡|未睡|失眠|睡不着|熬夜|游戏/.test(x.activity));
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
async function latestActivity(id:string,at:number) {
  const {DB}=await import('./db');
  return (await DB.getRecentMessagesByCharId(id,80,true,m=>
    m.timestamp<=at && !m.metadata?.hidden && !m.metadata?.proactiveHint &&
    (m.type==='moments_card' && !!m.metadata?.momentsActivityParts ||
     m.role==='assistant' && (m.type==='vr_card' || !!m.groupId || (m.type==='text' && (m.metadata?.awayMessage || m.metadata?.amsgAwayMessage)) || !!getLastRealCharMessageAt([m]) ||
      ['date','call','companion'].includes(m.metadata?.source||''))),true,true).catch(()=>[]))[0];
}
export async function readRest(
  c: CharacterProfile,
  at: number,
  last?: number,
  schedule?: DailySchedule | null,
  activityChecked=false,
) {
  const tz = resolveCharTimeZone(c),
    local = nowInTimeZone(tz, new Date(at));
  if (local.getHours() >= 15 && !c.restProfile && schedule === undefined) return null;
  try {
    const { DB } = await import("./db");
    // Social activity is wake evidence only. Never change the private away timer.
    const activity = activityChecked ? undefined : await latestActivity(c.id,at);
    last=Math.max(last||0,activity?.timestamp||0);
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

function sleepingUntil(c:CharacterProfile,now:number,last=0){
  const status=c.lifeStatus;
  if(!status || status.occurredAt<last || status.occurredAt>now ||
      !/^(睡觉中|睡眠中|已入睡|熟睡中?|睡着了?|午睡中?|补觉中?|回笼觉中?)$/.test(status.text))return 0;
  const minutes=/午睡|补觉|回笼觉/.test(status.text)?90:(profile(c.restProfile)?.hours??7.5)*60;
  return status.occurredAt+minutes*60000;
}

// A single dated estimate expires by itself. Never turn a late night into a
// repeating quiet-hours preference or move a pending task on browser resume.
export async function cloudRest(c:CharacterProfile,now:number,last?:number){
  if(c.timeAwarenessEnabled===false)return;
  const latest=await latestActivity(c.id,now).catch(()=>undefined);
  last=Math.max(last||0,latest?.timestamp||0);
  const spoken=latest && latest.timestamp>=last ? await spokenSleep(c,latest,now) : undefined;
  const until=Math.max(sleepingUntil(c,now,last),spoken?.until??0);
  const p=await readRest(c,now,last,undefined,true);
  if(until>now)return {from:now,until:p?.hard?Math.min(until,p.wakeAt):until};
  if(p && p.readyAt>now && (!p.awake || p.sleepFrom>now)){
    return {from:p.sleepFrom,until:p.readyAt};
  }
  if(!habit(c)&&!c.restProfile)return;
  const tz=resolveCharTimeZone(c);
  const tomorrow=nowInTimeZone(tz,new Date(now));
  tomorrow.setDate(tomorrow.getDate()+1);
  const midnight=wallClockToTimestamp(getLocalDateKey(tomorrow)+'T00:00:00',tz);
  const next=await readRest(c,midnight,last,undefined,true);
  if(next && next.readyAt>next.sleepFrom){
    return {from:Math.max(next.sleepFrom,(last||0)+90*60000),until:next.readyAt};
  }
}

// A future intention can pause activity but never credits recovery.
export function plannedSleepMinutes(text: string, hour: number) {
  if(!text || text.length>180)return 0;
  const line = text.trim().replace(/[。！!~～…，,、.]+$/u, "")
    .replace(/^(?:那|好啦|好了|晚安|宝贝|宝宝)[，,。\s]*/u,"")
    .replace(/(?:[，,。\s]*(?:晚安|明天见|明天聊|明早见|好梦)[啊啦哦呀~～！!]*)+$/u,"")
    .replace(/^(?:先睡了|睡了|睡觉了|去睡了|睡啦|睡觉啦|去睡觉了|睡咯|睡了哈)$/u, m=>"我"+m);
  if (/才怪|骗你的|开玩笑|睡不着|没睡|不睡|不去睡|睡不成|睡不了|如果|要是|[?？]/.test(line)) return 0;
  const intent = line.match(/^(?:我(?:先|再|现在|也|要)?(?:去)?(?:睡觉|午睡|补觉|睡|眯)|睡个回笼觉)/);
  if (!intent || /昨天|昨晚|刚才|之前/.test(line.slice(0,intent.index))) return 0;
  const tail = line.slice(intent.index! + intent[0].length).trim();
  if (/^(?:一会儿?|一下|个觉)?[了啦咯啊哦哈吧]*(?:[，, ]*晚安)?$/.test(tail))
    return /午睡|回笼觉|眯|一会|一下/.test(line) ? 90 : hour >= 20 || hour < 6 ? 450 : 90;
  const duration = normalizeSleepDuration(tail).match(/^(\d+(?:\.\d+)?)个?(小时|分钟)(?:(\d+)分(?:钟)?)?(?:后|再|就|吧|哈|哦|$|[，,])/);
  if (!duration) return 0;
  const minutes = Number(duration[1]) * (duration[2] === "小时" ? 60 : 1) + Number(duration[3] || 0);
  return minutes <= 840 ? minutes : 0;
}

// Look back only through the sign-off burst. A real later turn ends it.
async function spokenSleep(c:CharacterProfile,latest:import('../types').Message,at:number){
  if(at-latest.timestamp>16*3600000)return;
  const isChat=(m:import('../types').Message)=>!!getLastRealCharMessageAt([m]) ||
    (m.role==='assistant' && !m.groupId && m.type==='text' &&
      (m.metadata?.amsgAwayMessage || m.metadata?.awayMessage) && !m.metadata?.hidden);
  if(!isChat(latest))return;
  const trailing=(m:import('../types').Message)=>m.type==='emoji' ||
    /^(?:晚安|好梦|明天见|明天聊|明早见|晚安宝宝|宝宝晚安|晚安宝贝|宝贝晚安|爱你|亲亲|嗯嗯?)[啊呀啦哦哈。！!~～…\s\p{Extended_Pictographic}\uFE0F]*$/u.test(m.content.trim());
  let reply=latest;
  if(trailing(reply)){
    const {DB}=await import('./db');
    const previous=(await DB.getRecentMessagesByCharId(c.id,16,true,m=>
      m.timestamp<=latest.timestamp && isChat(m) && !trailing(m),false,true).catch(()=>[]))[0];
    if(!previous||latest.timestamp-previous.timestamp>10*60000)return;
    reply=previous;
  }
  const status=c.lifeStatus;
  if(status && status.occurredAt>reply.timestamp && status.occurredAt<=at &&
    /刚醒|睡醒|起床了|失眠|睡不着|没睡|还醒/.test(status.text))return;
  const hour=nowInTimeZone(resolveCharTimeZone(c),new Date(reply.timestamp)).getHours();
  const duration=plannedSleepMinutes(reply.content,hour);
  if(!duration)return;
  const night=duration===450 && !/小时|分钟/.test(reply.content);
  const until=reply.timestamp+(night?(profile(c.restProfile)?.hours??7.5)*60:duration)*60000;
  if(until>at)return {from:reply.timestamp,until};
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
  const sleeping = slot && !/计划|预计|打算|没睡|失眠|睡不着|睡醒|醒来|起床|睡前/.test(slot.activity)
    && /睡觉|入睡|睡眠|午睡|午觉|回笼觉|补觉|小睡|就寝|睡懒觉/.test(slot.activity);
  const activity=await latestActivity(c.id,at);
  const last=activity?.timestamp;
  if(sleepingUntil(c,at,last)>at && !(slot && fixed(slot) && minute-time(slot)<(at-c.lifeStatus!.occurredAt)/60000))return true;
  const age = last ? (at-last)/60000 : Infinity;
  const spoken=activity && await spokenSleep(c,activity,at);
  if(spoken){
    const changed=slot && minute-time(slot)<(at-spoken.from)/60000 &&
      (fixed(slot) || /起床|醒来|睡醒/.test(slot.activity));
    if(!changed)return true;
  }
  // A scheduled night is an estimate. Only bounded daytime breaks have a
  // dedicated pause, and a newer waking signal ends it immediately.
  const slotAge=slot?minute-time(slot):Infinity;
  const wokeAfterSlot=c.lifeStatus && /刚醒|睡醒|起床了|失眠|睡不着|没睡|还醒/.test(c.lifeStatus.text)
    && c.lifeStatus.occurredAt<=at && at-c.lifeStatus.occurredAt<=slotAge*60000;
  if(sleeping && !wokeAfterSlot && slotAge<age && slotAge<120 &&
    (/午睡|午觉|回笼觉|补觉|小睡/.test(slot.activity) || (minute>=600 && minute<1080)))return true;
  if (minute >= 900 && !c.restProfile) return false;
  const plan = await readRest(c, at, last ?? undefined, schedule,true);
  return !!plan && !plan.awake && at < plan.readyAt;
}

/** Only a new sign-off during the in-flight request invalidates its stale reply. */
export async function signedOffSince(c:CharacterProfile, start:number){
  if(c.timeAwarenessEnabled===false)return false;
  const now=Date.now(), m=await latestActivity(c.id,now);
  if((c.lifeStatus?.occurredAt??0)>=start && sleepingUntil(c,now,m?.timestamp)>now)return true;
  return !!m && m.timestamp>=start && ((await spokenSleep(c,m,now))?.from??0)>=start;
}
