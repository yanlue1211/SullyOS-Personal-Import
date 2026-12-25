import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { openBackupZip } from './backupZipReader';
import { BackupCorruptError, assertBackupStillReadable, createDamagedPictureGuard } from './backupFormat';
import { hasProvablyBrokenPng, readBlobsIndex, restoreAssetFilesInPlace, restoreBlobsFromZip } from './backupBlobs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jr1sAAAAASUVORK5CYII=', 'base64');
// Construct exact CRCs instead of depending on an externally generated PNG.
import { crc32 } from './crc32';
function fixedPng() {
    const bytes = Buffer.from(png);
    for (let at = 8; at + 12 <= bytes.length;) {
        const len = bytes.readUInt32BE(at), end = at + len + 12;
        bytes.writeUInt32BE(crc32(bytes.subarray(at + 4, end - 4)), end - 4);
        at = end;
    }
    return bytes;
}
const valid = fixedPng();
const legacyHooks = (zip: Awaited<ReturnType<typeof openBackupZip>>, onUnavailableImage = vi.fn()) => ({
    skipDamaged: createDamagedPictureGuard(zip), verifySource: () => assertBackupStillReadable(zip), onUnavailableImage,
});
const asBlob = (bytes: Uint8Array) => new Blob([Uint8Array.from(bytes)]);

