import { LIFE_DIVERSITY_PROMPT } from './chatPromptPreferences';
import { afterEach, expect, it, vi } from 'vitest';
import { generateDailyScheduleForChar } from './scheduleGenerator';
import { ContextBuilder } from './context';
import { DB } from './db';
import { getScheduleDateKey } from './scheduleTime';
import { addLocalDays } from './localDate';
import { buildScheduleContinuityPrompt, getScheduleEventDirection, loadRecentSchedulePlans } from './scheduleContinuity';
const api = { baseUrl:'https://schedule.example/v1', apiKey:'test', model:'test' };
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('coalesces concurrent automatic requests but allows manual reroll after saving the day', async()=>{
 vi.spyOn(ContextBuilder,'buildCharacterRequest').mockImplementation(async(_input,messages)=>messages as any);
 const fetcher=vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({slots:[{startTime:'08:00',activity:'画画'},{startTime:'18:00',activity:'散步'}]})}}]}),{status:200,headers:{'Content-Type':'application/json'}})); vi.stubGlobal('fetch',fetcher);
 const char={id:`schedule-gen-${Date.now()}`,name:'画师',scheduleFeatureEnabled:true,scheduleStyle:'lifestyle',systemPrompt:'画师',memories:[],description:''} as any;
 const results=await Promise.all([generateDailyScheduleForChar(char,{name:'用户'} as any,api),generateDailyScheduleForChar(char,{name:'用户'} as any,api)]);
 expect(results[0]?.slots).toHaveLength(2);expect(results[1]).toEqual(results[0]);expect(fetcher).toHaveBeenCalledTimes(1);
 expect((await DB.getDailySchedule(char.id,getScheduleDateKey(char)))?.slots).toHaveLength(2);
 expect(await generateDailyScheduleForChar(char,{name:'用户'} as any,api,false)).toEqual(results[0]);expect(fetcher).toHaveBeenCalledTimes(1);
 await generateDailyScheduleForChar(char,{name:'用户'} as any,api,true);expect(fetcher).toHaveBeenCalledTimes(2);
 const prompts = vi.mocked(ContextBuilder.buildCharacterRequest).mock.calls.map(call=>JSON.stringify(call[1]));
 expect(prompts[0]).toContain('从当天00:00开始');
 expect(prompts[1]).not.toContain('从当天00:00开始');
});
it('failed manual reroll never overwrites the previously stored plan', async()=>{
 vi.spyOn(ContextBuilder,'buildCharacterRequest').mockImplementation(async(_input,messages)=>messages as any);
 let called=0;
 const fetcher=vi.fn(async()=>++called===1
   ? new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({slots:[{startTime:'08:00',activity:'已确定的工作'},{startTime:'18:00',activity:'晚间安排'}]})}}]}),{status:200,headers:{'Content-Type':'application/json'}})
   : new Response('',{status:500}));
 vi.stubGlobal('fetch',fetcher);
 const char={id:`schedule-preserve-${Date.now()}`,name:'角色',scheduleFeatureEnabled:true,systemPrompt:'角色',memories:[],description:''} as any;
 const saved=await generateDailyScheduleForChar(char,{name:'用户'} as any,api);
 expect(saved?.slots).toHaveLength(2);
 expect(await generateDailyScheduleForChar(char,{name:'用户'} as any,api,true)).toBeNull();
 expect(await DB.getDailySchedule(char.id,getScheduleDateKey(char))).toEqual(saved);
 expect(fetcher).toHaveBeenCalledTimes(2);
});
it('does not repeatedly spend requests after a failed automatic daily attempt', async()=>{
 vi.spyOn(ContextBuilder,'buildCharacterRequest').mockImplementation(async(_input,messages)=>messages as any);
 const fetcher=vi.fn(async()=>new Response('',{status:500}));vi.stubGlobal('fetch',fetcher);
 const char={id:`schedule-fail-${Date.now()}`,name:'角色',scheduleFeatureEnabled:true,systemPrompt:'角色',memories:[],description:''} as any;
 expect(await generateDailyScheduleForChar(char,{name:'用户'} as any,api)).toBeNull();
 expect(await generateDailyScheduleForChar(char,{name:'用户'} as any,api)).toBeNull();expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(['lifestyle', 'mindful'])('sends life diversity to physical-life schedules only (%s), keeping the slots protocol and single request', async style => {
 vi.spyOn(ContextBuilder,'buildCharacterRequest').mockImplementation(async(_input,messages)=>messages as any);
 const fetcher=vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({slots:[{startTime:'08:00',activity:'排练'}]})}}]}),{status:200,headers:{'Content-Type':'application/json'}}));vi.stubGlobal('fetch',fetcher);
 const char={id:`schedule-diversity-${style}-${Date.now()}`,name:'角色',scheduleFeatureEnabled:true,scheduleStyle:style,systemPrompt:'角色',memories:[],description:''} as any;
 await generateDailyScheduleForChar(char,{name:'用户'} as any,api);
 expect(fetcher).toHaveBeenCalledTimes(1);
 const messages=JSON.parse((fetcher.mock.calls[0] as any)[1].body).messages;
 const sent=messages.map((message:any)=>message.content).join('\n');
 expect(sent.includes(LIFE_DIVERSITY_PROMPT)).toBe(style==='lifestyle');
 expect(sent.includes('跨日生活连续性')).toBe(style==='lifestyle');
 expect(sent).toContain('只输出 JSON {"slots":[{"startTime":"08:00","activity":"活动","description":"简要计划","emoji":"☀️"}]}');
 expect(sent).toContain('不生成情绪或预设心声');
});

