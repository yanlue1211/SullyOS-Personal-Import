// Session only. Keep the small preview, never an attachment or the entire Message.
export type InboxPreview = { time: number; body: string; sender?: string };
type Entry = { value?: InboxPreview; pending?: Promise<void>; dirty?: boolean };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
export const cachedPreview = (key: string) => entries.get(key)?.value;
export function watchInbox(keys: string[], refresh: () => void) {
  const active = new Set(keys);
  for (const key of entries.keys()) if (!active.has(key)) entries.delete(key);
  listeners.add(refresh);
  return () => { listeners.delete(refresh); };
}
export function changedConversation({ charId, groupId }: { charId: string; groupId?: string }) {
  const entry = entries.get(groupId ? 'group:' + groupId : charId);
  if (!entry || entry.dirty) return;
  entry.dirty = true;
  listeners.forEach(refresh => refresh());
}
export function readPreview(key: string, read: () => Promise<InboxPreview>) {
  const entry: Entry = entries.get(key) || {};
  if (entry.pending || (entry.value && !entry.dirty)) return entry.pending;
  entries.set(key, entry);
  entry.pending = (async () => {
    do {
      entry.dirty = false;
      const result = await read();
      if (!entry.dirty) entry.value = result;
    } while (entry.dirty && entries.get(key) === entry);
  })().catch(error => { entry.dirty = true; throw error; })
    .finally(() => { entry.pending = undefined; });
  return entry.pending;
}
