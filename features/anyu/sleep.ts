import { isRealCharReply } from "../../utils/amsg2ExpireGuard";
import { nowInTimeZone, resolveCharTimeZone } from "../../utils/timezone";
import type { CharacterProfile,Message } from "../../types";

// Only a model-confirmed self wake can consume an interval. Never scan chat prose.
export function sleepGap(char:CharacterProfile,history:Message[],actions:Record<string,string>[],at:number) {
  const wake=actions.find(a=>a.事件==="休息" && a.主体==="角色本人" && a.状态==="已完成" &&
    (String(a.已醒)==="true" || (a.分类==="夜睡" && String(a.自然夜睡)==="true")));
  if(!wake || wake.实睡分钟!=null)return;
  const last=history.reduce<Message|undefined>((best,m)=>
    isRealCharReply(m) && m.timestamp<at && (!best || m.timestamp>best.timestamp) ? m : best,undefined);
  if(!last)return;
  const minutes=Math.floor((at-last.timestamp)/60000);
  const tz=resolveCharTimeZone(char);
  const start=nowInTimeZone(tz,new Date(last.timestamp)).getHours();
  const end=nowInTimeZone(tz,new Date(at)).getHours();
  if(wake.分类!=="夜睡" || minutes<180 || minutes>840 || !(start>=20||start<7) || end<4 || end>=16)return;
  return {start:last.timestamp,at,minutes:Math.min(540,minutes-30)};
}
