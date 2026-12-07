import {parseState,newId,type State,type Network} from './model';
export interface RelationshipPackage { format:'sully-interweave'; version:1; kind:'portable'|'personal'; data:State }
export function exportPackage(state:State,networkIds:string[],kind:RelationshipPackage['kind'],pairIds?:string[]):RelationshipPackage {
 const clean=parseState(state);clean.networks=clean.networks.filter(n=>networkIds.includes(n.id));if(pairIds){for(const n of clean.networks){n.pairs=n.pairs.filter(p=>pairIds.includes(p.id));const participants=new Set(n.pairs.flatMap(p=>[p.a,p.b]));n.personIds=n.personIds.filter(id=>participants.has(id));n.entities=[];}}const ids=new Set(clean.networks.flatMap(n=>n.personIds));clean.people=clean.people.filter(p=>ids.has(p.id));clean.revision=0;
 if(kind==='portable'){for(const p of clean.people)p.charIds=[];for(const n of clean.networks){n.entities=[];n.layout={};n.theme='mist';n.access={scope:'network'};n.pairs=n.pairs.filter(p=>p.access.scope==='network').map(p=>({...p,fields:Object.fromEntries(Object.entries(p.fields).filter(([key])=>!p.fieldAccess[key as keyof typeof p.fields]||p.fieldAccess[key as keyof typeof p.fields]?.scope==='network')),access:{scope:'network'},fieldAccess:{}}));}}
 return {format:'sully-interweave',version:1,kind,data:clean};
}
export function parsePackage(v:unknown):RelationshipPackage {const p=v as RelationshipPackage;if(!p||p.format!=='sully-interweave'||p.version!==1||!['portable','personal'].includes(p.kind))throw Error('请选择交织关系网 JSON 文件');return {format:p.format,version:1,kind:p.kind,data:parseState(p.data)};}
/** Imported Char IDs are not trusted on this device. All bindings/permissions require explicit mapping. */
export function importAsNew(current:State,pkg:RelationshipPackage,mapping:Record<string,string>={}):State {
 const imported=parseState(pkg.data),ids=new Map<string,string>();for(const p of imported.people)ids.set(p.id,newId());
 const mapAccess=(a:Network['access'])=>({...a,...(a.charIds?{charIds:[...new Set(a.charIds.flatMap(id=>mapping[id]?[mapping[id]]:[]))]}:{})});
 for(const p of imported.people){p.id=ids.get(p.id)!;p.charIds=[...new Set(p.charIds.flatMap(id=>mapping[id]?[mapping[id]]:[]))];}
 for(const n of imported.networks){n.id=newId();n.personIds=n.personIds.map(id=>ids.get(id)!);n.access=mapAccess(n.access);n.layout=Object.fromEntries(Object.entries(n.layout).map(([id,p])=>[ids.get(id)!,p]));for(const pair of n.pairs){pair.id=newId();pair.a=ids.get(pair.a)!;pair.b=ids.get(pair.b)!;pair.access=mapAccess(pair.access);pair.fieldAccess=Object.fromEntries(Object.entries(pair.fieldAccess).map(([k,a])=>[k,mapAccess(a!)]));}
 n.entities=n.entities.filter(e=>[e.a,e.b].every(ep=>!ep.charId||mapping[ep.charId]));for(const e of n.entities){e.id=newId();for(const ep of [e.a,e.b]){ep.personId=ids.get(ep.personId)!;if(ep.charId)ep.charId=mapping[ep.charId];}e.access=mapAccess(e.access);e.fieldAccess=Object.fromEntries(Object.entries(e.fieldAccess).map(([k,a])=>[k,mapAccess(a!)]));}}
 return parseState({...current,people:[...current.people,...imported.people],networks:[...current.networks,...imported.networks]});
}

