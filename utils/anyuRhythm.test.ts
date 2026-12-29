import { it, expect } from "vitest";
import {
  blank,
  entry,
  draft,
  DAY,
  status,
  context,
  fromAction,
  tick,
} from "../features/anyu/model";
import {
  impact,
  fatigueAt,
  efficiency,
  routine,
} from "../features/anyu/rhythm";
import { undo } from "../features/anyu/rollback";
import { parseExam } from "../features/anyu/exam";
import { planRest, restedSchedule, sleepWindow } from "./characterRest";
import { isAwayQuietTime } from "./awayMessageQuietHours";
import type { CharacterProfile, DailySchedule } from "../types";
const char = {
  id: "ding",
  name: "丁程鑫",
  customTimezoneEnabled: true,
  customTimezone: "Asia/Shanghai",
} as CharacterProfile;
const wall = (t: string) => Date.parse("2026-12-28T" + t + ":00+08:00");
const schedule: DailySchedule = {
  id: "s",
  charId: "ding",
  date: "2026-12-28",
  generatedAt: wall("00:00"),
  slots: [
    { startTime: "08:00", activity: "起床" },
    { startTime: "09:00", activity: "早餐" },
    { startTime: "10:00", activity: "自主健身" },
    { startTime: "15:00", activity: "工作" },
  ],
};
it("凌晨四点仍在聊，自由日顺延但不篡改原表；晨间疲劳允许补觉", () => {
  const p = planRest(char, wall("08:00"), wall("04:00"), schedule)!;
  expect(p.wakeAt).toBeGreaterThanOrEqual(wall("11:30"));
  expect(p.readyAt).toBeGreaterThan(p.wakeAt);
  const adjusted = restedSchedule(schedule, p);
  expect(adjusted.slots[0].activity).toBe("睡觉");
  expect(adjusted.slots.at(-1)?.startTime).toBe("15:00");
  expect(schedule.slots[0].activity).toBe("起床");
  expect(
    planRest(char, wall("08:00"), wall("04:00"), schedule, 80)!.wakeAt,
  ).toBeGreaterThan(p.wakeAt);
});
it.each(["赶飞机", "和你约好吃饭", "公司集训", "上午商务拍摄"])(
  "保留硬约定 %s",
  (activity) => {
    const s = {
      ...schedule,
      slots: [{ startTime: "07:00", activity }, ...schedule.slots],
    };
    const p = planRest(char, wall("06:30"), wall("04:00"), s)!;
    expect(p.wakeAt).toBeLessThanOrEqual(wall("06:00"));
    expect(restedSchedule(s, p).slots[0].activity).toBe(activity);
  },
);
it("允许时段不能被扩大，用户时区和角色时区独立", () => {
  const p = planRest(char, wall("08:00"), wall("04:00"), schedule)!;
  const local = (ts: number) => {
    const d = new Date(ts);
    return [d.getHours(), d.getMinutes()]
      .map((x) => String(x).padStart(2, "0"))
      .join(":");
  };
  const q = {
    enabled: true,
    startTime: local(wall("01:00")),
    endTime: local(wall("08:00")),
  };
  const z = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const next = sleepWindow(q, p, wall("04:00"));
  for (const h of ["01:10", "07:59", "08:01", "11:00"])
    expect(isAwayQuietTime(next, wall(h), z)).toBe(true);
  expect(isAwayQuietTime(next, p.readyAt, z)).toBe(false);
  expect(q.endTime).toBe(local(wall("08:00")));
});
it("日常脸红无需跟进，不误吞明确过敏，旧档保留", () => {
  const b = blank("a");
  b.enabled = true;
  const f = draft("容易脸红", "身体特征");
  f.next = 1;
  f.mode = "自动";
  b.cases.push(f);
  expect(routine(f)).toBe(true);
  expect(context(b)).toBe("");
  expect(
    fromAction(b, { 病项: f.name, 事件: "护理", 详情: "热敷" }, 1),
  ).toBeUndefined();
  tick(b);
  expect(b.events).toHaveLength(0);
  const exam = parseExam(
    JSON.stringify({
      overview: "例",
      findings: [
        { name: "容易脸红", reason: "害羞", plan: "不应安排" },
        { name: "面部泛红", reason: "接触过敏原时", kind: "长期体质" },
      ],
    }),
    "甲",
  );
  expect(exam.findings[0].item).toMatchObject({
    kind: "日常特征",
    plan: "",
    days: 0,
  });
  expect(routine(exam.findings[1].item)).toBe(false);
});
function setup() {
  const b = blank("a"),
    c = draft("腰伤", "长期康复");
  c.base = 40;
  c.pain = 5;
  c.ability = 65;
  b.cases.push(c);
  b.enabled = true;
  const add = (t: number, label: string, text: string) => {
    const e = {
      ...entry(c.id, label, text, 0, t),
      ...impact(b, c, label, text, t),
    };
    b.events.push(e);
    return e;
  };
  return { b, c, add };
}
it("同日护理递减，过劳受限，回滚连同临时疼痛和疲劳撤销", () => {
  const { b, c, add } = setup(),
    t = c.start;
  expect([0, 1, 2, 3].map((i) => add(t + i, "护理", "热敷").delta)).toEqual([
    0.12, 0.06, 0.024, 0,
  ]);
  const base = status(b, c, t + 10);
  const e = add(t + 10, "工作", "演唱会");
  expect(status(b, c, t + 10).pain).toBeGreaterThan(base.pain);
  undo(b, e.id);
  expect(status(b, c, t + 10)).toEqual(base);
  for (let i = 0; i < 7; i++)
    for (let j = 0; j < 4; j++) add(t + i * DAY + j, "工作", "带伤硬撑");
  expect(b.events.filter((e) => e.load).reduce((n, e) => n + e.delta, 0)).toBe(
    -8,
  );
  expect(efficiency(95)).toBe(0);
});
it("高疲劳降低当日恢复，晚间休息不抹掉早先负荷，既往分值不重算", () => {
  const { b, c, add } = setup(),
    t = c.start;
  b.rhythmFrom = t + 100 * DAY;
  b.events.push(entry(c.id, "旧训练", "", 2, t));
  const start = b.rhythmFrom;
  expect(status(b, c, start).progress).toBe(42);
  const rest = status(b, c, start + DAY).progress;
  add(start, "工作", "演唱会");
  add(start + 1, "工作", "长途飞行");
  const spent = b.events.slice(1).reduce((n, e) => n + e.delta, 0);
  expect(status(b, c, start + DAY).progress - spent).toBeLessThan(rest);
  expect(fatigueAt(b, start + 3 * DAY)).toBe(0);
});
it.each([
  [0, 195, 225],
  [8, 90, 120],
])("40%起步，每月额外照护 %i 组的模拟周期", (extra, min, max) => {
  const { b, c } = setup();
  let at = 0,
    first = 0,
    points: number[] = [];
  function log(h: number, l: string, t: string) {
    const now = at + (DAY * h) / 24;
    b.events.push({ ...entry(c.id, l, t, 0, now), ...impact(b, c, l, t, now) });
  }
  for (let d = 0; d < 240; d++) {
    at = c.start + d * DAY;
    let m = Math.floor(d / 30) % 6,
      i = d % 30;
    let off = [5, 12, 19, 29].includes(i);
    let j = i - [5, 12, 19, 29].filter((x) => x < i).length;
    if (i % 2 === 0) log(10, "出行", "飞机");
    if (off) log(14, "休息", "完整休息一天");
    else {
      let count =
        m === 2
          ? [5, 3, 2, 2, 12, 1, 1]
          : m === 5
            ? [2, 1, 1, 0, 20, 1, 1]
            : [10, 6, 4, 6, 0, 0, 0];
      let k = 0;
      while (j >= count[k]) j -= count[k++];
      log(
        17,
        "工作",
        ["物料", "营业", "综艺", "练舞", "集训", "彩排", "演唱会"][k],
      );
    }
    if (i % 7 === 4) log(18, "康复", "专业理疗");
    if (i % 5 < 2) log(20, "护理", "热敷");
    if (i % 3 !== 1) log(7, "休息", "已醒，实睡480分钟");
    if (extra === 8 ? i % 4 === 0 : extra === 12 && i % 5 < 2) {
      log(16, "康复", "训练");
      log(21, "护理", "专属");
    }
    const p = status(b, c, at + DAY).progress;
    if (!first && p >= 80) first = d + 1;
    if (i === 29) points.push(p);
  }
  expect(first).toBeGreaterThanOrEqual(min);
  expect(first).toBeLessThanOrEqual(max);
});
it("单方留言不叫醒角色，关闭安愈也适用，缺少日程仍尊重昨晚聊天", async () => {
  const { getLastRealCharMessageAt } = await import("./amsg2ExpireGuard");
  const last = getLastRealCharMessageAt([
    { role: "assistant", timestamp: wall("04:00") },
    { role: "user", timestamp: wall("08:10") },
  ])!;
  expect(last).toBe(wall("04:00"));
  expect(planRest(char, wall("08:15"), last, null)?.readyAt).toBeGreaterThan(
    wall("11:30"),
  );
  expect(planRest(char, wall("08:15"), wall("08:05"), null)?.awake).toBe(true);
});
it("全天禁发保持不变，晚归不会打开禁发段", () => {
  const q = { enabled: true, startTime: "08:00", endTime: "08:00" };
  expect(
    sleepWindow(
      q,
      planRest(char, wall("08:00"), wall("04:00"), schedule),
      wall("04:00"),
    ),
  ).toEqual(q);
});
it("旧档升级后暂停期间不补发恢复", () => {
  const { b, c } = setup();
  const start = (b.rhythmFrom = c.start + 100 * DAY);
  c.breaks = [[start + DAY, start + 6 * DAY]];
  c.idle = 5 * DAY;
  expect(status(b, c, start + 6 * DAY).progress).toBe(
    status(b, c, start + DAY).progress,
  );
});
it("睡前不记，醒后按实际时长一次结算", () => {
  const { b, c } = setup();
  b.auto = true;
  const act = (详情: string, 事件 = "休息") =>
    fromAction(b, { 病项: c.name, 事件, 详情 }, 1);
  for (const text of [
    "躺入主卧床上，扁枕头垫腰，准备连续睡眠",
    "准备午睡2小时",
    "睡着了",
    "刚醒",
    "睡足",
    "睡了8小时还没醒",
  ]) {
    expect(act(text)).toBeUndefined();
    expect(impact(b, c, "休息", text, Date.now())).toMatchObject({
      delta: 0,
      fatigue: 0,
      ache: 0,
    });
  }
  expect(act("睡前躺下垫腰", "护理")).toBeUndefined();
  expect(act("已醒，实睡240分钟")?.fatigue).toBe(-26.5);
  expect(act("午睡醒了，睡了三十分钟")?.fatigue).toBe(-3.312);
  const e = act("已醒，实睡八小时")!;
  expect(e.fatigue).toBe(-53);
  b.events.push(e);
  expect(
    fromAction(b, { 病项: c.name, 事件: "休息", 详情: "醒了，睡了8小时" }, 2),
  ).toBeUndefined();
});

