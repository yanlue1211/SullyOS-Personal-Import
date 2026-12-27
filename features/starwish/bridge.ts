import {lifeBadgeFields} from '../../utils/characterLifeStatus';
import {finishRead} from './followup';
export {FOLLOWUP} from './followup';
import {takeLifeStatus} from '../../utils/characterLifeStatus';
import { canWrite, ACTION_GUIDE, KNOWLEDGE, dynamicContext, prepareOpenLeadIn, type Action } from './model';
import { perform, readState } from './storage';
import {wishResultForModel} from './paperColor';
export async function wishContext(charId:string){
 const state=await readState(charId);
 if(!state.enabled)return {stable:'',dynamic:''};
 const writable=state.bottles.some(b=>canWrite(b,'char'));
 const hint=writable
   ? '选符合心意且canWrite大于0的瓶子，按实际id填写：<星愿瓶>{"action":"write","bottleId":"瓶子id","texts":["写给对方的话"]}</星愿瓶>。'
   : '现在没有可写的瓶子。想开始积攒时可以自主建瓶，例如<星愿瓶>{"action":"create","name":"自取瓶名","kind":"shared","capacity":30,"shape":"star","palette":"night"}</星愿瓶>。';
 return {stable:'\n'+KNOWLEDGE+'\n'+ACTION_GUIDE+'\n',dynamic:'\n【星愿瓶当前状态】\n'+dynamicContext(state)+'\n聊到想一起做的小事、想让对方以后拆到的一句话，或刚有了只有你们懂的笑点，都可以主动折颗星星，不用等User提醒。正常回话，纸条正文留到拆时再读。'+hint+'\n'};
}
export async function consumeWishActions(raw:string,charId:string,turnId:string,onFailure?:(text:string)=>void):Promise<{text:string;result?:string;privateAction?:boolean}>{
 const bodies:string[]=[];const text=raw.replace(/<星愿瓶\s*>([\s\S]*?)(?:<\/星愿瓶\s*>|$)/g,(_,body)=>{bodies.push(body);return '';}).trim();if(!bodies.length)return {text};
 try{if(bodies.length!==1||!/<\/星愿瓶\s*>/.test(raw)||(raw.match(/<星愿瓶/g)||[]).length!==1)throw Error('一轮只执行一个星愿瓶动作');const state=await readState(charId);if(!state.enabled)return {text:'',privateAction:true};const action=JSON.parse(bodies[0]) as Action;
 if(['settings','beautify','refold'].includes(action.action))throw Error('此设置仅能由User调整');
 // Life status is out-of-band metadata, not a competing action or spoken sentence.
 // Strip it for the existing strict lead-in validator, but hand it back to the
 // normal chat postprocessor after a confirmed public action. Do not save it
 // before the action or expose any metadata belonging to a private/failed turn.
 const lifeStatus=action.action==='open'?takeLifeStatus(text):undefined;
 if(action.action==='open')action.leadIn=prepareOpenLeadIn(lifeStatus!.body);
 const result=await perform(charId,'char',action,turnId);const privateAction=!result.public&&!['list','review'].includes(result.action);
 const remainder=lifeStatus?.text?'<生活状态>'+JSON.stringify({...lifeBadgeFields(lifeStatus), text:lifeStatus.text})+'</生活状态>':'';
 return {text:privateAction?'':result.leadIn?.length?remainder:text,result:wishResultForModel(result),privateAction};
 }catch(e){const error=e instanceof Error?e.message:String(e);onFailure?.(error);return {text:'',result:JSON.stringify({error,executed:false}),privateAction:true};}
}

/** One real data read, then at most one continuation. A confirmed follow-up never re-enters the model. */
export async function resolveWishTurn(raw:string,charId:string,turnId:string,complete?: (result:string,leadIn:string)=>Promise<string>,onFailure?:(text:string)=>void){
 // An already confirmed second operation must not be narrated or selected again on replay.
 if((await readState(charId)).operations['char:'+turnId+':after'])return {text:'',privateAction:true,result:undefined};
 const first=await consumeWishActions(raw,charId,turnId,onFailure);
 if(!first.result||first.privateAction||!complete)return first;
 const result=JSON.parse(first.result);
 if(!['list','review','open'].includes(result.action)||result.error)return first;
 try{
  const leadIn=result.action==='open'?(result.leadIn?.join('\n')||first.text):first.text;
  const continued=await complete(first.result,leadIn);
  if(!(await readState(charId)).enabled)throw Error('星愿瓶联动已关闭');
  const next=await finishRead(continued,result,action=>perform(charId,'char',action,turnId+':after'));
  return {text:result.action==='open'?[first.text,next].filter(Boolean).join('\n'):next,privateAction:!next&&!(result.action==='open'&&first.text),result:undefined};
 }catch(e){
  const error=e instanceof Error?e.message:String(e);
  onFailure?.(result.action==='review'&&/context|token|上下文|过长|413/i.test(error)?'整瓶超出模型容量，请让角色分批回顾（从第1颗起，每次5颗，可再缩小）。原文已保留。':'已读取，后续未确认：'+error);
  return {text:'',privateAction:true,result:undefined};
 }
}
