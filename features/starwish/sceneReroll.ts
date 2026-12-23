import type {Message} from '../../types';
import {applyAction,type WishState} from './model';
import {readState,stateKey,installWishSnapshot} from './storage';

export function sceneDelivery(reply?:Message){
 const id=reply?.metadata?.sceneWishAction?.operationId;
 return id?'starwish:char:'+id:undefined;
}
export function sceneTail(rows:Message[]){
 const tail=rows.at(-1),reply=rows.at(-2);
 if(!tail?.metadata?.sceneWish||!reply||reply.role!=='assistant')return tail;
 const a=reply.metadata,b=tail.metadata;
 return sceneDelivery(reply)&&sceneDelivery(reply)===b.deliveryId&&reply.charId===tail.charId&&
  a?.source===b.source&&a?.theaterId===b.theaterId&&a?.dateEncounterId===b.dateEncounterId&&
  a?.sceneWishAction?.charId===b.sceneWishCharId?reply:tail;
}

// Old versions already persisted the operation ID on the reply and the delivery ID on both cards.
export async function prepareRefold(reply:Message,rows:Message[]){
 const op=reply.metadata?.sceneWishAction;
 if(!op)return;
 const card=rows.at(-1);
 if(!card?.metadata?.sceneWish||sceneTail(rows)?.id!==reply.id){
  if(reply.metadata?.sceneWishHandled||(await readState(op.charId)).operations['char:'+op.operationId])throw Error('未找到对应的现场拆阅卡，已保留原回复');
  return;
 }
 const {charId,bottleId,operationId:openId}=op;
 const event=card.metadata.wishEvent;
 const mirror=card.metadata.theaterMirrorIds?.[charId];
 if(event?.action!=='open'||event.actor!=='char'||event.bottleId!==bottleId||event.stars?.length!==1||
    (reply.metadata?.source==='date'?reply.charId!==charId:!mirror||reply.charId!=='story-theater:'+reply.metadata?.theaterId))
  throw Error('现场回执不匹配，请刷新后重试');
 const action={action:'refold' as const,bottleId,openId,starId:event.stars[0].id};
 const id='refold:'+openId,local=await readState(charId);
 const reduce=(state:WishState)=>applyAction(state,charId,'user',action,'user:'+id,Date.now()).state;
 reduce(local);
 const {authoritativeMutation}=await import('./cloudTransport');
 const remote=await authoritativeMutation(local,'user',action,id);
 if(remote&&(remote.result?.action!=='refold'||remote.state.operations['char:'+openId]?.result.action!=='refold'))throw Error('云端未确认折回，请更新主动消息 Worker 后重试');
 return {charId,apply(tx:IDBTransaction,fail:(e:Error)=>void){
  const assets=tx.objectStore('assets'),store=tx.objectStore('messages');
  const req=assets.get(stateKey(charId));
  req.onsuccess=()=>{try{
   const current:WishState=JSON.parse(req.result.data);
   if(remote){
    if(current.revision>remote.state.revision||remote.state.charId!==charId)throw Error('星愿瓶已更新，请刷新后重试');
    installWishSnapshot(tx,current,remote.state);
   }else{
    if(current.cloudLinked)throw Error('星愿瓶已切换到云端，请刷新后重试');
    assets.put({id:stateKey(charId),data:JSON.stringify(reduce(current))});
   }
  }catch(e){fail(e as Error)}};
  for(const key of mirror?[card.id,mirror]:[card.id]){
   const read=store.get(key);
   read.onsuccess=()=>{
    const row=read.result;
    if(row?.metadata?.deliveryId!==sceneDelivery(reply)||row.charId!==(key===card.id?reply.charId:charId)||row.metadata.theaterArchived||row.content!==card.content){
     fail(Error('拆阅卡已变化，未替换原回复'));return;
    }
    store.delete(key);
   };
  }
 }};
}
