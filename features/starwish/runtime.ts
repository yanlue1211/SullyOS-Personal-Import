import type {APIConfig,UserProfile} from '../../types';
import {DB} from '../../utils/db';
import {loadCharacterContextRange} from '../../utils/chatContextRange';
import {buildChatRequestPayload,type BuildChatPayloadInput} from '../../utils/chatRequestPayload';
import {resolveDialogueApi,dialogueMaxTokens} from '../../utils/characterApi';
import {safeFetchJson,extractContent} from '../../utils/safeApi';
import {consumeWishActions,wishContext} from './bridge';
import {readState,saveInvitationReply,findInvitationReply} from './storage';
import {stats,type Action,type WishState} from './model';
const locks=new Set<string>();
const completedReplies=new Map<string,string>();
export function validateInvitation(state:WishState,bottleId:string,kind:'write'|'open',count:number|'all',raw?:string):Action|undefined {
 const bottle=state.bottles.find(b=>b.id===bottleId);
 if(!bottle)throw Error('瓶子不存在');
 const available=kind==='open'?stats(bottle,'char').available:stats(bottle,'char').remaining;
 if(count==='all'&&kind!=='open'||count!=='all'&&(!Number.isSafeInteger(count)||count<1))throw Error('星星数量无效');
 const expected=count==='all'?available:count;
 if(expected<1||expected>available)throw Error(kind==='open'?'没有足够的可拆星星，请调整数量':'瓶子剩余容量不足，请调整数量');
 if(raw===undefined)return;
 const blocks=[...raw.matchAll(/<星愿瓶\s*>([\s\S]*?)<\/星愿瓶\s*>/g)];
 if(blocks.length!==1||(raw.match(/<星愿瓶/g)||[]).length!==1)throw Error('星愿瓶动作不完整或不唯一，未执行');
 const action=JSON.parse(blocks[0][1]) as Action;
 if(action.action!==kind||!('bottleId' in action)||action.bottleId!==bottleId)throw Error('返回的动作与本次邀请不符，未执行');
 const actual=action.action==='write'?(Array.isArray(action.texts)?action.texts.length:0):action.starIds?(Array.isArray(action.starIds)?action.starIds.length:0):action.count==='all'?available:action.count??1;
 if(actual!==expected)throw Error('返回的星星数量与本次邀请不符，未执行；请重新邀请');
 return action;
}

