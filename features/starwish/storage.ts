import { DB, openDB } from '../../utils/db';
import type { Message } from '../../types';
import { visible, applyAction, emptyState, prepareOpenLeadIn, type Action, type Actor, type Outcome, type WishState } from './model';
export const WISH_UPDATED='starwish-updated';
export const stateKey=(charId:string)=>`starwish:v1:${charId}`;
export async function readState(charId:string):Promise<WishState>{const raw=await DB.getAsset(stateKey(charId));if(!raw)return emptyState(charId);const state=JSON.parse(raw) as WishState;if(state.version!==1||state.charId!==charId||!Array.isArray(state.bottles))throw Error('星愿瓶存档无效，请保留备份');return state;}
// Older authorities keep a full private review receipt. Project only mutually visible
// papers, using the gift date at the time of the read, never a later disclosure.
function projectReview(state:WishState,r:Outcome,key:string):Outcome{
 if(r.action!=='review'||!key.startsWith('char:')||!r.stars||r.reviewIds)return r;
 const b=state.bottles.find(x=>x.id===r.bottleId&&x.charId===state.charId);
 const count=r.stars.filter(s=>s.author==='user'||s.openedAt).length;
 return {...r,public:!!b&&visible(b,'user')&&(b.kind==='shared'||!!b.giftedAt&&b.giftedAt<=r.at),reviewCount:count,detail:'回顾了'+count+'颗可共同查看的星星。'};
}
function publicEvent(result:Outcome):Outcome {
 if(result.action!=='review')return result;
 const {action,bottleId,title,detail,at,reviewCount}=result;
 return {action,bottleId,title,detail,at,reviewCount,palette:result.palette,public:true};
}
export function cardText(result:Outcome):string {
 if(result.action==='review')return '【星愿瓶·回顾】「'+result.title+'」'+result.detail;
 const labels:Record<string,string>={create:'一起积攒',write:'折入星星',open:'拆开的星星',gift:'一瓶心意',archive:'封存纪念',share:'星星收藏',collect:'珍藏星星',collection:'星星收藏册',fulfill:'旧标记',rename:'心意新名',annotate:'星旁小笺'};
 return `【星愿瓶·${labels[result.action]||result.action}】「${result.title}」\n${result.detail}`+(result.createdAt&&['create','gift','archive'].includes(result.action)?`\n开始于${new Date(result.createdAt).toLocaleString('zh-CN')}`:'')+(result.stats?`\n累计${result.stats.total}/${result.stats.capacity}颗 · 已拆${result.stats.opened}颗 · 未拆${result.stats.unopened}颗`:'')+(result.stars?'\n'+result.stars.map(s=>`「${s.text}」\n写于${new Date(s.writtenAt).toLocaleString('zh-CN')}`+(s.notes?.length?'\n星旁小笺：\n'+s.notes.map(n=>`${n.author==='char'?'TA':'User'} · ${new Date(n.at).toLocaleString('zh-CN')}\n${n.text}`).join('\n\n'):'')).join('\n\n'):'');
}
function addReadLeadIn(messages:IDBObjectStore,charId:string,result:Outcome,key:string,actor:Actor){
 if(actor!=='char'||result.action!=='open')return;
 for(const content of prepareOpenLeadIn((result.leadIn||[]).join('\n')))messages.add({charId,role:'assistant',type:'text',timestamp:result.at,content,metadata:{source:'starwish-reply',starwishLeadIn:key}});
}
/** State, operation receipt and public card commit together. Retries cannot duplicate side effects. */
export async function perform(charId:string,actor:Actor,action:Action,operationId:string=crypto.randomUUID(),occurredAt=Date.now()):Promise<Outcome>{
 const local=await readState(charId);
 // Map explicit ranges to checked IDs even for linked Workers predating offset/limit.
 let request=action,page:Outcome|undefined;
 if(action.action==='review'&&(action.offset!==undefined||action.limit!==undefined)&&!local.operations[actor+':'+operationId]){
  page=applyAction(local,charId,actor,action,actor+':'+operationId,occurredAt).result;
  request={action:'review',bottleId:action.bottleId,starIds:page.stars?.map(s=>s.id)};
 }
 const {authoritativeMutation}=await import('./cloudTransport');const remote=await authoritativeMutation(local,actor,request,operationId);if(remote){await commitAuthorityState(remote.state);if(!remote.result)throw Error('星愿瓶云端结果缺失');const result=projectReview(remote.state,remote.result,actor+':'+operationId);
 if(page){
  if(JSON.stringify(page.stars?.map(s=>s.id))!==JSON.stringify(result.stars?.map(s=>s.id)))throw Error('云端分批结果不一致，请同步后再试');
  return {...result,reviewTotal:page.reviewTotal,nextOffset:page.nextOffset};
 }
 return result;}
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
 if(result.public){addReadLeadIn(tx.objectStore('messages'),charId,result,`${actor}:${operationId}`,actor);const content=cardText(result);const msg:Omit<Message,'id'>={charId,role:'system',type:'starwish_card',timestamp:result.at,content,metadata:{source:'starwish',wishEvent:{...publicEvent(result),id:`${actor}:${operationId}`,actor},deliveryId:`starwish:${actor}:${operationId}`}};
 tx.objectStore('messages').add(msg);}
 }catch(e){fail(e);}};};
 tx.oncomplete=()=>resolve();tx.onerror=()=>reject(failure||tx.error);tx.onabort=()=>reject(failure||tx.error||Error('星愿瓶未能保存'));
 });
 if(changed&&typeof window!=='undefined'){window.dispatchEvent(new CustomEvent(WISH_UPDATED,{detail:{charId}}));if(result.public)window.dispatchEvent(new CustomEvent('workroom-history-updated',{detail:{charId}}));}
 return result;
}