it('reads seven prior calendar days, not today or another character; sends only short activity summaries', async () => {
 const char={id:`schedule-history-${Date.now()}`,name:'歌手',scheduleFeatureEnabled:true,scheduleStyle:'lifestyle',systemPrompt:'时代少年团艺人',memories:[],description:''} as any;
 const today=getScheduleDateKey(char);
 const prior=addLocalDays(today,-1);
 const oldest=addLocalDays(today,-7);
 const row=(id:string,date:string,activity:string)=>({id:`${id}_${date}`,charId:id,date,generatedAt:new Date(date+'T12:00:00').getTime(),slots:[{startTime:'10:00',activity,description:'PRIVATE_DESCRIPTION_NOT_NEEDED'}]});
 for(const record of [row(char.id,prior,'健身'),row(char.id,oldest,'录音'),row(char.id,addLocalDays(today,-8),'八天前的活动'),row('unrelated-char',prior,'他人活动')]) await DB.saveDailySchedule(record);
 const history=await loadRecentSchedulePlans(char.id,today);
 expect(history.map(s=>s.date)).toEqual([oldest,prior]);
 vi.spyOn(ContextBuilder,'buildCharacterRequest').mockImplementation(async(_input,messages)=>messages as any);
 const fetcher=vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({slots:[{startTime:'08:00',activity:'休息'}]})}}]}),{status:200,headers:{'Content-Type':'application/json'}}));vi.stubGlobal('fetch',fetcher);
 await generateDailyScheduleForChar(char,{name:'用户'} as any,api);
 expect(fetcher).toHaveBeenCalledTimes(1);
 const sent=JSON.parse((fetcher.mock.calls[0] as any)[1].body).messages.map((m:any)=>m.content).join('\n');
 expect(sent).toContain(prior+'：健身');expect(sent).toContain(oldest+'：录音');
 expect(sent).toContain('至少一半');expect(sent).toContain('不是实际发生证明');
 expect(sent).not.toContain('PRIVATE_DESCRIPTION_NOT_NEEDED');expect(sent).not.toContain('八天前的活动');expect(sent).not.toContain('他人活动');expect(sent).not.toContain('约八成');
 expect(await DB.getDailySchedule(char.id,prior)).toEqual(history[1]);
});
it('uses a stable 3/4-day cadence, with no forced events on replanning',()=>{
 const id='char-cadence'; const days=Array.from({length:28},(_,i)=>addLocalDays('2026-11-01',i));
 const eventDays=days.map((d,i)=>getScheduleEventDirection(id,d)?i:-1).filter(i=>i>=0);
 expect(eventDays).toHaveLength(8);
 for(let i=1;i<eventDays.length;i++)expect([3,4]).toContain(eventDays[i]-eventDays[i-1]);
 const date=days[eventDays[0]];
 expect(getScheduleEventDirection(id,date)).toBe(getScheduleEventDirection(id,date));
 expect(buildScheduleContinuityPrompt(id,date,[],false)).toContain('今日可选生活小插曲');
 expect(buildScheduleContinuityPrompt(id,date,[],true)).not.toContain('今日可选生活小插曲');
 expect(buildScheduleContinuityPrompt(id,date,[],true)).toContain('不额外抽取随机事件');
});
it('missing or failed history reads do not prevent generating a plan', async()=>{
 vi.spyOn(DB,'getDailySchedule').mockRejectedValueOnce(new Error('read error')).mockResolvedValue(null);
 expect(await loadRecentSchedulePlans('empty','2026-11-30')).toEqual([]);
 expect(buildScheduleContinuityPrompt('empty','2026-11-30',[],false)).toContain('暂无可用历史日程');
});