export async function askCharacter(input:{charId:string;bottleId:string;kind:'write'|'open';count:number|'all';api:APIConfig;user:UserProfile;signal:AbortSignal;context?:Pick<BuildChatPayloadInput,'realtimeConfig'|'groups'>;operationId?:string}){
 const char=await DB.getCharacter(input.charId);if(!char)throw Error('角色不存在');if(locks.has(input.charId))throw Error(`${char.name}正在摆弄星愿瓶，请稍候`);locks.add(input.charId);
 try{
 let state=await readState(char.id);if(state.cloudLinked){const {collectCloudWish}=await import('./cloudClient');await collectCloudWish(char.id);state=await readState(char.id);}if(!state.enabled)throw Error('请先开启这个角色的星愿瓶联动');
 const bottle=state.bottles.find(b=>b.id===input.bottleId);if(!bottle||bottle.kind==='gift'&&bottle.owner==='user'&&!bottle.giftedAt)throw Error(`不能让${char.name}知道尚未送出的私密瓶`);
 const turn=input.operationId||crypto.randomUUID();
 const previous=state.operations['char:'+turn]?.result;
 if(previous&&(previous.action!==input.kind||previous.bottleId!==input.bottleId))throw Error('邀请编号与原操作不符，未执行新动作');
 if(previous){const saved=await findInvitationReply(char.id,turn);if(saved!==undefined)return saved;const completed=completedReplies.get(JSON.stringify([char.id,turn]));if(completed!==undefined){input.signal.throwIfAborted();await saveInvitationReply(char.id,turn,completed);completedReplies.delete(JSON.stringify([char.id,turn]));return completed;}}
 if(!previous)validateInvitation(state,input.bottleId,input.kind,input.count);
 const api=resolveDialogueApi(input.api,char);if(!api.baseUrl||!api.model)throw Error('请先配置聊天API');const range=await loadCharacterContextRange(char);
 const wish=await wishContext(char.id);const payload=await buildChatRequestPayload({scene:'apps.starwish',...input.context,char,userProfile:input.user,groups:input.context?.groups||[],emojis:[],categories:[],historyMsgs:range.messages,contextLimit:range.messages.length,recallEntryPoint:'workroom',signal:input.signal,stripImages:true,appPrompt:{rules:wish.stable+wish.dynamic+'\n按User本次邀请操作，不要提前编造拆阅正文。仅自然台词及一条星愿瓶动作。'}});
 let messages=[...payload.fullMessages,{role:'user',content:`请${input.kind==='write'?'折星星':'拆星星'}：瓶子ID ${input.bottleId}。本次数量${input.count}。`}];
 let publicReply='';
 if(previous&&input.kind==='open')messages=[...messages,...(previous.leadIn?.length?[{role:'assistant',content:previous.leadIn.join('\n')}]:[]),{role:'system',content:'本次星愿瓶操作真实结果：'+JSON.stringify(previous)+'\n已经拆完，前面的话已经说过。只接着回应实际读到的原文，不重复拆前台词，不再输出任何动作或心声。'}];
 if(previous&&input.kind==='write')return '';
 for(let round=previous&&input.kind==='open'?1:0;round<2;round++){
 const data=await safeFetchJson(`${api.baseUrl.replace(/\/+$/,'')}/chat/completions`,{method:'POST',signal:input.signal,headers:{'Content-Type':'application/json',Authorization:`Bearer ${api.apiKey||'sk-none'}`},body:JSON.stringify({model:api.model,messages,max_tokens:dialogueMaxTokens(api),temperature:api.temperature??.8,stream:false})},0,0,{appName:'星愿瓶',charId:char.id,charName:char.name,purpose:input.kind==='write'?`请${char.name}折星星`:`请${char.name}拆星星`});
 if(data.choices?.[0]?.finish_reason==='length')throw Error('这次回复被截断，未执行未完整的动作');
 const raw=extractContent(data).replace(/<think>[\s\S]*?<\/think>/gi,'');
 if(round===1){publicReply=raw.replace(/<星愿瓶[\s\S]*?(?:<\/星愿瓶>|$)/g,'').replace(/<心声[\s\S]*?(?:<\/心声>|$)/g,'').trim();break;}
 validateInvitation(state,input.bottleId,input.kind,input.count,raw);
 input.signal.throwIfAborted();const parsed=await consumeWishActions(raw,char.id,turn);if(!parsed.result)throw Error(`${char.name}没有返回可执行的星愿瓶动作，未改变瓶子`);const result=JSON.parse(parsed.result);if(result.error)throw Error(result.error);
 if(input.kind==='open'&&result.action==='open'){messages=[...messages,...(result.leadIn?.length||parsed.text?[{role:'assistant',content:result.leadIn?.join('\n')||parsed.text}]:[]),{role:'system',content:'本次星愿瓶操作真实结果：'+parsed.result+'\n已经拆完，前面的话已经说过。只接着回应实际读到的原文，不重复拆前台词，不再输出任何动作或心声。'}];continue;}
 publicReply=parsed.text;break;
 }
 if(publicReply){input.signal.throwIfAborted();const key=JSON.stringify([char.id,turn]);completedReplies.set(key,publicReply);if(completedReplies.size>32)completedReplies.delete(completedReplies.keys().next().value!);await saveInvitationReply(char.id,turn,publicReply);completedReplies.delete(key);}
 return publicReply;
 }finally{locks.delete(input.charId);}
}
