import {it,expect,vi,afterEach} from 'vitest';
import {ContextBuilder} from './context';
import {buildStoryCharacterContextParts} from './storyTheaterContextParts';
import {compileStoryPreset,BUILTIN_NIGHT_SCREENING_PRESET,appendStoryUserTurn} from './storyTheater';
import {toAnthropicRequest} from './anthropicApi';
import * as schedules from './dailySchedule';
const preset=(history=true)=>({...structuredClone(BUILTIN_NIGHT_SCREENING_PRESET),document:{...structuredClone(BUILTIN_NIGHT_SCREENING_PRESET.document),prompts:[
 {id:'a',enabled:true,role:'system',marker:'characters',content:''},
 {id:'p',enabled:true,role:'system',marker:'user',content:''},
 {id:'s',enabled:true,role:'system',marker:'scenario',content:''},
 {id:'h',enabled:history,role:'system',marker:'history',content:''},
]}} as any);
const history=Array.from({length:30},(_,i)=>({role:i%2?'assistant':'user',content:'past '+i})) as any;
const compile=(round:number,p=preset(),rows=history)=>compileStoryPreset({preset:p,userName:'小明',characterNames:['角色甲'],historyMessages:rows,
 slots:{actors:'固定角色',persona:'固定身份',scenario:'固定场景',worldBefore:'',worldAfter:''},
 liveSlots:{actors:'本轮召回 '+round,persona:'面具召回 '+round,scenario:'档案召回 '+round}});
const native=(r:any)=>toAnthropicRequest({model:'claude-opus-5-5',messages:appendStoryUserTurn(r.messages,'继续',r.assistantPrefill,true)});
const prefix=(r:any)=>{const n=native(r);const blocks=n.messages.flatMap((m:any)=>m.content);const last=blocks.findLastIndex((b:any)=>b.cache_control);return {system:n.system,blocks:blocks.slice(0,last+1)};};
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it('keeps preset order and the actual history cached while actor, mask and archive recalls change',()=>{
 const a=compile(1),b=compile(2);expect(prefix(a)).toEqual(prefix(b));
 expect(JSON.stringify(prefix(a))).toContain('past 29');expect(JSON.stringify(prefix(a))).not.toContain('本轮召回');
 for(const text of ['本轮召回 2','面具召回 2','档案召回 2'])expect(JSON.stringify(native(b))).toContain(text);
 expect(a.messages.slice(0,3).map(m=>m.content)).toEqual(['固定角色','固定身份','固定场景']);
});
it('does not re-enable disabled slots, inject memory for missing slots, or move assistant prefill',()=>{
 const p=preset();p.document.prompts[0].enabled=false;p.document.assistantPrefill='正文开头';
 const r=compile(1,p);expect(JSON.stringify(r)).not.toContain('本轮召回');
 expect(appendStoryUserTurn(r.messages,'继续',r.assistantPrefill).at(-1)).toEqual({role:'assistant',content:'正文开头'});
 expect(appendStoryUserTurn(r.messages,'继续',r.assistantPrefill,true).at(-1)?.role).toBe('user');
});
it.each([false,true])('preserves first-turn/disabled-history slot context without creating fake dialogue (history=%s)',enabled=>{
 const r=compile(1,preset(enabled),[]);expect(r.messages.every(m=>m.role==='system')).toBe(true);
 expect(r.messages[0].content).toBe('固定角色\n\n本轮召回 1');
});
it.each([false,true])('splits the original core context without another retrieval or losing carried text (realTime=%s)',async realTime=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-11T12:00:00Z'));
 vi.spyOn(schedules,'getDailyScheduleForChar').mockResolvedValue(null);
 const char:any={id:'a',name:'角色甲',systemPrompt:'固定角色甲',memoryPalaceEnabled:true,memories:[],customTimezoneEnabled:true,customTimezone:'UTC'};
 const input:any={char,user:{name:'小明'},recalled:'角色甲的召回一',recent:[{id:1,charId:'a',role:'user',type:'text',content:'携带的原文一',timestamp:1}],identityName:'面具',header:'[剧情角色：角色甲]',skipWorldbookIds:new Set(),realTime};
 const a=await buildStoryCharacterContextParts(input);vi.setSystemTime(new Date('2026-11-11T12:02:00Z'));
 const b=await buildStoryCharacterContextParts({...input,recalled:'角色甲的召回二'});
 expect(a.stable).toBe(b.stable);expect(a.stable).not.toContain('召回一');expect(a.stable).not.toContain('当前时间 (Now)');
 expect(a.live).toContain('角色甲的召回一');expect(b.stable).toContain('携带的原文一');
 expect(b.live).not.toContain('携带的原文一');
 const changed=await buildStoryCharacterContextParts({...input,recent:[{...input.recent[0],content:'携带的原文二'}]});
 expect(changed.stable).toContain('携带的原文二');expect(changed.stable).not.toContain('携带的原文一');
 expect(a.live.includes('当前时间 (Now)')).toBe(realTime);
 expect(char).not.toHaveProperty('memoryPalaceInjection');
});

