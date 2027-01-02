import { it, expect, vi } from "vitest";
import { DB } from "./db";
import {
  blank,
  context,
  draft,
  tick,
  status,
  DAY,
  entry,
  parse,
  fromAction,
} from "../features/anyu/model";
import { read, write, record, prompt } from "../features/anyu/store";
import { history } from "../features/anyu/report";
import { isPersonalTextAsset } from "./activityBackup";
import { replaceStoryTheaterReply } from "./storyTheaterReply";
function setup() {
  const b = blank(crypto.randomUUID());
  b.enabled = true;
  const c = draft("腰伤", "长期康复");
  c.original = "无法跳舞";
  b.cases.push(c);
  return { b, c };
}
it("默认十年不抽，未建档不加提示，完整病名不入日常", () => {
  const b = blank("a");
  b.enabled = true;
  const rng = vi.fn(() => 0);
  for (let i = 1; i < 3651; i++) tick(b, Date.now() + DAY * i, rng);
  expect(rng).not.toHaveBeenCalled();
  expect(context(b)).toBe("");
  b.rate = 1;
  tick(b, Date.now() + DAY * 4000, rng);
  expect(b.cases).toHaveLength(1);
  expect(context(b)).not.toMatch(/流感|肠胃炎|咽炎/);
  tick(b, Date.now() + DAY * 4005, rng);
  expect(b.cases).toHaveLength(1);
});
it("病程按真实时间结束，自动计划不挤占陪同", () => {
  const { b, c } = setup();
  const d = draft("急性肠胃炎");
  b.cases.push(d);
  expect(status(b, d, d.start + 5 * DAY).done).toBe(true);
  Object.assign(c, {
    next: Date.now(),
    mode: "自动",
    plan: "训练",
    accompany: true,
  });
  tick(b);
  expect(b.events).toHaveLength(0);
  c.accompany = false;
  tick(b);
  tick(b);
  expect(b.events).toHaveLength(1);
});
it("拒绝不存在的疾病、猜测和重复", () => {
  const { b, c } = setup();
  const { text, action } = parse(
    '正文<安愈>{"病项":"腰伤","事件":"康复","详情":"已完成"}</安愈>',
  );
  expect(text).toBe("正文");
  expect(fromAction(b, { ...action, 事件: "计划" }, 1)).toBeUndefined();
  expect(fromAction(b, { ...action, 病项: "流感" }, 1)).toBeUndefined();
  b.events.push(fromAction(b, action, 1)!);
  expect(fromAction(b, action, 2)).toBeUndefined();
});
it("历史批注仅取公开，同角色同病项", () => {
  const { b, c } = setup(),
    e = entry(c.id, "复查", "已到");
  e.notes = [
    { visibility: "私人", text: "秘密" },
    { visibility: "重要", text: "跳舞" },
  ];
  b.events.push(e, entry("other", "不相干", "其他"));
  expect(history(b, e, [])).toContain("跳舞");
  expect(history(b, e, [])).not.toMatch(/秘密|其他/);
  expect(isPersonalTextAsset("anyu:v1:abc")).toBe(true);
});
it.each(["删除", "重写"])("实际数据库关联撤销 %s", async (mode) => {
  const { b, c } = setup(),
    charId = b.charId;
  await DB.saveCharacter({ id: charId, name: "测试" } as any);
  const saved = await write(b);
  const id = await DB.saveMessage({
    charId,
    role: "assistant",
    type: "text",
    content: "康复完成",
  });
  await record(charId, { 病项: "腰伤", 事件: "康复", 详情: "完成" }, id);
  const next = await read(charId),
    e = next.events[0];
  const char = { systemPrompt: "以前无法跳舞" };
  await prompt(charId, char);
  expect(char.systemPrompt).not.toContain("无法跳舞");
  expect(status(next, c).progress).toBeCloseTo(0.55, 2);
  e.report = "完整报告";
  await write(next, [e]);
  const withReport = await read(charId);
  expect(status(withReport, c).progress).toBeCloseTo(0.55, 2);
  expect(withReport.events[0].cards).toHaveLength(2);
  await expect(write(saved)).rejects.toThrow();
  if (mode === "删除") await DB.deleteMessage(id);
  else
    await replaceStoryTheaterReply(
      (await DB.getMessageById(id))!,
      "另一条",
      {},
    );
  expect((await read(charId)).events).toHaveLength(0);
  for (const card of withReport.events[0].cards!)
    expect(await DB.getMessageById(card)).toBeFalsy();
});
it("聊天末尾附卡仍可整轮重写，保留不相关治疗", async () => {
  const { acceptRevision, loadRevisionTurn } =
    await import("./chatTurnRevision");
  const { b, c } = setup(),
    charId = b.charId;
  await DB.saveCharacter({ id: charId, name: "测试" } as any);
  b.events.push(entry(c.id, "就诊", "先前独立记录", 3));
  await write(b);
  const id = await DB.saveMessage({
    charId,
    role: "assistant",
    type: "text",
    content: "做完了",
  });
  await record(charId, { 病项: c.name, 事件: "康复", 详情: "完成" }, id);
  const originals = await loadRevisionTurn(charId);
  expect(originals.map((v) => v.id)).toEqual([id]);
  await acceptRevision({
    originals,
    bubbles: [{ type: "text", content: "刚醒" }],
    mode: "reroll",
  });
  const after = await read(charId);
  expect(after.events).toHaveLength(1);
  expect(status(after, c).progress).toBe(3);
});

