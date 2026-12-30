import { expect, it, vi } from "vitest";
import {
  day,
  check,
  clock,
  empty,
  conflicts,
  calendarContext,
  KEY,
  unique, decode, seesEntry, transfers, monthReset, unknownTime,
  type Entry,
} from "../features/itinerary/model";
import { simulate, parseMonth } from "../features/itinerary/plan";
import { readPlan, savePlan } from "../features/itinerary/store";
import { isPersonalTextAsset, exportActivityTextAsset } from "./activityBackup";
import { importMonth } from "../features/itinerary/import";
import { DB } from "./db";
import { safeFetchJson } from "./safeApi";
vi.mock("./safeApi", async (original) => ({
  ...(await original<any>()),
  safeFetchJson: vi.fn(),
}));
const members = ["a", "b", "c", "d", "e", "f", "g"];
const base: Entry = {
  id: "1",
  title: "跨年录制",
  start: "2026-12-27T11:00",
  end: "2026-12-27T18:00",
  state: "确定",
  kind: "工作",
  notice: "2026-12-20T15:00",
  members,
  place: "长沙",
};
it("北京时间跨年，取消与播出不占用，档期冲突不改写", () => {
  expect(clock(Date.parse("2026-12-31T16:00Z"))).toBe("2027-01-01T00:00");
  expect(day("2027-01-01", -1)).toBe("2026-12-31");
  const x = { ...base, id: "2" };
  expect(conflicts(base, [x])).toEqual([x]);
  expect(
    conflicts(base, [
      { ...x, state: "取消" },
      { ...x, kind: "播出" },
    ]),
  ).toEqual([]);
  expect(unique([x, base])).toHaveLength(1);
  expect(() => check({ ...x, start: "2026-02-30T10:00" })).toThrow();
});
it("仅给知情成员，私约不入共享上下文，出行后回京", () => {
  const p = {
    ...empty(),
    members,
    entries: [{ ...base, kind: "私人" as const, members: ["a"], arrival:"2026-12-26",back:"2026-12-28" }],
  };
  expect(calendarContext(p, "a", false, "2026-12-19T20:00")).not.toContain(
    "跨年录制",
  );
  expect(calendarContext(p, "a", false, "2026-12-26T20:00")).toContain(
    "前往长沙",
  );
  expect(calendarContext(p, "a", true, "2026-12-27T12:00")).not.toContain(
    "跨年录制",
  );
  expect(calendarContext(p, "b", false, "2026-12-27T12:00")).not.toContain(
    "长沙",
  );
  expect(calendarContext(p, "a", false, "2026-12-31T12:00")).toContain(
    "预计所在地 北京",
  );
});
it("整月排程不占交通和已有工作，不回填过去，不重复占人", () => {
  const p = { ...empty(), members, entries: [{...base,arrival:"2026-12-26",back:"2026-12-28"}] };
  const work = simulate(
    "2026-12",
    p,
    [{ date: "2026-12-15", members: ["a"], title: "新歌" }],
    "2026-12-06T13:00",
    () => 0.45,
  );
  expect(work.some((e) => e.title.includes("新歌"))).toBe(true);
  expect(work.some((e) => e.title === "全团物料")).toBe(true);
  for (const e of work) {
    expect(e.start > "2026-12-07" && e.start < "2027").toBe(true);
    expect(["26", "28"]).not.toContain(e.start.slice(8, 10));
    if(e.start.slice(8,10)==="27"){expect(e.socialShoot).toBeTruthy();expect(e.place).toBe(base.place);expect(conflicts(e,[base])).toEqual([]);}
    expect(conflicts(e, work)).toEqual([]);
  }
});
it("并发保存保护、文字备份保留原文及版本", async () => {
  const p = { ...empty(), entries: [base], members };
  const next = await savePlan(p);
  await expect(savePlan(p)).rejects.toThrow();
  expect(await readPlan()).toEqual(next);
  expect(isPersonalTextAsset(KEY)).toBe(true);
  expect(
    JSON.parse(
      exportActivityTextAsset({ id: KEY, data: JSON.stringify(next) })!.data,
    ),
  ).toEqual(next);
});
it("月表一次请求，合并绑定歌曲世界书，停用条目不读，返回解析不直接写入", async () => {
  const books = [
    { id: "track", title: "歌曲", content: "歌曲 12月发布", constant: true },
    { id: "secret", title: "歌曲", content: "关闭资料", disable: true },
  ];
  await DB.saveCharacter({
    id: "a",
    name: "甲",
    systemPrompt: "团队主唱，偶尔参与编舞",
    mountedWorldbooks: books,
  } as any);
  const data = {
    entries: [{ ...base, members: [0] }],
    releases: [],
    warnings: [],
  };
  vi.mocked(safeFetchJson).mockResolvedValueOnce({
    choices: [{ message: { content: JSON.stringify(data) } }],
  });
  const before = await readPlan();
  const result = await importMonth(
    "2026-12",
    "跨年录制",
    ["a"],
    { baseUrl: "https://example.invalid", model: "m" } as any,
    "我",
    new AbortController().signal,
  );
  expect(result.entries[0].members).toEqual(["a"]);
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  const payload = String(vi.mocked(safeFetchJson).mock.calls[0][1]?.body);
  expect(payload).toContain("团队主唱，偶尔参与编舞");
  expect(payload).toContain("歌曲 12月发布");
  expect(payload).not.toContain("关闭资料");
  expect(await readPlan()).toEqual(before);
  expect(() => parseMonth(data, "2026-11", [])).toThrow();
});

