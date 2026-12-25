import { expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { createBackupArchive } from './backupArchive';
import { memoryGraphStores, openBackupReadSnapshot } from './backupReadSnapshot';
import { streamBackupArrayStore, streamBackupVectors } from './backupStoreStreaming';
import { collectBlobRefs } from './backupBlobs';
import { assembleV2Backup, writeV2Backup } from './backupFormat';

it('全备份按8192条分片并保留历史权重，跨片零丢失，旧导入器可直接还原', async () => {
    const db = await openDB();
    const count = 8203;
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('memory_links', 'readwrite');
        const store = tx.objectStore('memory_links');
        store.clear();
        for (let i = 0; i < count; i++) store.put({ id: `edge_${String(i).padStart(4, '0')}`, sourceId: 'a', targetId: `b${i}`, type: 'emotional', strength: 0.2789476291284245, extra: i });
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    // A regression to getAll is observable, not inferred from implementation text.
    const forbidden = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => { throw new Error('whole-store allocation'); });
    const zip = createBackupArchive();
    let result;
    try { result = await streamBackupArrayStore(zip, 'memory_links', 'memoryLinks'); }
    finally { forbidden.mockRestore(); }
    expect(result.count).toBe(count);
    expect(result.parts).toBe(2);
    await writeV2Backup(zip, { characters: [] }, { mode: 'full', prewrittenStores: { memoryLinks: result } });
    const loaded = await JSZip.loadAsync(await (await zip.generateBlob()).arrayBuffer(), { checkCRC32: true });
    const manifest = JSON.parse(await loaded.file('manifest.json')!.async('string'));
    const restored: any = await assembleV2Backup(loaded as any, manifest);
    expect(restored.memoryLinks).toHaveLength(count);
    expect(restored.memoryLinks[8202]).toEqual({ id: 'edge_8202', sourceId: 'a', targetId: 'b8202', type: 'emotional', strength: 0.2789476291284245, extra: 8202 });
    expect((await DB.getRawStoreData('memory_links'))[0].strength).toBe(0.2789476291284245);
    await DB.importFullData(restored);
    expect(await DB.getRawStoreData('memory_links')).toHaveLength(count);
});

it('逐条转换之后的序列化仍收集图片令牌，跳过记录不计入 manifest', async () => {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('gallery', 'readwrite');
        const store = tx.objectStore('gallery'); store.clear();
        store.put({ id: 'g1', url: 'blobref:kept_picture' });
        store.put({ id: 'g2', url: 'blobref:skipped_picture' });
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    const zip = createBackupArchive();
    const tokens = new Set<string>();
    const result = await streamBackupArrayStore(zip, 'gallery', 'galleryImages', {
        transform: item => item.id === 'g1' ? item : undefined,
        onSerialized: json => collectBlobRefs(json, tokens),
    });
    expect(result.count).toBe(1);
    expect([...tokens]).toEqual(['blobref:kept_picture']);
});

it('转换失败直接拒绝整次备份，不把半张表伪装为完成', async () => {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('gallery', 'readwrite');
        tx.objectStore('gallery').put({ id: 'failing-record', url: 'blobref:test_failure' });
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    const zip = createBackupArchive();
    await expect(streamBackupArrayStore(zip, 'gallery', 'galleryImages', {
        transform: () => { throw new Error('test transformation failure'); },
    })).rejects.toThrow('test transformation failure');
});

it('打包期间并发替换记忆时，节点、向量、连接都来自同一份快照', async () => {
    const db = await openDB();
    const write = (id: string) => new Promise<void>((resolve, reject) => {
        const tx = db.transaction([...memoryGraphStores], 'readwrite');
        for (const store of memoryGraphStores) {
            tx.objectStore(store).clear();
            tx.objectStore(store).put(store === 'memory_vectors' ? { memoryId: id } : { id });
        }
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
    });
    await write('before');
    const snapshot = openBackupReadSnapshot(db, memoryGraphStores);
    const nextGeneration = write('after');
    const keys: IDBValidKey[] = [];
    try {
        for (const store of memoryGraphStores) {
            await snapshot.scan(store, async (_row, key) => {
                await new Promise(resolve => setTimeout(resolve, 2));
                keys.push(key);
            });
        }
    } finally { await snapshot.close(); }
    await nextGeneration;
    expect(keys).toEqual(['before', 'before', 'before']);
    expect((await DB.getRawStoreData('memory_vectors'))[0].memoryId).toBe('after');
});

it('向量只扫描一次，单条跨过 4 MiB 边界时保留视图偏移和原始位模式', async () => {
    const words = new Uint32Array(1024 * 1024 + 4);
    words.fill(0x7fc00001); // distinct NaN payload, preserved as raw bytes
    words[words.length - 2] = 0x80000000;
    const bytes = new Uint8Array(words.buffer, 4, words.byteLength - 8);
    const scan = vi.spyOn(DB, 'streamRawStoreData').mockImplementation(async (_store, visit) => {
        await visit({ memoryId: 'a', charId: 'c', vector: [1] });
        await visit({ memoryId: 'b', charId: 'c', vector: bytes });
    });
    const zip = createBackupArchive();
    try {
        const prewrittenVectors = await streamBackupVectors(zip, async (store, visit) => DB.streamRawStoreData(store, row => visit(row, row.memoryId)));
        expect(scan).toHaveBeenCalledTimes(1);
        await writeV2Backup(zip, {}, { prewrittenVectors });
    } finally { scan.mockRestore(); }
    const loaded = await JSZip.loadAsync(await (await zip.generateBlob()).arrayBuffer(), { checkCRC32: true });
    const index = JSON.parse(await loaded.file('stores/memory_vectors.index.json')!.async('string'));
    expect(index[1]).toMatchObject({ memoryId: 'b', byteOffset: 4, byteLength: bytes.length, dimensions: bytes.length / 4 });
    const bin = await loaded.file('stores/memory_vectors.bin')!.async('uint8array');
    expect(Buffer.compare(Buffer.from(bin.subarray(4)), Buffer.from(bytes))).toBe(0);
});

it('遇到不完整的向量时停止，不发布部分数据', async () => {
    const fileBlob = vi.fn();
    await expect(streamBackupVectors({ fileBlob }, async (_, visit) => {
        visit({ memoryId: 'a', vector: [1] }, 'a');
        visit({ memoryId: 'b', vector: new Uint8Array(3) }, 'b');
    })).rejects.toThrow('字节长度');
    expect(fileBlob).not.toHaveBeenCalled();
});
