import { beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { transactionDone } from '../features/workroom/schema';
import { exportActivityTextAsset } from './activityBackup';
import { assembleV2Backup, writeV2Backup } from './backupFormat';
import { deleteUnusedFont, collectFontUsage, listSavedFonts, readSavedFont, rememberFontDataUrl, savedFontDataUrl, savedFontObjectUrl } from './fontLibrary';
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

it('reconciles a missing or stale font index from actual files without losing later local fonts',async()=>{
 const font=await rememberFontDataUrl(source,'本机字体');await DB.saveAsset('font_library_index_v1','broken index');
 expect(await listSavedFonts()).toEqual([font]);expect(await savedFontDataUrl(font.id)).toBe(source);
 const objectUrl=await savedFontObjectUrl(font.id);expect(objectUrl?.startsWith('blob:')).toBe(true);URL.revokeObjectURL(objectUrl!);
 await DB.saveAsset('font_library_index_v1',JSON.stringify([{id:'font_library_'+'a'.repeat(64),name:'缺文件'}]));expect(await listSavedFonts()).toEqual([font]);
});
it('media-only font recovery merges bytes and leaves personal activity records and later font files intact',async()=>{
 const font=await rememberFontDataUrl(source,'本地字体');const file=await DB.getAsset(font.id);
 await DB.saveAsset('starwish:v1:font-role','private-original');
 const remoteId='font_library_'+'b'.repeat(64);const value=JSON.parse(file!);value.id=remoteId;value.name='恢复字体';
 await DB.importFullData({collaborationBackupMode:'media_only',assets:[{id:remoteId,data:JSON.stringify(value)},{id:'font_library_index_v1',data:JSON.stringify([{id:remoteId,name:value.name}])},{id:'starwish:v1:font-role',data:'must-not-overwrite'}]} as any);
 expect(await DB.getAsset('starwish:v1:font-role')).toBe('private-original');expect(await DB.getAsset(font.id)).toBe(file);expect((await listSavedFonts()).map(f=>f.id).sort()).toEqual([font.id,remoteId].sort());
});

it('counts only matching theme, presets and active subtitle selections', () => {
    expect(collectFontUsage('a', {
        themeFont: 'a',
        presets: [{ name: '蓝', theme: { customFont: 'a' } }, { name: '绿' }],
        subtitles: { one: { font: 'custom', fontId: 'a' }, two: { font: 'default', fontId: 'a' }, three: { font: 'custom', fontId: 'b' } },
    })).toEqual({ appearance: true, presetNames: ['蓝'], subtitleCharIds: ['one'] });
});

it('rebuilds missing byte counts from old index without changing files',async()=>{
 const f=await rememberFontDataUrl(source,'旧字体');
 await DB.saveAsset('font_library_index_v1',JSON.stringify([{id:f.id,name:f.name}]));
 const rows=await listSavedFonts();
 expect(rows[0].bytes).toBe(Buffer.from(base64,'base64').length);
 expect(JSON.parse((await DB.getAsset('font_library_index_v1'))!)).toEqual(rows);
 expect(await savedFontDataUrl(f.id)).toBe(source);
});
it('checks live references, saved theme and presets before removing only the selected file',async()=>{
 const f=await rememberFontDataUrl(source,'删除测试');
 await expect(deleteUnusedFont('unrelated',()=>false)).rejects.toThrow();
 await expect(deleteUnusedFont(f.id,()=>true)).rejects.toThrow();
 localStorage.setItem('os_theme',JSON.stringify({customFont:f.id}));
 await expect(deleteUnusedFont(f.id,()=>false)).rejects.toThrow();
 localStorage.removeItem('os_theme');
 await DB.saveAsset('appearance_preset_test',JSON.stringify({theme:{customFont:f.id}}));
 await expect(deleteUnusedFont(f.id,()=>false)).rejects.toThrow();
 expect(await savedFontDataUrl(f.id)).toBe(source);
 await DB.saveAsset('appearance_preset_test','{}');
 await deleteUnusedFont(f.id,()=>false);
 expect(await DB.getAsset(f.id)).toBeFalsy();
 expect(await DB.getAsset('font_library_index_v1')).toBe('[]');
 expect(await DB.getAsset('appearance_preset_test')).toBe('{}');
});
