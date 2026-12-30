import {expect,it,vi} from 'vitest';
vi.mock('../features/experience/oracle',()=>({oracleContext:vi.fn().mockResolvedValue('')}));
import {ChatPrompts} from './chatPrompts';
const build=(enabled:boolean,appRules?:string)=>ChatPrompts.buildSystemPromptParts({id:'time-test',name:'角色',timeAwarenessEnabled:enabled} as any,{name:'用户'} as any,[],[],[],[],undefined,undefined,undefined,undefined,undefined,undefined,{appRules} as any);
it('anchors cross-hour history to the current clock without making a history segment',async()=>{
 const p=await build(true);
 expect(p.recencyTail).toContain('【历史时间锚点】');
 expect(p.recencyTail).toContain('当前时间 (Now)');
 expect(p.recencyTail).toContain('完整日期');
 expect(p.recencyTail).toContain('聊天轮数不代表时间');
 expect(p.recencyTail).toContain('凌晨聊过的话题即使下午又提起');
 expect(p.recencyTail).toContain('也不代表凌晨的事刚刚发生或刚刚说过');
 expect(p.recencyTail).toContain('旧心声、旧日程');
 expect(p.recencyTail).toContain('事件发生时间与消息时间可能不同');
 expect(p.recencyTail).toContain('跨零点');
 expect(p.recencyTail).not.toMatch(/04:30|归前一天|今天=|昨天=/);
 expect(p.recencyTail).toContain('用户和每个角色各有自己的生活日');
 expect(p.recencyTail).toContain('结束主睡眠、正式起床');
 expect(p.recencyTail).toContain('用户说“我醒了”只说明用户的情况');
 expect(p.recencyTail).toContain('午睡、回笼觉、夜里短醒不另算一天');
 expect(p.recencyTail).toContain('证据不足就不推断');
 expect(p.recencyTail).toContain('凌晨仍是当日凌晨');
 expect(p.recencyTail).toContain('真实日期、约定和日程仍按实际时间');
 expect(p.recencyTail).not.toMatch(/以12日凌晨|10日凌晨4点|11日凌晨3点/);
 expect(p.recencyTail).not.toMatch(/睡觉|睡醒|几点睡|几点醒|作息/);
 expect(p.stable).not.toContain('【历史时间锚点】');
});
it('does not infer that a character slept or that the user left during a several-hour gap',()=>{
 const previous={timestamp:Date.parse('2026-11-22T17:00:00Z')} as any;
 const now=Date.parse('2026-11-22T19:00:00Z');
 const hint=ChatPrompts.getTimeGapHint(previous,now,'Asia/Shanghai');
 expect(hint).toContain('2 小时');
 expect(hint).toContain('现在是深夜/清晨');
 expect(hint).not.toMatch(/正在睡觉|用户离开/);
});
it('respects disabled real-time awareness and separate application rules',async()=>{
 expect((await build(false)).recencyTail).not.toContain('【历史时间锚点】');
 expect((await build(true,'独立应用规则')).recencyTail).not.toContain('【历史时间锚点】');
});

it('keeps precise recall intact and guides casual replies outside the cached prefix', async () => {
 const recalled = '【相关旧记忆】2026-02-16 一起包了饺子';
 const make = (options: object) => ChatPrompts.buildSystemPromptParts(
   {id:'recall-time',name:'角色',memoryPalaceEnabled:true,memoryPalaceInjection:recalled} as any,
   {name:'用户'} as any,[],[],[],[],undefined,undefined,undefined,undefined,undefined,undefined,options as any);
 const p = await make({scene:'chat.private'});
 expect(p.volatileState).toContain(recalled);
 expect(p.stable).not.toContain('【闲聊回忆】');
 expect(p.recencyTail).toContain('超过一个月');
 expect(p.recencyTail).toContain('有依据才说');
 expect(p.recencyTail).toContain('对方问具体哪天');
 expect((await make({forFirePack:true})).recencyTail).toContain('【闲聊回忆】');
 expect((await build(false)).recencyTail).toContain('缺时间依据不猜');
 expect((await build(true,'独立应用规则')).recencyTail).not.toContain('【闲聊回忆】');
});