it("云端按触发时刻判定，群快照剔除私人邀约、无关成员和远期工作", async () => {
  const { forCloud } = await import("../features/itinerary/store");
  const plan = {
    ...empty(),
    rev: "v",
    members,
    entries: [
      base,
      { ...base, id: "p", kind: "私人", title: "保密约定" },
      { ...base, id: "z", members: ["b"], title: "别人的事" },
    ],
  };
  const stub = vi.spyOn(DB, "getAsset").mockResolvedValue(JSON.stringify(plan));
  const now = vi
    .spyOn(Date, "now")
    .mockReturnValue(Date.parse("2026-12-26T02:00Z"));
  try {
    const p = await forCloud(["a"], true);
    expect(p?.entries.map((e) => e.id)).toEqual(["1"]);
    expect(JSON.stringify(p)).not.toContain("保密约定");
    expect(calendarContext(p!, "a", true, "2026-12-27T11:01")).toContain(
      "当前时段",
    );
    expect(calendarContext(p!, "a", true, "2026-12-28T11:01")).toContain(
      "历史计划",
    );
    expect((await forCloud(["a"], false))?.entries.map((e) => e.id)).toEqual([
      "1",
      "p",
    ]);
  } finally {
    stub.mockRestore();
    now.mockRestore();
  }
});
it("新歌宣传仍优先发行后，旧个人练习频次不再强制排月历", () => {
  const p = { ...empty(), members: ["a"], practice: 4,ordinaryLimits:{微博营业:[0,0],私人策划:[0,0]} };
  for (const k of Object.keys(p.limits) as (keyof typeof p.limits)[]) p.limits[k]=[0,0];
  p.limits.短视频营业=[1,1];
  const release = [{ date: "2027-01-12", members: ["a"], title: "冬天" }];
  const run = (practice: number) =>
    simulate(
      "2027-01",
      { ...p, practice },
      release,
      "2026-12-31T19:30",
      () => 0.67,
    );
  const rows = run(4);
  expect(rows.find((e) => e.title.includes("冬天")&&e.title.includes("短视频"))!.start > "2027-01-12").toBe(
    true,
  );
  expect(rows.some(e=>["写歌","练歌","练舞"].includes(e.title))).toBe(false);
  expect(run(0).some((e) => e.title === "练舞")).toBe(false);
});

it("除夕至初六跨月留给各自返乡；明确工作仍可见", () => {
  const p = {...empty(), members, entries:[{...base,title:"明确直播",place:"北京",
    start:"2028-01-26T19:00",end:"2028-01-26T21:00"}]};
  for(const month of ["2028-01","2028-02"]){
    const work=simulate(month,p,[{date:"2028-01-26",members,title:"新歌"}],"2027-12-30T12:00",()=>0.6);
    expect(work.length).toBeGreaterThan(0);
    expect(work.every(e=>e.start<"2028-01-25"||e.start>="2028-02-01")).toBe(true);
  }
  for(const id of members){
    const text=calendarContext(p,id,false,"2028-01-26T12:00");
    expect(text).toContain("明确直播");
    expect(text).toContain("各自优先返乡");
  }
});