it('无效动作、重复护理和一场演唱会的局部影响',()=>{
 const {b,c}=setup(); b.enabled=b.auto=true;
 const leg=draft('膝伤','长期康复');b.cases.push(leg);
 const first=fromAction(b,{病项:c.name,事件:'工作',详情:'演唱会'},101)!;
 b.events.push(first);
 expect(fromAction(b,{病项:c.name,事件:'过劳',详情:'今天演唱会'},102)).toBeUndefined();
 const next=fromAction(b,{病项:leg.name,事件:'工作',详情:'演唱会'},101)!;
 expect(next.ache).toBeGreaterThan(0);expect(next.fatigue).toBe(0);
 for(const label of ['工作','护理'])expect(impact(b,c,label,'演唱会',Date.now(),'无效')).toMatchObject({delta:0,fatigue:0,ache:0});
 for(let i=0;i<3;i++)b.events.push({...entry(c.id,'护理','热敷'),careAction:true});
 expect(impact(b,c,'护理','热敷',Date.now())).toMatchObject({delta:0,fatigue:0,ache:0});
});
it('暂停整本手账七天不补进度，撤销自动计划不再立即生成',async()=>{
 const {setEnabled}=await import('../features/anyu/model');
 const {b,c}=setup();b.enabled=true;
 const t=Date.now();c.start=t-DAY;c.next=t+DAY;c.mode='自动';c.interval=1;
 const before=status(b,c,t).progress;
 const paused=setEnabled(b,false,t);
 const after=setEnabled(paused,true,t+7*DAY);
 expect(status(after,after.cases[0],t+7*DAY).progress).toBe(before);
 expect(after.cases[0].next).toBe(t+8*DAY);
 tick(after,t+8*DAY);
 const e=after.events.at(-1)!;expect(e.label).toBe('计划康复');
 undo(after,e.id);tick(after,t+8*DAY+1);
 expect(after.events.some(x=>x.label==='计划康复')).toBe(false);
});
it('跨六点连续夜聊仍补觉，夜间空档只在有回复后估算，午睡和回笼觉不吞',async()=>{
 const {sleepGap}=await import('../features/anyu/sleep');
 expect(planRest(char,wall('08:00'),wall('06:00'),null)?.awake).toBe(false);
 expect(planRest(char,wall('08:00'),wall('07:00'),null,0,true)?.awake).toBe(false);
 const wake={主体:"角色本人",状态:"已完成",事件:"休息",分类:"夜睡",自然夜睡:"true"};
 const gap=(a:string,z:string,content:string,actions:Record<string,string>[])=>sleepGap(char,[{role:'assistant',content,timestamp:wall(a)} as any],actions,wall(z));
 expect(gap('03:00','10:00','嗯',[wake])?.minutes).toBe(390);
 expect(gap('03:00','10:00','晚安',[])).toBeUndefined();
 expect(gap('08:00','09:00','补个回笼觉',[])).toBeUndefined();
 expect(gap('13:00','13:35','午睡一下',[{...wake,主体:'用户'}])).toBeUndefined();
 expect(gap('13:00','15:00','开会',[wake])).toBeUndefined();
});
