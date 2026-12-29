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
