import { ACTION_GUIDE, KNOWLEDGE, dynamicContext, type Action } from './model';
import { perform, readState } from './storage';
export async function wishContext(charId:string){const state=await readState(charId);return state.enabled?{stable:'\n'+KNOWLEDGE+'\n'+ACTION_GUIDE+'\n',dynamic:'\n【星愿瓶当前状态】\n'+dynamicContext(state)}:{stable:'',dynamic:''};}
export async function consumeWishActions(raw:string,charId:string,turnId:string,onFailure?:(text:string)=>void):Promise<{text:string;result?:string;privateAction?:boolean}>{
 const bodies:string[]=[];const text=raw.replace(/<星愿瓶\s*>([\s\S]*?)(?:<\/星愿瓶\s*>|$)/g,(_,body)=>{bodies.push(body);return '';}).trim();if(!bodies.length)return {text};
 try{if(bodies.length!==1)throw Error('一轮只执行一个星愿瓶动作');const state=await readState(charId);if(!state.enabled)return {text};const action=JSON.parse(bodies[0]) as Action;
 if(['settings','beautify'].includes(action.action))throw Error('此设置仅能由User调整');
 const result=await perform(charId,'char',action,turnId);const privateAction=!result.public&&!['list','review'].includes(result.action);return {text:privateAction?'':text,result:JSON.stringify(result),privateAction};
 }catch(e){const error=e instanceof Error?e.message:String(e);onFailure?.(error);return {text,result:JSON.stringify({error,executed:false})};}
}
