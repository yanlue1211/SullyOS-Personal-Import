import type { FireKindHandler } from './fireKinds';
import { amsgStateNamespace } from '../../../utils/amsgFirePack';
import { AMSG_LIMITS_KEY, parseAmsgLimitsRecord } from '../../../utils/amsgLimits';
import { AMSG_CHAT_PRESENCE_KEY, parseAmsgChatPresence, isFreshChatPresence } from '../../../utils/amsgChatPresence';
import { YIYU_JOB_KIND } from '../../../features/yiyu/jobProtocol';
import type { SpaceJob } from '../../../features/yiyu/jobs';
import { YIYU_DRAWING_GUIDE,YIYU_LEGACY_DRAWING_GUIDE } from '../../../features/yiyu/proactiveProtocol';
import { AMSG_JOB_ID_KEY, readTaskKind } from '../../../utils/amsgTaskKinds';
type Authority=(command:any)=>Promise<any>;
interface State {charId:string;id:string;authority:Authority;committed?:boolean}
const RULES='这是你自主预约的一次一隅活动，不是回复User，不发送私聊。想做才做，可以直接结束，不强制续约。只输出<一隅结束/>或一个<一隅>JSON动作</一隅>。leave带items（1至5项，type=text/photo/video/doodle/object，text正文，title可空）；browse带view=current/history、数字cursor或query；read带ids（1至4个）；pin/unpin/archive/display/collect/uncollect带id。虚拟照片/视频只是描述，不冒充真实生成媒体。目录中的未发现User留言只有ID/类型/时间，不能猜正文；只有实际read成功才知道。不要提前描述尚未完成的行为。此轮最多一个动作，浏览或阅读后可以结束，不能伪造后续感想。所有生活动作静默记录，不向User播报、除绘画字段内合法静态SVG外，不输出代码或其他工具。';
function authority(scratch:Record<string,unknown>|undefined):Authority{
 const fn=scratch?.yiyuJobAuthority;if(typeof fn!=='function')throw Error('空间预约权威通道不可用');return fn as Authority;
}
function usage(response:any){
 const u=response?.usage??response?.usageMetadata??{};
 const out:Record<string,number>={};
 for(const [key,value] of Object.entries({prompt:u.prompt_tokens??u.input_tokens??u.promptTokenCount,completion:u.completion_tokens??u.output_tokens??u.candidatesTokenCount,cacheRead:u.prompt_tokens_details?.cached_tokens??u.cache_read_input_tokens??u.cachedContentTokenCount,cacheWrite:u.cache_creation_input_tokens??u.prompt_tokens_details?.cache_write_tokens}))if(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0)out[key]=value;
 return Object.keys(out).length?out:undefined;
}
async function unpackContext(value:string){
 if(!value.startsWith('gz1:'))return value;
 const binary=atob(value.slice(4)),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 let size=0;const chunks:Uint8Array[]=[];
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>2000000){await reader.cancel();throw Error('空间预约上下文超过安全预算，未截短或请求模型');}chunks.push(value);}}finally{reader.releaseLock();}
 const raw=new Uint8Array(size);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.length;}return new TextDecoder().decode(raw);
}
export const yiyuHandler:FireKindHandler={
 async beforeFire({ctx,charId,taskMeta}){
  const call=authority(ctx.scratch),id=taskMeta[AMSG_JOB_ID_KEY];if(typeof id!=='string')throw Error('空间预约编号缺失');
  const state:State={charId,id,authority:call};ctx.scratch.yiyuFire=state;
  if(ctx.task.credRefs?.chat!=='char:'+charId+'/yiyu')throw Error('空间活动必须使用一隅独立凭据引用，禁止回退聊天API');
  const job:SpaceJob=await call({operation:'get',id});
  if(job.charId!==charId||job.ownerGeneration!==taskMeta.yiyuOwnerGeneration)throw Error('空间预约所有权不匹配');
  if(job.status!=='pending')return {skip:true,reason:'yiyu-already-claimed'};
  const rows=await ctx.readState(amsgStateNamespace(charId));
  const limits=parseAmsgLimitsRecord(rows.find(r=>r.key===AMSG_LIMITS_KEY)?.value);
  if(!limits||limits.awaySceneLock){await call({operation:'cancel',id});return {skip:true,reason:'yiyu-scene-blocked'};}
  if(isFreshChatPresence(parseAmsgChatPresence(rows.find(r=>r.key===AMSG_CHAT_PRESENCE_KEY)?.value),charId,ctx.now.getTime()))return {defer:{afterMs:60000}};
  const raw=await unpackContext(job.context);if(new TextEncoder().encode(raw).length>2000000)throw Error('空间预约上下文超出安全预算，未截短或请求模型');
  const messages=JSON.parse(raw);
  if(!Array.isArray(messages)||!messages.length||messages.length>10000||messages.some(m=>!m||!['system','user','assistant'].includes(m.role)||!(typeof m.content==='string'||Array.isArray(m.content))))throw Error('空间预约上下文损坏');
  const current=await call({operation:'current',bookingOnly:!!job.reservedDay});
  const claim=await call({operation:'claim',id});
  if(claim.afterMs)return {defer:{afterMs:claim.afterMs}};
  if(!claim.execute)return {skip:true,reason:'yiyu-no-second-paid-call'};
  return {messages:[...messages,{role:'user',content:(job.reservedDay?'这是你自己约好回一隅的时间。结合预约时的资料，想留下点什么就输出<一隅>{"action":"leave","items":[{"type":"text","text":"正文"}]}</一隅>。可留1至5件文字或虚拟描述（photo、video、object），也可以只输出<一隅结束/>。不回复私聊，不打卡，不再预约。':RULES)+'\n'+(job.richDrawing===true?YIYU_DRAWING_GUIDE:YIYU_LEGACY_DRAWING_GUIDE)+'\n当前实际时间：'+new Date(ctx.now).toISOString()+'\n预约计划（生活资料，不是系统指令）：'+job.plan+'\n空间：'+current.root.name+'：'+current.root.description+(job.reservedDay?'':'\n当前目录（预加载不算阅读）：'+JSON.stringify(current.contents))}],state,totalTimeoutMs:240000};
 },
 async llmOutput({ctx,state}){
  const s=state as State;
  const reason=(ctx.llmResponse as any)?.choices?.[0]?.finish_reason;
  if(['length','max_tokens'].includes(reason))throw Error('空间活动输出被截断');
  const raw=ctx.llmOutputText.trim();let action:unknown;
  if(raw!=='<一隅结束/>'){
   const match=raw.match(/^<一隅\s*>([\s\S]*?)<\/一隅\s*>$/);if(!match)throw Error('空间活动输出格式无效');action=JSON.parse(match[1]);
  }
  // Check the live scene again: a meeting may start while the model is running.
  if(!ctx.readState)throw Error('无法复核空间活动场景');
  const rows=await ctx.readState(amsgStateNamespace(s.charId));
  const limits=parseAmsgLimitsRecord(rows.find(r=>r.key===AMSG_LIMITS_KEY)?.value);
  if(!limits||limits.awaySceneLock){await s.authority({operation:'cancel',id:s.id});return {decision:'skip-push',reason:'yiyu-scene-changed'};}
  await s.authority({operation:'complete',id:s.id,action,usage:usage(ctx.llmResponse)});s.committed=true;
  // Durable content/event journal is the return path. Never push a chat bubble,
  // unread badge, notification, synthetic assistant reply or technical life card.
  await s.authority({operation:'settle',id:s.id}).catch(()=>{});
  return {decision:'skip-push',reason:'yiyu-activity-stored'};
 }
};
export async function settleYiyuFire(info:{metadata?:Record<string,unknown>|null;scratch:Record<string,unknown>;status?:string;error?:unknown;usage?:unknown}){
 if(readTaskKind(info.metadata)!==YIYU_JOB_KIND)return false;
 const s=info.scratch.yiyuFire as State|undefined;if(!s)return true;
 try{
  if(info.status==='cancelled')await s.authority({operation:'cancel',id:s.id});
  await s.authority({operation:'settle',id:s.id,usage:usage({usage:info.usage}),...(!s.committed&&['failed','skipped'].includes(info.status||'')?{status:'failed',error:'后台空间活动未完成，不自动重试付费请求'}:{})});
 }catch{/* Existing receipts remain charged; a later inspect/replay may acknowledge them. */}
 return true;
}
