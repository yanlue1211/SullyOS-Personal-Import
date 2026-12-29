import {applyActions,card,silent} from "./actions";
import {summary} from "./model";
import type { Book } from "./model";
export const key = (id: string) => "anyu:v1:" + id;
export function undo(b: Book, id: string) {
  const e = b.events.find((e) => e.id === id);
  if (!e) return;
  const c = b.cases.find((c) => c.id === e.cid);
  if (
    c &&
    e.label !== "计划康复" &&
    e.formerly &&
    !b.events.some((x) => x.cid === c.id && x.at > e.at && x.formerly)
  ) {
    c.next = e.formerly;
    c.accompany = e.accompanied;
  }
  b.events = b.events.filter((x) => x.id !== id);
}
// Group deletions by character to avoid concurrent read / overwrite in one transaction.
export function unlink(
  tx: IDBTransaction,
  rows: Array<{ id: number; metadata?: any }>,
  replacement?: {id:string;source:number;actions:Record<string,string>[]},
) {
  const ids = new Map<string, Set<number>>();
  for (const row of rows) {
    const id = row.metadata?.anyuOwner;
    if (typeof id !== "string") continue;
    if (!ids.has(id)) ids.set(id, new Set());
    ids.get(id)!.add(row.id);
  }
  if(replacement && !ids.has(replacement.id))ids.set(replacement.id,new Set());
  for (const [id, set] of ids) {
    const assets = tx.objectStore("assets"),
      messages = tx.objectStore("messages"),
      req = assets.get(key(id));
    req.onsuccess = () => {
      if (!req.result) return;
      const b: Book = JSON.parse(req.result.data);
      if (b.charId !== id) return;
      for (const e of b.events.filter((e) => e.source && set.has(e.source)).reverse()) {
        for (const card of e.cards || []) {
          const r = messages.get(card);
          r.onsuccess = () => {
            if (r.result?.metadata?.anyuId === e.id) messages.delete(card);
          };
        }
        undo(b, e.id);
      }
      b.revision++;
      const save=()=>assets.put({ id: key(id), data: JSON.stringify(b) });
      const updates=replacement?.id===id ? applyActions(b,replacement.actions,replacement.source).filter(e=>!silent(e)) : [];
      if(!updates.length){save();return;}
      let remaining=updates.length;
      for(const e of updates){
        const c=b.cases.find(c=>c.id===e.cid)!;
        e.snapshot=summary(b,c);
        const add=messages.add({charId:id,type:"anyu_card",role:"system",content:card(b,e),
          timestamp:Date.now(),metadata:{anyuId:e.id,anyuSource:e.source}});
        add.onsuccess=()=>{e.cards=[Number(add.result)];if(!--remaining)save();};
      }
    };
  }
}

// Bulk history maintenance must never silently erase the separate journal or its notes.
export function detachHistory(tx:IDBTransaction,id:string,removed:number[]){
  const assets=tx.objectStore("assets"),request=assets.get(key(id));
  request.onsuccess=()=>{
    if(!request.result)return;
    const book:Book=JSON.parse(request.result.data);
    if(book.charId!==id || !Array.isArray(book.events))return;
    const ids=new Set(removed);
    let changed=false;
    for(const event of book.events){
      if(event.source && ids.has(event.source)){delete event.source;changed=true;}
      if(event.cards?.some(n=>ids.has(n))){
        event.cards=event.cards.filter(n=>!ids.has(n));
        changed=true;
      }
    }
    if(changed){book.revision++;assets.put({...request.result,data:JSON.stringify(book)});}
  };
}
