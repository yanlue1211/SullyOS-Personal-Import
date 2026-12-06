import type { CharacterProfile } from '../types';

// Lives in the existing assets store, so full/text backups retain deletion intent.
// IndexedDB is authoritative; localStorage is only a synchronous cross-tab mirror.
export const WORLDBOOK_DELETIONS_KEY = 'worldbook_deleted_ids_v1';
export const WORLDBOOK_DELETIONS_CHANGED = 'sully-worldbook-deletions-changed';
let currentIds = new Set<string>();
let mirroredValue: string | null = null;
let mirrorUsable = true;
export const parseWorldbookDeletions = (data: unknown): Set<string> => {
    try {
        const value = typeof data === 'string' ? JSON.parse(data) : data;
        return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && !!id) : []);
    } catch { return new Set(); }
};
export function publishWorldbookDeletions(ids: ReadonlySet<string>) {
    const value = JSON.stringify([...ids].sort());
    const changed=JSON.stringify([...currentIds].sort())!==value;
    currentIds = new Set(ids);
    mirroredValue=value;
    try {
        if (localStorage.getItem(WORLDBOOK_DELETIONS_KEY) !== value) localStorage.setItem(WORLDBOOK_DELETIONS_KEY, value);
        mirrorUsable = true;
    } catch { mirrorUsable = false; /* A readable but unwritable old mirror must not override DB state. */ }
    if (changed && typeof window !== 'undefined') window.dispatchEvent(new Event(WORLDBOOK_DELETIONS_CHANGED));
}
export function isWorldbookDeleted(id: string): boolean {
    try {
        const value = mirrorUsable ? localStorage.getItem(WORLDBOOK_DELETIONS_KEY) : null;
        if(value!==null && value!==mirroredValue){currentIds=parseWorldbookDeletions(value);mirroredValue=value;}
    } catch { /* Private/blocked localStorage. */ }
    return currentIds.has(id);
}
export function stripDeletedWorldbookMounts<T extends CharacterProfile>(char: T, ids: ReadonlySet<string>): T {
    const mounted = char.mountedWorldbooks;
    if (!mounted?.some(book => ids.has(book.id))) return char;
    return { ...char, mountedWorldbooks: mounted.filter(book => !ids.has(book.id)) };
}
/** Callback stays in the caller's transaction, including the eventual character put. */
export function readWorldbookDeletions(tx: IDBTransaction, apply: (ids: Set<string>) => void) {
    const request = tx.objectStore('assets').get(WORLDBOOK_DELETIONS_KEY);
    request.onsuccess = () => apply(parseWorldbookDeletions(request.result?.data));
}

/** Missing library IDs are candidates for review, never proof of deletion. */
export function collectDetachedWorldbooks(characters: CharacterProfile[], library: {id:string}[]) {
    const known=new Set(library.map(book=>book.id));
    const groups=new Map<string,{category:string;ids:Set<string>;titles:Set<string>;owners:Set<string>}>();
    for(const char of characters)for(const book of char.mountedWorldbooks||[]){
        if(known.has(book.id)||isWorldbookDeleted(book.id))continue;
        const category=book.category||'未分类';
        let group=groups.get(category);
        if(!group){group={category,ids:new Set(),titles:new Set(),owners:new Set()};groups.set(category,group);}
        group.ids.add(book.id);group.titles.add(book.title);group.owners.add(char.name);
    }
    return [...groups.values()];
}
