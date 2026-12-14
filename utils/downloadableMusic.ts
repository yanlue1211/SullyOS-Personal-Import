import {DB,openDB} from './db';
import {complete,result} from '../features/yiyu/schema';
const prefix='songwriting:haimian-audio:';
const task=(key:string)=>key.startsWith(prefix)&&/^[a-zA-Z0-9_-]{1,80}$/.test(key.slice(prefix.length))?key.slice(prefix.length):'';
export async function musicAsset(key:string){
 const row=await DB.getAssetRaw(key);
 const id=task(key);
 if(row||!id)return row;
 const {credentials}=await import('../features/yiyu/singing');
 const {fetchSongFile}=await import('../features/songwriting/download');
 const {blob}=await fetchSongFile(id,credentials());
 return {blob,mimeType:blob.type};
}
type Candidate={key:string;bytes:number;version?:string};
export async function inspectMusic(){
 const db=await openDB(),store=db.transaction('assets').objectStore('assets');
 const keys=await result(store.getAllKeys(IDBKeyRange.bound(prefix,'songwriting:haimian-audio;',false,true)));
 const rows:Candidate[]=[];
 for(const key of keys){
  if(typeof key!=='string'||!task(key))continue;
  const data=await DB.getAssetRaw(key);
  if(data?.blob instanceof Blob&&data.blob.size&&!data.favorite)rows.push({key,bytes:data.blob.size,version:data.version});
 }
 return rows;
}
export async function clearMusic(rows:Candidate[],onProgress?:(label:string)=>void){
 const db=await openDB();
 let bytes=0,skipped=0;
 for(const [index,{key,bytes:size,version}] of rows.entries()){
  onProgress?.(`核对下载地址并清理（${index+1}/${rows.length}）`);
  const id=task(key);
  if(!id){skipped++;continue}
  try{
   const {freshLink}=await import('../features/yiyu/singing');
   await freshLink(id);
  }catch{skipped++;continue}
  const tx=db.transaction('assets','readwrite'),done=complete(tx),store=tx.objectStore('assets');
  void done.catch(()=>{});
  const data=(await result(store.get(key)))?.data;
  if(data?.blob instanceof Blob&&data.blob.size===size&&data.version===version&&!data.favorite){
   await result(store.delete(key));bytes+=size;
  }else skipped++;
  await done;
 }
 onProgress?.('正在释放播放器缓存…');
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('songwriting:active-task-player',{detail:null}));
 if(typeof window!=='undefined')window.dispatchEvent(new Event('music:release-downloads'));
 return {bytes,skipped};
}
