import {beforeEach,it,expect} from 'vitest';
import {ContextBuilder} from './context';
import {lastInnerStateKey} from './emotionState';
const char:any={id:'emotion-c',name:'C',scheduleFeatureEnabled:true,emotionConfig:{enabled:true},buffInjection:'BUFF_MARK'};
const user:any={name:'U'};
beforeEach(()=>localStorage.clear());
it('only chat and home read the shared latest state without a schedule',async ()=>{
 localStorage.setItem(lastInnerStateKey(char.id),'INNER_MARK');
 expect((await ContextBuilder.buildCoreContext(char,user))).not.toMatch(/BUFF_MARK|INNER_MARK/);
 for(const surface of ['chat','home'] as const){
  const core=(await ContextBuilder.buildCoreContext(char,user,true,undefined,undefined,undefined,{emotion:{surface}}));
  expect(core).toContain('BUFF_MARK');expect(core).toContain('INNER_MARK');
 }
 localStorage.setItem(lastInnerStateKey(char.id),'NEW_INNER');
 expect((await ContextBuilder.buildVolatileCoreState(char,{emotion:{surface:'chat'}}))).toContain('NEW_INNER');
});
it('disabled emotions omit both and explicit empty inner state suppresses stale cache',()=>{
 localStorage.setItem(lastInnerStateKey(char.id),'INNER_MARK');
 expect(ContextBuilder.buildEmotionContext({...char,emotionConfig:{enabled:false}},{surface:'home'})).toBe('');
 expect(ContextBuilder.buildEmotionContext({...char,scheduleFeatureEnabled:false},{surface:'chat'})).toBe('');
 expect(ContextBuilder.buildEmotionContext({...char,buffInjection:''},{surface:'chat',innerState:''})).toBe('');
});
it('split prompt includes emotions exactly once',async ()=>{
 localStorage.setItem(lastInnerStateKey(char.id),'INNER_MARK');
 const core=(await ContextBuilder.buildCoreContext(char,user,true,undefined,undefined,undefined,{deferVolatile:true,emotion:{surface:'chat'}}));
 const live=(await ContextBuilder.buildVolatileCoreState(char,{emotion:{surface:'chat'}}));
 expect((core+live).split('INNER_MARK')).toHaveLength(2);expect((core+live).split('BUFF_MARK')).toHaveLength(2);
});

it('reads legacy stored feelings without their user diagnoses/choreographed reply plan',()=>{
 const legacy='### [当前情绪底色]\n我有点疲惫。\n\n而你感受到的ta：\nTA一定在生气。\n\n这意味着你现在：\n- 必须认错。';
 const target={...char,buffInjection:legacy};
 for (const surface of ['chat','home'] as const) {
  const actual=ContextBuilder.buildEmotionContext(target,{surface,innerState:'自己的事还没忙完'});
  expect(actual).toContain('我有点疲惫');expect(actual).toContain('不规定本轮怎么回应');
  expect(actual).not.toContain('TA一定在生气');expect(actual).not.toContain('必须认错');
  expect(actual).toContain('自己的事还没忙完');expect(target.buffInjection).toBe(legacy);
 }
});
it('keeps new and manual emotion descriptions but does not treat them as instructions',()=>{
 for (const input of ['### 当前情绪\n- 开心（强度 2/3）','### [当前情绪底色]\n有些困。']) {
  expect(ContextBuilder.buildEmotionContext({...char,buffInjection:input},{surface:'chat',innerState:''})).toContain(input);
 }
});
