import {fields, RELATION_FIELDS, fieldCategory, type Access, type State, type TextFields, type Network, type Endpoint} from './model';
const sorted = <T extends {id:string}>(a:T[]) => [...a].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
export const defaultSharedField = (f:keyof TextFields) => fieldCategory(f)>0 || ['relation','tags','habits','summary','publicInteraction'].includes(f);
const nonempty = (v?:string) => !!v?.trim();
/** Intersection for a multi-actor request: nobody receives facts unknown to another participant. */
export function buildRelationshipBlocks(state:State,charId:string,options:{networkIds?:string[];audience?:string[];sharedOnly?:boolean;omitOwnSummary?:boolean}={}):Array<{kind:'shared'|'personal'|'entity';text:string}> {
 const audience=options.audience?.length?[...new Set([charId,...options.audience])]:[charId];
 const people=new Map(state.people.map(p=>[p.id,p]));let shared:string[]=[],personal:string[]=[],entity:string[]=[];
 for(const n of sorted(state.networks)){
  if(!n.enabled||(options.networkIds&&!options.networkIds.includes(n.id)))continue;
  const members=[...n.personIds.flatMap(id=>people.get(id)?.charIds||[]),...(n.access.scope==='selected'?n.access.charIds||[]:[])];const own=n.personIds.find(id=>people.get(id)?.charIds.includes(charId));if(!own&&!(n.access.scope==='selected'&&n.access.charIds?.includes(charId)))continue;
  const allowed=(a:Access,participants:string[])=>!(options.sharedOnly&&!options.audience&&a.scope!=='network')&&audience.every(cid=>a.scope==='network'?members.includes(cid):a.scope==='participants'?participants.includes(cid):a.scope==='selected'?(a.charIds||[]).includes(cid):false);
  if(!allowed(n.access,members))continue;
  const name=(id:string)=>people.get(id)?.name||'';
  const lines=(values:TextFields,access:Partial<Record<keyof TextFields,Access>>,base:Access,participants:string[],predicate:(f:keyof TextFields)=>boolean,knownFans:string[]=[])=>{
    // Deduplicate only exact, already-readable text; never move or delete stored fields or change permissions.
    const visible=fields.filter(f=>predicate(f)&&nonempty(values[f])&&allowed(access[f]||base,participants));
    const seen=new Set<string>();
    const fanOrder=['fanRelation','fanInteraction','fanBackground','fanNotes','fanGroups'] as const;
    const ordinary=visible.filter(f=>fieldCategory(f)!==2).map(f=>`${RELATION_FIELDS[f]}：${values[f]}`);
    for(const f of fanOrder){
      if(!visible.includes(f))continue;
      const raw=values[f]!,key=raw.trim();
      if(seen.has(key)||(f==='fanGroups'&&knownFans.includes(key)))continue;
      seen.add(key);
      ordinary.push(`${RELATION_FIELDS[f]}：${raw}`);
    }
    return ordinary;
   };
  const bg=[['简介',n.description],['共同背景',n.background],['整体相处氛围',n.atmosphere],['共同熟知的资料',n.knowledge]].filter(([,v])=>nonempty(v)).map(([k,v])=>`${k}：${v}`);
  if(bg.length)shared.push(`【${n.name}】\n${bg.join('\n')}`);
  for(const id of [...n.personIds].sort()){const p=people.get(id)!;const info=[['别名',p.aliases],['身份',p.bio],['粉丝名称',p.fans],['应援色',p.color],['补充资料',p.notes]].filter(([,v])=>nonempty(v));if(info.length)shared.push(`${p.name}\n${info.map(([k,v])=>`${k}：${v}`).join('\n')}`);}
  for(const p of sorted(n.pairs)){
   const direct=(p.a===own||p.b===own)&&!options.sharedOnly;const participants=[...(people.get(p.a)?.charIds||[]),...(people.get(p.b)?.charIds||[])];
   if(!allowed(p.access,participants))continue;
   const values={...p.fields},permissions={...p.fieldAccess};
   // A shared override cannot reveal the existence of a parallel instance.
   for(const e of sorted(n.entities).filter(e=>e.override&&((e.a.personId===p.a&&e.b.personId===p.b)||(e.a.personId===p.b&&e.b.personId===p.a)))){
    const eps=[e.a,e.b];if(!audience.every(cid=>eps.some(ep=>ep.charId?ep.charId===cid:people.get(ep.personId)?.charIds.includes(cid)))||!eps.some(ep=>ep.charId===charId)||!allowed(e.access,eps.flatMap(ep=>ep.charId?[ep.charId]:people.get(ep.personId)?.charIds||[])))continue;
    const reverse=e.a.personId!==p.a;const flip=(f:keyof TextFields)=>reverse?({aToB:'bToA',bToA:'aToB',aCallsB:'bCallsA',bCallsA:'aCallsB'} as Record<string,keyof TextFields>)[f]||f:f;
    for(const f of fields)if(Object.hasOwn(e.fields,f)){const target=flip(f);values[target]=e.fields[f];permissions[target]=e.fieldAccess[f]||e.access;}
   }
   const common=lines(values,permissions,p.access,participants,f=>fieldCategory(f)>0,[people.get(p.a)?.fans,people.get(p.b)?.fans].filter(nonempty).map(v=>v!.trim()));
   const details=lines(values,permissions,p.access,participants,f=>fieldCategory(f)===0&&(direct?(f!=='summary'||(!options.omitOwnSummary&&!fields.some(k=>k!=='summary'&&fieldCategory(k)===0&&values[k]?.trim()===values.summary?.trim()))):(defaultSharedField(f)||!!p.fieldAccess[f])));
   const label=`【${n.name} · ${name(p.a)} ↔ ${name(p.b)}】（A=${name(p.a)}，B=${name(p.b)}）`;
   if(common.length)shared.push(`${label}\n外界 CP 文化与粉圈资料；不代表当事人真实态度。\n${common.join('\n')}`);
   if(details.length)(direct?personal:shared).push(`${label}\n${details.join('\n')}`);
  }
  for(const e of sorted(n.entities).filter(e=>!e.override)){
   const participants=[e.a,e.b].flatMap(ep=>ep.charId?[ep.charId]:people.get(ep.personId)?.charIds||[]);if(!allowed(e.access,participants))continue;
   const labelEndpoint=(ep:Endpoint)=>name(ep.personId)+(e.a.personId===e.b.personId?(ep.charId===charId?'（你）':'（已认识的另一位）'):'');
   const body=lines(e.fields,e.fieldAccess,e.access,participants,()=>true);if(body.length)entity.push(`【${n.name} · ${labelEndpoint(e.a)} ↔ ${labelEndpoint(e.b)}】\n${body.join('\n')}`);
  }
 }
 if(!shared.length&&!personal.length&&!entity.length)return [];
 const intro='以下是用户维护的长期基础设定。结合本轮实际经历理解，不替代性格或近期记忆；CP 与粉圈资料是外界文化。';
 const result:Array<{kind:'shared'|'personal'|'entity';text:string}>=[];
 const add=(kind:'shared'|'personal'|'entity',title:string,values:string[])=>{if(values.length)result.push({kind,text:`### ${title}\n${(result.length?values:[intro,...values]).join('\n\n')}\n[人物关系网分区结束]\n\n`});};
 add('shared','人物关系网 · 团体共享资料',shared);add('personal','人物关系网 · 个人关系资料',personal);add('entity','人物关系网 · 实体专属关系',entity);return result;
}
export function buildRelationshipContext(state:State,charId:string,options:Parameters<typeof buildRelationshipBlocks>[2]={}):string{return buildRelationshipBlocks(state,charId,options).map(block=>block.text).join('');}