it('caches real history after fixed preset user/assistant examples and system slots', () => {
    const p = preset();
    p.document.prompts.unshift(
        {id: 'example-user', enabled: true, role: 'user', content: '固定示例请求'},
        {id: 'example-assistant', enabled: true, role: 'assistant', content: '固定示例回复'},
    );
    const a = compile(1, p), b = compile(2, p);
    expect(prefix(a)).toEqual(prefix(b));
    expect(JSON.stringify(prefix(a))).toContain('past 29');
    expect(JSON.stringify(prefix(a))).not.toContain('本轮召回');
    expect(a.messages.find(message => message.content === '固定角色')?.name).toBe('sully_history_context');
    expect(a.messages.find(message => message.content.includes('本轮剧情上下文'))?.name).toBeUndefined();
});

it('preserves the previous cached history prefix when the scene gains another dialogue pair', () => {
    const a = native(compile(1));
    const b = native(compile(2, preset(), [...history,
        {role: 'user', content: '下一轮推进'},
        {role: 'assistant', content: '下一轮正文'},
    ]));
    const flatten = (request: any) => request.messages.flatMap((message: any) => message.content.map((block: any) => ({role: message.role, ...block})));
    const oldBlocks = flatten(a);
    const end = oldBlocks.findLastIndex((block: any) => block.cache_control);
    const strip = ({cache_control: _cache, ...block}: any) => block;
    expect(flatten(b).slice(0, end + 1).map(strip)).toEqual(oldBlocks.slice(0, end + 1).map(strip));
});

it('places the built-in V6.27 stable rules before history while keeping final format rules after it', () => {
    const builtin = structuredClone(BUILTIN_NIGHT_SCREENING_PRESET);
    const compiled = compile(1, builtin);
    const indexOf = (needle: string) => compiled.messages.findIndex(message => message.content.includes(needle));
    const style = indexOf('旁白不是中立摄像头');
    const firstHistory = indexOf('past 0');
    const lastFormat = indexOf('格式是输出协议');
    expect(style).toBeGreaterThanOrEqual(0);
    expect(firstHistory).toBeGreaterThan(style);
    expect(lastFormat).toBeGreaterThan(firstHistory);
    expect(compiled.messages[style].name).toBe('sully_history_context');
    expect(JSON.stringify(prefix(compiled))).toContain('旁白不是中立摄像头');
    expect(JSON.stringify(prefix(compiled))).not.toContain('本轮召回 1');
    expect(JSON.stringify(prefix(compiled))).not.toContain('格式是输出协议');
    // Request optimization must not change the user-facing prompt editor order.
    const sourceOrder = builtin.document.prompts.map(prompt => prompt.id);
    expect(sourceOrder.indexOf('chatHistory')).toBeLessThan(sourceOrder.indexOf('nmj-v3-style-default'));
});

