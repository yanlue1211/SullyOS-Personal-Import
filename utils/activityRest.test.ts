import { expect, it, vi } from "vitest";
import { DB } from "./db";
import { restingForActivity } from "./characterRest";
import { runVRSession, type VRSessionDeps } from "./vrWorld/runSession";
import type { CharacterProfile } from "../types";

const at = (t:string) => Date.parse("2026-12-29T"+t+":00+08:00");
const char = {id:"resting-ding",name:"丁程鑫",customTimezoneEnabled:true,customTimezone:"Asia/Shanghai",
  vrState:{enabled:true,activityMode:"scheduled",intervalMinutes:30}} as CharacterProfile;

it("凌晨四点才结束，早八彼方跳过，手动仍可进到 API 配置检查",async()=>{
  await DB.saveMessage({charId:char.id,role:"assistant",type:"text",content:"回家了",timestamp:at("04:00")} as any);
  const now = vi.spyOn(Date,"now").mockReturnValue(at("08:00"));
  try {
    const deps = {char,apiConfig:{baseUrl:""}} as VRSessionDeps;
    expect((await runVRSession(deps)).reason).toBe("resting");
    expect((await runVRSession({...deps,manual:true})).reason).toBe("no-api");
    expect(await restingForActivity(char,at("14:55"))).toBe(false);
  } finally { now.mockRestore(); }
});

it("按角色当地时间午睡，下一项日程恢复，回笼觉后自己发消息解除",async()=>{
  const c = {...char,id:"nap",scheduleFeatureEnabled:true};
  await DB.saveDailySchedule({id:"nap_2026-12-29",charId:c.id,date:"2026-12-29",slots:[
    {startTime:"15:00",activity:"午睡"},{startTime:"15:40",activity:"自由活动"}]} as any);
  expect(await restingForActivity(c,at("15:20"))).toBe(true);
  expect(await restingForActivity(c,at("15:40"))).toBe(false);
  await DB.saveMessage({charId:c.id,role:"assistant",type:"text",content:"我再睡一会",timestamp:at("16:00")} as any);
  expect(await restingForActivity(c,at("16:10"))).toBe(true);
  await DB.saveMessage({charId:c.id,role:"assistant",type:"text",content:"睡醒了",timestamp:at("16:15")} as any);
  expect(await restingForActivity(c,at("16:16"))).toBe(false);
});

it("汇报睡眠和反话不触发休息，明确补觉两小时按时结束",async()=>{
  const c={...char,id:"duration"};
  for(const content of ["我睡了八小时","我去睡觉才怪","我睡了半小时刚醒","我睡不着","我睡醒了"]){
    await DB.saveMessage({charId:c.id,role:"assistant",type:"text",content,timestamp:at("13:00")} as any);
    expect(await restingForActivity(c,at("13:05")),content).toBe(false);
  }
  await DB.saveMessage({charId:c.id,role:"assistant",type:"text",content:"我再睡两个小时",timestamp:at("13:10")} as any);
  expect(await restingForActivity(c,at("15:09"))).toBe(true);
  expect(await restingForActivity(c,at("15:10"))).toBe(false);
});

it('跨日未睡、凌晨游戏和角色习惯不覆盖原日程',async()=>{
 const {exampleRest,restPatch}=await import('./restProfile');
 const {readRest,restedSchedule,cloudRest}=await import('./characterRest');
 const pref={...exampleRest,bedFrom:'02:00',bedTo:'04:00',riseFrom:'10:30',riseTo:'12:30'};
 const c={...char,id:'still-awake',restProfile:pref,scheduleFeatureEnabled:true};
 const schedule={id:'sa',charId:c.id,date:'2026-12-29',slots:[{activity:'洗完澡还没睡着',startTime:'00:00'},{activity:'自然醒',startTime:'10:40'}]} as any;
 await DB.saveDailySchedule(schedule);
 expect(await restingForActivity(c,at('01:37'))).toBe(false);
 expect((await cloudRest(c,at('01:37')))?.from).toBeGreaterThan(at('01:37'));
 await DB.saveMessage({charId:c.id,role:'assistant',type:'text',content:'还在打游戏',timestamp:at('04:30')} as any);
 expect(await restingForActivity(c,at('05:10'))).toBe(false);
 expect(await restingForActivity(c,at('08:00'))).toBe(true);
 expect(restedSchedule(schedule,await readRest(c,at('08:00'))).slots[0].activity).toBe('洗完澡还没睡着');
 expect(restPatch({...c,customTimezoneEnabled:false,awayMessage:{enabled:true,quietHours:{enabled:true,startTime:'02:00',endTime:'11:00'}}},pref).awayMessage).toMatchObject({enabled:true,followRest:true,quietHours:{enabled:true,startTime:'04:00',endTime:'10:30'}});
});
it('已确认的扭伤允许附带排除骨折或担忧，假设仍丢弃',async()=>{
 const {pendingEvent}=await import('../features/anyu/management');
 const run=(依据:string,详情:string)=>pendingEvent({enabled:true,auto:true,cases:[],events:[]} as any,
 {事件:'突发记录',主体:'角色本人',状态:'已完成',时段:'当次',病项:'脚踝扭伤',依据,详情},1,Date.now());
 expect(run('刚扭伤脚踝','检查没骨折')).toBeTruthy();
 expect(run('刚扭伤脚踝','担心明天上不了台')).toBeTruthy();
 expect(run('如果脚踝扭伤','担心明天上不了台')).toBeUndefined();
});

