import {describe,expect,it,vi} from 'vitest';
import {auxiliaryApiHeaders,isRunnableAuxiliaryApi,resolveAuxiliaryApi,validateAuxiliaryApiDraft} from './auxiliaryApi';
const main:any={baseUrl:'https://main.test/v1',apiKey:'private-main',model:'expensive-main',apiType:'anthropic',stream:true};
describe('ordinary auxiliary API slots without preset binding',()=>{
 it.each([undefined,null,{}, {baseUrl:'  ',apiKey:'  ',model:'\n',stream:false}])('empty slot %j follows the complete main config',slot=>{
  expect(validateAuxiliaryApiDraft(slot)).toEqual({kind:'blank'});expect(resolveAuxiliaryApi(slot,main)).toBe(main);
 });
 it.each([{apiKey:'isolated-key'},{baseUrl:'https://other.test/v1'},{model:'other'},{baseUrl:'javascript:bad',model:'other'},{baseUrl:'https://user:pass@other.test/v1',model:'other'}])('blocks incomplete or unsafe draft %j',slot=>{
  expect(validateAuxiliaryApiDraft(slot).kind).toBe('incomplete');
 });
 it('keeps anonymous credentials empty and never fills from a different provider',()=>{
  const draft={baseUrl:'http://localhost:1234/v1',apiKey:'',model:'local'};
  const result=validateAuxiliaryApiDraft(draft);expect(result).toEqual({kind:'valid',normalized:draft});
  const api=resolveAuxiliaryApi(draft,main);expect(api).toMatchObject({...draft,apiType:'openai'});expect(isRunnableAuxiliaryApi(api)).toBe(true);
  expect(auxiliaryApiHeaders(api)).toEqual({'Content-Type':'application/json'});expect(JSON.stringify(api)).not.toContain('private-main');
 });
 it('a partial old stored slot remains isolated and never borrows missing main credentials',()=>{
  const api=resolveAuxiliaryApi({baseUrl:'https://other.test/v1'},main);
  expect(api).toMatchObject({baseUrl:'https://other.test/v1',apiKey:'',model:''});expect(isRunnableAuxiliaryApi(api)).toBe(false);
  expect(JSON.stringify(api)).not.toContain('private-main');expect(JSON.stringify(api)).not.toContain('expensive-main');
 });
 it('retains a configured slot on HTTP failure without calling main or retrying',async()=>{
  const stored={baseUrl:'https://own.test/v1',apiKey:'own-key',model:'own'};
  const fetcher=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response('own-key',{status:401}));vi.stubGlobal('fetch',fetcher);
  const warning=vi.spyOn(console,'warn').mockImplementation(()=>{});
  try{
   const {requestEmotionEval}=await import('./emotionEvalCore');
   const result=await requestEmotionEval(resolveAuxiliaryApi(stored,main),'测试输入');
   expect(result.raw).toBeNull();expect(result.error).toContain('401');expect(result.error).not.toContain('own-key');
   expect(fetcher).toHaveBeenCalledOnce();expect(fetcher.mock.calls[0][0]).toBe('https://own.test/v1/chat/completions');
   expect(JSON.stringify(fetcher.mock.calls)).not.toContain('private-main');expect(JSON.stringify(fetcher.mock.calls)).not.toContain('expensive-main');
   expect(stored).toEqual({baseUrl:'https://own.test/v1',apiKey:'own-key',model:'own'});
  }finally{warning.mockRestore();vi.unstubAllGlobals();}
 });
});