/** Installs only a newer authoritative receipt set and creates every missing public card in the same transaction. */
export async function commitAuthorityState(incoming:WishState):Promise<void>{
 if(incoming.version!==1||!incoming.operations||!Array.isArray(incoming.bottles)||incoming.bottles.some(b=>b.charId!==incoming.charId))throw Error('星愿瓶回包归属无效，原记录已保留');
 const charId=incoming.charId,db=await openDB();let changed=false;
 await new Promise<void>((resolve,reject)=>{const tx=db.transaction(['assets','messages','characters'],'readwrite');let error:unknown;const fail=(e:unknown)=>{error=e;tx.abort();};
 const owner=tx.objectStore('characters').get(charId);owner.onsuccess=()=>{if(!owner.result){fail(Error('角色已不存在'));return;}const assets=tx.objectStore('assets'),req=assets.get(stateKey(charId));req.onsuccess=()=>{try{const current:WishState=req.result?.data?JSON.parse(req.result.data):emptyState(charId);
 installWishSnapshot(tx,current,incoming);changed=true;
 }catch(e){fail(e);}};};tx.oncomplete=()=>resolve();tx.onerror=()=>reject(error||tx.error);tx.onabort=()=>reject(error||tx.error);});
 if(changed&&typeof window!=='undefined'){window.dispatchEvent(new CustomEvent(WISH_UPDATED,{detail:{charId}}));window.dispatchEvent(new CustomEvent('workroom-history-updated',{detail:{charId}}));}
}
export function installWishSnapshot(tx:IDBTransaction,current:WishState,incoming:WishState){
 const assets=tx.objectStore('assets'),charId=incoming.charId;
 if(current.cloudLinked&&incoming.revision<current.revision)return;
 if(Object.keys(current.operations).some(key=>!incoming.operations[key]))throw Error('本机有未合并的星愿瓶记录，原文已保留，未覆盖');
 for(const [key,receipt] of Object.entries(incoming.operations)){const result=projectReview(incoming,receipt.result,key);if(current.operations[key]||!result.public)continue;const actor=key.startsWith('char:')?'char':'user';addReadLeadIn(tx.objectStore('messages'),charId,result,key,actor);tx.objectStore('messages').add({charId,role:'system',type:'starwish_card',timestamp:result.at,content:cardText(result),metadata:{source:'starwish',wishEvent:{...publicEvent(result),id:key,actor},deliveryId:'starwish:'+key}});}
 assets.put({id:stateKey(charId),data:JSON.stringify({...incoming,cloudLinked:true})});
}

/** A continued invitation can be retried across tabs without saving its reply twice. */
export async function saveInvitationReply(charId:string,turn:string,content:string):Promise<void>{
 const db=await openDB();
 await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(['characters','messages'],'readwrite');let failure:unknown;
  const owner=tx.objectStore('characters').get(charId);
  owner.onsuccess=()=>{if(!owner.result){failure=Error('角色已不存在');tx.abort();return;}
   const messages=tx.objectStore('messages'),cursor=messages.index('charId').openCursor(charId);
   cursor.onsuccess=()=>{const row=cursor.result;if(row){if(row.value.metadata?.starwishReplyTurn===turn)return;row.continue();return;}
    messages.add({charId,role:'assistant',type:'text',content,timestamp:Date.now(),metadata:{source:'starwish-reply',starwishReplyTurn:turn}});
   };
  };
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(failure||tx.error);tx.onabort=()=>reject(failure||tx.error);
 });
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('workroom-history-updated',{detail:{charId}}));
}

export async function findInvitationReply(charId:string,turn:string):Promise<string|undefined>{
 const db=await openDB();
 return new Promise((resolve,reject)=>{const request=db.transaction('messages','readonly').objectStore('messages').index('charId').openCursor(charId);
  request.onsuccess=()=>{const row=request.result;if(!row){resolve(undefined);return;}if(row.value.metadata?.starwishReplyTurn===turn){resolve(row.value.content);return;}row.continue();};request.onerror=()=>reject(request.error);
 });
}
