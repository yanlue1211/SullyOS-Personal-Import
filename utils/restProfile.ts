import type { CharacterProfile } from '../types';
import { nowInTimeZone, resolveCharTimeZone, wallClockToTimestamp } from './timezone';
import { getLocalDateKey } from './localDate';

export interface RestProfile {
  bedFrom:string; bedTo:string; riseFrom:string; riseTo:string;
  hours:number; late:string; snooze:string; nap:string; note:string;
}
export const exampleRest:RestProfile = {bedFrom:'23:00',bedTo:'01:00',riseFrom:'07:00',riseTo:'09:00',hours:8,late:'偶尔',snooze:'偶尔',nap:'偶尔',note:''};
export const minutes=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3));
export const span=(a:string,b:string)=>(minutes(b)-minutes(a)+1440)%1440;
export function profile(x:unknown):RestProfile|undefined {
  const p=x as RestProfile;
  if(!p||![p.bedFrom,p.bedTo,p.riseFrom,p.riseTo].every(t=>typeof t==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
    ||span(p.bedFrom,p.bedTo)>720||span(p.riseFrom,p.riseTo)>720||
    !Number.isFinite(p.hours)||p.hours<1||p.hours>16)return;
  const clean=(s:string,n=32)=>typeof s==='string'?s.trim().slice(0,n):'';
  return {bedFrom:p.bedFrom,bedTo:p.bedTo,riseFrom:p.riseFrom,riseTo:p.riseTo,hours:p.hours,
    late:clean(p.late),snooze:clean(p.snooze),nap:clean(p.nap),note:clean(p.note,360)};
}
export function restText(c:CharacterProfile){
  const p=profile(c.restProfile);
  return p?'\n【生活作息参考】无通告和约定的自由日通常 '+p.bedFrom+'～'+p.bedTo+' 入睡，'+p.riseFrom+'～'+p.riseTo+' 起床，自然睡眠约 '+p.hours+' 小时。熬夜 '+p.late+'，赖床 '+p.snooze+'，午睡 '+p.nap+'。'+p.note+
    ' 自然醒指真正起床，关闹钟、短暂醒来或回消息后仍可继续睡，休息日不按工作日强排早起。结合实际活动、心情、疲劳和次日安排自主判断睡醒。可早睡、失眠、熬夜、补觉。预计时间不代表已睡或已醒，跨零点可以继续活动。有工作按交通、妆发和集合时间提前起床，即使前夜晚睡也履行安排，之后可补觉。\n':'';
}
export function localQuiet(value:unknown){
  const p=profile(value);
  if(!p)return;
  const duration=span(p.bedTo,p.riseFrom);
  if(duration>0 && duration<=960)return {start:p.bedTo,end:p.riseFrom};
}
// Quiet hours are stored on the phone clock. Never turn overlapping ranges into all-day silence.
export function suggestedQuiet(c:CharacterProfile, now=Date.now()){
  const p=profile(c.restProfile);
  if(!p||!localQuiet(p))return;
  const tz=resolveCharTimeZone(c), key=getLocalDateKey(nowInTimeZone(tz,new Date(now)));
  const local=(v:string)=>{
    const d=new Date(wallClockToTimestamp(key+'T'+v+':00',tz));
    return [d.getHours(),d.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':');
  };
  const startTime=local(p.bedTo),endTime=local(p.riseFrom);
  if(startTime!==endTime)return {enabled:true,startTime,endTime};
}
export function restPatch(c:CharacterProfile,p:RestProfile|undefined):Partial<CharacterProfile>{
  const legacyGroupQuiet=c.legacyGroupQuiet!==undefined ? c.legacyGroupQuiet :
    (c.restRevision && localQuiet(c.restProfile)) || null;
  return {restProfile:p,legacyGroupQuiet,restRevision:Math.max(Date.now(),(c.restRevision||0)+1)};
}
