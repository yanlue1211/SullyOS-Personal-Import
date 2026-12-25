import { isLargeValueReadError, scanStoreByKey } from './indexedDbRead';
/** A restore builds new IndexedDB files. Only the small catalogue transaction
 * publishes them. Never infer success from a progress label or from a file name. */
const CATALOG='SullyOS_RestoreCatalog';
const LOCK='sully-restore-generation-v1';
type Names={main:string; collaboration:string};
const original:Names={main:'AetherOS_Data',collaboration:'SullyOS_Collaboration'};
type Journal={
 current:Names;
 pending?:{target:Names; preferences:[string,string][]};
 retired?:Names;
 backend?:{config:any;allowBackendConnection:boolean};
};
let active={...original};
export const databaseName=(key:keyof Names)=>active[key];
let staged:Partial<Record<keyof Names,IDBDatabase>>={};
export const stagedDatabase=(key:keyof Names)=>staged[key];
type Unlock=()=>Promise<void>;
let releasePage:Unlock|undefined;
let busy=false;
const catalog=()=>new Promise<IDBDatabase>((resolve,reject)=>{
 const req=indexedDB.open(CATALOG,1);
 req.onupgradeneeded=()=>req.result.createObjectStore('journal');
 req.onerror=()=>reject(req.error);
 req.onsuccess=()=>resolve(req.result);
});
async function journal(next?:Journal):Promise<Journal>{
 const db=await catalog();
 try{
  return await new Promise<Journal>((resolve,reject)=>{
   const tx=db.transaction('journal',next?'readwrite':'readonly',{durability:'strict'});
   const store=tx.objectStore('journal');
   const req=next?store.put(next,1):store.get(1);
   tx.onabort=()=>reject(tx.error||Error('存档切换未完成'));
   tx.oncomplete=()=>resolve(next||req.result||{current:original});
  });
 }finally{db.close()}
}
function preferences():[string,string][]{
 const values:[string,string][]=[];
 for(let i=0;i<localStorage.length;i++){
  const key=localStorage.key(i);
  if(key!==null)values.push([key,localStorage.getItem(key)!]);
 }
 return values;
}
function undo(values:[string,string][]){
 const old=new Map(values);
 for(const [key,value] of preferences())if(old.get(key)!==value)localStorage.removeItem(key);
 for(const [key,value] of old)if(localStorage.getItem(key)!==value)localStorage.setItem(key,value);
}
async function dropUnused(names:Names,current:Names){
 for(const k of ['main','collaboration'] as const){
  const name=names[k];
  if(name===current[k]||!(name===original[k]||name.startsWith(original[k]+'__restore_')))continue;
  await new Promise<void>((resolve,reject)=>{
   const op=indexedDB.deleteDatabase(name);
   op.onblocked=()=>reject(Error('旧存档仍被打开，关闭其它页面后重试'));
   op.onerror=()=>reject(op.error);
   op.onsuccess=()=>resolve();
  });
 }
}
async function hold(mode:'shared'|'exclusive'):Promise<Unlock>{
 for(let attempt=0;;attempt++){
  try{return await tryHold(mode)}catch(error){
   if(attempt>=4||mode!=='exclusive')throw error;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
 }
}
function tryHold(mode:'shared'|'exclusive'):Promise<Unlock>{
 return new Promise((resolve,reject)=>{
  const held=navigator.locks.request(LOCK,{mode,ifAvailable:true},lock=>{
   if(!lock)throw Error('另一个糯米机页面仍在使用存档，请关闭其他页面后重试');
   return new Promise<void>(release=>resolve(async()=>{release();await held}));
  });
  void held.catch(reject);
 });
}
async function verifyOpen(names:Names){
 for(const k of ['main','collaboration'] as const){
  if(names[k]===original[k])continue;
  if(!names[k].startsWith(original[k]+'__restore_'))throw Error('存档目录无效');
  await new Promise<void>((resolve,reject)=>{
   const r=indexedDB.open(names[k]);
   r.onupgradeneeded=()=>r.transaction?.abort();
   r.onerror=()=>reject(Error('找不到恢复后的存档，已停止启动，避免创建空库'));
   r.onsuccess=()=>{r.result.close();resolve()};
  });
 }
}
async function finishBackend(state:Journal){
 if(!state.backend)return;
 const {importAmsg2GlobalConfig}=await import('./activeMsgStore');
 await importAmsg2GlobalConfig(state.backend.config,{allowBackendConnection:state.backend.allowBackendConnection});
 delete state.backend;
 await journal(state);
}
/** Runs before importing the application, including modules that read preferences at module scope. */
export async function prepareRestoreStartup(){
 if(navigator.locks)releasePage=await hold('shared');
 const state=await journal();
 await verifyOpen(state.current);
 active=state.current;
 if(state.pending){
  undo(state.pending.preferences);
  await dropUnused(state.pending.target,state.current);
  delete state.pending;
  await journal(state);
 }
 await finishBackend(state);
 if(state.retired){
  try{await dropUnused(state.retired,state.current);delete state.retired;await journal(state)}
  catch(e){console.warn('旧存档清理推迟',e)}
 }
}
const done=(tx:IDBTransaction)=>new Promise<void>((resolve,reject)=>{
 tx.oncomplete=()=>resolve();
 tx.onabort=()=>reject(tx.error||Error('临时存档事务中止'));
});
function createTwin(source:IDBDatabase,name:string){
 return new Promise<IDBDatabase>((resolve,reject)=>{
  const open=indexedDB.open(name,source.version);
  open.onerror=()=>reject(open.error);
  open.onupgradeneeded=()=>{
   const schema=source.transaction([...source.objectStoreNames]);
   for(const key of source.objectStoreNames){
    const original=schema.objectStore(key);
    const store=open.result.createObjectStore(key,{keyPath:original.keyPath,autoIncrement:original.autoIncrement});
    for(const indexName of original.indexNames){
     const idx=original.index(indexName);
     store.createIndex(indexName,idx.keyPath,{multiEntry:idx.multiEntry,unique:idx.unique});
    }
   }
  };
  open.onsuccess=()=>resolve(open.result);
 });
}
async function copyStore(source:IDBDatabase,target:IDBDatabase,key:string){
 let after:IDBValidKey|undefined;
 let count=0;
 while(true){
  const rows=await new Promise<{key:IDBValidKey;value:any}[]>((resolve,reject)=>{
   const tx=source.transaction(key);
   const rows:{key:IDBValidKey;value:any}[]=[];
   const request=tx.objectStore(key).openCursor(after===undefined?undefined:IDBKeyRange.lowerBound(after,true));
   request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor)return;
    rows.push({key:cursor.primaryKey,value:cursor.value});
    if(rows.length<32)cursor.continue();
   };
   tx.oncomplete=()=>resolve(rows);
   tx.onabort=()=>reject(tx.error);
  });
  if(!rows.length)break;
  const tx=target.transaction(key,'readwrite');
  const store=tx.objectStore(key);
  for(const row of rows)store.keyPath===null?store.add(row.value,row.key):store.add(row.value);
  await done(tx);
  after=rows.at(-1)!.key;
  count+=rows.length;
  if(rows.length<32)break;
 }
 const tx=target.transaction(key);
 const n=tx.objectStore(key).count();
 await done(tx);
 if(n.result!==count)throw Error('临时存档复制校验失败：'+key);
}
async function verifyGraphLinks(db: IDBDatabase) {
 // Count and decode under the same read transaction, as with the original
 // per-record verification. Only the small indexed link table uses getAll pages.
 const tx=db.transaction('memory_links');
 const store=tx.objectStore('memory_links'), count=store.count();
 let seen=0, last:IDBValidKey|undefined;
 const read=()=>{
  const req=store.getAll(last===undefined?undefined:IDBKeyRange.lowerBound(last,true),256);
  req.onsuccess=()=>{
   const rows=req.result;
   seen+=rows.length;
   if(rows.length===256){last=rows[rows.length-1].id;read()}
  };
  req.onerror=event=>{
   if(!isLargeValueReadError(req.error))return;
   event.preventDefault();event.stopPropagation();
   scanStoreByKey(store,last,(_row,_key,next)=>{seen++;next()},()=>{},()=>tx.abort());
  };
 };
 read();
 await done(tx);
 if(seen!==count.result)throw Error('恢复后记录校验失败：memory_links');
}
async function verifyRows(db:IDBDatabase){
 // A cursor decodes every record without loading an entire media library into RAM.
 for(const name of db.objectStoreNames){
  if(name==='memory_links'){await verifyGraphLinks(db);continue;}
  const tx=db.transaction(name);
  const store=tx.objectStore(name);
  const expected=store.count(),cursor=store.openCursor();
  let seen=0;
  cursor.onsuccess=()=>{if(cursor.result){void cursor.result.value;seen++;cursor.result.continue()}};
  await done(tx);
  if(seen!==expected.result)throw Error('恢复后记录校验失败：'+name);
 }
}
export function requireRestoreSpace(free:number,needed:number){
 if(!Number.isFinite(free)||!Number.isFinite(needed)||needed<0||free<needed)
  throw Error('可用空间不足以同时保留新旧存档，恢复未开始。请先释放空间。');
}
export type ReplacedGraphStore = 'memory_nodes' | 'memory_vectors' | 'memory_links';
export function replacedGraphStores(data: {memoryNodes?:unknown;memoryVectors?:unknown;memoryLinks?:unknown}, mediaOnly: boolean): ReplacedGraphStore[] {
 if(mediaOnly)return [];
 const pairs = [['memory_nodes',data.memoryNodes],['memory_vectors',data.memoryVectors],['memory_links',data.memoryLinks]] as const;
 return pairs.filter(([,value])=>Array.isArray(value)).map(([name])=>name);
}
export async function stageRestore(source:IDBDatabase,collaboration:IDBDatabase|undefined,bytes:number,replacedGraph:readonly ReplacedGraphStore[]=[]){

 if(busy)throw Error('正在恢复另一份备份');
 if(!navigator.locks||!navigator.storage?.estimate)throw Error('当前环境无法检查空间或独占存档，请用支持安全恢复的浏览器打开');
 busy=true;
 let release:Unlock|undefined;
 let state:Journal|undefined;
 const twins:typeof staged={};
 const close=()=>{for(const db of Object.values(twins))db.close();staged={}};
 const rollback=async()=>{
  close();
  try{
   if(state?.pending){
    undo(state.pending.preferences);
    await dropUnused(state.pending.target,state.current);
    await journal({current:state.current});
   }
  }finally{
   await release?.();
   busy=false;
   releasePage=await hold('shared');
  }
 };
 try{
  await releasePage?.();releasePage=undefined;
  release=await hold('exclusive');
  const {usage=0,quota=0}=await navigator.storage.estimate();
  requireRestoreSpace(quota-usage,usage+Math.ceil(bytes*1.4)+8*1024*1024);
  const previous=await journal();
  if(previous.pending||previous.retired||previous.backend||previous.current.main!==source.name||
    (collaboration&&previous.current.collaboration!==collaboration.name))throw Error('存档已切换或上次恢复尚未收尾，请刷新页面');
  const suffix='__restore_'+crypto.randomUUID();
  const target={main:original.main+suffix,collaboration:collaboration?original.collaboration+suffix:previous.current.collaboration};
  state={current:previous.current,pending:{target,preferences:preferences()}};
  await journal(state);
  for(const [key,db] of [['main',source],['collaboration',collaboration]] as const){
   if(!db)continue;
   const twin=await createTwin(db,target[key]);
   twins[key]=twin;
   // A present, fully replacing graph field will be written from the verified
   // backup into the empty twin. Copying the old million-row table first is
   // redundant and does not improve rollback: the published source is untouched.
   for(const name of db.objectStoreNames){
    if(key==='main' && replacedGraph.includes(name as ReplacedGraphStore))continue;
    await copyStore(db,twin,name);
   }
  }
  staged=twins;
  let committed=false;
  return {
   rollback:async()=>{if(!committed)await rollback()},
   commit:async(backend?:Journal['backend'])=>{
    if(committed)throw Error('恢复已完成');
    for(const db of Object.values(staged))await verifyRows(db);
    const published:Journal={current:target,retired:previous.current,backend};
    await journal(published);
    committed=true;
    active=target;
    // Hold the exclusive lease and use the verified handles until the imminent reload.
    try{await finishBackend(published);return true}catch{return false}
   },
  };
 }catch(error){await rollback();throw error}
}
