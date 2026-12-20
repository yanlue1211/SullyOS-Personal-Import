import type { BackupStoreScan } from './backupReadSnapshot';
import { DB } from './db';
import { VECTOR_BIN_FILE, VECTOR_INDEX_FILE, createV2ArrayFieldWriter, type ZipFileWriter } from './backupFormat';
import { compactMemoryLink } from './memoryPalace/linkPrecision';

/** Optional shared snapshot, one record at a time. Transform must be
 * synchronous: waiting for external I/O inside an IDB cursor closes its tx.
 * Finished shards immediately leave the object heap through the Blob writer. */
export async function streamBackupArrayStore(
    zip: ZipFileWriter,
    storeName: string,
    field: string,
    options: {
        scan?: BackupStoreScan;
        transform?: (item: any, index: number) => any;
        onSerialized?: (json: string) => void;
    } = {},
): Promise<{ parts: number; count: number }> {
    const writer = createV2ArrayFieldWriter(zip, field, {
        limits: { maxLen: 4 * 1024 * 1024, maxItems: 500, hardMaxLen: 256 * 1024 * 1024 },
        onSerialized: options.onSerialized,
    });
    let index = 0;
    const scan = options.scan ?? DB.streamRawStoreData;
    await scan(storeName, (item: any) => {
        const row = storeName === 'memory_links' ? compactMemoryLink(item) : item;
        writer.appendSync([options.transform ? options.transform(row, index++) : row]);
    });
    return writer.finish();
}

/** Keep the legacy index/bin layout without allocating a contiguous copy of all vectors. */
export async function streamBackupVectors(zip: Required<Pick<ZipFileWriter, 'fileBlob'>>, scan: BackupStoreScan) {
    const blocks: Blob[] = [], indexBlocks: Blob[] = [];
    const indexText = ['['];
    let count = 0, byteLength = 0, used = 0;
    let buffer: Uint8Array<ArrayBuffer> | undefined;
    const flush = () => {
        if (buffer && used) blocks.push(new Blob([buffer.subarray(0, used)]));
        buffer = undefined;
        used = 0;
    };
    const flushIndex = () => {
        indexBlocks.push(new Blob([indexText.join('')]));
        indexText.length = 0;
    };
    await scan('memory_vectors', row => {
        const vector = row?.vector;
        if (typeof row?.memoryId !== 'string' || !row.memoryId ||
            !(vector instanceof Uint8Array || vector instanceof Float32Array || Array.isArray(vector))) {
            throw new Error('记忆向量记录异常，备份已停止');
        }
        const view = Array.isArray(vector) ? new Float32Array(vector) : vector;
        const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
        if (bytes.length % 4) throw new Error('记忆向量字节长度异常，备份已停止');
        indexText.push((count ? ',' : '') + JSON.stringify({
            memoryId: row.memoryId, charId: row.charId ?? '', dimensions: bytes.length / 4,
            model: row.model, byteOffset: byteLength, byteLength: bytes.length,
        }));
        count++;
        byteLength += bytes.length;
        if (indexText.length >= 1024) flushIndex();
        for (let offset = 0; offset < bytes.length;) {
            buffer ??= new Uint8Array(4 * 1024 * 1024);
            const length = Math.min(bytes.length - offset, buffer.length - used);
            buffer.set(bytes.subarray(offset, offset + length), used);
            used += length;
            offset += length;
            if (used === buffer.length) flush();
        }
    });
    flush();
    indexText.push(']');
    flushIndex();
    zip.fileBlob(VECTOR_BIN_FILE, new Blob(blocks), { compression: 'STORE' });
    zip.fileBlob(VECTOR_INDEX_FILE, new Blob(indexBlocks));
    return { count, byteLength };
}