it('预览不补计划，采用后同一事务替换旧护理、卡片和来源',async()=>{
 const {acceptRevision,loadRevisionTurn}=await import('./chatTurnRevision');
 const {b,c}=setup(),charId=b.charId;
 await DB.saveCharacter({id:charId,name:'甲'} as any);
 await write(b);
 const id=await DB.saveMessage({charId,role:'assistant',type:'text',content:'热敷完了'});
 await record(charId,{病项:c.name,事件:'护理',详情:'热敷'},id);
 const saved=await read(charId);
 const oldCard=saved.events[0].cards![0];
 saved.cases[0].mode='自动';saved.cases[0].next=Date.now()-1000;
 const before=await write(saved);
 const originals=await loadRevisionTurn(charId);
 expect(await prompt(charId,undefined,[id])).not.toContain('已记过');
 expect(await read(charId)).toEqual(before);
 await acceptRevision({originals,bubbles:[{type:'text',content:'按摩好了'}],mode:'reroll',anyuActions:[{病项:c.name,事件:'护理',详情:'按摩'}]});
 const after=await read(charId);
 expect(after.events.map(e=>e.detail)).toEqual(['按摩']);
 expect(await DB.getMessageById(oldCard)).toBeFalsy();
 expect((await DB.getMessageById(after.events[0].source!))?.content).toBe('按摩好了');
 await DB.deleteMessage(after.events[0].source!);
 expect((await read(charId)).events).toEqual([]);
});

it('批量清空历史保留手账和批注，解除失效的消息、卡片引用',async()=>{
 const {b,c}=setup(),charId=b.charId;
 await DB.saveCharacter({id:charId,name:'甲'} as any);
 await write(b);
 const id=await DB.saveMessage({charId,role:'assistant',type:'text',content:'热敷'});
 await record(charId,{病项:c.name,事件:'护理',详情:'热敷'},id);
 const saved=await read(charId);
 saved.events[0].notes=[{visibility:'私人',text:'保留'}];await write(saved);
 await DB.clearMessages(charId);
 const e=(await read(charId)).events[0];
 expect(e.notes[0].text).toBe('保留');
 expect(e.source).toBeUndefined();expect(e.cards).toEqual([]);
});

