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
    expect(["26", "27", "28"]).not.toContain(e.start.slice(8, 10));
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
it("新歌宣传优先发行后，练习仅占剩余空档且可关", () => {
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
  expect(rows.some((e) => e.title === "练舞")).toBe(true);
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
   expect(all.filter(e=>e.members.includes(id)).length).toBeLessThanOrEqual(20);
   expect(all.filter(e=>e.members.includes(id)&&e.title.includes("个人物料")).length).toBeLessThanOrEqual(1);
 }
 expect(new Set(all.map(e=>e.start.slice(0,10))).size).toBeLessThanOrEqual(28);
 expect(all.some(e=>e.title.includes("抖音营业"))).toBe(true);
 expect(all.some(e=>e.title.includes("微博营业"))).toBe(true);
 expect(all.some(e=>e.start.startsWith("2027-01-12"))).toBe(false);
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
