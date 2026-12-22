import type {VectorPetStudioSlot} from '../../types';
import {DB,openDB} from '../db';

const prefix=(id:string)=>'personal_pet_history_v1_'+JSON.stringify([id])+':';
export type LookVersion=VectorPetStudioSlot & {key:string; archivedAt:number};

// This must share the owner's transaction. If the previous version cannot be
// archived (including quota errors), the current look must not be overwritten.
export function archiveLook(store:IDBObjectStore,id:string,prior:VectorPetStudioSlot|undefined,next:VectorPetStudioSlot){
    if(!prior?.project)return;
    if(JSON.stringify(prior.project)===JSON.stringify(next.project)){
        // 同一造型和缩略图重复保存时，保留这版最初的时间；重新生成了图片则沿用新时间。
        if(prior.img===next.img && Number.isFinite(prior.updatedAt))next.updatedAt=prior.updatedAt;
        return;
    }
    const archivedAt=Date.now();
    const key=prefix(id)+archivedAt+':'+crypto.getRandomValues(new Uint32Array(2)).join('-');
    store.add({id:key,data:{...prior,archivedAt}});
}

export async function listLooks(id:string){
    return (await DB.listAssetKeys(prefix(id))).sort().reverse();
}
export async function readLook(id:string,key:string):Promise<LookVersion|null>{
    if(!key.startsWith(prefix(id)))throw Error('造型归属不匹配');
    const value=await DB.getAssetRaw(key);
    return value?.project ? {...value,key} : null;
}
export async function deleteLooks(id:string,keys:string[]){
    if(keys.some(key=>!key.startsWith(prefix(id))))throw Error('造型归属不匹配');
    const db=await openDB();
    await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('assets','readwrite');
        tx.oncomplete=()=>resolve();
        tx.onabort=()=>reject(tx.error);
        // Only the confirmed list. Do not delete a concurrent save in another tab.
        for(const key of keys)tx.objectStore('assets').delete(key);
    });
}
