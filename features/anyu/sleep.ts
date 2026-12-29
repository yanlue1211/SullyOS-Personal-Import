import { isRealCharReply } from "../../utils/amsg2ExpireGuard";
import { nowInTimeZone, resolveCharTimeZone } from "../../utils/timezone";
import type { CharacterProfile,Message } from "../../types";
import { routine, sleepMinutes } from "./rhythm";
import { status, type Book } from "./model";

// A silence during work is not evidence of a nap. Estimate only after a real reply.
export function sleepGap(char:CharacterProfile,history:Message[],answer:string,at:number) {
  const last=history.reduce<Message|undefined>((best,m)=>
    isRealCharReply(m) && m.timestamp<at && (!best || m.timestamp>best.timestamp) ? m : best,undefined);
  if(!last || /没睡|没有睡|没休息|睡不着|没能入睡|没合眼|通宵|一夜未眠|还没醒|一直在忙|一直在排练|一直在工作|准备睡|接着睡|值夜班|没合过眼/.test(answer))return;
  const minutes=Math.floor((at-last.timestamp)/60000);
  if(minutes<10 || minutes>14*60)return;
  const tz=resolveCharTimeZone(char);
  const start=nowInTimeZone(tz,new Date(last.timestamp)).getHours();
  const end=nowInTimeZone(tz,new Date(at)).getHours();
  const night=(start>=20||start<7) && end>=4 && end<16 && minutes>=180;
  const bed=!/没睡|睡不着|刚睡醒/.test(last.content) && /晚安|我睡了|去睡|补觉|午睡|眯一会|回笼觉|先睡/.test(last.content);
  const woke=/睡醒|刚醒|刚起床|午觉醒|回笼觉醒|补觉醒/.test(answer);
  if(!night && !(minutes<=180 && (bed||woke)))return;
  if(!bed && !woke && /通宵|夜班|赶早班|出发去|起床了|已经起床|刚醒|早安|早上好/.test(last.content))return;
  return {start:last.timestamp,at,minutes:Math.min(night?540:150,minutes-(bed?0:night?30:5))};
}
export function estimatedRest(b:Book,gap:ReturnType<typeof sleepGap>) {
  if(!gap || !b.enabled || !b.auto || gap.start<(b.resumedAt||0))return;
  if(b.events.some(e=>e.at>gap.start && e.at<=gap.at &&
    (e.load || (["休息","居家休息"].includes(e.label) && sleepMinutes(e.detail)))))return;
  const c=b.cases.find(c=>!routine(c) && !c.paused && c.start<=gap.start && !status(b,c,gap.at).done);
  if(c)return {病项:c.name,事件:"休息",详情:"按作息估算，已醒，实睡"+gap.minutes+"分钟"};
}
