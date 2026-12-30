import {expect,it} from "vitest";
import {birthdayOf} from "../features/itinerary/birthdays";
import {empty,team,day,familyDay,type Plan,type Entry} from "../features/itinerary/model";
import {scheduleMonth} from "../features/itinerary/plan";

const members=team.map((_,i)=>"m"+i);
const roster=team.map((name,i)=>({id:members[i],name,systemPrompt:i===1?"简历".repeat(1000)+"\n出生日期：2002年2月24日":""}));
const plan:Plan={...empty(),members};
const run=(p:Plan,month="2027-01",now="2026-12-30T12:00")=>
  scheduleMonth(month,p,[],now,()=>0.5,true,roster);
const birthdays=(p:Plan,month?:string)=>run(p,month).entries.filter(e=>e.id.startsWith("birthday-"));
it("uses explicit profile labels past the import excerpt and rejects ambiguous dates",()=>{
  expect(birthdayOf(roster[1],plan)).toBe("02-24");
  expect(birthdayOf({...roster[1],systemPrompt:"生日：2.24\n生日：4月5日"},plan)).toBe("");
  expect(birthdayOf({...roster[1],systemPrompt:"出道日：11.23"},plan)).toBe("");
  expect(birthdayOf({...roster[1],systemPrompt:"2002-02-24出生"},plan)).toBe("02-24");
  expect(birthdayOf(roster[1],{...plan,birthdays:{m1:"03-03"}})).toBe("03-03");
});
it("reserves once for seven, respects travel and persists cancellation over a month boundary",()=>{
  const [e]=birthdays(plan);
  expect(e.members).toEqual(members);
  expect(day(e.start)>="2027-01-25").toBe(true);
  const trip:Entry={...e,id:"trip",members:["m3"],kind:"工作",title:"外务",place:"长沙"};
  const [changed]=birthdays({...plan,entries:[trip]});
  expect(day(changed.start)<day(e.start,-1)).toBe(true);
  const cancelled:Plan={...plan,entries:[{...e,state:"取消"}]};
  expect(birthdays(cancelled)).toHaveLength(0);
  expect(birthdays(cancelled,"2027-02")).toHaveLength(0);
});
it("finds a cross-year slot, avoids family days, and does not force missing members",()=>{
  const out=birthdays({...plan,birthdays:{m1:"01-15"}},"2026-12");
  expect(out).toHaveLength(1);
  expect(out[0].id).toBe("birthday-2027-m1");
  expect(birthdays({...plan,members:members.slice(1)})).toHaveLength(0);
  const show:Entry={...out[0],id:"show",title:"明确舞台",performance:"观众舞台",kind:"工作",
    start:"2027-02-06T19:00",end:"2027-02-06T21:00",notice:"2027-01-18T10:00"};
  const result=run({...plan,entries:[show]},"2027-02");
  expect(result.entries.some(e=>familyDay(day(e.start)))).toBe(false);
  expect(result.entries.some(e=>e.id.startsWith("birthday-"))).toBe(true);
});
it("respects a confirmed same-day arrival and flags a tight transfer only when unavoidable",()=>{
  const [e]=birthdays(plan);
  const trip:Entry={...e,id:"travel",members:["m4"],kind:"工作",title:"外务",place:"长沙",arrival:day(e.start)};
  expect(day(birthdays({...plan,entries:[trip]})[0].start)).toBe(day(e.start,-1));
  const only=run({...plan,entries:[{...trip,arrival:undefined}]},"2027-01","2027-01-29T20:00");
  expect(only.warnings.join()).toContain("紧邻异地行程");
  expect(only.entries.find(x=>x.id===e.id)?.start).toBe("2027-01-30T14:00");
});
