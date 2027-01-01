import { afterEach, expect, it, vi } from 'vitest';
import type {Message} from '../../types';
import {openDB} from '../db';
function seed(db: IDBDatabase, rows: Message[]) {
    return new Promise<void>((resolve, reject) => {
        const tx = db.transaction('messages', 'readwrite');
        for (const row of rows) tx.objectStore('messages').put(row);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
    });
}
import {groupTopicPendingCount, planGroupTopicBatch, readGroupTopicWindow} from './topicBoxes';

afterEach(() => vi.restoreAllMocks());

it('uses exactly the full-history group boundaries, including manual, mixed media, gaps and overflow batches', async () => {
    const db = await openDB();
    const rows = Array.from({length: 1750}, (_,i): Message => ({
        id: i + 1, charId:'c', groupId:i%19 ? 'g' : 'other', timestamp:3000-i,
        role:'assistant', type:i%9 ? 'text':'emoji', content:'消息'+i,
    })).filter(m => m.id !== 901);
    await seed(db,rows);
    const original = rows.filter(m=>m.groupId==='g');
    const full = vi.spyOn(IDBIndex.prototype,'getAll');
    for (const through of [0,1050,1440,1500,1701,1800]) {
        for (const mode of ['count','auto','manual'] as const) {
            const {pendingCount,batch} = await readGroupTopicWindow(db,'g',through,mode);
            expect(pendingCount).toBe(groupTopicPendingCount(original,through));
            expect(batch).toEqual(mode==='count'?null:planGroupTopicBatch(original,through,mode==='manual'));
        }
    }
    for (const threshold of [20,100,200,500]) {
        for (const through of [0,1050,1320,1450]) {
            const read = await readGroupTopicWindow(db,'g',through,'auto',threshold);
            expect(read.batch).toEqual(planGroupTopicBatch(original,through,false,threshold));
        }
    }
    expect(full).not.toHaveBeenCalled();
}, 30000);

it('does not fetch the archived prefix and preserves the 399/400 boundary',async()=>{
    const db=await openDB();
    const rows = Array.from({length:2300},(_,i):Message=>({
        id:10001+i, charId:'c', groupId:'large', role:'user', type:'text',content:'ok',timestamp:i,
    }));
    await seed(db,rows);
    const pages=vi.spyOn(IDBObjectStore.prototype,'getAll');
    const cursors=vi.spyOn(IDBCursor.prototype,'continue');
    const read=await readGroupTopicWindow(db,'large',11900,'auto');
    expect(read.batch?.messages).toEqual(rows.slice(1900,2070));
    expect((await readGroupTopicWindow(db,'large',11901,'auto')).batch).toBeNull();
    for (const [range,limit] of pages.mock.calls) {
        expect((range as IDBKeyRange).lower).toBeGreaterThan(11900);
        expect(limit).toBeLessThanOrEqual(128);
    }
    expect(cursors.mock.calls.length).toBeLessThan(130);
});
