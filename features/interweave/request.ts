import {readState} from './storage';
import {buildRelationshipContext,buildRelationshipBlocks} from './context';
export interface RelationshipRequestOptions {networkIds?:string[]; audience?:string[]; sharedOnly?:boolean}
/** Requests read authoritative IDB every time; never trust a saved character/Worker mirror of these records. */
export async function loadRelationshipContext(charId:string,options:RelationshipRequestOptions={}):Promise<string>{
 const state=await readState();if(!state.networks.length)return '';
 return buildRelationshipContext(state,charId,options);
}
/** Multi-actor model calls only receive information known to every participating actual Char. */
export async function loadGroupRelationshipContext(charIds:string[],options:RelationshipRequestOptions={}):Promise<string>{
 if(!charIds.length)return '';const state=await readState();const audience=[...new Set(charIds)].sort();
 const common=new Set<string>(),personal:string[]=[];
 for(const id of audience){
  for(const block of buildRelationshipBlocks(state,id,{...options,audience,sharedOnly:true}))common.add(block.text);
  const identity=state.people.find(p=>p.charIds.includes(id))?.name||'指定人物';
  for(const block of buildRelationshipBlocks(state,id,{...options,audience,omitOwnSummary:true})){
   if(block.kind==='personal')personal.push(block.text.replace('### 人物关系网 · 个人关系资料','### 人物关系网 · 个人关系资料 · '+identity)+'\n此关系视角仅用于'+identity+'的发言，不移作其他人物的主观态度。');
   else if(block.kind==='entity')common.add(block.text);
  }
 }
 return [...common,...new Set(personal)].join('\n\n');
}
