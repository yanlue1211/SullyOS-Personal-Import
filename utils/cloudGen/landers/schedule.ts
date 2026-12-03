import { DB } from '../../db';
import { getDailyScheduleForChar } from '../../dailySchedule';
import { getScheduleDateKey } from '../../scheduleTime';
import { isScheduleFeatureOn, landDailyScheduleResponse, type ScheduleCloudContext } from '../../scheduleGenerator';
import type { CloudGenLander } from '../types';
export const lander:CloudGenLander={async land(response,record){
 if(!record)return 'discarded';
 const ctx=record.context as ScheduleCloudContext;
 if(!ctx||typeof ctx.date!=='string')return 'discarded';
 const char=await DB.getCharacter(record.charId);
 if(!char||!isScheduleFeatureOn(char)||getScheduleDateKey(char)!==ctx.date)return 'discarded';
 const existing=await getDailyScheduleForChar(char);
 if(existing&&(!ctx.force||existing.generatedAt>ctx.requestedAt))return 'discarded';
 const schedule=await landDailyScheduleResponse(response,char,ctx);
 if(!schedule)return {failed:{code:'invalid-output',message:'日程未通过校验，原日程已保留'}};
 window.dispatchEvent(new CustomEvent('cloud-schedule-landed',{detail:{charId:char.id,schedule}}));
 return 'landed';
},open(record){window.dispatchEvent(new CustomEvent('active-msg-open',{detail:{charId:record.charId}}));}};
