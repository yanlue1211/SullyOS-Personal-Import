import { beforeEach, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { assembleV2Backup, createDamagedPictureGuard, BackupCorruptError, isMediaOnlyBackup, writeV2Backup } from './backupFormat';

async function seed(table: string, rows: any[]) {
    const db = await openDB();
    const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table);
    store.clear();
    rows.forEach(row => store.put(row));
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); });
}
const photo = { id: 1, charId: 'c', role: 'user', type: 'image', timestamp: 100, content: '', metadata: { local: 'keep' } };
beforeEach(async () => { await seed('messages', []); await seed('characters', []); });

it('only fills matching existing media without replacing text, metadata, foreign histories or absent rows', async () => {
    const rows = [photo, { ...photo, id: 2, type: 'text', content: 'new text' },
        { ...photo, id: 3, content: 'current picture' }, { ...photo, id: 4, groupId: 'current' },
        { ...photo, id: 5, type: 'emoji', metadata: { stickerName: '完整表情包名称' } }];
    await seed('messages', rows);
    await DB.importFullData({ mediaAssets: [], messages: rows.filter(row => row.id != 4).map(row => ({ ...row, content: 'old media', metadata: {} })).concat(
        { ...photo, id: 6, content: 'absent' }, { ...photo, id: 4, groupId: 'foreign', content: 'foreign' },
    ) } as any);
    const result = await DB.getRawStoreData('messages');
    expect(result).toEqual(rows.map(row => row.id === 1 || row.id === 5 ? { ...row, content: 'old media' } : row));
    await DB.importFullData({ collaborationBackupMode: 'media_only', messages: [{ ...photo, id: 2, type: 'text', content: 'rollback' }] } as any);
    expect(await DB.getRawStoreData('messages')).toEqual(result);
});

it('aborts an entire media patch when a later write fails', async () => {
    const rows = [photo, { ...photo, id: 2 }];
    await seed('messages', rows);
    const original = IDBObjectStore.prototype.put;
    const fault = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: any, key?: IDBValidKey) {
        if (this.name === 'messages' && value.id === 2) throw new DOMException('full', 'QuotaExceededError');
        return original.call(this, value, key);
    });
    try { await expect(DB.importFullData({ mediaAssets: [], messages: rows.map(row => ({ ...row, content: 'media' })) } as any)).rejects.toThrow(); }
    finally { fault.mockRestore(); }
    expect(await DB.getRawStoreData('messages')).toEqual(rows);
});

it('retains original characters when the first replacement batch fails, then supports retry and explicit empty restore', async () => {
    const old = { id: 'old', name: 'keep' };
    await seed('characters', [old]);
    const original = IDBObjectStore.prototype.put;
    const fault = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: any, key?: IDBValidKey) {
        if (this.name === 'characters' && value.id === 'b') throw new DOMException('full', 'QuotaExceededError');
        return original.call(this, value, key);
    });
    try { await expect(DB.importFullData({ characters: [{ id: 'a' }, { id: 'b' }] } as any)).rejects.toThrow(); }
    finally { fault.mockRestore(); }
    expect(await DB.getRawStoreData('characters')).toEqual([old]);
    await DB.importFullData({ characters: [{ id: 'a' }, { id: 'b' }] } as any);
    expect((await DB.getRawStoreData('characters')).map(row => row.id)).toEqual(['a', 'b']);
    await DB.importFullData({ characters: [] } as any);
    expect(await DB.getRawStoreData('characters')).toEqual([]);
});

it('honors archive media mode even when metadata lacks it, and rejects invalid shard counts before import', async () => {
    expect(isMediaOnlyBackup({ mediaAssets: [] })).toBe(true);
    expect(isMediaOnlyBackup({ mediaAssets: [], characters: [] })).toBe(false);
    expect(isMediaOnlyBackup({ collaborationBackupMode: 'full', mediaAssets: [] })).toBe(false);
    const zip = new JSZip();
    await writeV2Backup(zip, { messages: [] }, { mode: 'media_only' });
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    expect((await assembleV2Backup(zip, manifest)).collaborationBackupMode).toBe('media_only');
    for (const info of [{ parts: -1, count: 0 }, { parts: 0, count: 1 }, { parts: 1.5, count: 0 }, { parts: 0, count: -1 }]) {
        await expect(assembleV2Backup(zip, { ...manifest, stores: { messages: info } })).rejects.toThrow('无效');
    }
});

it('rechecks archive availability after every corrupt picture instead of silently skipping an unreadable archive', async () => {
    const read = vi.fn().mockResolvedValueOnce('{}').mockRejectedValueOnce(new DOMException('file disappeared', 'NotReadableError'));
    const guard = createDamagedPictureGuard({ file: () => ({ async: read }) } as any);
    const corrupt = () => Promise.reject(new BackupCorruptError('bad picture'));
    expect(await guard(corrupt)).toBeNull();
    await expect(guard(corrupt)).rejects.toThrow('file disappeared');
    expect(read).toHaveBeenCalledTimes(2);
});
