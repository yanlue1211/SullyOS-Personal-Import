import type {WishAuthority} from './authority';
import {applyAction,dynamicContext,KNOWLEDGE,ACTION_GUIDE,visible,type Action,type WishState,type Outcome} from './model';
export const WISH_SNAPSHOT='starwish_snapshot_v1',WISH_JOURNAL='starwish_journal_v1',WISH_RESULT='starwish-action-v1',WISH_TOOL='starwish_action';
export interface CloudWishOp{charId:string;id:string;at:number;action:Action}
export interface CloudWishIO{scratch?:Record<string,unknown>;readState:(namespace:string,options?:{key:string})=>Promise<Array<{key:string;value:string}>>;writeState?:(namespace:string,entries:Array<{key:string;value:string;owner?:{type:string;id:string};kind?:string}>)=>Promise<unknown>;emitResult?:(payload:Record<string,unknown>)=>Promise<unknown>}
const ns=(id:string)=>`amsg:char:${id}`;
export function cloudProjection(state:WishState):WishState {const copy=structuredClone(state);copy.bottles=copy.bottles.filter(b=>visible(b,'char'));const ids=new Set(copy.bottles.map(b=>b.id));copy.operations=Object.fromEntries(Object.entries(copy.operations).filter(([,v])=>!v.result.bottleId||ids.has(v.result.bottleId)));return copy;}
export async function cloudWishGuide(io:CloudWishIO,charId:string):Promise<string>{const authority=io.scratch?.wishAuthority as WishAuthority|undefined;if(!authority)return '';const projected=await authority.read();if(!projected?.enabled)return '';return '\n'+KNOWLEDGE+'\n'+ACTION_GUIDE+'\n【星愿瓶当前状态】\n'+dynamicContext(projected);}
/** Foreground and background share the same exclusive Durable Object commit. */
export async function runCloudWish(io:CloudWishIO,charId:string,action:Action,id:string,at:number):Promise<Outcome>{
 if(!io.emitResult)throw Error('Worker不支持星愿瓶结果回程');if(['settings','beautify'].includes(action.action))throw Error('此设置仅能由User调整');
 const authority=io.scratch?.wishAuthority as WishAuthority|undefined;
 if(!authority)throw Error('星愿瓶权威存储尚未配置，未执行后台动作');
 const applied=await authority.apply('char',action,id,at);if(!applied.result)throw Error('星愿瓶动作没有返回结果');
 await io.emitResult({resultKind:WISH_RESULT,v:2,charId,op:{charId,id,action,at},notification:{show:false}});
 return applied.result;
}