it("同名的独立角色只跟随工作，私约、休假和别的成员不串入",()=>{
 const p={...empty(),rev:"v",members:["a","b"],follows:{copy:"a"},names:{a:"张真源",copy:"张真源",b:"另一位"},entries:[
 {...base,members:["a"],title:"共同职业"},
 {...base,id:"p",members:["a","b"],kind:"私人" as const,title:"独自约饭"},
 {...base,id:"r",members:["a"],kind:"休假" as const,title:"私下休假"},
 {...base,id:"c",members:["a"],state:"取消" as const,title:"工作取消"},
 {...base,id:"b",members:["b"],title:"他人通告"}]};
 expect(seesEntry(p,p.entries[0],"copy")).toBe(true);
 const text=calendarContext(p,"copy",false,"2026-12-27T12:00");
 expect(text).toContain("共同职业"); expect(text).toContain("工作取消");
 expect(text).not.toMatch(/独自约饭|私下休假|他人通告/);
 expect(decode(JSON.stringify(p)).members).toEqual(["a","b"]);
 expect(()=>decode(JSON.stringify({...p,follows:{a:"b"}}))).toThrow();
});
it("旧导入时间待定不报红；真正重叠才报红，异地跨日提醒且只看选中成员",()=>{
 const a={...base,members:["a"],title:"长沙录制",start:"2027-01-14T00:00",end:"2027-01-14T23:59",note:"时间待定"};
 const b={...base,id:"2",members:["a"],title:"北京晚会",place:"北京",start:"2027-01-15T18:00",end:"2027-01-15T22:00"};
 expect(unknownTime(a)).toBe(true); expect(unknownTime({...a,note:"具体录制另定"})).toBe(true);expect(unknownTime({...a,timeUnknown:false})).toBe(false);expect(conflicts(a,[b])).toEqual([]);
 expect(transfers(a,[b])).toEqual([b]); expect(transfers(a,[b],["b"])).toEqual([]);
 const c={...b,id:"3",start:"2027-01-15T20:00",end:"2027-01-15T23:00"};
 expect(conflicts(b,[c],["a"])).toEqual([c]);expect(conflicts(b,[c],["b"])).toEqual([]);
});
it("清空整月包括已导入和日常计划，保留其他月、跨月和对话历史",()=>{
 const rows=[{...base,id:"w",start:"2027-01-03T10:00",end:"2027-01-03T11:00"},{...base,id:"s",kind:"模拟" as const,start:"2027-01-04T10:00",end:"2027-01-04T11:00"},{...base,id:"x",start:"2027-01-31T10:00",end:"2027-02-01T11:00"},base];
 const result=monthReset({...empty(),months:["2027-01","2026-12"],entries:rows},"2027-01");
 expect(result.removed.map(e=>e.id)).toEqual(["w","s"]);
 expect(result.plan.entries.map(e=>e.id)).toEqual(["x","1"]);
 expect(result.retainedCrossMonth.map(e=>e.id)).toEqual(["x"]);
 expect(result.plan.months).toEqual(["2026-12"]);
 expect(monthReset({...empty(),entries:rows},"2027-01",true).removed.map(e=>e.id)).toEqual(["w","s","x"]);
});
it("默认普通频次留出真实空闲日且保留固定工作；宣传仅在发行期另加",()=>{
 const p={...empty(),members:["a","b","c","d","e","f","g"],entries:[{...base,start:"2027-01-12T11:00",end:"2027-01-12T18:00"}]};
 const all=simulate("2027-01",p,[],"2026-12-31T12:00",()=>0.56);
 for(const id of p.members){
   expect(new Set(all.filter(e=>e.members.includes(id)).map(e=>day(e.start))).size).toBeLessThanOrEqual(20);
   expect(all.filter(e=>e.members.includes(id)&&e.title.includes("个人物料")).length).toBeLessThanOrEqual(1);
 }
 expect(new Set(all.map(e=>e.start.slice(0,10))).size).toBeLessThanOrEqual(28);
 expect(all.some(e=>e.title.includes("营业录制"))).toBe(true);
 expect(all.some(e=>/抖音营业|微博营业/.test(e.title))).toBe(false);
 expect(all.some(e=>e.start.startsWith("2027-01-12")&&!e.socialShoot)).toBe(false);
});
it("云快照按跟随ID投影工作而不包含源私聊",async()=>{
 const {forCloud}=await import("../features/itinerary/store");
 const stub=vi.spyOn(DB,"getAsset").mockResolvedValue(JSON.stringify({...empty(),rev:"v",members:["a"],follows:{copy:"a"},entries:[{...base,members:["a"]},{...base,id:"secret",members:["a"],kind:"私人",title:"秘密"}]}));
 const now=vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-26T02:00Z"));
 try{const p=await forCloud(["copy"],false);expect(p?.members).toEqual(["copy"]);expect(p?.entries.map(e=>e.id)).toEqual(["1"]);expect(p?.entries[0].members).toContain("copy");expect(calendarContext(p!,"copy",false,"2026-12-27T12:00")).toContain("跨年录制");}finally{stub.mockRestore();now.mockRestore();}
});

it("跨月提前五天照常读取已通知的下月初工作，未通知和远期不泄漏",async()=>{
 const date="2026-12-27T20:00";
 const work={...base,start:"2027-01-01T11:00",end:"2027-01-01T18:00",title:"元旦工作",members:["a"]};
 const entries=[work,{...work,id:"late",title:"尚未通知",notice:"2027-01-01T10:00"},{...work,id:"far",title:"月底工作",start:"2027-01-28T10:00",end:"2027-01-28T12:00"}];
 const p={...empty(),rev:"v",members:["a"],follows:{copy:"a"},entries};
 const text=calendarContext(p,"copy",false,date);
 expect(text.match(/元旦工作/g)).toHaveLength(1);expect(text).not.toMatch(/尚未通知|月底工作/);
 const stub=vi.spyOn(DB,"getAsset").mockResolvedValue(JSON.stringify(p));
 const now=vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-27T12:00Z"));
 try{const snapshot=await (await import("../features/itinerary/store")).forCloud(["copy"],false);expect(calendarContext(snapshot!,"copy",false,date)).toContain("元旦工作");expect(snapshot?.entries.every(e=>e.id!=="far")).toBe(true);}finally{stub.mockRestore();now.mockRestore();}
});

