import { ACTION_GUIDE, KNOWLEDGE, dynamicContext, prepareOpenLeadIn, type Action } from './model';
import { perform, readState } from './storage';
export async function wishContext(charId:string){const state=await readState(charId);return state.enabled?{stable:'\n'+KNOWLEDGE+'\n'+ACTION_GUIDE+'\n',dynamic:'\n【星愿瓶当前状态】\n'+dynamicContext(state)}:{stable:'',dynamic:''};}
export async function consumeWishActions(raw:string,charId:string,turnId:string,onFailure?:(text:string)=>void):Promise<{text:string;result?:string;privateAction?:boolean}>{
 const bodies:string[]=[];const text=raw.replace(/<星愿瓶\s*>([\s\S]*?)(?:<\/星愿瓶\s*>|$)/g,(_,body)=>{bodies.push(body);return '';}).trim();if(!bodies.length)return {text};
 try{if(bodies.length!==1)throw Error('一轮只执行一个星愿瓶动作');const state=await readState(charId);if(!state.enabled)return {text};const action=JSON.parse(bodies[0]) as Action;
 if(['settings','beautify'].includes(action.action))throw Error('此设置仅能由User调整');
 if(action.action==='open')action.leadIn=prepareOpenLeadIn(text);
 const result=await perform(charId,'char',action,turnId);const privateAction=!result.public&&!['list','review'].includes(result.action);return {text:privateAction||result.leadIn?.length?'':text,result:JSON.stringify(result),privateAction};
 }catch(e){const error=e instanceof Error?e.message:String(e);onFailure?.(error);return {text:'',result:JSON.stringify({error,executed:false}),privateAction:true};}
}

/** One real data read, then at most one continuation. No recursion or second action execution. */
export async function resolveWishTurn(raw:string,charId:string,turnId:string,complete?: (result:string,leadIn:string)=>Promise<string>,onFailure?:(text:string)=>void){
 const first=await consumeWishActions(raw,charId,turnId,onFailure);
 if(!first.result||first.privateAction||!complete)return first;
 const result=JSON.parse(first.result);
 if(!['list','review','open'].includes(result.action)||result.error)return first;
 try{const leadIn=result.action==='open'?(result.leadIn?.join('\n')||first.text):first.text;const continued=await complete(first.result,leadIn);const next=continued.replace(/<星愿瓶\s*>[\s\S]*?(?:<\/星愿瓶\s*>|$)/g,'').trim();return {...first,text:result.action==='open'?[first.text,next].filter(Boolean).join('\n'):next};}
 catch(e){onFailure?.('星星操作已保存，后续回复未完成：'+(e instanceof Error?e.message:String(e)));return first;}
}
