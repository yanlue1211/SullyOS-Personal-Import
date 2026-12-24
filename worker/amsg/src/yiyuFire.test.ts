import { expect, it, vi } from 'vitest';
import { yiyuHandler, settleYiyuFire } from './yiyuFire';
import { YIYU_JOB_KIND } from '../../../features/yiyu/jobs';
import { AMSG_LIMITS_KEY } from '../../../utils/amsgLimits';
import { packStateValue } from '../../../utils/amsgFirePack';
const charId='char-1',id='00000000-0000-4000-8000-000000000001';
function setup(){
 const job={charId,id,status:'pending',ownerGeneration:0,context:JSON.stringify([{role:'system',content:'人设、User、世界书、私聊、记忆全范围'}]),plan:'顺路看看'};
 let lock:unknown=null;
 const readState=vi.fn(async()=>[{key:AMSG_LIMITS_KEY,value:JSON.stringify({v:1,selfScheduleEnabled:true,awaySceneLock:lock})}]);
 const authority=vi.fn(async(c:any)=>c.operation==='get'?job:c.operation==='current'?{root:{name:'冰箱',description:'日常'},contents:{items:[{id:'user-item',author:'user',type:'text'}]}}:c.operation==='claim'?{execute:true,job}:{});
 const scratch={yiyuJobAuthority:authority};
 const ctx:any={task:{uuid:id,credRefs:{chat:'char:'+charId+'/yiyu'}},readState,now:new Date('2026-12-09T12:00:00Z'),scratch};
 const taskMeta={amsgJobId:id,yiyuOwnerGeneration:0};
 return {job,ctx,authority,taskMeta,lock:(v:unknown)=>{lock=v;}};
}
it('uses full supplied context, checks scene and distinct credential before claiming, and produces a silent plan',async()=>{
 const s=setup();const plan=await yiyuHandler.beforeFire({ctx:s.ctx,charId,taskMeta:s.taskMeta});
 expect(plan).toHaveProperty('messages');if(!('messages'in plan))throw Error('missing');
 expect(JSON.stringify(plan.messages)).toContain('人设、User、世界书、私聊、记忆全范围');
 expect(s.authority.mock.calls.map(x=>x[0].operation)).toEqual(['get','current','claim']);
 const bad=setup();bad.ctx.task.credRefs.chat='char:'+charId+'/chat';await expect(yiyuHandler.beforeFire({ctx:bad.ctx,charId,taskMeta:bad.taskMeta})).rejects.toThrow('独立凭据');expect(bad.authority).not.toHaveBeenCalled();
});
it('blocks meetings before paying and rechecks a meeting that starts while generation is in flight',async()=>{
 const s=setup();s.lock('date');expect(await yiyuHandler.beforeFire({ctx:s.ctx,charId,taskMeta:s.taskMeta})).toMatchObject({skip:true});
 expect(s.authority.mock.calls.some(x=>x[0].operation==='claim')).toBe(false);
 const t=setup();const plan=await yiyuHandler.beforeFire({ctx:t.ctx,charId,taskMeta:t.taskMeta});if(!('state'in plan))throw Error('missing');t.lock('date');
 expect(await yiyuHandler.llmOutput({ctx:{...t.ctx,llmOutputText:'<一隅>{"action":"leave","items":[{"type":"text","text":"留一张纸"}]}</一隅>'},state:plan.state})).toMatchObject({decision:'skip-push'});
 expect(t.authority.mock.calls.some(x=>x[0].operation==='complete')).toBe(false);
});
it('successful real action stores through the authority and never emits any chat or notification',async()=>{
 const s=setup(),plan=await yiyuHandler.beforeFire({ctx:s.ctx,charId,taskMeta:s.taskMeta});if(!('state'in plan))throw Error('missing');
 const emitResult=vi.fn();const result=await yiyuHandler.llmOutput({ctx:{...s.ctx,emitResult,llmResponse:{usage:{prompt_tokens:10,prompt_tokens_details:{cached_tokens:8}}},llmOutputText:'<一隅>{"action":"read","ids":["user-item"]}</一隅>'},state:plan.state});
 expect(result).toMatchObject({decision:'skip-push'});expect(emitResult).not.toHaveBeenCalled();
 expect(s.authority).toHaveBeenCalledWith({operation:'complete',id,action:{action:'read',ids:['user-item']},usage:{prompt:10,cacheRead:8}});
});
it('empty finish creates no life content, truncated/invalid replies fail, and failure settlement does not generate a retry',async()=>{
 const s=setup(),plan=await yiyuHandler.beforeFire({ctx:s.ctx,charId,taskMeta:s.taskMeta});if(!('state'in plan))throw Error('missing');
 await yiyuHandler.llmOutput({ctx:{...s.ctx,llmOutputText:'<一隅结束/>'},state:plan.state});
 expect(s.authority).toHaveBeenCalledWith({operation:'complete',id,action:undefined,usage:undefined});
 await expect(yiyuHandler.llmOutput({ctx:{...s.ctx,llmOutputText:'错误正文'},state:plan.state})).rejects.toThrow('格式');
 await expect(yiyuHandler.llmOutput({ctx:{...s.ctx,llmOutputText:'<一隅结束/>',llmResponse:{choices:[{finish_reason:'length'}]}},state:plan.state})).rejects.toThrow('截断');
 expect(await settleYiyuFire({metadata:{amsgKind:YIYU_JOB_KIND},scratch:s.ctx.scratch,status:'failed'})).toBe(true);
});
it('bounded decompression rejects an oversized context before reserving any paid request',async()=>{
 const s=setup();s.job.context=await packStateValue(JSON.stringify([{role:'system',content:'x'.repeat(2100000)}]));
 await expect(yiyuHandler.beforeFire({ctx:s.ctx,charId,taskMeta:s.taskMeta})).rejects.toThrow('安全预算');
 expect(s.authority.mock.calls.some(x=>x[0].operation==='claim')).toBe(false);
});
it('cancelled and failed SDK receipts close the running job without retrying generation',async()=>{
 const s=setup();await yiyuHandler.beforeFire({ctx:s.ctx,charId,taskMeta:s.taskMeta});
 await settleYiyuFire({metadata:{amsgKind:YIYU_JOB_KIND},scratch:s.ctx.scratch,status:'cancelled'});
 expect(s.authority).toHaveBeenCalledWith({operation:'cancel',id});
 await settleYiyuFire({metadata:{amsgKind:YIYU_JOB_KIND},scratch:s.ctx.scratch,status:'failed',usage:{prompt_tokens:4}});
 expect(s.authority).toHaveBeenCalledWith({operation:'settle',id,status:'failed',error:'后台空间活动未完成，不自动重试付费请求',usage:{prompt:4}});
});

it('booking prompt allows real data-only doodles, not raw SVG source',async()=>{
 const s=setup();Object.assign(s.job,{reservedDay:'2026-12-09'});
 const plan=await yiyuHandler.beforeFire({ctx:s.ctx,charId,taskMeta:s.taskMeta});
 if(!('messages'in plan))throw Error('missing');
 expect(JSON.stringify(plan.messages)).toContain('drawing');
 expect(JSON.stringify(plan.messages)).toContain('不输出SVG/HTML源码');
});

it('only a web client that negotiated rich drawing gets the new SVG-and-caption guidance',async()=>{
 const s=setup();Object.assign(s.job,{reservedDay:'2026-12-09',richDrawing:true});
 const plan=await yiyuHandler.beforeFire({ctx:s.ctx,charId,taskMeta:s.taskMeta});
 if(!('messages'in plan))throw Error('missing');
 const prompt=JSON.stringify(plan.messages);
 expect(prompt).toContain('静态 SVG');expect(prompt).toContain('caption');expect(prompt).toContain('linearGradient');
 expect(prompt).not.toContain('不输出SVG/HTML源码');
});
