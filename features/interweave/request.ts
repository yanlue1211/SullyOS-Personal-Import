import {readState} from './storage';
import {buildRelationshipContext} from './context';
export interface RelationshipRequestOptions {networkIds?:string[]; audience?:string[]; sharedOnly?:boolean}
/** Requests read authoritative IDB every time; never trust a saved character/Worker mirror of these records. */
export async function loadRelationshipContext(charId:string,options:RelationshipRequestOptions={}):Promise<string>{
 const state=await readState();if(!state.networks.length)return '';
 return buildRelationshipContext(state,charId,options);
}
/** Multi-actor model calls only receive information known to every participating actual Char. */
export async function loadGroupRelationshipContext(charIds:string[],options:RelationshipRequestOptions={}):Promise<string>{
 if(!charIds.length)return '';const state=await readState();const audience=[...new Set(charIds)].sort();
 const blocks=audience.map(id=>buildRelationshipContext(state,id,{...options,audience})).filter(Boolean);
 return [...new Set(blocks)].join('\n');
}
