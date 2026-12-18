import JSZip from 'jszip';
import {DB,openDB} from '../db';
import {isTextOnlyActivityAsset,exportActivityTextAsset,withoutPetObservation} from '../activityBackup';
import {stripBackupImages} from '../backupExport';
import {stickerCard,stickerCardMedia} from './stickerCard';

// Personal version only has a single database. Exercise its actual merge/restore path.
export async function resetPetTables(rows:Record<string,unknown[]>){
 const tx=(await openDB()).transaction(Object.keys(rows),'readwrite');
 for(const [key,list] of Object.entries(rows)){const table=tx.objectStore(key);table.clear();for(const item of list)table.put(item)}
 await new Promise<void>((ok,fail)=>{tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error)});
}
export async function petFixture(mode:string){
 const db=await openDB();
 const messages:any[]=await new Promise((ok,fail)=>{const r=db.transaction('messages').objectStore('messages').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)});
 const assets=await DB.getAllAssets(),savedEmojis=await DB.getEmojis();
 const row:any={collaborationBackupMode:mode,savedEmojis,messages};
 if(mode==='text_only'){
  row.savedEmojis=stripBackupImages(savedEmojis);
  row.messages=stripBackupImages(messages);
  row.activityTextAssets=assets.map(exportActivityTextAsset).filter(Boolean);
 }else if(mode==='media_only'){
  row.assets=assets.filter(a=>!isTextOnlyActivityAsset(a.id));
  row.messages=messages.filter(m=>stickerCard(m)).map(m=>({...m,metadata:stickerCardMedia(m.metadata.scoreCard)}));
 }else row.assets=assets.map(withoutPetObservation);
 return new JSZip().file('fixture.json',JSON.stringify(row)).generateAsync({type:'blob'});
}
export async function restorePetFixture(zip:JSZip){
 await DB.importFullData(JSON.parse(await zip.file('fixture.json')!.async('string')));
}
