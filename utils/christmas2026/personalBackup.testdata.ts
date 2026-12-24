import JSZip from 'jszip';
import { DB } from '../db';
import { writeV2Backup, assembleV2Backup } from '../backupFormat';
export async function exportPersonalFixture(mode:'full'|'text_only'|'media_only') {
    const zip=new JSZip();
    const all=await DB.exportFullData();
    const data=mode==='media_only'?{mediaAssets:[],collaborationBackupMode:'media_only'}:all;
    await writeV2Backup(zip,data as any,{mode});
    return JSZip.loadAsync(await zip.generateAsync({type:'uint8array'}));
}
export async function importPersonalFixture(zip:JSZip) {
    const manifest=JSON.parse(await zip.file('manifest.json')!.async('string'));
    await DB.importFullData(await assembleV2Backup(zip,manifest) as any);
}