it("整月实际写入后发日历变更事件，重新读取云快照不再含移除的工作",async()=>{
 const {forCloud}=await import("../features/itinerary/store");
 const previous=await readPlan();
 const original=await savePlan({...empty(),rev:previous.rev,members:["a"],entries:[{...base,members:["a"]}],months:["2026-12"]});
 const events:string[]=[];
 const target=new EventTarget();target.addEventListener("itinerary-changed",()=>events.push("calendar"));
 vi.stubGlobal("window",target);
 const now=vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-26T02:00Z"));
 try{
  await savePlan(monthReset(original,"2026-12").plan);
  expect(events).toEqual(["calendar"]);
  expect((await forCloud(["a"],false))?.entries).toEqual([]);
 }finally{vi.unstubAllGlobals();now.mockRestore();}
});

it("演唱会跨月学习、联排多次、舞台彩排，只有表演参与者进入，避免重叠",async()=>{
 const {planPreparations,reconcilePreparations}=await import("../features/itinerary/performances");
 const show={...base,id:"concert",title:"正式演唱会",members:["a","b"],start:"2027-04-15T19:00",end:"2027-04-15T22:00",place:"长沙",notice:"2027-01-01T10:00"};
 const p={...empty(),members:["a","b","c"],entries:[show]};
 const out=planPreparations(p,"2027-04","2027-01-01T12:00",()=>0.5);
 expect(out.warnings).toEqual([]);
 for(const id of ["a","b"]){
  const rows=out.entries.filter(e=>e.members.includes(id));
  const learning=rows.filter(e=>e.preparation?.phase==="学习");
  expect(learning).toHaveLength(6);
  expect(learning.some(e=>e.start.startsWith("2027-02"))).toBe(true);
  expect(learning.some(e=>e.start.startsWith("2027-03"))).toBe(true);
  expect(rows.filter(e=>e.preparation?.phase==="联排")).toHaveLength(3);
  expect(rows.filter(e=>e.preparation?.phase==="舞台彩排")).toHaveLength(1);
 }
 expect(out.entries.every(e=>!e.members.includes("c")&&e.preparation?.sourceId===show.id&&conflicts(e,[...out.entries,show]).length===0)).toBe(true);
 expect(out.entries.find(e=>e.preparation?.phase==="舞台彩排")?.place).toBe("长沙");
 expect(planPreparations({...p,entries:[...p.entries,...out.entries]},"2027-04","2027-01-01T12:00",()=>0.5).entries).toHaveLength(0);
 const first=out.entries[0];const result=reconcilePreparations({...p,entries:[{...show,state:"取消"},...out.entries]},"2027-01-01T12:00");
 expect(result.entries.every(e=>e.state==="取消")).toBe(true);
 expect(calendarContext({...p,entries:[show,...out.entries]},"a",false,day(first.start,-2)+"T12:00")).toMatch(/学歌学舞/);
});

it("明确观众舞台前一天彩排、仅出席不加；已有手工彩排不重复",async()=>{
 const {planPreparations,performanceOf}=await import("../features/itinerary/performances");
 const stage={...base,id:"stage",title:"春晚录制",members:["a"],start:"2027-02-01T18:00",end:"2027-02-01T22:00",place:"长沙",notice:"2026-12-30T10:00"};
 const attendance={...stage,id:"award",title:"微博之夜红毯",members:["b"],performance:"仅出席" as const};
 const p={...empty(),members:["a","b"],entries:[stage,attendance]};
 expect(performanceOf(attendance)).toBe("仅出席");
 expect(performanceOf({...stage,title:"音乐节舞台及红毯采访"})).toBe("观众舞台");
 expect(performanceOf({...stage,title:"微博之夜红毯采访"})).toBe("无");
 const out=planPreparations(p,"2027-02","2026-12-30T12:00",()=>0.5);
 expect(out.entries).toHaveLength(1);
 expect(out.entries[0].start).toContain("2027-01-31");
 const manual={...stage,id:"explicit",title:"春晚录制 · 彩排",start:"2027-01-31T17:00",end:"2027-01-31T20:00"};
 expect(planPreparations({...p,entries:[stage,attendance,manual]},"2027-02","2026-12-30T12:00",()=>0.5).entries).toHaveLength(0);
 const blocked={...manual,id:"fixed",title:"其他确定工作",start:"2027-01-31T00:00",end:"2027-01-31T23:59",place:"北京",timeUnknown:true};
 const impossible=planPreparations({...p,entries:[stage,attendance,blocked]},"2027-02","2026-12-30T12:00",()=>0.5);
 expect(impossible.entries).toHaveLength(0);expect(impossible.warnings[0]).toContain("缺少可用准备档期");
});

