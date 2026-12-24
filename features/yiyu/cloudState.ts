import { readAction, type Action } from './actions';
import type { Item } from './schema';
import type { QuotaPort } from './quota';
export const CLOUD_SPACE_ROOT = 'space-root-v1';
const PAGE_SIZE = 20;
export interface CloudSpaceRoot {
  version: 1; charId: string; ownerGeneration: number; generation: string; revision: number;
  enabled: boolean; name: string; description: string; displayLimit: number; pinLimit: number;
  recentNotes?: {hash:string;at:number}[];
  head: number; itemCount: number; current: string[]; currentInfo: Record<string,{pinned:boolean}>;
}
interface Marker { seq: number; op: string }
interface ItemVersion extends Marker { item: Item }
interface ItemPointer { version: 1; current: ItemVersion; previous: ItemVersion | null }
export type CloudAction = Exclude<Action,{action:'browse'}> | {action:'browse';view?:'current'|'history';query?:string;cursor?:number};
function readCloudAction(value:any):CloudAction {
  if(value?.action!=='browse')return readAction(value) as CloudAction;
  const cursor=value.cursor;
  if(cursor!==undefined&&(!Number.isSafeInteger(cursor)||cursor<0))throw Error('云端目录游标无效');
  const action=readAction({...value,cursor:undefined});
  if(action.action!=='browse')throw Error('云端目录动作无效');
  return {action:'browse',view:action.view,query:action.query,cursor};
}
export interface Operation extends Marker {
  version: 1; fingerprint: string; generation: string; at: number; actor: 'char' | 'user';
  action: CloudAction; quotaDay?:string; quotaId?:string; quotaFingerprint?:string; outcome: { action: string; items?:any[]; skippedDuplicates?:number; id?: string; cursor?: number };
  event: string; notice: boolean;
}
export interface CloudSpacePort extends QuotaPort {
  /** Request only one ACTIVITY reservation; must share the cloud quota authority.
   * A reserved replay may resume storage writes, but never an external model call. */
  reserveActivity(id: string, fingerprint: string, generation: string): Promise<{day:string;id?:string;fingerprint?:string}>;
}
export async function cloudHash(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2,'0')).join('');
}
function cached<T extends QuotaPort>(source:T):T {
  const reads=new Map<string,Promise<unknown>>();
  return {...source,get:(key:string)=>{if(!reads.has(key))reads.set(key,source.get(key));return reads.get(key)!;},
    put:async(key:string,value:unknown)=>{await source.put(key,value);reads.delete(key);}} as T;
}
const rootKey = CLOUD_SPACE_ROOT;
const logKey = (seq: number) => 'space-log:' + Math.floor((seq - 1) / PAGE_SIZE);
const indexKey = (position: number) => 'space-index:' + Math.floor(position / PAGE_SIZE);
function assertRoot(value: any, charId: string, ownerGeneration: number): asserts value is CloudSpaceRoot {
  if (!value || value.version !== 1 || value.charId !== charId || value.ownerGeneration !== ownerGeneration ||
      !Number.isSafeInteger(value.revision) || value.revision < 1 || !value.currentInfo || typeof value.currentInfo !== 'object' || Array.isArray(value.currentInfo) ||
      !Number.isSafeInteger(value.head) || value.head < 0 || !Number.isSafeInteger(value.itemCount) || value.itemCount < 0 ||
      !Array.isArray(value.current) || value.current.length > 150 || new Set(value.current).size !== value.current.length ||
      value.current.some((id: any) => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id) || typeof value.currentInfo[id]?.pinned !== 'boolean')) throw Error('云端空间状态异常，未覆盖内容');
}
function validateSettings(value: Pick<CloudSpaceRoot,'generation'|'enabled'|'name'|'description'|'displayLimit'|'pinLimit'>) {
  if (!value || typeof value.generation !== 'string' || !/^[\w-]{1,100}$/.test(value.generation) || typeof value.enabled !== 'boolean' ||
      typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80 ||
      typeof value.description !== 'string' || !value.description.trim() || value.description.length > 1000 ||
      !Number.isInteger(value.displayLimit) || value.displayLimit < 1 || value.displayLimit > 100 ||
      !Number.isInteger(value.pinLimit) || value.pinLimit < 1 || value.pinLimit > 50) throw Error('云端空间设置无效');
}
/** Every public entry must run inside the SAME user+character DO exclusive section. */
export async function readCloudSpace(port: QuotaPort, charId: string, ownerGeneration: number) {
  const value = await port.get(rootKey);
  if (value === undefined || value === null) return null;
  assertRoot(value, charId, ownerGeneration); validateSettings(value);
  return value as CloudSpaceRoot;
}
/** Initial creation only. Existing local contents must be seeded before enabling
 * the cloud route; this function must never be used to overwrite an existing root. */
