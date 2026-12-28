import { patchStickerCard } from './desktopPet/stickerCard';
import type { Message } from '../types';

// Adapted from upstream #949 backupMessageRows/emojiBackup for the personal
// single-space store. Media archives never restore an older message body.
function patchMessageMedia(current: Message | undefined, saved: Message): Message | undefined {
    if (!current || (!saved.charId && !saved.groupId) || !saved.role || !Number.isFinite(saved.timestamp)
        || current.id !== saved.id || current.charId !== saved.charId || current.groupId !== saved.groupId
        || current.type !== saved.type || current.role !== saved.role || current.timestamp !== saved.timestamp) return;
    let patched: Message | undefined = patchStickerCard(current,saved);
    if ((saved.type === 'image' || saved.type === 'emoji') && !current.content && saved.content) {
        const name = saved.metadata?.stickerName;
        if (saved.type !== 'emoji' || !name || !current.metadata?.stickerName || name === current.metadata.stickerName) {
            patched = { ...current, content: saved.content };
        }
    }
    const ref = saved.metadata?.cameraSnapshotRef;
    if (typeof ref === 'string' && ref && !current.metadata?.cameraSnapshotRef) {
        const metadata = { ...current.metadata, cameraSnapshotRef: ref };
        delete metadata.cameraSnapshotExpired;
        patched = { ...(patched ?? current), metadata };
    }
    return patched;
}

/** Read and patch within one transaction; missing/foreign messages stay absent. */
export function restoreMessageMedia(db: IDBDatabase, rows: readonly Message[], onUnmatched?: (id:number)=>void): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('messages', 'readwrite'), store = tx.objectStore('messages');
        let index = 0, failure: unknown;
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('消息补图中断'));
        function next() {
            if (index === rows.length) return;
            const saved = rows[index++];
            try {
                const request = store.get(saved.id!);
                request.onsuccess = () => {
                    try {
                        const current = request.result;
                        if (!current || ['role','charId','groupId','type','timestamp'].some(k=>current[k] !== (saved as any)[k])) onUnmatched?.(saved.id);
                        const patch = patchMessageMedia(current, saved);
                        if (patch) store.put(patch);
                        next();
                    } catch (error) { failure = error; tx.abort(); }
                };
            } catch (error) { failure = error; tx.abort(); }
        }
        next();
    });
}