it("忙月个人营业保底用同日妆造短档，真实未知/全天则提醒，保留频次设置",async()=>{
 const {planPersonalSocial}=await import("../features/itinerary/performances");
 const jobs=Array.from({length:28},(_,i)=>({...base,id:"j"+i,title:"商务拍摄",members:["a"],start:day("2027-02-01",i)+"T10:00",end:day("2027-02-01",i)+"T15:00",place:"北京"}));
 const p={...empty(),members:["a"],personalShoot:[1,1] as [number,number],ordinaryLimits:{微博营业:[0,0],私人策划:[0,0]},entries:jobs};
 const result=planPersonalSocial("2027-02",p,"2027-01-31T10:00",()=>0.5,true);
 expect(result.entries).toHaveLength(1);expect(result.entries[0].title).toContain("营业录制");expect(conflicts(result.entries[0],jobs)).toHaveLength(0);
 const blocked=jobs.map(e=>({...e,start:day(e.start)+"T00:00",end:day(e.end)+"T23:59",timeUnknown:true}));
 const none=planPersonalSocial("2027-02",{...p,entries:blocked},"2027-01-31T10:00",()=>0.5,true);
 expect(none.entries).toEqual([]);expect(none.warnings[0]).toContain("保底未排足");
 expect(planPersonalSocial("2027-02",{...p,personalShoot:[0,0]},"2027-01-31T10:00",()=>0.5,true).entries).toHaveLength(0);
});

it("节日营业复用农历日期，短时提前或当天并计入普通营业，重复补齐不重排",async()=>{
 const {planPersonalSocial}=await import("../features/itinerary/performances");
 const p={...empty(),members:["a"],personalShoot:[1,1] as [number,number],ordinaryLimits:{微博营业:[1,1],私人策划:[0,0]}};
 const first=planPersonalSocial("2027-06",p,"2027-05-31T12:00",()=>0.5,true);
 expect(first.entries).toHaveLength(1);
 expect(first.entries[0].festivalDate).toBe("2027-06-09");
 expect(day(first.entries[0].start)>="2027-06-06"&&day(first.entries[0].start)<="2027-06-09").toBe(true);
 expect(Date.parse(first.entries[0].end)-Date.parse(first.entries[0].start)).toBe(30*60000);
 expect(planPersonalSocial("2027-06",{...p,entries:first.entries},"2027-05-31T12:00",()=>0.5,true).entries).toHaveLength(0);
 const scheduled=simulate("2027-06",p,[],"2027-05-31T12:00",()=>0.5);
 expect(scheduled.filter(e=>e.socialShoot==="节日营业"||e.title.includes("微博营业"))).toHaveLength(1);
});

it("改期取消只取消未来自动关联，保留历史和原导入的明确彩排",async()=>{
 const {planPreparations,reconcilePreparations}=await import("../features/itinerary/performances");
 const event={...base,id:"x",title:"巡演",members:["a"],start:"2027-03-15T19:00",end:"2027-03-15T23:00",place:"长沙",notice:"2026-12-31T12:00"};
 const rows=planPreparations({...empty(),members:["a"],entries:[event]},"2027-03","2026-12-31T12:00",()=>0.4).entries;
 const manual={...base,id:"manual",title:"巡演明确彩排",start:"2027-03-14T13:00",end:"2027-03-14T18:00",members:["a"]};
 const p={...empty(),members:["a"],entries:[{...event,start:"2027-04-15T19:00",end:"2027-04-15T23:00"},...rows,manual]};
 const next=reconcilePreparations(p,"2027-02-01T00:00");
 expect(next.entries.find(e=>e.id==="manual")).toEqual(manual);
 expect(next.entries.filter(e=>e.preparation&&e.start>"2027-02-01T00:00").every(e=>e.state==="取消")).toBe(true);
 expect(next.entries.filter(e=>e.preparation&&e.start<="2027-02-01T00:00").every(e=>e.state==="确定")).toBe(true);
 const added=planPreparations(next,"2027-04","2027-02-01T00:00",()=>0.4);
 expect(added.entries.some(e=>e.preparation?.phase==="舞台彩排"&&e.start.startsWith("2027-04-14"))).toBe(true);
 expect(planPreparations({...next,entries:[...next.entries,...added.entries]},"2027-04","2027-02-01T00:00",()=>0.4).entries).toHaveLength(0);
});
it("已排月份零调用补齐、明确舞台来源保留、从同一月度解析生成跨月准备",async()=>{
 const {scheduleMonth}=await import("../features/itinerary/plan");
 const parsed=parseMonth({entries:[{...base,title:"新春演唱会",performance:"演唱会",members:[0],start:"2027-04-01T18:00",end:"2027-04-01T22:00"}],releases:[],warnings:[]},"2027-04",[{id:"a",name:"甲"}],"2026-12-31T12:00");
 const p={...empty(),members:["a"],months:["2027-04"],entries:parsed.entries,personalShoot:[1,1] as [number,number]};
 const before=vi.mocked(safeFetchJson).mock.calls.length;
 const out=scheduleMonth("2027-04",p,[], "2026-12-31T12:00",()=>0.5,true);
 expect(out.entries.some(e=>e.preparation&&e.start.startsWith("2027-02"))).toBe(true);
 expect(out.entries.some(e=>e.title==="个人营业录制（妆造）")).toBe(true);
 expect(out.entries.some(e=>e.title==="全团物料")).toBe(false);
 expect(vi.mocked(safeFetchJson).mock.calls).toHaveLength(before);
 const repeat=scheduleMonth("2027-04",{...p,entries:[...p.entries,...out.entries]},[], "2026-12-31T12:00",()=>0.5,true);
 expect(repeat.entries).toHaveLength(0);
});


