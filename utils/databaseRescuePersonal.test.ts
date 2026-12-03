import {describe,expect,it,vi} from 'vitest';
import JSZip from 'jszip';
import {DB,openDB} from './db';
import {assembleV2Backup} from './backupFormat';
import {readBlobsIndex,restoreBlobsFromZip} from './backupBlobs';
import {putImageBlob,restoreBlobRef,getBlobForRef} from './blobRef';
import {PERSONAL_SAFETY_SCOPE as scope,CHARACTER_SAFETY_DB_NAME,writeCharacterSafetySnapshotNow,recoverCharacterFromSafetySnapshot,scheduleCharacterSafetySnapshot,flushCharacterSafetySnapshots,deleteCharacterSafetySnapshots} from './characterSafetySnapshots';
import {readRescueRecord,findCharacterRecoveryCandidates,confirmCharacterRecovery,exportDamagedDatabaseRescue,openExistingRescueDatabase} from './databaseRescueExport';

describe('单空间安全副本与只读抢救',()=>{
    it('rotates snapshots and cancels deleted-role queued writes',async()=>{
        const char={id:'safe-rotate',name:'角色',personal:{music:['旧歌']},memoryPalaceInjection:'本次召回'} as any;
        await writeCharacterSafetySnapshotNow(scope,char,0);
        await writeCharacterSafetySnapshotNow(scope,{...char,name:'第二版'},1000);
        await writeCharacterSafetySnapshotNow(scope,{...char,name:'第三版'},61000);
        expect(await recoverCharacterFromSafetySnapshot(scope,char.id)).toMatchObject({name:'第三版',personal:char.personal});
        expect(await recoverCharacterFromSafetySnapshot(scope,char.id)).not.toHaveProperty('memoryPalaceInjection');
        scheduleCharacterSafetySnapshot(scope,char,10000);await deleteCharacterSafetySnapshots(scope,char.id);await flushCharacterSafetySnapshots();
        expect(await recoverCharacterFromSafetySnapshot(scope,char.id)).toBeNull();
    });
    it('never overwrites a healthy or deleted role',async()=>{
        const char={id:'healthy-protected',name:'正常角色'} as any;await DB.saveCharacter(char);const db=await openDB();
        await expect(confirmCharacterRecovery(db,{...char,name:'旧副本'})).rejects.toThrow('已可读取或已删除');
        expect((await DB.getCharacter(char.id))?.name).toBe('正常角色');await DB.deleteCharacter(char.id);
        await expect(confirmCharacterRecovery(db,char)).rejects.toThrow('已可读取或已删除');expect(await DB.getCharacter(char.id)).toBeUndefined();
    });
    it('exports compatible shards and real media bytes using readonly source transactions',async()=>{
        const ref=await putImageBlob(new Blob([new Uint8Array([7,2,9])],{type:'image/png'}));
        const char={id:'rescue-roundtrip',name:'抢救角色',avatar:ref} as any;await DB.saveCharacter(char);
        const messageId=await DB.saveMessage({charId:char.id,role:'assistant',type:'text',content:'保留原话',metadata:{thinkingChain:'source',thinkingChainTranslation:{source:'source',text:'译文'}}});
        await flushCharacterSafetySnapshots();const db=await openExistingRescueDatabase(),transaction=vi.spyOn(db,'transaction');
        const result=await exportDamagedDatabaseRescue(db);
        expect(transaction.mock.calls.every(call=>call[1]==='readonly')).toBe(true);expect(result.report.failed).toEqual([]);expect(result.report.skipped).toEqual([]);expect(result.report.missingMedia).toEqual([]);
        expect(await findCharacterRecoveryCandidates(db)).toEqual([]);transaction.mockRestore();db.close();
        const zip=await JSZip.loadAsync(await result.blob.arrayBuffer()),manifest=JSON.parse(await zip.file('manifest.json')!.async('string'));
        const data=await assembleV2Backup(zip,manifest);
        expect((data.characters as any[]).find(row=>row.id===char.id)).toMatchObject(char);
        expect((data.messages as any[]).find(row=>row.id===messageId).metadata.thinkingChainTranslation.text).toBe('译文');
        await restoreBlobsFromZip(zip,await readBlobsIndex(zip),restoreBlobRef);
        expect(new Uint8Array(await(await getBlobForRef(ref))!.arrayBuffer())).toEqual(new Uint8Array([7,2,9]));
    });
    it('skips a simulated unreadable value, keeps later records, and substitutes the same-ID snapshot only inside the export',async()=>{
        const char={id:'rescue-bad-char',name:'副本原名',personal:'个人字段'} as any;
        await DB.saveCharacter(char);await writeCharacterSafetySnapshotNow(scope,char);
        const badId=await DB.saveMessage({charId:char.id,role:'user',type:'text',content:'模拟不可读值'});
        const goodId=await DB.saveMessage({charId:char.id,role:'assistant',type:'text',content:'后面的原文保住'});
        const db=await openExistingRescueDatabase();
        const result=await exportDamagedDatabaseRescue(db,()=>{},{readRecord:async(database,store,key)=>{
            if((store==='characters'&&key===char.id)||(store==='messages'&&key===badId))throw new DOMException('missing file','NotReadableError');
            return readRescueRecord(database,store,key);
        }});db.close();expect(result.report.skipped).toHaveLength(2);expect(result.report.replacedCharacters).toContain(char.id);
        const zip=await JSZip.loadAsync(await result.blob.arrayBuffer()),data=await assembleV2Backup(zip,JSON.parse(await zip.file('manifest.json')!.async('string')));
        expect((data.characters as any[]).find(row=>row.id===char.id)).toMatchObject(char);
        expect((data.messages as any[]).some(row=>row.id===badId)).toBe(false);expect((data.messages as any[]).find(row=>row.id===goodId).content).toBe('后面的原文保住');
        expect((await DB.getMessageById(badId))?.content).toBe('模拟不可读值');
    });
    it('keeps normal writes and previous snapshots when the safety database hits quota',async()=>{
        const char={id:'quota-protected',name:'原版'} as any;await writeCharacterSafetySnapshotNow(scope,char);
        const original=IDBDatabase.prototype.transaction;
        const failure=vi.spyOn(IDBDatabase.prototype,'transaction').mockImplementation(function(this:IDBDatabase,...args:any[]){
            if(this.name===CHARACTER_SAFETY_DB_NAME&&args[1]==='readwrite')throw new DOMException('full','QuotaExceededError');
            return Reflect.apply(original,this,args);
        });
        try{await DB.saveCharacter({...char,name:'新版本'});await flushCharacterSafetySnapshots();expect((await DB.getCharacter(char.id))?.name).toBe('新版本');}
        finally{failure.mockRestore();}
        expect((await recoverCharacterFromSafetySnapshot(scope,char.id))?.name).toBe('原版');
    });
    it('requires an actual unreadable-record event before a confirmed snapshot may write',async()=>{
        const char={id:'confirm-bad-char',name:'恢复的角色',personal:'保留'} as any;await DB.saveCharacter({...char,name:'模拟损坏版本'});await writeCharacterSafetySnapshotNow(scope,char);
        const original=IDBObjectStore.prototype.get;
        const failure=vi.spyOn(IDBObjectStore.prototype,'get').mockImplementation(function(this:IDBObjectStore,key:any){
            const request=Reflect.apply(original,this,[key]);if(this.name!=='characters'||key!==char.id)return request;
            const simulated:any={error:new DOMException('missing file','NotReadableError')};
            request.onsuccess=()=>simulated.onerror?.(new Event('error',{cancelable:true}));return simulated;
        });
        try{const db=await openDB();expect((await findCharacterRecoveryCandidates(db)).find(row=>row.id===char.id)?.candidate).toMatchObject(char);await confirmCharacterRecovery(db,char);}
        finally{failure.mockRestore();}
        expect(await DB.getCharacter(char.id)).toMatchObject(char);
    });
});
