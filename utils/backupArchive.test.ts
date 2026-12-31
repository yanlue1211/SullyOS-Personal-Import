import { constants, gzipSync } from 'node:zlib';
import { configure } from '@zip.js/zip.js';
import { verifyBackupArchive } from './backupArchiveVerify';
import { beforeEach, afterEach, describe } from 'vitest';
import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { createBackupArchive } from './backupArchive';

it('跨 1 MiB 输出块保留所有媒体字节，JSON 有压缩，中文路径可由旧 ZIP 引擎读取', async () => {
    const zip = createBackupArchive();
    const data = Uint8Array.from({ length: 2200000 }, (_, i) => (i * 13 + (i >>> 8)) & 255);
    zip.file('assets/测试.bin', data, { compression: 'STORE' });
    zip.folder('assets').file('base64.bin', Buffer.from(data).toString('base64'), { base64: true, compression: 'STORE' });
    const json = JSON.stringify({ text: '保留全部记忆'.repeat(10000) });
    zip.file('stores/test.json', json);
    data[0] = 255; // queued bytes must own a snapshot
    const progress: number[] = [];
    const output = await zip.generateBlob(meta => progress.push(meta.percent));
    expect(output.type).toBe('application/zip');
    expect(output.size).toBeLessThan(4500000);
    const read = await JSZip.loadAsync(await output.arrayBuffer(), { checkCRC32: true });
    const bytes = await read.file('assets/测试.bin')!.async('uint8array');
    expect(bytes.length).toBe(2200000);
    expect(bytes[0]).toBe(0);
    expect(Buffer.compare(await read.file('assets/base64.bin')!.async('uint8array'), bytes)).toBe(0);
    expect(await read.file('stores/test.json')!.async('string')).toBe(json);
    expect(progress.at(-1)).toBe(100);
    expect(progress.every((p, i) => !i || p >= progress[i - 1])).toBe(true);
});

it('文件路径冲突不能静默覆盖，生成后不能再写入或返回空的第二份备份', async () => {
    const zip = createBackupArchive();
    zip.file('x', 'original');
    expect(() => zip.file('x', 'overwritten')).toThrow(/重复/);
    await zip.generateBlob();
    expect(() => zip.file('y', 'late')).toThrow(/开始压缩/);
    await expect(zip.generateBlob()).rejects.toThrow(/重复压缩/);
});

/**
 * iOS / Safari 16.4、16.5 的 CompressionStream（WebKit 254021）：收尾时只交出前 16 KiB，剩下的丢掉，不报错。
 * Z_NO_FLUSH 的输出就是收尾之前已经交出的部分。
 */
class Safari164CompressionStream {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
    constructor() {
        const chunks: Uint8Array[] = [];
        const stream = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk) { chunks.push(chunk.slice()); },
            flush(controller) {
                const input = Buffer.concat(chunks);
                const before = gzipSync(input, { level: 5, finishFlush: constants.Z_NO_FLUSH }).length;
                controller.enqueue(new Uint8Array(gzipSync(input, { level: 5 }).subarray(0, before + 16 * 1024)));
            },
        });
        this.readable = stream.readable;
        this.writable = stream.writable;
    }
}

describe('系统压缩丢尾巴', () => {
    // WebKit 修复这个问题时用的样本：压缩后的最后一块超过 16 KiB。
    const sample = JSON.stringify(Array.from({ length: 10_000 }, (_, i) => i)).slice(0, 35_579);
    const native = globalThis.CompressionStream;
    beforeEach(() => configure({ CompressionStream: Safari164CompressionStream as unknown as typeof CompressionStream }));
    afterEach(() => configure({ CompressionStream: native }));

    it('样本确实会被旧系统截断', () => {
        const before = gzipSync(sample, { level: 5, finishFlush: constants.Z_NO_FLUSH }).length;
        expect(gzipSync(sample, { level: 5 }).length).toBeGreaterThan(before + 16 * 1024);
    });

    it('写包不经过系统压缩，内容完整', async () => {
        const writer = createBackupArchive();
        writer.file('messages.json', sample);
        const progress: number[] = [];
        const output = await writer.generateBlob(m => { if (m.verifying) progress.push(m.percent); });
        expect(progress[0]).toBe(80);
        expect(progress.at(-1)).toBe(100);
        const zip = await JSZip.loadAsync(await output.arrayBuffer(), { checkCRC32: true });
        expect(await zip.file('messages.json')!.async('string')).toBe(sample);
    });
});

it('拒绝条目数不符、回读短缺和等长损坏，不能仅依赖目录', async () => {
    const zip = createBackupArchive();
    zip.file('x', 'test payload', { compression: 'STORE' });
    const bytes = new Uint8Array(await (await zip.generateBlob()).arrayBuffer());
    const read = async (offset: number, length: number) => bytes.slice(offset, offset + length);
    const options = { size: bytes.length, count: 1, read };
    await expect(verifyBackupArchive({ ...options, count: 2 })).rejects.toThrow('核对未通过');
    await expect(verifyBackupArchive({ ...options, read: async () => bytes.slice(1) })).rejects.toThrow('核对未通过');
    const start = Buffer.from(bytes).indexOf('test payload');
    expect(start).toBeGreaterThan(0);
    bytes[start] ^= 1;
    await expect(verifyBackupArchive(options)).rejects.toThrow('核对未通过');
});
