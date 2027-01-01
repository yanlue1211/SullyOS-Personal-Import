import {fields, RELATION_FIELDS, fieldCategory, type Access, type State, type TextFields, type Network, type Endpoint} from './model';
const sorted = <T extends {id:string}>(a:T[]) => [...a].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
export const defaultSharedField = (f:keyof TextFields) => fieldCategory(f)>0 || ['relation','tags','habits','summary','publicInteraction'].includes(f);
const nonempty = (v?:string) => !!v?.trim();
type Collect = (key: string[], title: string, rows: string[]) => void;
/** Intersection for a multi-actor request: nobody receives facts unknown to another participant. */
export function buildRelationshipBlocks(state:State,charId:string,options:{networkIds?:string[];audience?:string[];sharedOnly?:boolean;omitOwnSummary?:boolean;collect?:Collect}={}):Array<{kind:'shared'|'personal'|'entity';text:string}> {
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
  if(bg.length) {
   options.collect?.([n.id,'network'], '【'+n.name+'】', bg);
   if(!options.collect)shared.push(`【${n.name}】\n${bg.join('\n')}`);
  }
  for(const id of [...n.personIds].sort()){
   const p=people.get(id)!;
   const info=[['别名',p.aliases],['身份',p.bio],['粉丝名称',p.fans],['应援色',p.color],['补充资料',p.notes]]
       .filter(([,v])=>nonempty(v)).map(([k,v])=>k+'：'+v);
   if(!info.length)continue;
   if(options.collect)options.collect([n.id,'person',id],p.name,info);
   else shared.push(p.name+'\n'+info.join('\n'));
  }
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
   if(common.length)options.collect?.([n.id,'fans',p.id],label+'（外界 CP 与粉圈文化，不代表本人态度）',common);
   if(details.length)options.collect?.([n.id,'pair',p.id],label,details);
   if(options.collect)continue;
   if(common.length)shared.push(`${label}\n外界 CP 文化与粉圈资料；不代表当事人真实态度。\n${common.join('\n')}`);
   if(details.length)(direct?personal:shared).push(`${label}\n${details.join('\n')}`);
  }
  for(const e of sorted(n.entities).filter(e=>!e.override)){
   const participants=[e.a,e.b].flatMap(ep=>ep.charId?[ep.charId]:people.get(ep.personId)?.charIds||[]);if(!allowed(e.access,participants))continue;
   const labelEndpoint=(ep:Endpoint)=>name(ep.personId)+(e.a.personId===e.b.personId?(ep.charId===charId?'（你）':'（已认识的另一位）'):'');
   const body=lines(e.fields,e.fieldAccess,e.access,participants,()=>true);
   if(!body.length)continue;
   if(options.collect)options.collect([n.id,'entity',e.id],`【${n.name} · A=${labelEndpoint(e.a)}，B=${labelEndpoint(e.b)}】`,body);
   else entity.push(`【${n.name} · ${labelEndpoint(e.a)} ↔ ${labelEndpoint(e.b)}】\n${body.join('\n')}`);
  }
 }
 if(!shared.length&&!personal.length&&!entity.length)return [];
 const intro='以下是用户维护的长期基础设定。结合本轮实际经历理解，不替代性格或近期记忆；CP 与粉圈资料是外界文化。';
 const result:Array<{kind:'shared'|'personal'|'entity';text:string}>=[];
 const add=(kind:'shared'|'personal'|'entity',title:string,values:string[])=>{if(values.length)result.push({kind,text:`### ${title}\n${(result.length?values:[intro,...values]).join('\n\n')}\n[人物关系网分区结束]\n\n`});};
 add('shared','人物关系网 · 团体共享资料',shared);add('personal','人物关系网 · 个人关系资料',personal);add('entity','人物关系网 · 实体专属关系',entity);return result;
}
export interface Performer { id: string; name: string }

/** Collect each performer's single-character view before coalescing equal fields.
 * Never parse free text, grant rights by display name or combine variant overrides. */
export function buildCastRelationships(state: State, cast: readonly Performer[], networkIds?: string[]): string {
 const performers = [...new Map(cast.map(c => [c.id, c])).values()];
 const names = performers.map((c, i) => c.name?.trim() || '角色' + (i + 1));
 const labels = names.map((name, i) => names.indexOf(name) === names.lastIndexOf(name)
     ? name : name + '（本轮第' + (i + 1) + '位）');
 const entries = new Map<string, {title:string; rows:Map<string,Set<number>>}>();
 performers.forEach(({id}, index) => {
  buildRelationshipBlocks(state, id, { networkIds, collect(key, title, rows) {
   const k = JSON.stringify([key, title]);
   let entry = entries.get(k);
   if (!entry) {
    entry = {title, rows:new Map()};
    entries.set(k, entry);
   }
   for (const row of rows) {
    let readers = entry.rows.get(row);
    if (!readers) entry.rows.set(row, readers = new Set());
    readers.add(index);
   }
  }});
 });
 if (!entries.size) return '';
 const sections = new Map<string, {heading:string; blocks:string[]}>();
 for (const {title,rows} of entries.values()) {
  const parts = new Map<string,string[]>();
  for (const [row,readers] of rows) {
   const group = readers.size === performers.length ? '*' : [...readers].join(',');
   if (!sections.has(group)) sections.set(group, {
    heading:'本轮知情角色：' + [...readers].map(i => labels[i]).join('、'), blocks:[],
   });
   if (!parts.has(group)) parts.set(group, []);
   parts.get(group)!.push(row);
  }
  for (const [group, lines] of parts) sections.get(group)!.blocks.push([title,...lines].join('\n'));
 }
 const guide = [
  '### 人物关系网 · 个人关系资料',
  '按下列知情范围分别扮演角色。每段只供列名者使用，其他角色和路人不能据此知情、猜中或代为解释。知情也不等于会说出口，尤其不要公开私下态度。',
  'A 对 B 的称呼和态度只约束 A 面对 B 的行为，反向另看。直接称呼优先遵守对应设定，可省略称呼，不沿用他人的叫法，也不把网名、@提及或旧对话里的误称当成新习惯。',
  '按各自当前关系决定是否主动接话、如何回应和保持距离。过去亲近、同队或在意对方不意味着现在一定亲昵。尊重设定中写明的变化和本轮实际经历。',
 ];
 const ordered = [...sections.keys()].sort((a,b) => a === b ? 0 : a === '*' ? -1 : b === '*' ? 1 : a.localeCompare(b));
 for (const key of ordered) {
  const section = sections.get(key)!;
  guide.push('【'+section.heading+'】',...section.blocks);
 }
 return guide.join('\n')+'\n[人物关系网分区结束]\n\n';
}

export function buildRelationshipContext(state:State,charId:string,options:Parameters<typeof buildRelationshipBlocks>[2]={}):string{return buildRelationshipBlocks(state,charId,options).map(block=>block.text).join('');}
