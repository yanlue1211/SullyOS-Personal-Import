import type { Book } from "./model";
export const key = (id: string) => "anyu:v1:" + id;
export function undo(b: Book, id: string) {
  const e = b.events.find((e) => e.id === id);
  if (!e) return;
  const c = b.cases.find((c) => c.id === e.cid);
  if (
    c &&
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
) {
  const ids = new Map<string, Set<number>>();
  for (const row of rows) {
    const id = row.metadata?.anyuOwner;
    if (typeof id !== "string") continue;
    if (!ids.has(id)) ids.set(id, new Set());
    ids.get(id)!.add(row.id);
  }
  for (const [id, set] of ids) {
    const assets = tx.objectStore("assets"),
      messages = tx.objectStore("messages"),
      req = assets.get(key(id));
    req.onsuccess = () => {
      if (!req.result) return;
      const b: Book = JSON.parse(req.result.data);
      if (b.charId !== id) return;
      for (const e of b.events.filter((e) => e.source && set.has(e.source))) {
        for (const card of e.cards || []) {
          const r = messages.get(card);
          r.onsuccess = () => {
            if (r.result?.metadata?.anyuId === e.id) messages.delete(card);
          };
        }
        undo(b, e.id);
      }
      b.revision++;
      assets.put({ id: key(id), data: JSON.stringify(b) });
    };
  }
}
