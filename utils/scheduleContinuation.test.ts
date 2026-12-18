import {it,expect} from 'vitest';
import {buildThinkingChainPrompt} from './thinkingChainPrompt';
import {scheduleContinuation} from './scheduleContinuation';
it('Opus 5.5 continuation keeps signed native blocks and receipts, drops the app reasoning request and unsigned echoes',()=>{
 const signed=[{type:'thinking',signature:'sig',thinking:'signed'},{type:'tool_use',id:'c'}];
 const messages=[{role:'system',content:'聊天'+buildThinkingChainPrompt('A','B')+'尾部'},
 {role:'assistant',tool_calls:[{id:'c'}],reasoning_content:'echo',anthropic_content:signed},
 {role:'tool',tool_call_id:'c',content:'done'}];
 const out=scheduleContinuation(messages,'Claude-Opus-5-5-thinking','A','B');
 expect(out[0].content).toBe('聊天尾部');
 expect(out[1].anthropic_content).toEqual(signed);
 expect(out[1]).not.toHaveProperty('reasoning_content');
 expect(out[2]).toEqual(messages[2]);
 expect(scheduleContinuation(messages,'claude-opus-4.6','A','B')).toBe(messages);
 expect(messages[1].reasoning_content).toBe('echo');
});
it.each(['抱歉，我不能经常这样。','[Request declined] upstream message (REASONING_EXTRACTION)'])('retains the actual response %s',content=>{
 const history=[{role:'assistant',content,tool_calls:[{id:'c'}]}];
 expect(scheduleContinuation(history,'opus-5-5','A')).toEqual(history);
});