it('keeps custom/duplicated preset ordering and disabled history behavior untouched', () => {
    const imported: any = {...structuredClone(BUILTIN_NIGHT_SCREENING_PRESET), id: 'custom-scene', builtIn: false};
    const customMessages = compile(1, imported).messages;
    const customHistory = customMessages.findIndex(message => message.content === 'past 0');
    const customStyle = customMessages.findIndex(message => message.content.includes('旁白不是中立摄像头'));
    expect(customHistory).toBeGreaterThanOrEqual(0);
    expect(customStyle).toBeGreaterThan(customHistory);
    const builtinNoHistory: any = structuredClone(BUILTIN_NIGHT_SCREENING_PRESET);
    builtinNoHistory.document.prompts.find((prompt: any) => prompt.marker === 'history').enabled = false;
    const disabled = compile(1, builtinNoHistory);
    expect(disabled.messages.some(message => message.content === 'past 0')).toBe(false);
    expect(JSON.stringify(disabled.messages)).toContain('本轮召回 1');
});

it('preserves cached V6.27 history prefix across 12 growing rounds and changing live recalls', () => {
    const builtin = structuredClone(BUILTIN_NIGHT_SCREENING_PRESET);
    const blocks = (round: number) => {
        const rows = Array.from({length: 24 + round}, (_, i) => ({
            role: i % 2 ? 'assistant' : 'user',
            content: 'scene history ' + i,
        })) as any;
        const payload = compile(round, builtin, rows);
        const request = native(payload);
        return {request, blocks: request.messages.flatMap((message: any) => message.content.map((block: any) => ({role: message.role, ...block})))};
    };
    const stripCache = ({cache_control: _cache, ...block}: any) => block;
    let previous: ReturnType<typeof blocks> | null = null;
    for (let round = 0; round < 12; round++) {
        const current = blocks(round);
        expect(current.blocks.filter((block: any) => block.cache_control).length).toBeLessThanOrEqual(3);
        if (previous) {
            const end = previous.blocks.findLastIndex((block: any) => block.cache_control);
            expect(end).toBeGreaterThanOrEqual(0);
            expect(current.blocks.slice(0, end + 1).map(stripCache)).toEqual(
                previous.blocks.slice(0, end + 1).map(stripCache)
            );
            expect(current.request.system).toEqual(previous.request.system);
        }
        previous = current;
    }
});

it.each([true,false])('keeps the starwish receipt out of the native stable system and historical checkpoints (history=%s)',async(enabled)=>{
 const {insertStorySceneWishContext}=await import('../features/starwish/sceneAction');
 const r=compile(1,preset(enabled));
 const plain=appendStoryUserTurn(r.messages,'继续',r.assistantPrefill,true);
 const pending=appendStoryUserTurn(r.messages,'继续',r.assistantPrefill,true);
 const receipt='【刚完成的现场拆阅 · 本轮承接】浅粉色纸条唯一原文';
 insertStorySceneWishContext(pending,receipt,pending.length-1);
 if(pending.at(-1)?.role!=='user')pending.push({role:'user',content:'请按以上要求继续本轮剧情。'});
 const a=toAnthropicRequest({model:'claude-opus-5-5',messages:plain}),b=toAnthropicRequest({model:'claude-opus-5-5',messages:pending});
 const flat=(n:any)=>n.messages.flatMap((m:any)=>m.content);
 const strip=(x:any)=>{const {cache_control,...rest}=x;return rest;};
 expect(JSON.stringify(b.system)).not.toContain(receipt);
 expect(JSON.stringify(b.messages)).toContain(receipt);
 const blocks=flat(b),end=blocks.findLastIndex((x:any)=>x.cache_control);
 expect(JSON.stringify(blocks.slice(0,end+1))).not.toContain(receipt);
 if(enabled){
  expect(b.system).toEqual(a.system);
  const old=flat(a),last=old.findLastIndex((x:any)=>x.cache_control);
  expect(blocks.slice(0,last+1).map(strip)).toEqual(old.slice(0,last+1).map(strip));
 }
});
