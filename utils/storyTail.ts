import type {Message, StoryTheaterEntry, StoryTheaterArchive} from '../types';
import {DB,openDB} from './db';
import {storyTheaterThreadId} from './storyTheater';
import {getMemoryPalaceHighWaterMark} from './memoryPalace/pipeline';

function storyRows(rows: Message[], threadId: string): Message[] {
    return rows
        .filter(row => row.charId === threadId && !row.groupId && row.metadata?.source === 'story_theater')
        .sort((a, b) => a.id - b.id);
}

function stripArchiveFlags(row: Message): Message {
    const { theaterArchived: _archived, theaterArchiveStrategy: _strategy, ...restMetadata } = row.metadata || {};
    return { ...row, metadata: restMetadata };
}

export async function unpackLatestStoryArchive(
    entryId: string,
    expectedArchiveId?: string,
): Promise<{ entry: StoryTheaterEntry; removedArchive: StoryTheaterArchive; restoredCount: number }> {
    const threadId = storyTheaterThreadId(entryId);
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['story_theaters', 'messages'], 'readwrite');
        const stories = tx.objectStore('story_theaters');
        const messages = tx.objectStore('messages');
        const entryRead = stories.get(entryId);
        const rowsRead = messages.index('charId').getAll(IDBKeyRange.only(threadId));
        let pending = 2;
        let result: { entry: StoryTheaterEntry; removedArchive: StoryTheaterArchive; restoredCount: number };
        let failure: unknown;
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(failure || tx.error);
        tx.onabort = () => reject(failure || tx.error || new Error('事件盒未拆开，原数据已保留'));
        const finish = () => {
            if (--pending) return;
            try {
                const fresh = entryRead.result as StoryTheaterEntry | undefined;
                if (!fresh) throw new Error('找不到剧情记录，请重新打开后重试');
                if (fresh.writesToCharacterMemory) throw new Error('真实时间陪伴没有剧场事件盒可拆开');
                const last = fresh.archives[fresh.archives.length - 1];
                if (!last) throw new Error('当前没有可拆开的事件盒');
                if (expectedArchiveId && last.id !== expectedArchiveId) {
                    if (fresh.archives.some(item => item.id === expectedArchiveId)) {
                        throw new Error(
                            last.strategy === 'vector'
                                ? '后面还有一批独立向量归档，拆开会让时间线中间空一段'
                                : '请先从最新的事件盒开始依次往回拆开',
                        );
                    }
                    throw new Error('找不到这个事件盒，可能已被拆开或删除');
                }
                if (last.strategy !== 'summary') {
                    throw new Error('后面还有一批独立向量归档，拆开会让时间线中间空一段');
                }

                // Restore from the previous archive boundary so any trailing summary orphans before this box are also recovered.
                const prevEnd = fresh.archives[fresh.archives.length - 2]?.toMessageId ?? 0;
                const archivedCandidates = storyRows(rowsRead.result, threadId).filter(
                    row => row.id > prevEnd && row.metadata?.theaterArchived === true,
                );
                const toRestore = archivedCandidates.filter(row => row.metadata?.theaterArchiveStrategy !== 'vector');
                const vectorOrphans = archivedCandidates.filter(row => row.metadata?.theaterArchiveStrategy === 'vector');
                const earliestRestoreId = toRestore[0]?.id ?? last.fromMessageId;
                if (vectorOrphans.some(row => row.id >= earliestRestoreId)) {
                    throw new Error('这批原文后存在已归档的向量记录，无法拆开事件盒');
                }

                if (!toRestore.some(row=>row.id>=last.fromMessageId && row.id<=last.toMessageId))
                    throw Error('缺少归档原文，已保留事件盒');
                for (const row of toRestore) {
                    messages.put(stripArchiveFlags(row));
                }
                const updated: StoryTheaterEntry = {
                    ...fresh,
                    archives: fresh.archives.slice(0, -1),
                    updatedAt: Date.now(),
                };
                stories.put(updated);
                result = { entry: updated, removedArchive: last, restoredCount: toRestore.length };
            } catch (error) {
                failure = error;
                tx.abort();
            }
        };
        entryRead.onsuccess = finish;
        rowsRead.onsuccess = finish;
    });
}

