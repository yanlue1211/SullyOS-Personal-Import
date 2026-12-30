import type { Message } from '../../types';

// IndexedDB returns clones. Reuse unchanged rows without serializing media.
function equal(a: any, b: any, depth = 0): boolean {
    if (Object.is(a,b)) return true;
    if (depth > 8 || !a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const proto = Object.getPrototypeOf(a);
    if (proto !== Object.getPrototypeOf(b) || (proto !== Object.prototype && proto !== Array.prototype)) return false;
    if (Array.isArray(a) && a.length !== b.length) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k =>
        Object.prototype.hasOwnProperty.call(b,k) && equal(a[k],b[k],depth+1));
}

export function reconcileGroupWindow(previous: Message[], incoming: Message[]) {
    const byId = new Map(previous.map(m => [m.id,m]));
    const rows = incoming.map(m => {
        const old = byId.get(m.id);
        return old && equal(old,m) ? old : m;
    });
    return previous.length === rows.length && rows.every((m,i)=>previous[i] === m) ? previous : rows;
}

// IndexedDB assigns increasing IDs. A parallel refresh can already include this row.
export function appendSavedGroupText(previous: Message[], saved: Message, limit: number): Message[] {
    if (previous.some(row => row.id === saved.id)) return previous;
    const rows = [...previous, saved];
    if (previous.length && previous[previous.length - 1].id > saved.id) rows.sort((a,b) => a.id - b.id);
    return rows.slice(-limit);
}
