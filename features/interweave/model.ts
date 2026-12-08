/** User maintained setting data. Never contains chat, memory or credentials. */
export type Access = { scope: 'network' | 'participants' | 'selected' | 'user'; charIds?: string[] };
export const RELATION_FIELDS = {
  relation: '基础关系', tags: '关系标签', aToB: 'A 对 B 的态度', bToA: 'B 对 A 的态度',
  habits: '日常相处方式', aCallsB: 'A 对 B 的称呼', bCallsA: 'B 对 A 的称呼',
  publicInteraction: '公开互动', privateInteraction: '私下互动', experiences: '共同经历',
  meeting: '认识经过', sameIdentity: '如何理解相同身份', othersKnowledge: '其他成员知情情况',
  anecdotes: '相关趣事', summary: '其他成员可知的关系概要', notes: '补充设定',
  cpNames: 'CP 名称与别名', cpFans: 'CP 粉名称', cpColor: 'CP 应援色', cpBackground: 'CP 背景',
  cpHighlights: '常见嗑点', cpScenes: '经典梗与名场面', cpCommunity: 'CP 粉群体特点', cpOpinion: '相关舆论', cpNotes: 'CP 补充',
  fanGroups: '双方粉丝群体', fanRelation: '粉圈关系', fanInteraction: '粉圈具体描述', fanBackground: '粉圈背景', fanNotes: '粉圈补充',
} as const;
export type Field = keyof typeof RELATION_FIELDS;
export const fields = Object.keys(RELATION_FIELDS) as Field[];
export const categories = ['人物关系', 'CP 文化', '粉圈关系'] as const;
export const fieldCategory = (key: Field) => key.startsWith('cp') ? 1 : key.startsWith('fan') ? 2 : 0;
/** Legacy keys remain valid for old backups, but are not regular edit fields. */
export const isCurrentFanField = (key: Field) => key === 'fanRelation' || key === 'fanInteraction';
export const editableFields = fields.filter(f => fieldCategory(f) !== 2 || isCurrentFanField(f));
export type TextFields = Partial<Record<Field, string>>;
export interface Person {
  id: string; name: string; aliases: string; avatar: string; bio: string; fans: string; color: string; notes: string; charIds: string[];
}
export interface Pair { id: string; a: string; b: string; fields: TextFields; access: Access; fieldAccess: Partial<Record<Field, Access>> }
export interface Endpoint { personId: string; charId?: string }
export interface EntityRelation {
  id: string; a: Endpoint; b: Endpoint; fields: TextFields;
  /** Own keys mean override, including the empty string. Absent keys inherit. */
  override: boolean; access: Access; fieldAccess: Partial<Record<Field, Access>>;
}
export type Theme = 'mist' | 'violet' | 'paper' | 'night';
export interface Network {
  id: string; name: string; description: string; background: string; atmosphere: string; knowledge: string;
  personIds: string[]; pairs: Pair[]; entities: EntityRelation[]; access: Access;
  layout: Record<string, { x: number; y: number }>; theme: Theme; enabled: boolean;
}
export interface State { version: 1; revision: number; people: Person[]; networks: Network[] }
export const emptyState = (): State => ({version: 1, revision: 0, people: [], networks: []});
export const newId = () => crypto.randomUUID();
export const newPerson = (name = ''): Person => ({id: newId(), name, aliases: '', avatar: '', bio: '', fans: '', color: '', notes: '', charIds: []});
export const newNetwork = (name = ''): Network => ({id: newId(), name, description: '', background: '', atmosphere: '', knowledge: '', personIds: [], pairs: [], entities: [], access: {scope:'network'}, layout: {}, theme:'mist', enabled:true});
export const newPair = (a: string, b: string): Pair => ({id: newId(), a, b, fields: {}, access:{scope:'network'}, fieldAccess:{}});
const object = (v: unknown): Record<string, any> => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('关系网格式无效'); return v; };
const text = (v: unknown): string => { if (typeof v !== 'string') throw Error('文字字段格式无效'); return v; };
const list = (v: unknown): any[] => { if (!Array.isArray(v)) throw Error('列表字段格式无效'); return v; };
const ids = (v:unknown):string[] => { const a=list(v).map(text); if(new Set(a).size!==a.length)throw Error('存在重复 ID'); return a; };
const unique = <T extends {id:string}>(rows:T[]):T[] => {ids(rows.map(x=>x.id)); if(rows.some(x=>!x.id))throw Error('缺少 ID'); return rows;};
function readAccess(v:unknown):Access {const a=object(v);if(!['network','participants','selected','user'].includes(a.scope))throw Error('知情权限格式无效');return {scope:a.scope,...(a.charIds!==undefined?{charIds:ids(a.charIds)}:{})};}
function readFields(v:unknown):TextFields {const o=object(v),out:TextFields={};for(const key of fields)if(Object.hasOwn(o,key))out[key]=text(o[key]);return out;}
function readFieldAccess(v:unknown):Partial<Record<Field,Access>> {const o=object(v),out:Partial<Record<Field,Access>>={};for(const key of fields)if(Object.hasOwn(o,key))out[key]=readAccess(o[key]);return out;}
function readEndpoint(v:unknown):Endpoint {const e=object(v);return {personId:text(e.personId),...(e.charId!==undefined?{charId:text(e.charId)}:{})};}
/** Parse into an explicit whitelist: imported unknown keys cannot smuggle unrelated private data. */
export function parseState(v:unknown):State {
 const s=object(v);if(s.version!==1)throw Error('不支持的关系网版本');if(!Number.isSafeInteger(s.revision)||s.revision<0)throw Error('关系网版本记录无效');
 const people=unique(list(s.people).map(p=>{const o=object(p);return {id:text(o.id),name:text(o.name),aliases:text(o.aliases),avatar:text(o.avatar),bio:text(o.bio),fans:text(o.fans),color:text(o.color),notes:text(o.notes),charIds:ids(o.charIds)};}));
 const personMap=new Map(people.map(p=>[p.id,p]));
 const networks=unique(list(s.networks).map(row=>{const n=object(row),personIds=ids(n.personIds);if(personIds.some(id=>!personMap.has(id)))throw Error('关系网引用了不存在的人物');
 const pairs=unique(list(n.pairs).map(row=>{const p=object(row);return {id:text(p.id),a:text(p.a),b:text(p.b),fields:readFields(p.fields),access:readAccess(p.access),fieldAccess:readFieldAccess(p.fieldAccess)};}));
 const pairKeys=new Set<string>();for(const p of pairs){const key=JSON.stringify([p.a,p.b].sort());if(p.a===p.b||![p.a,p.b].every(id=>personIds.includes(id))||pairKeys.has(key))throw Error('双人关系重复或人物引用无效');pairKeys.add(key);}
 const entities=unique(list(n.entities).map(row=>{const e=object(row);if(typeof e.override!=='boolean')throw Error('实体关系类型无效');const a=readEndpoint(e.a),b=readEndpoint(e.b);if(!a.charId&&!b.charId)throw Error('实体关系至少需要一个实际 Char');for(const ep of [a,b])if(!personIds.includes(ep.personId)||(ep.charId&&!personMap.get(ep.personId)!.charIds.includes(ep.charId)))throw Error('实体关系的角色绑定无效');if(a.personId===b.personId&&a.charId===b.charId)throw Error('不能与自身建立关系');if(e.override&&a.personId===b.personId)throw Error('同身份关系不能覆盖共享关系');return {id:text(e.id),a,b,fields:readFields(e.fields),override:e.override,access:readAccess(e.access),fieldAccess:readFieldAccess(e.fieldAccess)};}));
 const entityKeys=new Set<string>();for(const e of entities){const k=JSON.stringify([JSON.stringify(e.a),JSON.stringify(e.b)].sort())+e.override;if(entityKeys.has(k))throw Error('实体关系重复');entityKeys.add(k);}
 const layout:Network['layout']={};for(const [id,value]of Object.entries(object(n.layout))){const p=object(value);if(personIds.includes(id)&&Number.isFinite(p.x)&&Number.isFinite(p.y))layout[id]={x:p.x,y:p.y};}
 if(!['mist','violet','paper','night'].includes(n.theme)||typeof n.enabled!=='boolean')throw Error('关系网设置无效');
 return {id:text(n.id),name:text(n.name),description:text(n.description),background:text(n.background),atmosphere:text(n.atmosphere),knowledge:text(n.knowledge),personIds,pairs,entities,access:readAccess(n.access),layout,theme:n.theme as Theme,enabled:n.enabled};}));
 // Within a network a Char has exactly one identity. Across networks shared identities are explicit.
 for(const n of networks){const seen=new Set<string>();for(const id of n.personIds)for(const cid of personMap.get(id)!.charIds){if(seen.has(cid))throw Error('同一关系网中一个 Char 不能绑定两个身份');seen.add(cid);}}
 return {version:1,revision:s.revision,people,networks};
}
export function removePerson(state:State,networkId:string,personId:string):void {
 const n=state.networks.find(n=>n.id===networkId)!;n.personIds=n.personIds.filter(id=>id!==personId);n.pairs=n.pairs.filter(p=>p.a!==personId&&p.b!==personId);n.entities=n.entities.filter(e=>e.a.personId!==personId&&e.b.personId!==personId);delete n.layout[personId];
 if(!state.networks.some(n=>n.personIds.includes(personId)))state.people=state.people.filter(p=>p.id!==personId);
}
export function unbind(state:State,personId:string,charId:string):void {const p=state.people.find(p=>p.id===personId);if(p)p.charIds=p.charIds.filter(id=>id!==charId);for(const n of state.networks){n.entities=n.entities.filter(e=>!(e.a.personId===personId&&e.a.charId===charId)&&!(e.b.personId===personId&&e.b.charId===charId));}}

/** Deleting an actual Char revokes its access references without deleting any shared identity. */
export function deleteCharReferences(state:State,charId:string):void {
 for(const p of state.people)p.charIds=p.charIds.filter(id=>id!==charId);
 const revoke=(access:Access)=>{if(access.charIds)access.charIds=access.charIds.filter(id=>id!==charId);};
 for(const n of state.networks){revoke(n.access);n.entities=n.entities.filter(e=>e.a.charId!==charId&&e.b.charId!==charId);for(const r of [...n.pairs,...n.entities]){revoke(r.access);for(const access of Object.values(r.fieldAccess))if(access)revoke(access);}}
}
/** All possible actual readers, including explicitly invited observers without a node binding. */
export function readerCharIds(state:State):string[]{const result=new Set(state.people.flatMap(p=>p.charIds));const add=(a:Access)=>{for(const id of a.charIds||[])result.add(id);};for(const n of state.networks){add(n.access);for(const r of [...n.pairs,...n.entities]){add(r.access);for(const a of Object.values(r.fieldAccess))if(a)add(a);}}return [...result];}