it("关心用户睡醒、主体不明、准备睡、否定彩排不能凭原文结算",()=>{
  const {b,c}=setup();
  const a={主体:"角色本人",病项:c.name,事件:"休息",分类:"午睡",状态:"已完成",详情:"刚醒",实睡分钟:60};
  const parseOne=(x:unknown)=>parse("刚醒莫发懵<安愈>"+JSON.stringify(x)+"</安愈>");
  expect(parse("刚醒莫发懵").actions).toEqual([]);
  for(const row of [{...a,主体:"用户"},{...a,主体:""},{...a,状态:"准备"},{...a,分类:""}]){
    expect(parseOne(row)).toMatchObject({text:"刚醒莫发懵",actions:[]});
  }
  const work=parseOne({...a,事件:"工作",分类:"录歌",详情:"没去彩排，只录歌"}).actions[0];
  expect(fromAction(b,work,1)).toMatchObject({delta:0,fatigue:8});
});

it("入睡只存起点，醒后结算一次，午睡无卡且能随来源撤销",async()=>{
  const {b,c}=setup(),charId=b.charId;
  const now=Date.now();
  c.start=now-2*3600000;
  const a={主体:"角色本人",病项:c.name,事件:"睡眠起点",状态:"已入睡",详情:"午睡"};
  const start=fromAction(b,a,10,now-3600000)!;
  expect(start.delta).toBe(0);
  b.events.push(start);
  await DB.saveCharacter({id:charId,name:"甲"} as any);
  await write(b);
  const id=await DB.saveMessage({charId,role:"assistant",type:"text",content:"醒啦"});
  const wake={...a,事件:"休息",分类:"午睡",状态:"已完成",已醒:"true"};
  await record(charId,wake,id);
  const saved=await read(charId);
  expect(saved.events[1]).toMatchObject({delta:0.003,source:id});
  expect(saved.events[1].cards).toBeUndefined();
  expect(fromAction(saved,wake,11,now+10000)).toBeUndefined();
  await DB.deleteMessage(id);
  expect((await read(charId)).events).toHaveLength(1);
});

it("后台独立就诊按发生时间入账，重投不重记，约好陪同不擅自行动",async()=>{
  const {receiveCare,scheduledCare}=await import("../features/anyu/store");
  const {b,c}=setup(),charId=b.charId;
  const at=Date.now()-3600000;
  Object.assign(c,{start:at-DAY,mode:"自主",plan:"复查",next:at-1000,accompany:true});
  await DB.saveCharacter({id:charId,name:"甲"} as any);
  await write(b);
  const payload={v:1,charId,id:"task@1",at,actions:[{病项:c.name,主体:"角色本人",状态:"已完成",事件:"复查",详情:"独自复查"}]};
  expect(await scheduledCare(charId,"Asia/Shanghai")).toContain("等用户陪同");
  await receiveCare(payload);
  const saved=await read(charId);
  expect(saved.events).toHaveLength(0);
  saved.cases[0].accompany=false;
  await write(saved);
  await receiveCare({...payload,id:"task@2"});
  await receiveCare({...payload,id:"task@2"});
  const after=await read(charId);
  expect(after.events).toHaveLength(1);
  expect(after.events[0]).toMatchObject({at,remoteId:"task@2",label:"复查"});
  expect(after.events[0].cards).toHaveLength(1);
  expect(after.cases[0].next).toBe(at+7*DAY);
});

it("长期管理满值仍保留观察，易复发平稳不宣称根治",()=>{
  const {b,c}=setup();
  c.base=100;
  for(const kind of ["长期管理","易复发"]){
    c.kind=kind;
    expect(status(b,c).phase).toBe("目前平稳");
    expect(status(b,c).done).toBe(kind==="易复发");
    expect(context(b)).toContain("平稳不代表根治");
  }
});
it("历史趋势只扣当时已发生的暂停",()=>{
  const {b,c}=setup();
  c.kind="短期"; c.days=10;
  c.breaks=[[c.start+3*DAY,c.start+5*DAY]]; c.idle=2*DAY;
  expect([2,4,6].map(d=>status(b,c,c.start+d*DAY).progress)).toEqual([20,30,40]);
});

import { atTime, program, revise, parseProposal } from "../features/anyu/management";
import { adopt, parseExam, assessInjury, retractExam } from "../features/anyu/exam";
import { applyActions } from "../features/anyu/actions";
import { undo } from "../features/anyu/rollback";
import { impact } from "../features/anyu/rhythm";

