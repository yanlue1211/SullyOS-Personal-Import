// First seed is tied to the activity, not the clock of the tab doing the repair.
// The public schedule endpoint accepts RFC-shaped UUIDs only.
export async function awaySeedUuid(owner: string, charId: string, anchor: number, minutes: number) {
  const input = JSON.stringify(['away-seed-v1', owner, charId, anchor, minutes]);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)));
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = Array.from(bytes.slice(0,16), b=>b.toString(16).padStart(2,'0')).join('');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}

export async function withAwayLock<T>(charId: string, run: ()=>Promise<T>): Promise<T> {
  if (typeof navigator === 'undefined' || !navigator.locks?.request) return run();
  return navigator.locks.request('sully:away:'+charId, run);
}
