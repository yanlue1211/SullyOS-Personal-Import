import {
  clock,
  day,
  empty,
  KEY,
  CHANGE,
  decode,
  calendarContext,
  seesEntry, projectWork, followsSource,
  type Plan,
} from "./model";
import {reconcilePreparations} from "./performances";
import { openDB, DB } from "../../utils/db";
export async function readPlan() {
  return decode(await DB.getAsset(KEY));
}
export async function savePlan(p: Plan, notifyCalendar = true) {
  const db = await openDB(),
    next = decode(JSON.stringify({ ...reconcilePreparations(p), rev: crypto.randomUUID() }));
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
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("teammate-changed"));
    if (notifyCalendar) window.dispatchEvent(new Event(CHANGE));
  }
  return next;
}
export async function agenda(id: string, shared = false) {
  try {
    return calendarContext(await readPlan(), id, shared);
  } catch {
    return "";
  }
}

// Only transmit the participating members' near-term schedule. Filter private
// rows before serialization, even when a shared prompt would later hide them.
export async function forCloud(ids: string[], shared: boolean) {
  try {
    const p = await readPlan(),
      today = clock().slice(0, 10);
    const entries = p.entries
      .filter(
        (e) =>
          ids.some((id) => seesEntry(p,e,id)) &&
          (!shared || !["私人", "休假"].includes(e.kind)) &&
          e.end >= day(today, -2) &&
          e.start < day(today, 16),
      )
      .map(e=>{const projected=projectWork(p,e,ids);return projected.preparation?{...projected,preparation:{...projected.preparation,fingerprint:""}}:projected;})
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 120);
    const members = ids.filter(
      (id) =>
        p.members.includes(id) || !!followsSource(p,id) || entries.some((e) => e.members.includes(id)),
    );
    if (!members.length) return;
    const names = Object.fromEntries(
      [...new Set(entries.flatMap((e) => e.members))].map((id) => [
        id,
        p.names?.[id] || "",
      ]),
    );
    return { ...empty(), members, entries, names };
  } catch {
    return;
  }
}
