import {expect,it} from 'vitest';
import {diagnoseAwayFailure} from './amsgAwayFailure';
import {parseAmsgAwayTrace} from './amsgFirePack';

it.each([
  [400, 'context_length_exceeded', 'context'],
  [503, '无可用渠道', 'channel'],
  [503, 'service unavailable', 'api'],
  [429, 'rate_limit_exceeded', 'limit'],
  [524, 'gateway', 'gateway'],
  [200, 'not valid JSON', 'response'],
  [401, 'invalid_api_key', 'auth'],
] as const)('classifies %s %s without echoing upstream data', (llmStatus, hint, kind) => {
  const result = diagnoseAwayFailure({llmStatus,message:hint+' sk-secret https://private.invalid'},123,false,false);
  expect(result).toMatchObject({kind,status:llmStatus,elapsedMs:123,retry:false});
  expect(JSON.stringify(result)).not.toMatch(/secret|private/);
});
it('distinguishes confirmed response from attempt and reads legacy entries',()=>{
  expect(diagnoseAwayFailure(new Error(),10,null,false)?.kind).toBe('unknown');
  expect(diagnoseAwayFailure(new Error(),10,null,true)?.kind).toBe('after');
  const row={id:'a',at:1,occurrenceMs:1,stage:'failed'};
  const entries=parseAmsgAwayTrace(JSON.stringify({v:1,entries:[row,{...row,id:'b',failure:{kind:'api',signal:'secret'}}]}));
  expect(entries[0]).toEqual(row);
  expect(entries[1].failure).toEqual({kind:'api'});
});
