// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { imageExportName, readImageForExport } from './imageFileExport';
import { shareOrDownloadBlob } from './shareExport';
const mocks=vi.hoisted(()=>({getBlob:vi.fn(),native:vi.fn(()=>false)}));
vi.mock('@capacitor/core',()=>({Capacitor:{isNativePlatform:mocks.native},CapacitorHttp:{request:vi.fn()}}));
vi.mock('@capacitor/filesystem',()=>({Filesystem:{},Directory:{Cache:'CACHE'},Encoding:{UTF8:'utf8'}}));
vi.mock('@capacitor/share',()=>({Share:{}}));
vi.mock('./blobRef',()=>({
    isBlobRef:(value:string)=>value.startsWith('blobref:'),
    getBlobForRef:mocks.getBlob,
    dataUrlToBlob:(value:string)=>new Blob([Uint8Array.from(atob(value.split(',')[1]),c=>c.charCodeAt(0))],{type:value.slice(5,value.indexOf(';'))}),
}));
beforeEach(()=>{vi.clearAllMocks();});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
it('reads the stored original, including GIF, without recompression',async()=>{
    const blob=new Blob(['GIF89a'],{type:'image/gif'});
    mocks.getBlob.mockResolvedValue(blob);
    expect(await readImageForExport('blobref:original')).toBe(blob);
    expect(imageExportName('original.png',blob.type)).toBe('original.gif');
});
it('keeps a transparent PNG as original bytes and names it correctly',async()=>{
    const blob=await readImageForExport('data:image/png;base64,iVBORwAA');
    expect(blob.type).toBe('image/png');expect(blob.size).toBe(6);
    expect(imageExportName('chibi',blob.type)).toBe('chibi.png');
});
it('rejects a missing original rather than exporting an empty image',async()=>{
    mocks.getBlob.mockResolvedValue(null);
    await expect(readImageForExport('blobref:missing')).rejects.toThrow('原图不可读取');
});
it('shares an Android image on the original synchronous click stack',async()=>{
    const share=vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator',{userAgent:'Android',share,canShare:()=>true});
    const pending=shareOrDownloadBlob({blob:new Blob(['GIF89a'],{type:'image/gif'}),fileName:'original.gif'});
    expect(share).toHaveBeenCalledOnce();
    expect(share.mock.calls[0][0].files[0]).toMatchObject({type:'image/gif',size:6,name:'original.gif'});
    expect(await pending).toBe('shared');
});
it('Android fallback uses the original data URL instead of handing blob: to a network downloader',async()=>{
    vi.stubGlobal('navigator',{userAgent:'Android',canShare:()=>false});
    const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){expect(this.href).toBe('data:image/png;base64,iVBORwAA');expect(this.download).toBe('chibi.png');});
    expect(await shareOrDownloadBlob({blob:new Blob([Uint8Array.from(atob('iVBORwAA'),c=>c.charCodeAt(0))],{type:'image/png'}),fileName:'chibi.png'})).toBe('downloaded');
    expect(click).toHaveBeenCalledOnce();
});
it('Android cancellation does not trigger a second download',async()=>{
    vi.stubGlobal('navigator',{userAgent:'Android',share:vi.fn().mockRejectedValue(new DOMException('cancelled','AbortError')),canShare:()=>true});
    const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
    expect(await shareOrDownloadBlob({blob:new Blob(['x'],{type:'image/png'}),fileName:'x.png'})).toBe('cancelled');
    expect(click).not.toHaveBeenCalled();
});

it('routes the chat viewer and character gallery through the same original-file export hook',()=>{
    for (const path of ['components/chat/ChatImage.tsx','apps/GroupChat.tsx']) {
        expect(readFileSync(path,'utf8')).toContain('originalFile: true');
    }
    for(const path of ['components/os/ImageViewer.tsx','apps/Gallery.tsx']){
        const source=readFileSync(path,'utf8');
        expect(source).toContain('useImageFileExport(');
        expect(source).toContain('exportImage.save()');
        expect(source).not.toMatch(/\bdownload\s*=/);
    }
});