export async function initializeCloudSpace(port: QuotaPort, root: Omit<CloudSpaceRoot,'version'|'revision'|'head'|'itemCount'|'current'|'currentInfo'>) {
  if (!root.charId || root.charId.length > 200 || !Number.isSafeInteger(root.ownerGeneration) || root.ownerGeneration < 0) throw Error('空间身份无效');
  validateSettings(root);
  if (await port.get(rootKey)) throw Error('云端空间已存在，不能用本机快照覆盖');
  const value: CloudSpaceRoot = { version: 1, charId: root.charId, ownerGeneration: root.ownerGeneration,
    generation: root.generation, enabled: root.enabled, name: root.name, description: root.description,
    displayLimit: root.displayLimit, pinLimit: root.pinLimit, revision: 1, head: 0, itemCount: 0, current: [], currentInfo: {} };
  await port.put(rootKey, value); return value;
}
async function committed(port: QuotaPort, root: CloudSpaceRoot, marker: Marker) {
  if (!Number.isSafeInteger(marker?.seq) || marker.seq < 1 || marker.seq > root.head || typeof marker.op !== 'string') return false;
  const page = await port.get(logKey(marker.seq)) as Record<string,string> | undefined;
  if (!page || typeof page !== 'object' || Array.isArray(page)) throw Error('云端空间提交索引缺失，未显示不完整内容');
  return page[String(marker.seq)] === marker.op;
}
async function pointerItem(port: QuotaPort, root: CloudSpaceRoot, hash: string): Promise<Item | null> {
  const p = await port.get('space-item:' + hash) as ItemPointer | undefined;
  if (!p) return null;
  if (p.version !== 1 || !p.current) throw Error('云端内容版本损坏');
  for (const v of [p.current, p.previous]) {
    if (!v || !await committed(port, root, v)) continue;
    if (!v.item || v.item.kind !== 'item' || v.item.charId !== root.charId || await cloudHash(v.item.id) !== hash) throw Error('云端内容归属异常');
    return structuredClone(v.item);
  }
  return null;
}
const known = (item: Item) => item.author === 'char' || Boolean(item.discoveredAt);
function projection(item: Item, actor: 'user' | 'char', full: boolean) {
  if (actor === 'user') return { ...item, ...(!full ? { text: item.text.slice(0,200) } : {}) };
  if (known(item)) {
    const {drawing,...visible}=item;
    if(item.type==="doodle")delete visible.revisions;
    return {...visible,...(drawing ? {hasDrawing:true} : {}),...(!full ? {text:item.text.slice(0,200)} : {})};
  }
  return { id: item.id, type: item.type, author: item.author, at: item.at };
}
export async function cloudItem(port: QuotaPort, root: CloudSpaceRoot, id: string, actor: 'user'|'char') {
  const item = await pointerItem(port, root, await cloudHash(id));
  if (!item) throw Error('云端内容不存在');
  // Reading for display/list does not discover a User item. Only apply(read) does.
  return projection(item, actor, actor === 'user' || known(item));
}
/** At most 20 indexed items or 20 current IDs per page. Sparse searches return a
 * cursor even when empty. No all-history scan or growing prompt is required. */
