import type {Message} from '../../types';
import {openDB} from '../../utils/db';
import {perform,cardText,readState} from './storage';
import {visible,stats,type Actor,type Outcome} from './model';
export interface WishScene {scopeId:string;source:'date'|'story_theater';dateEncounterId?:string;theaterId?:string}
export async function sceneBottles(charId:string,actor:Actor){
 const state=await readState(charId);
 return state.bottles.filter(b=>visible(b,actor)&&(b.kind==='shared'||(b.giftedAt&&b.owner!==actor))&&stats(b,actor).available>0)
  .map(b=>({id:b.id,name:b.name,count:stats(b,actor).available}));
}
/** A manual, in-person read. No generation or continuation; retry reuses the durable receipt. */
export async function openSceneStar(charId:string,charName:string,actor:Actor,bottleId:string,operationId:string,scene:WishScene):Promise<Outcome>{
 if(scene.source==='date'&&(scene.scopeId!==charId||!scene.dateEncounterId))throw Error('见面场次不匹配');
 if(scene.source==='story_theater'&&(!scene.theaterId||scene.scopeId!==`story-theater:${scene.theaterId}`))throw Error('剧情场次不匹配');
 const result=await perform(charId,actor,{action:'open',bottleId,count:1},operationId);
 const db=await openDB(),deliveryId=`starwish:${actor}:${operationId}`;
 const content=`【现场拆星星 · ${charName}】\n${actor==='char'?charName:'User'}当面拆开了纸星星，以下原文在当前现场可见。\n`+cardText(result);
 await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(['messages','characters'],'readwrite'),store=tx.objectStore('messages');let error:unknown;
  const fail=(e:unknown)=>{error=e;tx.abort();};
  const owner=tx.objectStore('characters').get(charId);
  owner.onsuccess=()=>{if(!owner.result){fail(Error('角色已不存在'));return;}
   const rows=store.index('charId').getAll(charId);
   rows.onsuccess=()=>{try{
    const original=(rows.result as Message[]).find(m=>m.metadata?.deliveryId===deliveryId);
    if(!original)throw Error('拆阅回执尚未同步，请原样重试');
    // The explicit in-person action shares the paper; unrelated private reads remain private.
    const metadata={...original.metadata,source:scene.source,...(scene.dateEncounterId?{dateEncounterId:scene.dateEncounterId}:{}),...(scene.theaterId?{theaterId:scene.theaterId}:{}),sceneWish:true,sceneWishCharId:charId,wishEvent:{...original.metadata.wishEvent,privateRead:false}};
    store.put({...original,content,metadata});
    if(scene.source==='story_theater'){
     const central=store.index('charId').getAll(scene.scopeId);
     central.onsuccess=()=>{if(central.result.some((m:Message)=>m.metadata?.deliveryId===deliveryId))return;
      store.add({charId:scene.scopeId,role:'system',type:'starwish_card',timestamp:result.at,content,metadata:{...metadata,theaterMirrorIds:{[charId]:original.id}}});};
    }
   }catch(e){fail(e);}};
  };
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(error||tx.error);tx.onabort=()=>reject(error||tx.error||Error('现场记录未保存，请重试'));
 });
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('workroom-history-updated',{detail:{charId}}));
 return result;
}
