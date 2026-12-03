import {applyAction,emptyState,type Action,type Actor,type Outcome,type WishState} from './model';
export interface WishAuthorityReply {state:WishState;result?:Outcome}
export interface WishAuthority {initialize?(seed:WishState):Promise<WishAuthorityReply>;read():Promise<WishState|null>;apply(actor:Actor,action:Action,id:string,at:number,seed?:WishState):Promise<WishAuthorityReply>}
/** Called inside the existing Durable Object's exclusive storage section. The whole state is the commit unit. */
export async function applyAuthoritativeWish(port:{read():Promise<WishState|null>;write(state:WishState):Promise<void>},charId:string,actor:Actor,action:Action,id:string,at:number,seed?:WishState):Promise<WishAuthorityReply>{
 let source=await port.read();if(!source){source=seed?structuredClone(seed):emptyState(charId);if(source.charId!==charId||source.version!==1||!Array.isArray(source.bottles)||source.bottles.some(b=>b.charId!==charId))throw Error('星愿瓶初始存档归属不符');}
 if(seed&&Object.keys(seed.operations).some(key=>!source!.operations[key]))throw Error('本机有尚未合并的星愿瓶记录，已保留原文；请先同步，不能覆盖云端存档');
 const next=applyAction(source,charId,actor,action,`${actor}:${id}`,at);if(!next.duplicate)await port.write(next.state);return {state:next.state,result:next.result};
}
