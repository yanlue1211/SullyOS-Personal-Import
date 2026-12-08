import { beforeEach, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { emojiExtension, prepareEmojiExport, prepareStickerPackExport } from './emojiExport';
import { getBlobForRef } from './blobRef';
import { fetchBlobForShare } from './shareExport';
vi.mock('./blobRef', () => ({ isBlobRef: (s: string) => s.startsWith('blobref:'), getBlobForRef: vi.fn() }));
vi.mock('./shareExport', () => ({ fetchBlobForShare: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
it('preserves original GIF bytes even when served with the wrong MIME type', async () => {
    const original = new Blob(['GIF89a-original-animated-bytes'], { type: 'image/png' });
    vi.mocked(getBlobForRef).mockResolvedValue(original);
    const result = await prepareEmojiExport([{ name: '动图', url: 'blobref:test' }]);
    expect(result.fileName).toBe('动图.gif');
    expect(result.blob).toBe(original);
    expect(await emojiExtension(new Blob([new Uint8Array([137, 80, 78, 71])]))).toBe('png');
});
it('archives original formats with safe unique names, supporting remote and local sources', async () => {
    const gif = new Blob(['GIF89a-original']);
    vi.mocked(getBlobForRef).mockResolvedValue(gif);
    vi.mocked(fetchBlobForShare).mockResolvedValue(gif);
    const result = await prepareEmojiExport([{ name: '../同名', url: 'blobref:a' }, { name: '../同名', url: 'https://example.com/a' }], '分类');
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    expect(result.fileName).toBe('分类.zip');
    const names = Object.keys(zip.files);
    expect(names).toHaveLength(2);
    expect(names.every(n => !n.includes('/') && n.endsWith('.gif'))).toBe(true);
    for (const name of names) expect(await zip.file(name)!.async('string')).toBe('GIF89a-original');
});
it('rejects missing assets instead of silently delivering a partial archive', async () => {
    vi.mocked(getBlobForRef).mockResolvedValue(null);
    await expect(prepareEmojiExport([{ name: '丢失', url: 'blobref:missing' }])).rejects.toThrow('已丢失');
    await expect(prepareEmojiExport([])).rejects.toThrow('没有');
});

it('group ZIP preserves full names and grouping without fetching remote links or leaking assignments', async () => {
    const original=new Blob(['GIF89a-original-animation'],{type:'image/gif'});
    vi.mocked(getBlobForRef).mockResolvedValue(original);
    const full='超长完整表情包名称'.repeat(20);
    const rows=[{name:full,url:'blobref:a',categoryId:'mine'},{name:'外链完整名称',url:'https://example.test/cat.gif',categoryId:'private'}];
    const result=await prepareStickerPackExport(rows,'分组',[{id:'mine',name:'我的收藏',personalOnly:true},{id:'private',name:'其他组',allowedCharacterIds:['secret-character']}]);
    const zip=await JSZip.loadAsync(await result.blob.arrayBuffer());
    const manifest=JSON.parse(await zip.file('sully-stickers.json')!.async('string'));
    expect(manifest).toMatchObject({format:'sully-stickers',version:2,items:[{name:full,group:'我的收藏'},{name:'外链完整名称',group:'其他组',url:rows[1].url}]});
    expect(await zip.file(manifest.items[0].path)!.async('string')).toBe(await original.text());
    expect(JSON.stringify(manifest)).not.toContain('secret-character');expect(fetchBlobForShare).not.toHaveBeenCalled();
});
it('an explicit single-image group pack stays ZIP and missing local originals do not yield a partial pack', async () => {
    vi.mocked(getBlobForRef).mockResolvedValueOnce(new Blob(['GIF89a-original']));
    const one=await prepareStickerPackExport([{name:'名称',url:'blobref:a'}]);
    expect(one.fileName).toBe('表情包.zip');const zip=await JSZip.loadAsync(await one.blob.arrayBuffer());expect(JSON.parse(await zip.file('sully-stickers.json')!.async('string')).items).toHaveLength(1);
    vi.mocked(getBlobForRef).mockResolvedValue(null);
    await expect(prepareStickerPackExport([{name:'缺失',url:'blobref:gone'},{name:'网址',url:'https://example.test/a.gif'}])).rejects.toThrow('已丢失');
});