export async function cloudList(port: QuotaPort, root: CloudSpaceRoot, actor: 'user'|'char',
  options: { view?: 'current'|'history'; cursor?: number; query?: string } = {}) {
  port=cached(port);
  const view = options.view || 'current', query = (options.query || '').toLocaleLowerCase();
  if (!['current','history'].includes(view) || query.length > 200 ||
      (options.cursor !== undefined && (!Number.isSafeInteger(options.cursor) || options.cursor < 0))) throw Error('云端空间分页参数无效');
  const items: any[] = [];
  if (view === 'current') {
    const start = options.cursor || 0, hashes = root.current.slice(start,start+PAGE_SIZE);
    for (const hash of hashes) { const i = await pointerItem(port,root,hash); if (!i) throw Error('当前内容索引缺失');
      if (!query || (known(i) || actor === 'user' ? i.title+'\n'+i.text : i.type).toLocaleLowerCase().includes(query)) items.push(projection(i,actor,false)); }
    return { items, ...(start+hashes.length<root.current.length ? {cursor:start+hashes.length} : {}) };
  }
  let position = options.cursor === undefined ? root.itemCount : Math.min(options.cursor,root.itemCount);
  const stop = Math.max(0, position-PAGE_SIZE), pages = new Map<string,any>();
  while (position > stop) {
    position--; const key = indexKey(position);
    if (!pages.has(key)) pages.set(key,await port.get(key));
    const marker = pages.get(key)?.[String(position)];
    if (!marker || !await committed(port,root,marker)) throw Error('历史内容索引缺失，未跳过原内容');
    const item = await pointerItem(port,root,marker.hash); if (!item) throw Error('历史内容缺失');
    if (item.archived && (!query || (known(item)||actor==='user'?item.title+'\n'+item.text:item.type).toLocaleLowerCase().includes(query))) items.push(projection(item,actor,false));
  }
  return { items, ...(position>0 ? {cursor:position} : {}) };
}
/** MVCC-style commit: immutable outcome + bounded item pointers/index pages are
 * staged first; ONE small root write publishes them. Readers validate seq AND
 * operation ID, so an orphaned sequence reused by another request is invisible.
 * Each item retains its prior committed version until the new root is durable. */