const rehab = {track:"损伤康复",aim:"回归日常",observe:"握持",stages:["保护","轻用","恢复日常"],care:0.1,training:0.4,strain:0.6,daily:0.2};
const injuryInput={name:"手部损伤",kind:"急性损伤",detail:"曾在工作时受伤，目前已恢复部分活动",onset:"2026-01-01"};
const assessmentRow={name:injuryInput.name,kind:injuryInput.kind,management:rehab,reason:"本人确认",stage:"改善期",uncertain:false,base:60,days:20};
it("单独评估沿用当前阶段，既往天数不重复推进，撤回不碰其他项",()=>{
  const {b,c}=setup();
  const raw=JSON.stringify({overview:"单项",findings:[assessmentRow]});
  const exam=assessInjury(raw,"测试",injuryInput,b);
  const {next}=adopt(b,exam,"");
  const hand=next.cases[1];
  expect(next.cases[0]).toEqual(c);
  expect(status(next,hand,exam.at).progress).toBe(60);
  expect(status(next,hand,exam.at+10*DAY).progress).toBe(80);
  expect(status(next,hand,exam.at+20*DAY).done).toBe(true);
  expect(retractExam(next,exam.id).next.cases).toEqual([c]);
  expect(()=>assessInjury(raw,"测试",{...injuryInput,name:"其他"},b)).toThrow();
  expect(()=>assessInjury(raw,"测试",injuryInput,next)).toThrow();
});
it("体检保留原康复参数，补体质护理，观察结果独立保存",()=>{
  const {b,c}=setup();
  const t=draft("环境敏感","长期体质"); b.cases.push(t);
  const f=parseExam(JSON.stringify({overview:"复核",findings:[
    {...assessmentRow,name:c.name,kind:c.kind,comparison:"已能正常步行"},
    {...assessmentRow,name:t.name,kind:t.kind,management:{...rehab,track:"体质观察",support:"观察接触情况"}}
  ]}),"测试");
  for(const row of f.findings)row.fill=true;
  const {next}=adopt(b,f,"");
  expect(next.cases[0]).toEqual(c);
  expect(next.cases).toHaveLength(2);
  expect(context(next)).toContain("已能正常步行");
  expect(atTime(next.cases[1],Date.now())?.support).toBe("观察接触情况");
  expect(atTime(next.cases[1],Date.now())?.training).toBe(0);
  expect(t.programs).toBeUndefined();
});
it("方案只影响后续，重评不得跨病项，日上限和无效照护有效",()=>{
  const {b,c}=setup();
  const now=Date.now();
  const p=program(c,rehab)!;
  const v=revise(c,p,now);
  expect(atTime(v,now-1)).toBeUndefined();
  expect(()=>parseProposal(JSON.stringify({name:"错项",management:rehab}),c)).toThrow();
  expect(program(c,{...rehab,training:200})?.training).toBe(0);
  expect(impact(b,v,"护理","随手揉",now).delta).toBe(0);
  expect(impact(b,v,"康复","专项康复",now).delta).toBe(0.2);
  b.events.push(entry(c.id,"康复","专项康复",0.2,now));
  expect(impact(b,v,"康复","理疗",now+1000).delta).toBe(0);
  expect(status(b,v,now).progress).toBe(status(b,c,now).progress);
  expect(atTime(revise(v,undefined,now+1),now+1)).toBeUndefined();
});
it("只暂记明确本人事件，重述不重复，撤销来源不会留下虚构病程",()=>{
  const {b}=setup();
  const a={事件:"突发记录",主体:"角色本人",病项:"手伤",依据:"之前手受伤了",详情:"之前受过伤",时段:"既往",状态:"已完成"};
  for(const change of [{主体:"用户"},{依据:"假如手受伤"},{状态:"准备"}])
    expect(applyActions(b,[{...a,...change}],9)).toHaveLength(0);
  const [e]=applyActions(b,[a],10);
  expect(e.incident?.past).toBe(true);
  expect(applyActions(b,[a],11)).toHaveLength(0);
  expect(b.cases).toHaveLength(1);
  undo(b,e.id);
  expect(b.events).toHaveLength(0);
});