type Target = {box:string} | {floor:number};
function inspect(entry:StoryTheaterEntry, rows:Message[], target:Target) {
    const last=entry.archives.at(-1);
    const box='box' in target ? last : undefined;
    if ('box' in target && (!box || entry.writesToCharacterMemory || box.id!==target.box || box.strategy!=='summary'))
        throw Error('只能从最新的摘要事件盒开始，向量归档不能删除');
    const start='floor' in target ? target.floor : box!.fromMessageId;
    if (!box && last && start<=last.toMessageId) throw Error('请先拆开事件盒');
    const tail=storyRows(rows,storyTheaterThreadId(entry.id)).filter(m=>m.id>=start);
    if (!tail.length || tail[0].id!==start) throw Error('找不到起始楼层，请重新打开剧情');
    const mirrors=new Map<number,{owner:string,central:number}>();
    for(const m of tail){
        if(m.metadata?.theaterArchiveStrategy==='vector' || (m.metadata?.theaterArchived && (!box || m.id>box.toMessageId)))
            throw Error('范围包含其他归档，请先检查事件盒');
        const links=Object.entries(m.metadata?.theaterMirrorIds||{});
        if(entry.writesToCharacterMemory && !links.length) throw Error('无法核实角色侧记录，已保留原文');
        for(const [owner,value] of links){
            const id=Number(value);
            if(!entry.writesToCharacterMemory || !Number.isSafeInteger(id) || id<=0 || mirrors.has(id) || id<=getMemoryPalaceHighWaterMark(owner))
                throw Error('范围包含已进入记忆或无法核实的楼层，不能删除');
            mirrors.set(id,{owner,central:m.id});
        }
    }
    return {tail,mirrors,box};
}

export async function previewStoryTail(entry:StoryTheaterEntry,target:Target){
    const rows=await DB.getMessagesByCharId(storyTheaterThreadId(entry.id),true);
    const {tail,mirrors,box}=inspect(entry,rows,target);
    return {entry,target,tail,mirrors,box};
}

export async function deleteStoryTail(preview:Awaited<ReturnType<typeof previewStoryTail>>){
    const {entry,target,tail,mirrors,box}=preview;
    let updated=entry;
    let failure:unknown;
    try{
        await DB.deleteMessages([...tail.map(m=>m.id),...mirrors.keys()],tx=>{
            const stories=tx.objectStore('story_theaters'), messages=tx.objectStore('messages');
            const read=stories.get(entry.id);
            const list=messages.index('charId').getAll(storyTheaterThreadId(entry.id));
            const abort=(e:unknown)=>{failure=e;tx.abort();};
            list.onsuccess=()=>{
                try{
                    const live=read.result as StoryTheaterEntry;
                    if(!live || live.writesToCharacterMemory!==entry.writesToCharacterMemory ||
                       JSON.stringify(live.archives)!==JSON.stringify(entry.archives) ||
                       JSON.stringify(inspect(live,list.result,target).tail)!==JSON.stringify(tail))
                        throw Error('剧情已变化，请重新预览');
                    updated={...live,archives:box?live.archives.slice(0,-1):live.archives,updatedAt:Date.now()};
                    stories.put(updated);
                }catch(e){abort(e);}
            };
            for(const [id,link] of mirrors){
                const req=messages.get(id);
                req.onsuccess=()=>{
                    const m=req.result;
                    if(m?.charId!==link.owner || m.metadata?.source!=='story_theater_memory' ||
                        m.metadata.theaterId!==entry.id || m.metadata.theaterCentralId!==link.central)
                        abort(Error('角色侧记录不匹配，已取消删除'));
                };
            }
        });
    }catch(e){throw failure||e;}
    return updated;
}