it('手动模式只读缓存，未生成时不调用模型也不占自动额度，明确点击仍能生成', async () => {
    const char = {id:'schedule-manual', name:'画师', scheduleFeatureEnabled:true, scheduleStyle:'lifestyle',
        scheduleGenerationMode:'manual', systemPrompt:'画师', memories:[], description:''} as any;
    const user = { name: '用户' } as any;
    const build = vi.spyOn(ContextBuilder,'buildCharacterRequest').mockImplementation(async (_,messages) => messages as any);
    const fetcher = vi.fn(async () => new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({
        slots:[{startTime:'08:00',activity:'画画'},{startTime:'18:00',activity:'散步'}]
    })}}]}),{status:200,headers:{'Content-Type':'application/json'}}));
    vi.stubGlobal('fetch',fetcher);
    expect(await generateDailyScheduleForChar(char,user,api)).toBeNull();
    expect(build).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    const saved = await generateDailyScheduleForChar(char,user,api,true);
    expect(saved?.slots).toHaveLength(2);
    expect(await generateDailyScheduleForChar(char,user,api)).toEqual(saved);
    expect(fetcher).toHaveBeenCalledOnce();
    await DB.deleteDailySchedule(char.id,getScheduleDateKey(char));
    expect((await generateDailyScheduleForChar({...char,scheduleGenerationMode:'auto'},user,api))?.slots).toHaveLength(2);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await DB.deleteDailySchedule(char.id,getScheduleDateKey(char));
});

it('stops a shared daily request, rejects late delivery and permits a deliberate retry',async()=>{
 const {rounds,roundKey,stopDay,stoppedAt}=await import('./scheduleStop');
 const {landDailyScheduleResponse}=await import('./scheduleGenerator');
 const char={id:'stop-'+Date.now(),name:'测试',scheduleFeatureEnabled:true,systemPrompt:'测试',memories:[],description:''} as any;
 const date=getScheduleDateKey(char),user={name:'用户'} as any;
 const data={choices:[{message:{content:JSON.stringify({slots:[{startTime:'08:00',activity:'散步'}]})}}]};
 vi.spyOn(ContextBuilder,'buildCharacterRequest').mockImplementation(async(_input,messages)=>messages as any);
 const fetcher=vi.fn(async()=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}}));
 vi.stubGlobal('fetch',fetcher);
 const start=Date.now(),p=generateDailyScheduleForChar(char,user,api,true);
 stopDay(char.id,date);
 rounds.get(roundKey(char.id,date))!.abort();
 expect(await p).toBeNull();
 expect(await generateDailyScheduleForChar(char,user,api)).toBeNull();
 expect(await landDailyScheduleResponse(data,char,{date,force:true,homePrompt:false,requestedAt:start})).toBeNull();
 expect(stoppedAt(char.id,addLocalDays(date,1))).toBe(0);
 expect(stoppedAt('other',date)).toBe(0);
 expect(fetcher).not.toHaveBeenCalled();
 expect(await generateDailyScheduleForChar(char,user,api,true)).toBeTruthy();
 expect(fetcher).toHaveBeenCalledTimes(1);
});