it("待确认睡眠跨轮提示实际病项，结算撤销后恢复，在线线下及后台遵循角色时区", async () => {
  const {scheduledCare} = await import("../features/anyu/store");
  const {b,c} = setup();
  const char = {id:b.charId,name:"甲",customTimezoneEnabled:true,customTimezone:"Asia/Tokyo"};
  c.name = "膝伤";
  const start = Date.now() - 4 * 3600000;
  c.start = start - 3600000;
  const hint = "【安愈·待确认睡眠】";
  expect(context(b)).not.toContain(hint);
  const event = fromAction(b,{主体:"角色本人",病项:c.name,事件:"睡眠起点",状态:"已入睡",详情:"睡下了"},1,start)!;
  b.events.push(event);
  expect(context(b,false)).not.toContain(hint);
  expect(context({...b,auto:false})).not.toContain(hint);
  expect(context({...b,resumedAt:start+1})).not.toContain(hint);
  await DB.saveCharacter(char as any);
  await write(b);
  const clock = new Date(start).toLocaleTimeString("zh-CN",{timeZone:char.customTimezone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  for (const text of [await prompt(b.charId,char),await prompt(b.charId,char,undefined,true,true),await scheduledCare(b.charId,char.customTimezone)]) {
    expect(text?.split(hint)).toHaveLength(2);
    expect(text?.split(hint)[1]).toContain(clock);
  }
  const hidden = await prompt(b.charId,{...char,timeAwarenessEnabled:false});
  expect(hidden).toContain(hint+"你记录");
  const example = hidden.split(hint)[1].match(/<安愈>.*?<\/安愈>/)![0];
  const wake = parse(example).action;
  expect(wake).toMatchObject({病项:"膝伤",事件:"休息",已醒:true});
  const id = await DB.saveMessage({charId:b.charId,role:"assistant",type:"text",content:"还想赖一会儿"});
  await record(b.charId,wake,id);
  expect(await prompt(b.charId,char)).not.toContain(hint);
  expect(await scheduledCare(b.charId,char.customTimezone)).not.toContain(hint);
  expect(await prompt(b.charId,char,id)).toContain(hint);
  expect(await prompt(b.charId,char)).not.toContain(hint);
});

it("护理中断不占次数，重新护理仍按原值结算", () => {
  const {b,c}=setup();
  const a={主体:"角色本人",病项:c.name,事件:"护理",分类:"膏药",状态:"已完成",详情:"膏药被尾巴连带扯掉，右后腰目前无膏药覆盖，开始发紧发酸"};
  expect(context(b)).toContain("护理中断");
  for(const row of [a,{...a,详情:"膏药脱落"},{...a,分类:"热敷",护理结果:"中断",详情:"临时离开"}]){
    const parsed = parse("好<安愈>"+JSON.stringify(row)+"</安愈>");
    expect(parsed.actions).toEqual([]);
    expect(parsed.action).toBeUndefined();
    expect(fromAction(b,row,1)).toBeUndefined();
  }
  expect(fromAction(b,{病项:c.name,事件:"护理",详情:"膏药被扯掉"},1)).toBeUndefined();
  expect(fromAction(b,{...a,详情:"旧膏药掉了，已经重新贴好新膏药"},2)?.delta).toBe(0.08);
  expect(fromAction(b,{...a,详情:"膏药脱落后还没重新贴好"},3)).toBeUndefined();
  expect(fromAction(b,{...a,护理结果:"已实施",详情:"贴好新膏药并固定防止脱落"},4)?.delta).toBe(0.08);
  expect(fromAction(b,{...a,分类:"热敷",详情:"膏药掉了，随后完成热敷"},4)?.delta).toBe(0.12);
  expect(fromAction(b,{...a,事件:"工作",分类:"普通排练",详情:"排练"},5)?.delta).toBe(-0.04);
});
