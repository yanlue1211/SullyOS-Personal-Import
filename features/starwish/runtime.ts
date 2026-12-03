import type {APIConfig,UserProfile} from '../../types';
import {DB} from '../../utils/db';
import {loadCharacterContextRange} from '../../utils/chatContextRange';
import {buildChatRequestPayload,type BuildChatPayloadInput} from '../../utils/chatRequestPayload';
import {resolveDialogueApi,dialogueMaxTokens} from '../../utils/characterApi';
import {safeFetchJson,extractContent} from '../../utils/safeApi';
import {consumeWishActions,wishContext} from './bridge';
import {readState} from './storage';
const locks=new Set<string>();
export async function askCharacter(input:{charId:string;bottleId:string;kind:'write'|'open';count:number|'all';api:APIConfig;user:UserProfile;signal:AbortSignal;context?:Pick<BuildChatPayloadInput,'realtimeConfig'|'groups'>}){
 const char=await DB.getCharacter(input.charId);if(!char)throw Error('角色不存在');if(locks.has(input.charId))throw Error(`${char.name}正在摆弄星愿瓶，请稍候`);locks.add(input.charId);
 try{
 const state=await readState(char.id);if(!state.enabled)throw Error('请先开启这个角色的星愿瓶联动');
 const bottle=state.bottles.find(b=>b.id===input.bottleId);if(!bottle||bottle.kind==='gift'&&bottle.owner==='user'&&!bottle.giftedAt)throw Error(`不能让${char.name}知道尚未送出的私密瓶`);
 const api=resolveDialogueApi(input.api,char);if(!api.baseUrl||!api.model)throw Error('请先配置聊天API');const range=await loadCharacterContextRange(char);
 const wish=await wishContext(char.id);const payload=await buildChatRequestPayload({scene:'apps.starwish',...input.context,char,userProfile:input.user,groups:input.context?.groups||[],emojis:[],categories:[],historyMsgs:range.messages,contextLimit:range.messages.length,recallEntryPoint:'workroom',signal:input.signal,stripImages:true,appPrompt:{rules:wish.stable+wish.dynamic+'\n按User本次邀请操作，不要提前编造拆阅正文。仅自然台词及一条星愿瓶动作。'}});
 let messages=[...payload.fullMessages,{role:'user',content:`请${input.kind==='write'?'折星星':'拆星星'}：瓶子ID ${input.bottleId}。本次数量${input.count}。`}];
 const turn=crypto.randomUUID();let publicReply='';
 for(let round=0;round<2;round++){
 const data=await safeFetchJson(`${api.baseUrl.replace(/\/+$/,'')}/chat/completions`,{method:'POST',signal:input.signal,headers:{'Content-Type':'application/json',Authorization:`Bearer ${api.apiKey||'sk-none'}`},body:JSON.stringify({model:api.model,messages,max_tokens:dialogueMaxTokens(api),temperature:api.temperature??.8,stream:false})},0,0,{appName:'星愿瓶',charId:char.id,charName:char.name,purpose:input.kind==='write'?`请${char.name}折星星`:`请${char.name}拆星星`});
 if(data.choices?.[0]?.finish_reason==='length')throw Error('这次回复被截断，未执行未完整的动作');
 const raw=extractContent(data).replace(/<think>[\s\S]*?<\/think>/gi,'');
 if(round===1){publicReply=raw.replace(/<星愿瓶[\s\S]*?(?:<\/星愿瓶>|$)/g,'').replace(/<心声[\s\S]*?(?:<\/心声>|$)/g,'').trim();break;}
 const body=raw.match(/<星愿瓶\s*>([\s\S]*?)<\/星愿瓶\s*>/)?.[1];
 if(body){const requested=JSON.parse(body);if(requested.action!==input.kind||requested.bottleId!==input.bottleId)throw Error(`${char.name}返回了与本次邀请不符的动作，未执行`);}
 input.signal.throwIfAborted();const parsed=await consumeWishActions(raw,char.id,turn);if(!parsed.result)throw Error(`${char.name}没有返回可执行的星愿瓶动作，未改变瓶子`);const result=JSON.parse(parsed.result);if(result.error)throw Error(result.error);
 if(input.kind==='open'&&result.action==='open'){messages=[...messages,...(result.leadIn?.length||parsed.text?[{role:'assistant',content:result.leadIn?.join('\n')||parsed.text}]:[]),{role:'system',content:'本次星愿瓶操作真实结果：'+parsed.result+'\n已经拆完，前面的话已经说过。只接着回应实际读到的原文，不重复拆前台词，不再输出任何动作或心声。'}];continue;}
 publicReply=parsed.text;break;
 }
 if(publicReply)await DB.saveMessage({charId:char.id,role:'assistant',type:'text',content:publicReply,timestamp:Date.now(),metadata:{source:'starwish-reply'}} as any);
 return publicReply;
 }finally{locks.delete(input.charId);}
}
