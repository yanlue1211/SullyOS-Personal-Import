import {afterEach, describe, expect, it, vi} from 'vitest';
import {readChatRefreshTail, pickVoiceHydrationTargets} from './chatPerfHelpers';
import {DB} from './db';
import {ChatPrompts} from './chatPrompts';
import type {Message} from '../types';
const msg=(id:number, extra:Partial<Message>={})=>({id,charId:'c',role:'assistant',type:'text',content:String(id),timestamp:id,...extra} as Message);
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
describe('November tail adaptation',()=>{
 it('only reads the visible tail when it matches a full read',async()=>{
  const history=Array.from({length:400},(_,i)=>msg(i+1));
  const read=vi.fn(async n=>history.slice(-n));
  const actual=await readChatRefreshTail(read,30,()=>true);
  expect(read.mock.calls).toEqual([[46]]);
  expect(actual.slice(-30)).toEqual(history.slice(-30));
 });
 it('falls back for hidden records while preserving all visible messages',async()=>{
  const history=Array.from({length:200},(_,i)=>msg(i+1,{type:i>149?'system':'text'} as any));
  const visible=(m:Message)=>m.type==='text';const read=vi.fn(async n=>history.slice(-n));
  const actual=await readChatRefreshTail(read,30,visible);
  expect(read.mock.calls).toEqual([[46],[200]]);
  expect(actual.filter(visible).slice(-30)).toEqual(history.filter(visible).slice(-30));
 });
 it('keeps short histories and uses existing full fallback for historical positioning',async()=>{
  const read=vi.fn(async()=>[msg(1),msg(2)]);
  expect(await readChatRefreshTail(read,30,()=>true)).toEqual([msg(1),msg(2)]);
  expect(read).toHaveBeenCalledOnce();read.mockClear();
  await readChatRefreshTail(read,100000,()=>true);expect(read).toHaveBeenCalledWith(200);
 });
 it('skips empty voice lookups; invalidation makes a later new voice eligible',()=>{
  const history=[msg(1),msg(2),msg(3,{role:'user'}),msg(4,{type:'image'}),msg(5)];
  const empty=new Set([2]);const hasVoice=(id:number)=>id===1;
  expect(pickVoiceHydrationTargets(history,hasVoice,empty).map(m=>m.id)).toEqual([5]);
  empty.delete(2);expect(pickVoiceHydrationTargets(history,hasVoice,empty).map(m=>m.id)).toEqual([2,5]);
 });
 it.each([1,3,8,0,-2,2.5])('group cap %s produces byte-identical context to full group reading',async cap=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  const groupId='tail-cap-'+cap;const ids:number[]=[];
  for(let i=0;i<10;i++)ids.push(await DB.saveMessage({charId:'c',groupId,role:i%2?'assistant':'user',type:'text',content:'群消息'+i,timestamp:Date.now()-10000+i*100}));
  const groups:any=[{id:groupId,name:'测试群',members:['c'],privateContextCap:cap,archivedThroughMessageId:ids[2]}];
  const char:any={id:'c',name:'角色',systemPrompt:'测试'},user:any={name:'用户'};
  const all=await DB.getGroupMessages(groupId);
  const oldRead=vi.spyOn(DB,'getGroupMessages');
  const optimized=(await ChatPrompts.buildSystemPromptParts(char,user,groups,[],[],[])).volatileState;
  expect(oldRead).not.toHaveBeenCalled();
  if(cap<=0)expect(optimized).not.toContain('群消息');
  else expect(optimized.match(/群消息\d/g)).toHaveLength(Math.min(Math.floor(cap),7));
  vi.spyOn(DB,'getRecentGroupMessagesWithCount').mockResolvedValue({messages:all,totalCount:all.length});
  const full=(await ChatPrompts.buildSystemPromptParts(char,user,groups,[],[],[])).volatileState;
  expect(optimized).toBe(full);
 });
});
