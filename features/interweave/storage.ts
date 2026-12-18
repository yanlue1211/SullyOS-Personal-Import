import {buildRelationshipContext} from './context';
import { DB, openDB } from '../../utils/db';
import {emptyState,parseState,readerCharIds,type State} from './model';
export const STATE_KEY='interweave:v1';
export const CHANGED='interweave-updated';
export async function readState():Promise<State>{const raw=await DB.getAsset(STATE_KEY);return raw?parseState(JSON.parse(raw)):emptyState();}
/** Optimistic revision + single IDB transaction. Stale editors never revive a deletion. */
export async function saveState(candidate:State):Promise<State>{
 const next=parseState(candidate);const db=await openDB();let charIds:string[]=[];
 await new Promise<void>((resolve,reject)=>{const tx=db.transaction('assets','readwrite'),store=tx.objectStore('assets');let failure:unknown;const r=store.get(STATE_KEY);
 r.onsuccess=()=>{try{const current=r.result?parseState(JSON.parse(r.result.data)):emptyState();if(current.revision!==next.revision)throw Error('其他页面已更新关系网，请重新载入后编辑；当前草稿尚未保存');charIds=[...new Set([...readerCharIds(current),...readerCharIds(next)])].filter(id=>buildRelationshipContext(current,id)!==buildRelationshipContext(next,id));next.revision++;store.put({id:STATE_KEY,data:JSON.stringify(next)});}catch(e){failure=e;tx.abort();}};tx.oncomplete=()=>resolve();tx.onabort=()=>reject(failure||tx.error);tx.onerror=()=>reject(failure||tx.error);});
 if(typeof window!=='undefined'){window.dispatchEvent(new CustomEvent(CHANGED,{detail:{charIds}}));if(typeof BroadcastChannel!=='undefined'){const channel=new BroadcastChannel(CHANGED);channel.postMessage({charIds});channel.close();}}return next;
}
