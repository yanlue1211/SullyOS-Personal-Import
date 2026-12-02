import {applyAction,dynamicContext,KNOWLEDGE,ACTION_GUIDE,visible,type Action,type WishState,type Outcome} from './model';
export const WISH_SNAPSHOT='starwish_snapshot_v1',WISH_JOURNAL='starwish_journal_v1',WISH_RESULT='starwish-action-v1',WISH_TOOL='starwish_action';
export interface CloudWishOp{charId:string;id:string;at:number;action:Action}
export interface CloudWishIO{readState:(namespace:string,options?:{key:string})=>Promise<Array<{key:string;value:string}>>;writeState?:(namespace:string,entries:Array<{key:string;value:string;owner?:{type:string;id:string};kind?:string}>)=>Promise<unknown>;emitResult?:(payload:Record<string,unknown>)=>Promise<unknown>}
const ns=(id:string)=>`amsg:char:${id}`;
export function cloudProjection(state:WishState):WishState {const copy=structuredClone(state);copy.bottles=copy.bottles.filter(b=>visible(b,'char'));const ids=new Set(copy.bottles.map(b=>b.id));copy.operations=Object.fromEntries(Object.entries(copy.operations).filter(([,v])=>!v.result.bottleId||ids.has(v.result.bottleId)));return copy;}
async function values(io:CloudWishIO,id:string){const [snapshots,journals]=await Promise.all([io.readState(ns(id),{key:WISH_SNAPSHOT}),io.readState(ns(id),{key:WISH_JOURNAL})]);const rows=[...snapshots,...journals];const raw=rows.find(r=>r.key===WISH_SNAPSHOT)?.value;const log=rows.find(r=>r.key===WISH_JOURNAL)?.value;return {state:raw?JSON.parse(raw) as WishState:null,log:log?JSON.parse(log) as CloudWishOp[]:[]};}
export function replayCloudOps(state:WishState,log:CloudWishOp[]):WishState {let next=state;for(const op of log){if(op.charId!==state.charId)throw Error('星愿瓶云端角色不符');next=applyAction(next,op.charId,'char',op.action,`char:${op.id}`,op.at).state;}return next;}
export async function cloudWishGuide(io:CloudWishIO,charId:string):Promise<string>{const {state,log}=await values(io,charId);if(!state?.enabled)return '';const projected=replayCloudOps(state,log);return '\n'+KNOWLEDGE+'\n'+ACTION_GUIDE+'\n【星愿瓶当前状态】\n'+dynamicContext(projected);}
/** Existing per-character fire serialization protects this read/modify/write journal. Never overwrite the uploaded browser snapshot. */
export async function runCloudWish(io:CloudWishIO,charId:string,action:Action,id:string,at:number):Promise<Outcome>{
 if(!io.writeState||!io.emitResult)throw Error('Worker不支持星愿瓶结果回程');if(['settings','beautify'].includes(action.action))throw Error('此设置仅能由User调整');
 const {state,log}=await values(io,charId);if(!state?.enabled)throw Error('星愿瓶联动已关闭');const existing=log.find(op=>op.id===id);const current=replayCloudOps(state,log);
 const applied=applyAction(current,charId,'char',existing?.action||action,`char:${id}`,existing?.at||at);
 if(!existing){log.push({charId,id,action,at});await io.writeState(ns(charId),[{key:WISH_JOURNAL,value:JSON.stringify(log),owner:{type:'character',id:charId},kind:'starwish'}]);}
 await io.emitResult({resultKind:WISH_RESULT,v:1,charId,op:existing||{charId,id,action,at},notification:{show:false}});
 return applied.result;
}