it("专业物料、广告、品牌妆造不是个人粉丝营业，明确自主拍摄才计入保底",async()=>{
 const {planPersonalSocial}=await import("../features/itinerary/performances");
 const job={...base,id:"job",members:["a"],start:"2027-02-02T10:00",end:"2027-02-02T15:00",place:"北京"};
 const p={...empty(),members:["a"],personalShoot:[1,1] as [number,number],ordinaryLimits:{微博营业:[0,0],私人策划:[0,0]}};
 for(const title of ["个人物料（专业策划拍摄）","个人宣传物料","商务妆造拍摄","品牌抖音营业","专题录制","妆造拍摄"]){
  expect(planPersonalSocial("2027-02",{...p,entries:[{...job,title}]},"2027-01-31T10:00",()=>0.5,true).entries).toHaveLength(1);
 }
 for(const title of ["个人营业录制","微博营业（妆造拍摄）","抖音营业（妆造拍摄）","自主企划 · 选题与录制"]){
  expect(planPersonalSocial("2027-02",{...p,entries:[{...job,title}]},"2027-01-31T10:00",()=>0.5,true).entries).toHaveLength(0);
 }
});

it("手动编辑准备独立保留并去重，清空源月仅报告未开始自动关联取消数量",async()=>{
 const {planPreparations,reconcilePreparations,preserveEditedPreparation,cancelledPreparations}=await import("../features/itinerary/performances");
 const show={...base,id:"show",title:"春晚录制",members:["a"],start:"2027-02-01T18:00",end:"2027-02-01T22:00",place:"长沙",notice:"2026-12-30T10:00"};
 const now="2026-12-30T12:00";
 const p={...empty(),members:["a"],entries:[show]};
 const auto=planPreparations(p,"2027-02",now,()=>0.5).entries[0];
 expect(preserveEditedPreparation(auto,auto)).toEqual(auto);
 const edited=preserveEditedPreparation(auto,{...auto,title:"我安排的舞台走位",notice:"2026-12-31T10:00"});
 expect(edited.kind).toBe("工作");expect(edited.preparation?.manual).toBe(true);
 expect(planPreparations({...p,entries:[show,edited]},"2027-02",now,()=>0.5).entries).toHaveLength(0);
 const old={...auto,id:"past",start:"2026-12-29T10:00",end:"2026-12-29T12:00"};
 const cleared=monthReset({...p,entries:[show,auto,{...edited,id:"manual-edited"},old]},"2027-02").plan;
 expect(cancelledPreparations(cleared,now).map(e=>e.id)).toEqual([auto.id]);
 expect(reconcilePreparations(cleared,now).entries.find(e=>e.preparation?.manual)).toEqual({...edited,id:"manual-edited"});
 expect(reconcilePreparations(cleared,now).entries.find(e=>e.id==="past")).toEqual(old);
 expect(preserveEditedPreparation(edited,{...edited,kind:"私人"}).preparation).toBeUndefined();
});


