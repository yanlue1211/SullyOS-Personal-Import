import {expect,it,vi} from 'vitest';
vi.mock('../features/experience/oracle',()=>({oracleContext:vi.fn().mockResolvedValue('')}));
import {ChatPrompts} from './chatPrompts';
const build=(enabled:boolean,appRules?:string)=>ChatPrompts.buildSystemPromptParts({id:'time-test',name:'角色',timeAwarenessEnabled:enabled} as any,{name:'用户'} as any,[],[],[],[],undefined,undefined,undefined,undefined,undefined,undefined,{appRules} as any);
it('anchors historical events to full dates in the uncached final reminder, not the stable prefix',async()=>{
 const p=await build(true);
 expect(p.recencyTail).toContain('未归档的原始聊天');
 expect(p.recencyTail).toContain('完整年、月、日、时、分');
 expect(p.recencyTail).toContain('不能只比较几点几分');
 expect(p.recencyTail).toContain('不能把发言日期当成事件日期');
 expect(p.recencyTail).toContain('话题延续不表示旧事件仍在发生');
 expect(p.recencyTail).toContain('零点不强行切断');
 expect(p.recencyTail).toContain('一天前的事');
 expect(p.recencyTail).not.toMatch(/以12日凌晨|10日凌晨4点|11日凌晨3点/);
 expect(p.recencyTail).not.toMatch(/睡觉|睡醒|几点睡|几点醒|作息/);
 expect(p.stable).not.toContain('【回复前核对时间】');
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
 expect((await build(false)).recencyTail).not.toContain('【回复前核对时间】');
 expect((await build(true,'独立应用规则')).recencyTail).not.toContain('【回复前核对时间】');
});
