import { openDB } from './db';
import type { Message } from '../types';

// Use the group index in both directions. Never load other groups or materialize the full archive.
export async function groupSearchWindow(groupId:string, id:number, radius=25) {
    const db=await openDB();
    return new Promise<{rows:Message[];older:boolean;newer:boolean}>((resolve,reject)=>{
        const tx=db.transaction('messages'), index=tx.objectStore('messages').index('groupId');
        const before:Message[]=[],after:Message[]=[];
        let older=false,newer=false;
        tx.onabort=()=>reject(tx.error || new Error('群聊记录读取中断'));
        tx.oncomplete=()=>resolve({rows:[...before.reverse(),...after],older,newer});
        for(const forward of [false,true]) {
            const req=index.openCursor(IDBKeyRange.only(groupId),forward?'next':'prev');
            req.onsuccess=()=>{
                const c=req.result;
                if(!c) return;
                const key=Number(c.primaryKey);
                if(forward?key<id:key>id) {c.continuePrimaryKey(groupId,id);return;}
                const m=c.value as Message;
                if((forward || key!==id)&&m.type!=='secret_note'&&m.groupId===groupId) {
                    const side=forward?after:before;
                    if(side.length>=radius+Number(forward)) {
                        if(forward) newer=true; else older=true;
                        return;
                    }
                    side.push(m);
                }
                c.continue();
            };
        }
    });
}