describe('isolated image recovery', () => {
    it('preserves static paths and ordinary text, skips proven missing or damaged PNG, restores healthy pictures', async () => {
        const writer = new JSZip();
        writer.file('data.json', '{}');
        writer.file('assets/asset_1.png', valid, { compression: 'STORE' });
        writer.file('assets/asset_2.png', valid, { compression: 'STORE' });
        writer.file('assets/asset_3.png', valid.subarray(0, 20));
        const bytes = await writer.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
        const first = bytes.indexOf(valid), last = bytes.lastIndexOf(valid);
        expect(first).not.toBe(last);
        bytes[last + 20] ^= 1;
        const zip = await openBackupZip(asBlob(bytes));
        const root = { healthy: 'assets/asset_1.png', damaged: 'assets/asset_2.png', malformed: 'assets/asset_3.png',
            missing: 'assets/asset_1700000000000_4.png', builtin: 'assets/room-christmas-X12.png', text:'assets/not an image.png', plainMessage:{role:'user',type:'text',content:'assets/asset_9999.png'}, nested: ['assets/asset_2.png'] };
        const hooks = legacyHooks(zip);
        try {
            await restoreAssetFilesInPlace(zip, root, hooks);
            expect(root.healthy).toBe('data:image/png;base64,' + valid.toString('base64'));
            expect(root.damaged).toBe('');
            expect(root.malformed).toBe('');
            expect(root.missing).toBe('');
            expect(root.nested).toEqual(['']);
            expect(root.builtin).toBe('assets/room-christmas-X12.png');
            expect(root.text).toBe('assets/not an image.png');
            expect(root.plainMessage.content).toBe('assets/asset_9999.png');
            expect(hooks.onUnavailableImage.mock.calls.sort()).toEqual([['asset_1700000000000_4.png','missing'],['asset_2.png','damaged'],['asset_3.png','damaged']].sort());
        } finally { await zip.close(); }
    });
    it('recognizes PNG structure without mistaking a historically mislabeled image for corruption', () => {
        expect(hasProvablyBrokenPng(valid)).toBe(false);
        expect(hasProvablyBrokenPng(valid.subarray(0, 20))).toBe(true);
        expect(hasProvablyBrokenPng(Uint8Array.of(255,216,255))).toBe(false);
    });
    it('does not allow source errors, memory limits or write quota errors to become a skipped image', async () => {
        const failures = [new DOMException('source gone','NotReadableError'),new DOMException('', 'QuotaExceededError'),new RangeError('memory limit')];
        for (const failure of failures) {
            const zip = {file:()=>({async:()=>Promise.reject(failure)})} as any;
            const skipDamaged = createDamagedPictureGuard(zip);
            const onUnavailableImage = vi.fn();
            await expect(restoreAssetFilesInPlace(zip, { image:'assets/asset_1.png'}, {skipDamaged,onUnavailableImage})).rejects.toBe(failure);
            expect(onUnavailableImage).not.toHaveBeenCalled();
        }
        const zip = {file:(path:string)=>({async: async()=>path==='manifest.json' ? new Uint8Array([1]) : valid})} as any;
        const quota = new DOMException('', 'QuotaExceededError');
        await expect(restoreBlobsFromZip(zip,[{id:'b_ok',type:'image/png',size:valid.length}],async()=>{throw quota;},{onUnavailableImage:vi.fn()})).rejects.toBe(quota);
    });
    it('refuses to continue if source probe fails after a corrupt entry', async () => {
        const gone = new DOMException('source gone','NotReadableError');
        const zip = { file:(path:string)=>({async:()=>Promise.reject(path==='manifest.json' ? gone : new BackupCorruptError('CRC'))}) } as any;
        await expect(restoreAssetFilesInPlace(zip,{image:'assets/asset_1.png'},{skipDamaged:createDamagedPictureGuard(zip),onUnavailableImage:vi.fn()})).rejects.toBe(gone);
    });
    it('v3 image-only missing entry may be skipped and other images restore; index and non-image remain strict',async()=>{
        const writer = new JSZip();
        writer.file('manifest.json','{}');
        writer.file('blobs/b_ok',valid);
        writer.file('blobs/b_bad',valid.subarray(0,20));
        writer.file('blobs/index.json',JSON.stringify([
            {id:'b_ok',type:'image/png',size:valid.length},
            {id:'b_bad',type:'image/png',size:20},
            {id:'b_missing',type:'image/png',size:valid.length},
        ]));
        const zip = await openBackupZip(asBlob(await writer.generateAsync({type:'uint8array'})));
        try {
            await expect(readBlobsIndex(zip)).rejects.toThrow(/b_missing/);
            const entries = await readBlobsIndex(zip,{allowMissingImages:true}), restored = vi.fn(), skipped=vi.fn();
            expect(await restoreBlobsFromZip(zip,entries,restored,{onUnavailableImage:skipped})).toBe(1);
            expect(restored.mock.calls[0][0]).toBe('blobref:b_ok');
            expect(skipped.mock.calls.map(([entry,reason])=>[entry.id,reason])).toEqual([['b_bad','damaged'],['b_missing','missing']]);
            await expect(restoreBlobsFromZip(zip,[{id:'b_ok',type:'image/png',size:valid.length+1}],restored,{onUnavailableImage:skipped})).rejects.toThrow(/截断/);
        }finally{await zip.close();}
        writer.file('blobs/index.json', JSON.stringify([{id:'b_missing',type:'audio/mpeg',size:3}]));
        const nonImage = await openBackupZip(asBlob(await writer.generateAsync({type:'uint8array'})));
        try {await expect(readBlobsIndex(nonImage,{allowMissingImages:true})).rejects.toThrow(/b_missing/);}
        finally{await nonImage.close();}
    });
    it('rejects malformed or duplicated V3 index entries before restore', async () => {
        const zip = new JSZip();
        zip.file('blobs/b_ok', valid);
        zip.file('blobs/index.json', JSON.stringify([{id:'b_ok',type:'image/png',size:valid.length},{id:'b_ok',type:'image/png',size:valid.length}]));
        const reader=await openBackupZip(asBlob(await zip.generateAsync({type:'uint8array'})));
        try {await expect(readBlobsIndex(reader,{allowMissingImages:true})).rejects.toThrow(/非法条目/);}
        finally{await reader.close();}
    });
    it('rejects an archive with blob files but a missing whole index', async () => {
        const zip = new JSZip();zip.file('blobs/b_ok',valid);
        const reader = await openBackupZip(asBlob(await zip.generateAsync({type:'uint8array'})));
        try {await expect(readBlobsIndex(reader,{allowMissingImages:true})).rejects.toThrow(/缺少 blobs\/index.json/);}
        finally{await reader.close();}
    });
    it('source I/O rejection even for one file is not labeled bad archive data',async()=>{
        const writer=new JSZip();writer.file('data.json','{}');writer.file('assets/asset_1.png',valid);
        class BrokenSource extends Blob {
            failing=false;
            slice(start?:number,end?:number,type?:string) {
                const blob=super.slice(start,end,type);
                if(this.failing) blob.arrayBuffer=()=>Promise.reject(new Error('underlying read failed'));
                return blob;
            }
        }
        const source=new BrokenSource([await writer.generateAsync({type:'uint8array'})]);
        const zip=await openBackupZip(source);
        source.failing=true;
        try {await expect(zip.file('assets/asset_1.png')!.async('base64')).rejects.toMatchObject({name:'NotReadableError'});}
        finally{await zip.close();}
    });
});