const seeded=(seed:number)=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const exposurePlan=(count=4)=>{
 const p=empty();
 for(const key of Object.keys(p.limits) as (keyof typeof p.limits)[])p.limits[key]=[0,0];
 p.limits.小分队物料=[count,count];
 return {...p,members,personalShoot:[0,0] as [number,number],ordinaryLimits:{微博营业:[0,0],私人策划:[0,0]},practice:0};
};
const juneWork=(id:string,title:string,ids:string[],date:number):Entry=>({...base,id,title,members:ids,start:day("2027-06-01",date-1)+"T10:00",end:day("2027-06-01",date-1)+"T12:00",place:"北京"});
it("小分队物料多随机种子保持曝光差距小、组合有变化，不额外增加频次",()=>{
 const p=exposurePlan();
 const first=new Set<string>();
 for(let seed=1;seed<=64;seed++){
  const rows=simulate("2027-06",p,[],"2027-05-31T12:00",seeded(seed));
  expect(rows).toHaveLength(4);
  expect(rows.every(e=>e.title==="小分队物料"&&e.members.length>=2&&e.members.length<=5)).toBe(true);
  const exposures=members.map(id=>rows.filter(e=>e.members.includes(id)).length);
  expect(Math.max(...exposures)-Math.min(...exposures)).toBeLessThanOrEqual(1);
  expect(new Set(rows.map(e=>JSON.stringify(e.members.slice().sort()))).size).toBeGreaterThan(2);
  first.add(JSON.stringify(rows[0].members.slice().sort()));
 }
 expect(first.size).toBeGreaterThan(5);
});
it("原导入公司物料计曝光，个人外务、专案宣传、广告、营业、取消与私约不抵扣",()=>{
 const p=exposurePlan(2);
 p.entries=[
  ...[1,2,3,4].map((d,i)=>juneWork("own"+i,"小分队物料",["a","b","c"],d)),
  juneWork("ownsolo","个人物料（专业策划拍摄）",["a"],5),
  juneWork("full","全团物料",members,6),
  ...["商务拍摄","《新歌》个人宣传物料","新剧个人物料宣传拍摄","广告个人物料","抖音营业","演唱会","外务拍摄"].map((t,i)=>juneWork("external"+i,t,["d","e","f","g"],i+7)),
  {...juneWork("cancel","个人物料（专业策划拍摄）",["d","e","f","g"],14),state:"取消"},
  {...juneWork("private","个人物料",["d","e","f","g"],15),kind:"私人"},
  {...juneWork("past","个人物料",["d","e","f","g"],1),start:"2027-05-01T10:00",end:"2027-05-01T12:00"},
 ];
 // Use a constant random choice: fixed 2 seats, regardless of other shuffles.
 const rows=simulate("2027-06",p,[],"2027-05-31T12:00",()=>0).filter(e=>e.title==="小分队物料");
 expect(rows).toHaveLength(2);
 expect(rows.every(e=>e.members.every(id=>["d","e","f","g"].includes(id)))).toBe(true);
 expect(new Set(rows.flatMap(e=>e.members)).size).toBe(4);
 expect(rows.every(e=>conflicts(e,p.entries).length===0)).toBe(true);
});
it("已有繁忙外务不挤工作与保护线；无法出席允许差距，无档期不造额外物料",()=>{
 const p=exposurePlan(4);
 p.follows={copy:"a"};
 p.entries=Array.from({length:29},(_,i)=>juneWork("fixed"+i,"固定个人外务",["a"],i+1));
 for(let seed=1;seed<=12;seed++){
  const rows=simulate("2027-06",p,[],"2027-05-31T12:00",seeded(seed));
  expect(rows).toHaveLength(4);
  expect(rows.every(e=>!e.members.includes("a")&&!e.members.includes("copy")&&e.title==="小分队物料")).toBe(true);
  expect(rows.every(e=>conflicts(e,p.entries).length===0)).toBe(true);
 }
 const none=simulate("2027-06",{...p,entries:p.entries.map(e=>({...e,members}))},[],"2027-05-31T12:00",seeded(8));
 expect(none).toEqual([]);
});
it("普通公司个人物料先排，后续小分队优先低曝光成员，不增加单人次数",()=>{
 const p=exposurePlan(2);p.limits.个人物料=[1,1];
 const rows=simulate("2027-06",p,[],"2027-05-31T12:00",seeded(42));
 expect(rows.filter(e=>e.title.startsWith("个人物料"))).toHaveLength(7);
 expect(rows.filter(e=>e.title==="小分队物料")).toHaveLength(2);
});