export interface MergePlan {
 targetNetworkId:string;
 /** Every incoming identity must be explicitly mapped, or created with the special value "new". */
 people:Record<string,string>;
 /** Incoming pair ID + field -> overwrite; absent means keep existing. */
 overwrite:Record<string,boolean>;
 chars?:Record<string,string>;
}
export function mergePackage(current:State,pkg:RelationshipPackage,plan:MergePlan):State {
 const state=parseState(current),incoming=parseState(pkg.data);if(incoming.networks.length!==1)throw Error('合并时请选择只包含一个关系网的文件');
 const source=incoming.networks[0],target=state.networks.find(n=>n.id===plan.targetNetworkId);if(!target)throw Error('目标关系网不存在');

 const mapped=new Map<string,string>();for(const person of incoming.people){const choice=plan.people[person.id];if(!choice)throw Error('请明确映射每一个人物，不按姓名自动匹配');if(choice==='new'){const p={...person,id:newId(),charIds:[]};state.people.push(p);mapped.set(person.id,p.id);}else{if(!target.personIds.includes(choice))throw Error('映射目标不在此关系网中');mapped.set(person.id,choice);}}
 for(const key of ['name','description','background','atmosphere','knowledge'] as const)if(!target[key]||plan.overwrite['network:'+key])target[key]=source[key];
 for(const p of incoming.people){const existing=state.people.find(x=>x.id===mapped.get(p.id))!;for(const key of ['name','aliases','avatar','bio','fans','color','notes'] as const)if(!existing[key]||plan.overwrite[p.id+':'+key])existing[key]=p[key];for(const id of p.charIds){const mappedChar=plan.chars?.[id];if(mappedChar&&!existing.charIds.includes(mappedChar))existing.charIds.push(mappedChar);}}
 if(new Set(mapped.values()).size!==mapped.size)throw Error('不同人物不能合并为同一个身份');for(const id of mapped.values())if(!target.personIds.includes(id))target.personIds.push(id);
 // Never silently broaden permissions. Existing access rules always remain in force.
 for(const p of source.pairs){const a=mapped.get(p.a)!,b=mapped.get(p.b)!;let existing=target.pairs.find(r=>r.a===a&&r.b===b||r.a===b&&r.b===a);
  if(!existing){existing={...p,id:newId(),a,b,fields:{},access:{scope:'user'},fieldAccess:{}};target.pairs.push(existing);}
  const reverse=existing.a!==a;
  for(const [key,value] of Object.entries(p.fields)){const f=reverse?({aToB:'bToA',bToA:'aToB',aCallsB:'bCallsA',bCallsA:'aCallsB'} as Record<string,string>)[key]||key:key;const field=f as keyof typeof existing.fields;
   if(!Object.hasOwn(existing.fields,field)||plan.overwrite[p.id+':'+key]){existing.fields[field]=value;if(p.access.scope!=='network'||p.fieldAccess[key as keyof typeof p.fields]?.scope&&p.fieldAccess[key as keyof typeof p.fields]?.scope!=='network')existing.fieldAccess[field]={scope:'user'};}
  }
 }
 const remapAccess=(a:Network['access'])=>({...a,...(a.charIds?{charIds:[...new Set(a.charIds.flatMap(id=>plan.chars?.[id]?[plan.chars[id]]:[]))]}:{})});
 for(const sourceEntity of source.entities){if([sourceEntity.a,sourceEntity.b].some(ep=>ep.charId&&!plan.chars?.[ep.charId]))continue;
  const a={personId:mapped.get(sourceEntity.a.personId)!,...(sourceEntity.a.charId?{charId:plan.chars![sourceEntity.a.charId]}:{})},b={personId:mapped.get(sourceEntity.b.personId)!,...(sourceEntity.b.charId?{charId:plan.chars![sourceEntity.b.charId]}:{})};
  const same=(x:typeof a,y:typeof a)=>x.personId===y.personId&&x.charId===y.charId;
  let existing=target.entities.find(e=>e.override===sourceEntity.override&&((same(e.a,a)&&same(e.b,b))||(same(e.a,b)&&same(e.b,a))));
  if(!existing){target.entities.push({...sourceEntity,id:newId(),a,b,access:remapAccess(sourceEntity.access),fieldAccess:Object.fromEntries(Object.entries(sourceEntity.fieldAccess).map(([k,v])=>[k,remapAccess(v!)]))});continue;}
  const reverse=!same(existing.a,a);for(const [key,value]of Object.entries(sourceEntity.fields)){const f=(reverse?({aToB:'bToA',bToA:'aToB',aCallsB:'bCallsA',bCallsA:'aCallsB'} as Record<string,string>)[key]||key:key) as keyof typeof existing.fields;if(!Object.hasOwn(existing.fields,f)||plan.overwrite[sourceEntity.id+':'+key]){existing.fields[f]=value;existing.fieldAccess[f]={scope:'user'};}}
 }
 return parseState(state);
}
