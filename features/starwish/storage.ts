import { DB, openDB } from '../../utils/db';
import type { Message } from '../../types';
import { applyAction, emptyState, type Action, type Actor, type Outcome, type WishState } from './model';
export const WISH_UPDATED='starwish-updated';
export const stateKey=(charId:string)=>`starwish:v1:${charId}`;
export async function readState(charId:string):Promise<WishState>{const raw=await DB.getAsset(stateKey(charId));if(!raw)return emptyState(charId);const state=JSON.parse(raw) as WishState;if(state.version!==1||state.charId!==charId||!Array.isArray(state.bottles))throw Error('星愿瓶存档无效，请保留备份');return state;}
export function cardText(result:Outcome):string {
 const labels:Record<string,string>={create:'一起积攒',write:'折入星星',open:'拆开的星星',gift:'一瓶心意',archive:'封存纪念',share:'星星收藏',fulfill:'愿望实现'};
 return `【星愿瓶·${labels[result.action]||result.action}】「${result.title}」\n${result.detail}`+(result.stats?`\n累计${result.stats.total}/${result.stats.capacity}颗 · 已拆${result.stats.opened}颗 · 未拆${result.stats.unopened}颗 · 已实现${result.stats.fulfilled}个`:'')+(result.stars?'\n'+result.stars.map(s=>`「${s.text}」\n写于${new Date(s.writtenAt).toLocaleString('zh-CN')}`).join('\n\n'):'');
}
/** State, operation receipt and public card commit together. Retries cannot duplicate side effects. */
export async function perform(charId:string,actor:Actor,action:Action,operationId:string=crypto.randomUUID(),occurredAt=Date.now()):Promise<Outcome>{
 const db=await openDB();let result!:Outcome,changed=false;
 await new Promise<void>((resolve,reject)=>{
 const tx=db.transaction(['assets','characters','messages'],'readwrite');let failure:unknown;
 const fail=(e:unknown)=>{failure=e;try{tx.abort();}catch{}};
 const chars=tx.objectStore('characters').get(charId);
 chars.onsuccess=()=>{if(!chars.result){fail(Error('角色已不存在'));return;}
 const assets=tx.objectStore('assets'),request=assets.get(stateKey(charId));
 request.onsuccess=()=>{try{
 const state=request.result?.data?JSON.parse(request.result.data):emptyState(charId);
 const applied=applyAction(state,charId,actor,action,`${actor}:${operationId}`,occurredAt);result=applied.result;if(applied.duplicate)return;changed=true;
 assets.put({id:stateKey(charId),data:JSON.stringify(applied.state)});
 if(result.public){const content=cardText(result);const msg:Omit<Message,'id'>={charId,role:'system',type:'starwish_card',timestamp:result.at,content,metadata:{source:'starwish',wishEvent:{...result,id:`${actor}:${operationId}`,actor},deliveryId:`starwish:${actor}:${operationId}`}};
 tx.objectStore('messages').add(msg);}
 }catch(e){fail(e);}};};
 tx.oncomplete=()=>resolve();tx.onerror=()=>reject(failure||tx.error);tx.onabort=()=>reject(failure||tx.error||Error('星愿瓶未能保存'));
 });
 if(changed&&typeof window!=='undefined'){window.dispatchEvent(new CustomEvent(WISH_UPDATED,{detail:{charId}}));if(result.public)window.dispatchEvent(new CustomEvent('workroom-history-updated',{detail:{charId}}));}
 return result;
}
