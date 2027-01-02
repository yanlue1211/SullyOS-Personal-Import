import {it,expect} from "vitest";
import {empty,familyDay,type Entry} from "./model";
import {supplementSongs} from "./plan";

const now="2027-01-02T14:00";
const song={title:"《晴天》",date:"2027-01-12",members:["a","b"]};
const plan={...empty(),members:["a","b","c"],months:["2027-01"]};
const busy:Entry={id:"x",title:"外地工作",members:["a"],kind:"工作",place:"杭州",state:"确定",start:"2027-01-12T09:00",end:"2027-01-12T20:00",arrival:"2027-01-11",back:"2027-01-13",notice:now};
it("已排月份只补新歌，合唱避开往返日期，不重排，不重复恢复取消项",()=>{
 const p={...plan,entries:[busy]};
 const result=supplementSongs("2027-01",p,[song,song],now,()=>0.97);
 expect(result.entries.length).toBe(1);
 const [e]=result.entries;
 expect(e.title).toBe("《晴天》短视频宣传拍摄");
 expect(e.members.sort()).toEqual(["a","b"]);
 expect(e.start>"2027-01-13T23:59"&&e.start<"2027-01-20"&&e.notice>=now).toBe(true);
 expect(p.entries).toEqual([busy]);
 for(const state of ["取消","确定"] as const){
  expect(supplementSongs("2027-01",{...p,entries:[{...e,state}]},[song],now).entries.length).toBe(0);
 }
});
it("跨月只补所选月，春节避让，个人物料可以关闭",()=>{
 const solo={...song,members:["a"],date:"2027-01-31"};
 const p={...plan,limits:{...plan.limits,个人物料:[0,0]}};
 const {entries}=supplementSongs("2027-02",p,[solo],now);
 expect(entries.length).toBe(1);
 expect(entries.every(e=>e.start.startsWith("2027-02")&&!familyDay(e.start.slice(0,10)))).toBe(true);
 const normal=supplementSongs("2027-01",plan,[{...solo,date:song.date}],now,()=>0.1);
 expect(normal.entries.length).toBe(2);
});
it("不占过去、无档期或名单外成员，提示原因",()=>{
 for(const r of [song,{...song,members:["unknown"]}]){
  const out=supplementSongs("2027-01",plan,[r],"2027-01-19T08:00");
  expect(out.entries.length).toBe(0);
  expect(out.warnings.length).toBe(1);
 }
});
