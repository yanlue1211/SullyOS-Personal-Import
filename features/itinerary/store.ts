import { KEY, CHANGE, decode, calendarContext, type Plan } from "./model";
import { openDB, DB } from "../../utils/db";
export async function readPlan() {
  return decode(await DB.getAsset(KEY));
}
export async function savePlan(p: Plan) {
  const db = await openDB(),
    next = decode(JSON.stringify({ ...p, rev: crypto.randomUUID() }));
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("assets", "readwrite"),
      store = tx.objectStore("assets"),
      r = store.get(KEY);
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error || Error("行程已在别处更改，请重新打开核对"));
    r.onsuccess = () => {
      try {
        if (decode(r.result?.data).rev !== p.rev) {
          tx.abort();
          return;
        }
        store.put({ id: KEY, data: JSON.stringify(next) });
      } catch {
        tx.abort();
      }
    };
  });
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE));
  return next;
}
export async function agenda(id: string, shared = false) {
  try {
    return calendarContext(await readPlan(), id, shared);
  } catch {
    return "";
  }
}
