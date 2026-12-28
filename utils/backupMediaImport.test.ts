// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { DB, openDB } from './db';
import { SAR_CLUB_STORAGE_KEY } from './vrWorld/sarClub';
import { FISHING_MARKET_STORAGE_KEY } from './vrWorld/fishingMarket';

// Capture the same importSystem callback used by Settings without starting background app jobs.
function settingsImport() {
    let importSystem!: ReturnType<typeof useOS>['importSystem'];
    function Capture() { importSystem = useOS().importSystem; return null; }
    renderToString(createElement(OSProvider, { children: createElement(Capture) }));
    return importSystem;
}

it('fills the matching photo from a pre-mode media archive and preserves memory progress, receipts and SAR saves', async () => {
    Object.defineProperties(navigator,{
        locks:{configurable:true,value:{request:async(_name:string,_opts:unknown,run:Function)=>run({})}},
        storage:{configurable:true,value:{estimate:async()=>({quota:1e9,usage:0})}},
    });
    const photo = { id: 9, charId: 'c', type: 'image', role: 'user', timestamp: 100, content: '' };
    const text = { ...photo, id: 10, type: 'text', content: '本机正文' };
    const db = await openDB();
    const tx = db.transaction('messages', 'readwrite');
    tx.objectStore('messages').put(photo);
    tx.objectStore('messages').put(text);
    await new Promise<void>((ok, fail) => { tx.oncomplete = () => ok(); tx.onabort = () => fail(tx.error); });
    const saved = {
        mp_digestRounds_c: '35', mp_lastDigest_c: '125',
        os_mp_recall_receipts_c: '[{"ts":2,"ids":["node"]}]',
        mp_digestRounds_other: '14',
        [SAR_CLUB_STORAGE_KEY]: '{"version":1,"caianMet":true}',
        [FISHING_MARKET_STORAGE_KEY]: '{"version":1,"inventory":[{"id":"fish"}]}',
        vr_sar_session_theme_v1: 'dark',
    };
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
    const restored = { ...photo, content: 'data:image/png;base64,YQ==' };
    const importSystem = settingsImport();
    const patch = { mediaAssets: [], messages: [restored, { ...restored, id: text.id }] };
    await importSystem(JSON.stringify(patch));
    expect(await DB.getRawStoreData('messages')).toEqual([restored, text]);
    for (const [key, value] of Object.entries(saved)) expect(localStorage.getItem(key), key).toBe(value);

    // Even a media backup carrying stale optional sections cannot replace current progress or SAR.
    // A published generation is reopened in a fresh runtime before the next restore.
    db.close();
    vi.resetModules();
    await (await import('./restoreGeneration')).prepareRestoreStartup();
    const os=await import('../context/OSContext');
    let second!:typeof importSystem;
    function CaptureNext(){second=os.useOS().importSystem;return null}
    renderToString(createElement(os.OSProvider,{children:createElement(CaptureNext)}));
    await second(JSON.stringify({ ...patch, memoryPalaceProgress: {},
        sarLocalState: { version: 1, club: {}, preferences: { vr_sar_session_theme_v1: 'light' } } }));
    for (const [key, value] of Object.entries(saved)) expect(localStorage.getItem(key), key).toBe(value);


});

it('leaves literal filenames in text when a legacy picture is missing',async()=>{
 const {restoreAssetFilesInPlace}=await import('./backupBlobs');
 const value='assets/asset_123_0.png',row={name:value,visionDescription:value,avatar:value};
 await restoreAssetFilesInPlace({file:()=>null},row,{skipDamaged:read=>read(),onUnavailableImage:()=>{}});
 expect(row).toEqual({name:value,visionDescription:value,avatar:''});
});

it('取消文字包范围预览时不写库',async()=>{
 const before=await DB.getRawStoreData('messages');
 const confirmTextScope=vi.fn(()=>false);
 await settingsImport()(JSON.stringify({collaborationBackupMode:'text_only',characters:[],messages:[]}),{confirmTextScope});
 expect(confirmTextScope).toHaveBeenCalledWith(expect.stringContaining('替换为备份中的 0 条'));
 expect(await DB.getRawStoreData('messages')).toEqual(before);
});