export async function applyCloudAction(port: CloudSpacePort, args: {
  charId: string; ownerGeneration: number; generation: string; actor: 'user'|'char';
  id: string; input: unknown; at: number;
}) {
  port=cached(port);
  const action = readCloudAction(args.input);
  if (!['user','char'].includes(args.actor) || (!Number.isSafeInteger(args.at)||args.at<0) || !/^\d{13}:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(args.id)) throw Error('云端空间动作身份无效');
  if(args.actor==="user"&&action.action==="leave"&&action.items.some(i=>i.caption!==undefined||(i.drawing&&!Array.isArray(i.drawing))))throw Error("User 手绘仅支持原画板笔迹");
  if (args.actor === 'user' && action.action !== 'leave') throw Error('此通道不处理User私人收藏或替角色整理');
  const root = await readCloudSpace(port,args.charId,args.ownerGeneration);
  if (!root) throw Error('云端空间尚未接入');
  const opKey = 'space-operation:' + await cloudHash(args.id);
  const fingerprint = await cloudHash(JSON.stringify({actor:args.actor,generation:args.generation,action}));
  const existing = await port.get(opKey) as Operation | undefined;
  if (existing) {
    if (existing.fingerprint !== fingerprint || existing.generation !== args.generation) throw Error('同一空间动作不能修改内容');
    if (await committed(port,root,existing)) return { ...existing, replayed:true };
  }
  if (!root.enabled || root.generation !== args.generation) throw Error('云端空间接入已关闭或授权已过期');
  const quota = args.actor === 'char' ? await port.reserveActivity(args.id,fingerprint,args.generation) : undefined;
  const next: CloudSpaceRoot = {...root,head:root.head+1,revision:root.revision+1,current:[...root.current],currentInfo:structuredClone(root.currentInfo)};
  const seq=next.head,op=args.id, updates=new Map<string,Item>(), creations: Array<{hash:string;position:number}>=[];
  const load=async(id:string)=>{const hash=await cloudHash(id);const item=updates.get(hash)||await pointerItem(port,root,hash);if(!item)throw Error('空间内容不存在');return {hash,item};};
  let outcome:Operation['outcome'],event='',notice=false;
  if(action.action==='leave'){
    const items:Item[]=[];
    // Publish note hashes only with the committed root. Keep the original
    // action unchanged for fingerprint checks and stable per-item IDs.
    const recent=(root.recentNotes||[]).filter(r=>Math.abs(args.at-r.at)<=15*60*1000);
    const seen=new Set(recent.map(r=>r.hash));
    for(let n=0;n<action.items.length;n++){
      const source=action.items[n],id='item:'+args.id+':'+n,hash=await cloudHash(id);
      if(args.actor==='char'&&source.type==='text'){
        const digest=await cloudHash(source.text.replace(/\r\n?/g,'\n').trim());
        if(seen.has(digest))continue;
        seen.add(digest);recent.push({hash:digest,at:args.at});
        next.recentNotes=recent.slice(-256);
      }
      const item:Item={id,charId:root.charId,kind:'item',at:args.at+n,type:source.type,title:source.title||'',text:source.text,
        author:args.actor,pinned:false,archived:false,shelf:'current',requestId:args.id+':'+n,...(source.drawing!==undefined?{drawing:source.drawing}:{}),...(source.caption!==undefined?{caption:source.caption}:{})};
      updates.set(hash,item);next.current.unshift(hash);next.currentInfo[hash]={pinned:false};creations.push({hash,position:next.itemCount++});items.push(item);
    }
    const skippedDuplicates=action.items.length-items.length;
    outcome={action:'leave',...(skippedDuplicates?{skippedDuplicates}:{}),items:items.map(i=>({id:i.id,type:i.type}))};
    if(args.actor==='char'&&items.length)event='在自己的一隅留下了：\n'+items.map(i=>(i.drawing?'画了一张涂鸦：\n':'')+(i.title?i.title+'\n':'')+i.text).join('\n\n');
  }else if(action.action==='browse'){
    outcome={action:'browse',...await cloudList(port,root,'char',{view:action.view,query:action.query,cursor:action.cursor})};
    event='在自己的一隅翻看了目录（未打开的User正文仍未知）：\n'+JSON.stringify(outcome);
  }else if(action.action==='read'){
    const items:Item[]=[];
    for(const id of action.ids){const {hash,item}=await load(id);if(item.author==='user'){item.discoveredAt=item.discoveredAt||args.at;updates.set(hash,item);notice=true;}items.push(item);}
    outcome={action:'read',items:items.map(i=>({id:i.id,type:i.type,author:i.author,title:i.title,text:i.text,...(i.drawing?{hasDrawing:true,...(i.caption!==undefined?{caption:i.caption}:{})}:{})}))};
    event='在自己的一隅实际打开并读到了：\n'+items.map(i=>(i.title?i.title+'\n':'')+i.text).join('\n\n');
  }else{
    const {hash,item}=await load(action.id);
    if(!known(item))throw Error('尚未读过这件User内容');
    if(action.action==='pin'){
      const pins=Object.values(next.currentInfo).filter(i=>i.pinned).length;
      if(!item.pinned&&pins>=root.pinLimit)throw Error('固定展示额度已满');
      item.pinned=true;item.archived=false;item.shelf='current';if(!next.current.includes(hash))next.current.unshift(hash);
    }
    if(action.action==='unpin')item.pinned=false;
    if(action.action==='archive'){item.pinned=false;item.archived=true;item.shelf='history';next.current=next.current.filter(h=>h!==hash);}
    if(action.action==='display'){item.archived=false;item.shelf='current';if(!next.current.includes(hash))next.current.unshift(hash);}
    if(action.action==='collect')item.charCollected=true;
    if(action.action==='uncollect')item.charCollected=false;
    updates.set(hash,item);if(next.current.includes(hash))next.currentInfo[hash]={pinned:item.pinned};else delete next.currentInfo[hash];outcome={action:action.action,id:item.id};
    const verbs={pin:'固定展示了',unpin:'取消固定了',archive:'收进历史了',display:'重新展示了',collect:'收藏了',uncollect:'取消收藏了'};
    event='在自己的一隅'+verbs[action.action]+'一件内容：'+(item.title||item.text.slice(0,200));
  }
  // Automatic archival is bookkeeping, never a fictional voluntary action.
  let ordinary=0;
  for(const hash of next.current){if(!next.currentInfo[hash])throw Error('当前内容索引缺失');
    if(!next.currentInfo[hash].pinned&&++ordinary>next.displayLimit){const item=updates.get(hash)||await pointerItem(port,root,hash);if(!item)throw Error('当前内容缺失');updates.set(hash,{...item,archived:true,shelf:'history'});delete next.currentInfo[hash];}}
  next.current=next.current.filter(h=>!updates.get(h)?.archived);
  const operation:Operation={version:1,seq,op,fingerprint,generation:args.generation,at:args.at,actor:args.actor,action,outcome,event,notice,...(quota?{quotaDay:quota.day,...(quota.id?{quotaId:quota.id,quotaFingerprint:quota.fingerprint}:{})}:{})};
  // Stage all writes before publishing the root. A retry may resume an orphan,
  // but it can never turn an uncommitted version into an actual life event.
  for(const [hash,item] of updates){const previous=await pointerItem(port,root,hash);
    const oldPointer=await port.get('space-item:'+hash) as ItemPointer|undefined;
    let prior:ItemVersion|null=null;
    if(previous&&oldPointer){for(const candidate of [oldPointer.current,oldPointer.previous])if(candidate&&await committed(port,root,candidate)){prior=candidate;break;}}
    await port.put('space-item:'+hash,{version:1,current:{seq,op,item},previous:prior} satisfies ItemPointer);
  }
  const indexes=new Map<string,Record<string,unknown>>();
  for(const c of creations){const key=indexKey(c.position);if(!indexes.has(key))indexes.set(key,{...(await port.get(key) as any||{})});indexes.get(key)![String(c.position)]={hash:c.hash,seq,op};}
  for(const [key,value] of indexes)await port.put(key,value);
  const log={...(await port.get(logKey(seq)) as any||{}),[String(seq)]:op};
  await port.put(logKey(seq),log);await port.put(opKey,operation);await port.put(rootKey,next);
  return {...operation,replayed:false};
}
/** Settings retain all content and the journal. An explicit new generation is
 * required to revoke old pending jobs; no stale snapshot may reset head/indexes. */