it('通宵仍活跃时保留清醒，断开一小时可补觉，明确睡醒优先',async()=>{
 const {planRest}=await import('./characterRest');
 const c={...char,name:'普通角色'};
 expect(planRest(c,at('07:15'),at('07:00'),null,0,true)?.awake).toBe(true);
 expect(planRest(c,at('08:00'),at('07:00'),null,0,true)?.awake).toBe(false);
 expect(planRest(c,at('08:00'),at('07:00'),null,0,true,true)?.awake).toBe(true);
 expect(planRest(c,at('08:15'),at('08:05'),null)?.awake).toBe(true);
});

it('晚上写了睡觉也允许临时改变主意，新的睡醒状态结束午休',async()=>{
 const c={...char,id:'soft-night',scheduleFeatureEnabled:true};
 await DB.saveDailySchedule({id:'soft-night_2026-12-29',charId:c.id,date:'2026-12-29',slots:[
   {startTime:'15:00',activity:'午睡'},{startTime:'22:00',activity:'睡觉'}]} as any);
 expect(await restingForActivity(c,at('22:20'))).toBe(false);
 expect(await restingForActivity({...c,lifeStatus:{text:'刚醒',source:'chat',updatedAt:at('15:05'),occurredAt:at('15:05')}},at('15:10'))).toBe(false);
});

it('夜里明确去睡，收尾表情和晚安不唤醒；彼方、云端也读同一个信号',async()=>{
 const {cloudRest,plannedSleepMinutes}=await import('./characterRest');
 const {personalRest}=await import('./restAssessment');
 const c={...char,id:'signoff',name:'宋亚轩',restProfile:personalRest('宋亚轩'),scheduleFeatureEnabled:true};
 for(const line of ['我睡了','睡了','我去睡觉了，晚安','那我先睡啦'])expect(plannedSleepMinutes(line,0),line).toBe(450);
 for(const line of ['他跟我说我睡了','你睡了？','我睡了八小时','我还没睡','我睡不着','等我睡了','晚安'])expect(plannedSleepMinutes(line,0),line).toBe(0);
 await DB.saveDailySchedule({id:'signoff_2026-12-29',charId:c.id,date:'2026-12-29',slots:[{startTime:'01:00',activity:'刷手机'}]} as any);
 const say=(content:string,t:string,type='text',role='assistant')=>DB.saveMessage({charId:c.id,role,type,content,timestamp:at(t)} as any);
 await say('我先睡了','00:00');await say('晚安','00:01');await say('亲亲','00:02','emoji');await say('在吗','03:29','text','user');
 const now=vi.spyOn(Date,'now').mockReturnValue(at('03:30'));
 try{
   expect(await restingForActivity(c,at('03:30'))).toBe(true);
   expect(await cloudRest(c,at('03:30'))).toMatchObject({from:at('03:30'),until:at('09:00')});
   expect((await runVRSession({char:c,apiConfig:{baseUrl:''}} as VRSessionDeps)).reason).toBe('resting');
   await say('翻来覆去睡不着','03:31');
   expect(await restingForActivity(c,at('03:32'))).toBe(false);
 }finally{now.mockRestore();}
});