it("统一营业正常2–4、忙月保底1，旧平台次数不叠加，随手微博不抵录制",async()=>{
 const {planPersonalSocial,shootBounds}=await import("../features/itinerary/performances");
 const p=exposurePlan(0);delete (p as any).personalShoot;
 p.limits.短视频营业=[20,20];p.ordinaryLimits={微博营业:[20,20],私人策划:[0,0]};p.practice=31;
 expect(shootBounds(p)).toEqual([2,4]);
 expect(shootBounds({...p,personalShoot:[1,2]})).toEqual([2,4]);
 expect(shootBounds({...p,personalShoot:[1,2],personalShootUnified:true})).toEqual([1,2]);
 const rows=simulate("2027-06",p,[],"2027-05-31T12:00",seeded(99));
 for(const id of members){
  const mine=rows.filter(e=>e.members.includes(id));
  expect(mine.length).toBeGreaterThanOrEqual(2);expect(mine.length).toBeLessThanOrEqual(4);
  expect(mine.every(e=>e.title.includes("营业录制")&&e.note?.includes("自"))).toBe(true);
 }
 expect(rows.some(e=>e.festivalDate==="2027-06-09")).toBe(true);
 const posts=[juneWork("snapshot","微博营业（随拍）",["a"],2)];
 const supplement=planPersonalSocial("2027-06",{...p,members:["a"],entries:posts},"2027-05-31T12:00",seeded(3),true);
 expect(supplement.entries).toHaveLength(1);
 expect(supplement.entries[0].socialShoot).toBe("节日营业");
 expect(planPersonalSocial("2027-06",{...p,members:["a"],entries:[...posts,...supplement.entries]},"2027-05-31T12:00",seeded(3),true).entries).toHaveLength(0);
});
it("知情最迟前三天，临时新增即知情，旧自动计划明确校正不改历史及人工覆盖",async()=>{
 const {workNotice,correctWorkNotice}=await import("../features/itinerary/model");
 const now="2027-05-31T12:00";
 expect(workNotice("2027-06-10T14:00",now)).toBe("2027-06-07T08:00");
 expect(workNotice("2027-06-01T14:00",now)).toBe(now);
 expect(workNotice("2027-06-10T14:00",now,"2027-06-01T08:00")).toBe("2027-06-01T08:00");
 const old={...juneWork("old","小分队物料",["a"],10),kind:"模拟" as const,notice:"2027-06-10T08:00"};
 const manual={...old,id:"manual",noticeManual:true};const imported={...old,id:"imported",kind:"工作" as const};
 const known={...old,id:"known",notice:"2027-05-30T08:00"};
 const late={...old,id:"late",start:"2027-06-01T14:00",end:"2027-06-01T15:00",notice:"2027-06-01T08:00"};
 const p={...empty(),members:["a"],entries:[old,manual,imported,known,late]};
 const corrected=correctWorkNotice(p,"2027-06",now);
 expect(corrected.count).toBe(2);
 expect(corrected.plan.entries.find(e=>e.id==="old")?.notice).toBe("2027-06-07T08:00");
 expect(corrected.plan.entries.find(e=>e.id==="late")?.notice).toBe(now);
 expect(corrected.plan.entries.slice(1,4)).toEqual([manual,imported,known]);
 expect(correctWorkNotice(corrected.plan,"2027-06",now).count).toBe(0);
 expect(calendarContext(corrected.plan,"a",false,"2027-06-07T08:00")).toContain("小分队物料");
 const config={...exposurePlan(4),personalShoot:[2,4] as [number,number]};
 const rows=simulate("2027-06",config,[],now,seeded(9));
 expect(rows.every(e=>e.notice>=now&&e.notice<=workNotice(e.start,now))).toBe(true);
});

it("节日营业独立于录制次数，春节不占用休息日，已排月份只补遗漏", async()=>{
  const {calendarMonth,festivalPosts,festivalNames}=await import("../features/itinerary/festivalPosts");
  const now="2027-01-31T11:00";
  const plan={...empty(),members,personalShoot:[0,0] as [number,number],months:["2027-02"]};
  const rows=calendarMonth("2027-02",plan,[],now,()=>0.5,true).entries;
  expect(rows.map(e=>e.title.split(" ")[0])).toEqual(["除夕","春节","情人节","元宵节"]);
  for(const e of rows){
    expect(e.members).toEqual(members);
    expect(e.kind).toBe("播出");
    expect(e.timeUnknown).toBe(true);
    expect(e.socialShoot).toBeUndefined();
    expect(e.note).toContain("不触发应用内发帖");
  }
  const saved=decode(JSON.stringify({...plan,rev:"festival",entries:rows}));
  expect(festivalPosts("2027-02",saved,now)).toEqual([]);
  expect(calendarContext(saved,"a",false,"2027-02-05T11:00")).toContain("春节 · 节日营业");
  const partial=rows.map((e,i)=>i===0?{...e,state:"取消" as const,members:["a"]}:e);
  expect(festivalPosts("2027-02",{...plan,entries:partial},now).map(e=>e.members)).toEqual([members.slice(1)]);
  expect(festivalNames("2031-10-01")).toEqual(["国庆节","中秋节"]);
  expect(festivalNames("2027-04-05")).toContain("清明节");
  expect(festivalNames("2027-05-20")).toContain("520");
  expect(festivalPosts("2026-12",plan,"2026-12-30T23:30").map(e=>e.festivalDate)).toEqual(["2026-12-31"]);
  expect(festivalPosts("2027-01",plan,"2026-12-30T23:30")[0].title).toContain("元旦");
});

it("提前短录和当天提醒分开，重复补齐不会追加营业",async()=>{
  const {calendarMonth}=await import("../features/itinerary/festivalPosts");
  const plan={...empty(),members:["a"],personalShoot:[1,1] as [number,number]};
  const rows=calendarMonth("2027-06",plan,[],"2027-05-31T12:00",()=>0.5,true).entries;
  expect(rows.filter(e=>e.socialShoot)).toHaveLength(1);
  expect(rows.filter(e=>e.festivalDate==="2027-06-09")).toHaveLength(2);
  expect(calendarMonth("2027-06",{...plan,entries:rows},[],"2027-05-31T12:00",()=>0.5,true).entries).toHaveLength(0);
});
