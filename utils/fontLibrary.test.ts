import { beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { transactionDone } from '../features/workroom/schema';
import { exportActivityTextAsset } from './activityBackup';
import { assembleV2Backup, writeV2Backup } from './backupFormat';
import { listSavedFonts, readSavedFont, rememberFontDataUrl } from './fontLibrary';
import { exportSubtitleSettings, importSubtitleSettings, readSubtitleSettings, saveSubtitleSettings, DEFAULT_SUBTITLE_SETTINGS } from './chatTranslationStyle';
const base64 = readFileSync(new URL('../assets/fonts/subtitle-rounded-bold.woff2', import.meta.url)).toString('base64');
const source = 'data:font/woff2;base64,' + base64;
async function clearFonts() { const db=await openDB(),tx=db.transaction('assets','readwrite'),done=transactionDone(tx);tx.objectStore('assets').clear();await done; }
beforeEach(async () => { localStorage.clear(); await clearFonts(); });
it('deduplicates file bytes and keeps only font ID in preferences', async () => {
    const [a,b]=await Promise.all([rememberFontDataUrl(source,'字体'),rememberFontDataUrl(source,'同一文件')]);
    expect(a.id).toBe(b.id); expect(await listSavedFonts()).toHaveLength(1);
    saveSubtitleSettings('role',{...DEFAULT_SUBTITLE_SETTINGS,font:'custom',fontId:a.id});
    expect(localStorage.getItem('chat_translate_subtitle_role')).not.toContain(base64.slice(0,50));
    expect((await readSavedFont(a.id))?.base64).toBe(base64);
});
it.each(['full','text_only'] as const)('restores font bytes and preferences through real personal %s ZIP', async mode => {
    const font=await rememberFontDataUrl(source,'字体');
    saveSubtitleSettings('role',{...DEFAULT_SUBTITLE_SETTINGS,font:'custom',fontId:font.id});
    const exported=await DB.exportFullData();
    const data={...(mode==='full'?exported:{activityTextAssets:exported.assets!.map(exportActivityTextAsset).filter(Boolean)}),chatSubtitleByChar:exportSubtitleSettings()};
    const zip=new JSZip(),manifest=await writeV2Backup(zip as any,data,{mode});
    const bytes=await zip.generateAsync({type:'uint8array'});await clearFonts();localStorage.clear();
    const restored=await assembleV2Backup(await JSZip.loadAsync(bytes) as any,manifest);
    await DB.importFullData(restored as any);importSubtitleSettings((restored as any).chatSubtitleByChar);
    expect((await readSavedFont(font.id))?.base64).toBe(base64);
    expect(readSubtitleSettings('role').fontId).toBe(font.id);
    expect(await listSavedFonts()).toEqual([font]);
});
it('old text backup and invalid imports preserve existing font records',async()=>{
    const font=await rememberFontDataUrl(source,'字体');
    await DB.importFullData({activityTextAssets:[]} as any);
    await expect(rememberFontDataUrl('https://example.invalid/font.woff2','bad')).rejects.toThrow();
    expect(await listSavedFonts()).toEqual([font]);expect((await readSavedFont(font.id))?.base64).toBe(base64);
});
