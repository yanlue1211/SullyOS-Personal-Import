import JSZip from 'jszip';
import type { CharacterProfile } from '../types';
import { createV2ArrayFieldWriter, writeV2Backup } from './backupFormat';
import { collectBlobRefs, writeBlobsToZip } from './backupBlobs';
import { WORKROOM_FIELDS } from '../features/workroom/schema';
import { encodeVectorsForBackupChunked } from './memoryPalace/db';
import { rescueStoreFields } from './rescueStoreFields';
import { PERSONAL_SAFETY_SCOPE, recoverCharacterFromSafetySnapshot, isUnreadableRecordError } from './characterSafetySnapshots';

/** No normal opener, schema migration, seeding, cleanup or deleteDatabase on a rescue path. */
import {databaseName} from './restoreGeneration';
export function openExistingRescueDatabase(name = databaseName('main')): Promise<IDBDatabase> {
    return new Promise((resolve,reject) => {
        let settled=false;
        const request=indexedDB.open(name);
        request.onupgradeneeded=()=>request.transaction?.abort();
        request.onerror=()=>{settled=true;reject(request.error||new Error('原存档不存在或无法打开'));};
        request.onsuccess=()=>{if(settled)request.result.close();else{settled=true;resolve(request.result);}};
        request.onblocked=()=>{settled=true;reject(new Error('请关闭其他标签页后重试'));};
    });
}
export function readRescueRecord(db:IDBDatabase,store:string,key:IDBValidKey):Promise<any> {
    return new Promise((resolve,reject)=>{
        const tx=db.transaction(store,'readonly'),request=tx.objectStore(store).get(key);
        request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
        tx.onabort=()=>reject(tx.error||new Error('读取中止'));
    });
}
/** Keys only; an unreadable large value cannot poison the following records. */
export function readRescueKeys(db:IDBDatabase,store:string,after?:IDBValidKey):Promise<IDBValidKey[]> {
    return new Promise((resolve,reject)=>{
        const tx=db.transaction(store,'readonly'),keys:IDBValidKey[]=[];
        const request=tx.objectStore(store).openKeyCursor(after===undefined?undefined:IDBKeyRange.lowerBound(after,true));
        request.onsuccess=()=>{const cursor=request.result;if(!cursor||keys.length>=200)return;keys.push(cursor.primaryKey);cursor.continue();};
        tx.oncomplete=()=>resolve(keys);tx.onerror=tx.onabort=()=>reject(tx.error||new Error('索引读取失败'));
    });
}
export async function findCharacterRecoveryCandidates(db:IDBDatabase) {
    const rows:Array<{id:string;candidate:CharacterProfile|null}>=[];
    let after:IDBValidKey|undefined;
    for(;;){const keys=await readRescueKeys(db,'characters',after);if(!keys.length)break;
        for(const key of keys)try{await readRescueRecord(db,'characters',key);}catch(error){
            if(typeof key==='string'&&isUnreadableRecordError(error))rows.push({id:key,candidate:await recoverCharacterFromSafetySnapshot(PERSONAL_SAFETY_SCOPE,key)});
        }after=keys.at(-1);
    }return rows;
}
/** Explicit user confirmation is required; normal or deleted roles are never overwritten. */
export async function confirmCharacterRecovery(db:IDBDatabase,candidate:CharacterProfile):Promise<void> {
    await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('characters','readwrite'),store=tx.objectStore('characters'),request=store.get(candidate.id);
        let failure:Error|undefined;
        request.onsuccess=()=>{failure=new Error('角色已可读取或已删除，不覆盖当前记录');tx.abort();};
        request.onerror=event=>{if(!isUnreadableRecordError(request.error))return;event.preventDefault();event.stopPropagation();store.put(structuredClone(candidate));};
        tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(failure||tx.error||new Error('恢复未完成，原记录未主动清除'));
    });
}
export async function exportDamagedDatabaseRescue(db:IDBDatabase,progress:(text:string)=>void=()=>{}, options:{readRecord?:typeof readRescueRecord}={}) {
    const read=options.readRecord??readRescueRecord,zip=new JSZip(),tokens=new Set<string>(),stores:Record<string,{parts:number;count:number}>={};
    const fields={...rescueStoreFields,...WORKROOM_FIELDS,moments_records:'momentsRecords'} as Record<string,string>;
    const report={skipped:[] as Array<{store:string;key:string;reason:string}>,failed:[] as string[],replacedCharacters:[] as string[],rawStores:[] as string[],missingMedia:[] as string[]};
    const singleton:Record<string,any>={};
    let vectors:Awaited<ReturnType<typeof encodeVectorsForBackupChunked>>|undefined;
    for(const name of Array.from(db.objectStoreNames)) {
        if(name==='blob_assets')continue;
        progress('正在只读抢救：'+name);
        if(name==='memory_vectors'){
            try{vectors=await encodeVectorsForBackupChunked(async onBatch=>{
                let after:IDBValidKey|undefined;
                for(;;){const keys=await readRescueKeys(db,name,after);if(!keys.length)break;
                    for(const key of keys)try{const row=await read(db,name,key);if(row)onBatch([row]);}catch{
                        if(!report.skipped.some(r=>r.store===name&&r.key===String(key)))report.skipped.push({store:name,key:String(key),reason:'读取失败'});
                    }after=keys.at(-1);
                }
            });}catch{report.failed.push(name);}continue;
        }
        const field=fields[name]||'rescueRaw_'+name,single=['user_profile','life_sim','vr_music','vr_guestbook','bank_data'].includes(name);
        if(!fields[name])report.rawStores.push(name);
        const writer=createV2ArrayFieldWriter(zip,field,{limits:{maxItems:200,maxLen:4*1024*1024,hardMaxLen:256*1024*1024},onSerialized:text=>collectBlobRefs(text,tokens)});
        let after:IDBValidKey|undefined;
        try{for(;;){const keys=await readRescueKeys(db,name,after);if(!keys.length)break;
            for(const key of keys){let row:any;
                try{row=await read(db,name,key);}catch(error){
                    report.skipped.push({store:name,key:String(key),reason:error instanceof Error?error.name:'读取失败'});
                    if(name==='characters'&&typeof key==='string'){
                        row=await recoverCharacterFromSafetySnapshot(PERSONAL_SAFETY_SCOPE,key)||{id:key,name:'待核对角色',avatar:'',systemPrompt:'',description:'抢救包中的占位角色，原聊天与记忆归属不变。'};
                        report.replacedCharacters.push(key);
                    }
                }
                if(row===undefined)continue;
                if(single){if(name==='bank_data'){
                    if(row.id==='main_state')singleton.bankState=row;if(row.id==='dollhouse_state')singleton.bankDollhouse=row.data;
                }else if(singleton[field]===undefined)singleton[field]=row;
                }else writer.appendSync([row]);
            }after=keys.at(-1);
        }}catch{report.failed.push(name);}
        if(!single)stores[field]=await writer.finish();
    }
    // The standard settings importer consumes this optional field. No credentials are logged.
    try{const raw=localStorage.getItem('os_api_config');if(raw)singleton.apiConfig=JSON.parse(raw);}catch{/* report-free optional preference */}
    await writeV2Backup(zip,singleton,{vectors,prewrittenStores:stores,onSerialized:text=>collectBlobRefs(text,tokens)});
    const media=await writeBlobsToZip(zip,tokens,async token=>{
        try{const row=await read(db,'blob_assets',token.slice('blobref:'.length));if(!(row?.blob instanceof Blob))return null;
            await row.blob.slice(0,1).arrayBuffer();return row.blob;
        }catch{return null;}
    });report.missingMedia=media.missing;
    zip.file('抢救报告.json',JSON.stringify(report,null,2));
    zip.file('抢救须知.txt','本包为故障存档的只读抢救，原库未迁移、清理或自动恢复。请在副本环境核对后使用原导入入口。rescueRaw_表保留在包中，原导入器未必自动识别；跳过的记录、素材和失败的表见抢救报告。');
    progress('正在生成抢救包…');return{blob:await zip.generateAsync({type:'blob',compression:'STORE'}),report};
}