export async function configureCloudSpace(port: QuotaPort,charId:string,ownerGeneration:number,expectedRevision:number,
  settings:Pick<CloudSpaceRoot,'generation'|'enabled'|'name'|'description'|'displayLimit'|'pinLimit'>){
  validateSettings(settings);if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw Error('空间版本无效');const root=await readCloudSpace(port,charId,ownerGeneration);if(!root||root.revision!==expectedRevision)throw Error('云端空间已变化，请重新读取');
  if(!settings.enabled&&settings.generation===root.generation)throw Error('关闭接入必须撤销旧空间代次');
  if(settings.displayLimit!==root.displayLimit||settings.pinLimit!==root.pinLimit)throw Error('展示上限调整需走完整整理事务，不能直接覆盖设置');
  const next={...root,generation:settings.generation,enabled:settings.enabled,name:settings.name,description:settings.description,displayLimit:settings.displayLimit,pinLimit:settings.pinLimit,revision:root.revision+1};await port.put(rootKey,next);return next;
}

/** Paginated committed changes for native history/backfill. User placements have
 * no character event; callers must not turn them into knowledge. No action or
 * storage internals are returned. One large operation can occupy a whole page. */
export async function cloudEvents(port:QuotaPort,root:CloudSpaceRoot,after=0){
  if(!Number.isSafeInteger(after)||after<0||after>root.head)throw Error('云端事件游标无效');
  port=cached(port);const events:Array<Omit<Operation,'action'|'version'|'fingerprint'|'quotaId'|'quotaFingerprint'>>=[];let seq=after,bytes=0;
  while(seq<root.head&&events.length<20){
    const n=seq+1,page=await port.get(logKey(n)) as Record<string,string>|undefined,op=page?.[String(n)];
    if(typeof op!=='string')throw Error('云端事件提交索引缺失');
    const record=await port.get('space-operation:'+await cloudHash(op)) as Operation|undefined;
    if(!record||record.version!==1||record.seq!==n||record.op!==op)throw Error('云端事件缺失，不能跳过原文');
    const {action:_,version:__,fingerprint:___,quotaId:____,quotaFingerprint:_____,...event}=record;
    const length=new TextEncoder().encode(JSON.stringify(event)).length;
    if(events.length&&bytes+length>512000)break;
    if(length>512000)throw Error('单条云端事件超过安全读取预算');
    events.push(event);bytes+=length;seq=n;
  }
  return {events,cursor:seq,more:seq<root.head};
}
