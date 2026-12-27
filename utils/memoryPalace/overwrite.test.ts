import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { CharacterProfile } from '../../types';
import type { MemoryNode } from './types';
import { DB } from '../db';
import { MemoryLinkDB, MemoryNodeDB, MemoryVectorDB, EventBoxDB, RoomPlateDB, AnticipationDB, plateId } from './db';
import { applyMemoryOverwrite, reviewMemoryOverwrite, type MemoryOverwritePatch } from './overwrite';

const embed = vi.hoisted(() => vi.fn());
vi.mock('./memoryEmbeddings', () => ({ getMemoryEmbeddings: embed }));
vi.mock('./pipeline', () => ({ lockMemoryForTurnRevision: () => () => {} }));
vi.mock('./roomPlateCloud', () => ({ readPlateJobInFlightRaw: () => null }));
beforeAll(() => { vi.stubGlobal('navigator', { locks: { request: async (_key: string, _options: unknown, callback: (lock: object) => unknown) => callback({}) } }); });
const config = { baseUrl: 'https://example.invalid', apiKey: 'fake', model: 'test', dimensions: 2 };
const fixture = async (suffix: string) => {
    const charId = 'overwrite-' + suffix;
    const nodeId = charId + '-node';
    const otherId = charId + '-new';
    const node: MemoryNode = { id: nodeId, charId, content: '以前的文字', tags: ['旧'], room: 'bedroom',
        importance: 8, mood: 'happy', embedded: true, addedAt: 456, createdAt: 123, lastAccessedAt: 456, accessCount: 7,
        eventBoxId: charId + '-box', archived: false };
    const newNode = { ...node, id: otherId, content: '导出之后的新记忆', tags: ['新'], eventBoxId: undefined };
    const memories = [{ id: 'linked', date: '2026-12-01', summary: node.content, palaceMemoryId: nodeId },
        { id: 'independent', date: '2026-12-01', summary: '独立旧档' }];
    const profile = { id: charId, name: '测试角色', memories, memoryPalaceWaterline: { bufferThreshold: 200, hotZoneSize: 50 },
        hideBeforeMessageId: 333, memoryPalaceInjection: '旧注入', roomPlatesInjection: '旧门牌', contextRangeMode: 'adaptive' } as CharacterProfile;
    await DB.saveCharacter(profile);
    await DB.saveAssetRaw('mp_hwm_v1_' + charId, { version: 1, charId, msgId: 333, updatedAt: 12 });
    localStorage.setItem('mp_lastMsgId_' + charId, '333');
    await MemoryNodeDB.saveMany([node, newNode]);
    for (const n of [node, newNode]) await MemoryVectorDB.save({ memoryId: n.id, charId, vector: new Float32Array([1, 0]), dimensions: 2, model: 'test' });
    await EventBoxDB.save({ id: charId + '-box', charId, name: '旧标题', tags: ['旧'], summaryNodeId: null,
        liveMemoryIds: [nodeId], archivedMemoryIds: [], compressionCount: 0, createdAt: 1, updatedAt: 2, lastCompressedAt: null });
    await RoomPlateDB.save({ id: plateId(charId,'bedroom'), charId, room: 'bedroom', version: 3, updatedAt: 2,
        entries: [{ id: 'plate-1', text: '旧门牌', firstLearnedAt: 1, updatedAt: 2, sourceCount: 5 },
        { id: 'plate-new', text: '其他新认知', firstLearnedAt: 1, updatedAt: 2, sourceCount: 1 }] });
    await AnticipationDB.save({ id: charId + '-ant', charId, content: '旧期盼', status: 'active', createdAt: 1, anchoredAt: null, resolvedAt: null });
    const patch: MemoryOverwritePatch = { type: 'sully_memory_palace_edit_patch_preview', version: 1, charId,
        nodeEdits: [{ id: nodeId, before: node.content, after: '校准后的文字', beforeTags: ['旧'], afterTags: ['新'] }],
        eventBoxEdits: [{ id: charId + '-box', beforeName: '旧标题', afterName: '新标题', beforeTags: ['旧'], afterTags: ['新'] }],
        anticipationEdits: [{ id: charId + '-ant', before: '旧期盼', after: '新期盼' }],
        roomPlateEdits: [{ room: 'bedroom', id: 'plate-1', before: '旧门牌', after: '新门牌' }],
        legacyEdits: [{ id: 'independent', before: '独立旧档', after: '独立新档' }] };
    return { charId, nodeId, otherId, node, newNode, patch, profile };
};
describe('same-ID memory overwrite', () => {
    it('keeps IDs, waterline mirrors, context range, new records, unchanged vectors and relationships', async () => {
        const {charId,nodeId,otherId,node,newNode,patch} = await fixture('ok');
        const before = await DB.getCharacter(charId);
        const mirror = await DB.getAssetRaw('mp_hwm_v1_' + charId);
        const other = await fixture('other');
        embed.mockResolvedValue([new Float32Array([0, 1])]);
        expect((await reviewMemoryOverwrite(patch,charId)).vectors).toBe(1);
        expect(await applyMemoryOverwrite(patch,charId,config)).toEqual({nodes:1,vectors:1,boxes:1,anticipations:1,plates:1,archives:2});
        expect(await MemoryNodeDB.getById(nodeId)).toMatchObject({...node,content:'校准后的文字',tags:['新']});
        expect(await MemoryNodeDB.getById(otherId)).toEqual(newNode);
        expect(Array.from((await MemoryVectorDB.getByMemoryId(nodeId))!.vector)).toEqual([0,1]);
        expect(Array.from((await MemoryVectorDB.getByMemoryId(otherId))!.vector)).toEqual([1,0]);
        expect(await MemoryNodeDB.getById(other.nodeId)).toEqual(other.node);
        expect(await EventBoxDB.getById(charId+'-box')).toMatchObject({name:'新标题',liveMemoryIds:[nodeId]});
        expect((await RoomPlateDB.get(charId,'bedroom'))!.entries).toMatchObject([{id:'plate-1',text:'新门牌',sourceCount:5},{id:'plate-new',text:'其他新认知'}]);
        const saved = await DB.getCharacter(charId);
        expect(saved?.hideBeforeMessageId).toBe(before?.hideBeforeMessageId);
        expect(saved?.memoryPalaceWaterline).toEqual(before?.memoryPalaceWaterline);
        expect(saved?.contextRangeMode).toEqual(before?.contextRangeMode);
        expect(saved?.memories?.map(m=>m.summary)).toEqual(['校准后的文字','独立新档']);
        expect(saved?.memoryPalaceInjection).toBeUndefined();
        expect(saved?.roomPlatesInjection).toBeUndefined();
        expect(localStorage.getItem('mp_lastMsgId_'+charId)).toBe('333');
        expect(await DB.getAssetRaw('mp_hwm_v1_'+charId)).toEqual(mirror);
        embed.mockClear();
        expect((await applyMemoryOverwrite(patch,charId,config)).nodes).toBe(0);
        expect(embed).not.toHaveBeenCalled();
    });
    it('rejects wrong role and conflicts before changing any row', async () => {
        const {charId,nodeId,node,patch} = await fixture('conflict');
        await expect(reviewMemoryOverwrite(patch,'wrong')).rejects.toThrow('角色ID');
        patch.roomPlateEdits[0].before = '错误旧文';
        await expect(applyMemoryOverwrite(patch,charId,config)).rejects.toThrow('已变化');
        expect(await MemoryNodeDB.getById(nodeId)).toEqual(node);
    });
    it('rejects an edit during embedding and rolls back all selected rows', async () => {
        const {charId,nodeId,node,patch} = await fixture('race');
        embed.mockImplementationOnce(async () => {
            await MemoryNodeDB.save({...node,content:'用户刚刚编辑'});
            return [new Float32Array([0,1])];
        });
        await expect(applyMemoryOverwrite(patch,charId,config)).rejects.toThrow('已变化');
        expect((await MemoryNodeDB.getById(nodeId))?.content).toBe('用户刚刚编辑');
        expect((await RoomPlateDB.get(charId,'bedroom'))?.entries[0].text).toBe('旧门牌');
        expect(Array.from((await MemoryVectorDB.getByMemoryId(nodeId))!.vector)).toEqual([1,0]);
    });
    it('failed embedding or remote config never changes the original', async () => {
        const {charId,nodeId,node,patch} = await fixture('failure');
        embed.mockRejectedValueOnce(new Error('API failure'));
        await expect(applyMemoryOverwrite(patch,charId,config)).rejects.toThrow('API failure');
        await expect(applyMemoryOverwrite(patch,charId,config,{enabled:true,initialized:true,supabaseUrl:'',supabaseAnonKey:''})).rejects.toThrow('云端');
        expect(await MemoryNodeDB.getById(nodeId)).toEqual(node);
    });
    it('preserves independently edited linked archives and rejects the whole patch', async () => {
        const { charId, nodeId, node, patch, profile } = await fixture('linked-conflict');
        await DB.saveCharacter({ ...profile, memories: profile.memories!.map((m, i) =>
            i === 0 ? { ...m, summary: '新编辑的独立正文' } : m) });
        await expect(applyMemoryOverwrite(patch, charId, config)).rejects.toThrow('关联档案');
        expect(await MemoryNodeDB.getById(nodeId)).toEqual(node);
        expect((await DB.getCharacter(charId))!.memories![0].summary).toBe('新编辑的独立正文');
    });
    it('fails closed when persisted remote configuration is unreadable', async () => {
        const { charId, nodeId, node, patch } = await fixture('remote-malformed');
        localStorage.setItem('os_remote_vector_config', '{broken');
        try {
            await expect(applyMemoryOverwrite(patch, charId, config)).rejects.toThrow('配置无法读取');
            expect(await MemoryNodeDB.getById(nodeId)).toEqual(node);
        } finally { localStorage.removeItem('os_remote_vector_config'); }
    });

    it('does not resurrect corrected archives when an older async character save completes', async () => {
        const { charId, patch, profile } = await fixture('stale-character');
        embed.mockResolvedValueOnce([new Float32Array([0, 1])]);
        await applyMemoryOverwrite(patch, charId, config);
        await DB.saveCharacter({ ...profile, name: '并发修改的名字', memories: [...profile.memories!,
            { id: 'later-memory', date: '2026-12-09', summary: '后来产生的新记忆' }] });
        const saved = (await DB.getCharacter(charId))!;
        expect(saved.name).toBe('并发修改的名字');
        expect(saved.memories.map(m => m.summary)).toEqual(['校准后的文字', '独立新档', '后来产生的新记忆']);
        expect(saved.memoryOverwriteFence?.archiveIds).toContain('linked');
        expect(saved.hideBeforeMessageId).toBe(profile.hideBeforeMessageId);
    });

    it('backs up original archives and vectors before embedding and supports a conflict-checked reverse patch', async () => {
        const { charId, nodeId, node, patch } = await fixture('recovery');
        let recovery: any;
        embed.mockResolvedValueOnce([new Float32Array([0, 1])]);
        await applyMemoryOverwrite(patch, charId, config, undefined, async file => {
            recovery = file;
            expect(recovery.recoveryBackup.character.memories[0].summary).toBe(node.content);
            expect(recovery.recoveryBackup.palace.characters[0].nodes.find((n: any) => n.id === nodeId).content).toBe(node.content);
            expect(recovery.recoveryBackup.palace.characters[0].vectors.find((v: any) => v.memoryId === nodeId).vector).toEqual([1, 0]);
            return true;
        });
        embed.mockResolvedValueOnce([new Float32Array([1, 0])]);
        await applyMemoryOverwrite(recovery, charId, config);
        expect((await MemoryNodeDB.getById(nodeId))!.content).toBe(node.content);
        expect(localStorage.getItem('mp_lastMsgId_' + charId)).toBe('333');
    });
    it('cancelled recovery save never calls embedding or changes stored rows', async () => {
        const { charId, nodeId, node, patch } = await fixture('backup-cancel');
        embed.mockClear();
        await expect(applyMemoryOverwrite(patch, charId, config, undefined, async () => false)).rejects.toThrow('覆盖已取消');
        expect(embed).not.toHaveBeenCalled();
        expect(await MemoryNodeDB.getById(nodeId)).toEqual(node);
    });
    it('calibrates explicitly selected monthly and active profile fields, preserving newer async additions', async () => {
        const { charId, patch, profile } = await fixture('derived');
        const original = { ...profile, refinedMemories: { '2026-11': '旧月度总结', '2026-10': '其他月度' },
            writerPersona: '旧执笔人设', selfInsights: ['旧认知', '保留认知'] };
        await DB.saveCharacter(original);
        patch.monthlyEdits = [{ id: '2026-11', before: '旧月度总结', after: '新月度总结' }];
        patch.profileEdits = [{ id: 'writerPersona', before: '旧执笔人设', after: '新执笔人设' },
            { id: 'selfInsights:0', before: '旧认知', after: '新认知' }];
        embed.mockResolvedValueOnce([new Float32Array([0, 1])]);
        const result = await applyMemoryOverwrite(patch, charId, config);
        expect(result.archives).toBe(5);
        await DB.saveCharacter({ ...original, selfInsights: [...original.selfInsights, '后来新领悟'] });
        const saved = (await DB.getCharacter(charId))!;
        expect(saved.refinedMemories).toEqual({ '2026-11': '新月度总结', '2026-10': '其他月度' });
        expect(saved.writerPersona).toBe('新执笔人设');
        expect(saved.selfInsights).toEqual(['新认知', '保留认知', '后来新领悟']);
    });
    it('a mid-transaction storage exception rolls back nodes, vectors, plates and archives', async () => {
        const { charId, nodeId, node, patch, profile } = await fixture('tx-abort');
        embed.mockResolvedValueOnce([new Float32Array([0, 1])]);
        const put = IDBObjectStore.prototype.put;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function(this: IDBObjectStore, ...args: Parameters<typeof put>) {
            if (this.name === 'room_plates') throw new DOMException('storage quota', 'QuotaExceededError');
            return put.apply(this, args);
        });
        try { await expect(applyMemoryOverwrite(patch, charId, config)).rejects.toThrow('storage quota'); }
        finally { spy.mockRestore(); }
        expect(await MemoryNodeDB.getById(nodeId)).toEqual(node);
        expect(Array.from((await MemoryVectorDB.getByMemoryId(nodeId))!.vector)).toEqual([1, 0]);
        expect((await DB.getCharacter(charId))!.memories).toEqual(profile.memories);
        expect((await RoomPlateDB.get(charId, 'bedroom'))!.entries[0].text).toBe('旧门牌');
    });

    it('does not replace a vector row whose owner disagrees with the selected memory', async () => {
        const { charId, nodeId, node, patch } = await fixture('vector-owner');
        await MemoryVectorDB.save({ memoryId: nodeId, charId: 'different-role', vector: new Float32Array([1, 0]), dimensions: 2, model: 'test' });
        await expect(applyMemoryOverwrite(patch, charId, config)).rejects.toThrow('记忆向量');
        expect(await MemoryNodeDB.getById(nodeId)).toEqual(node);
        expect((await MemoryVectorDB.getByMemoryId(nodeId))!.charId).toBe('different-role');
    });
    it('recovery excludes already-calibrated records that this import did not change', async () => {
        const { charId, patch, profile } = await fixture('partial-recovery');
        patch.nodeEdits = [];
        patch.anticipationEdits = [];
        patch.roomPlateEdits = [];
        patch.legacyEdits = [];
        const saved = { ...profile, refinedMemories: { '2026-11': '已校准的总结' } };
        await DB.saveCharacter(saved);
        patch.monthlyEdits = [{ id: '2026-11', before: '旧总结', after: '已校准的总结' }];
        let recovery: any;
        await applyMemoryOverwrite(patch, charId, config, undefined, async file => { recovery = file; return true; });
        expect(recovery.monthlyEdits).toEqual([]);
        await applyMemoryOverwrite(recovery, charId, config);
        expect((await DB.getCharacter(charId))!.refinedMemories!['2026-11']).toBe('已校准的总结');
    });

});

describe('explicit divergent linked archive patches', () => {
    const divergent = async (suffix: string) => {
        const f = await fixture('linked-own-' + suffix);
        f.profile.memories![0].summary = '单独编辑过的档案原话';
        await DB.saveCharacter(f.profile);
        f.patch.linkedArchiveEdits = [{ id: 'linked', palaceMemoryId: f.nodeId,
            before: '单独编辑过的档案原话', after: '单独编辑过的档案原话。后来已取消。' }];
        return f;
    };
    it('preserves each reviewed source, propagates UI detail, is idempotent and reverses both texts', async () => {
        const { charId, nodeId, node, patch, profile } = await divergent('roundtrip');
        embed.mockImplementation(async (nodes: unknown[]) => nodes.map(() => new Float32Array([0, 1])));
        let recovery: any;
        expect((await applyMemoryOverwrite(patch, charId, config, undefined, async r => { recovery = r; return true; })).archives).toBe(2);
        const saved = await DB.getCharacter(charId);
        expect(saved!.memories![0]).toEqual({ ...profile.memories![0], summary: patch.linkedArchiveEdits![0].after });
        expect((await MemoryNodeDB.getById(nodeId))!.content).toBe(patch.nodeEdits[0].after);
        expect(saved!.memoryOverwriteFence!.archiveIds).toContain('linked');
        const { applyArchiveOverwrite } = await import('./overwrite');
        expect(applyArchiveOverwrite(profile, { ...patch, legacyEdits: patch.legacyEdits! }).memories![0].summary).toBe(patch.linkedArchiveEdits![0].after);
        embed.mockClear();
        expect(Object.values(await applyMemoryOverwrite(patch, charId, config)).every(n => n === 0)).toBe(true);
        expect(embed).not.toHaveBeenCalled();
        embed.mockImplementation(async (nodes: unknown[]) => nodes.map(() => new Float32Array([1, 0])));
        await applyMemoryOverwrite(recovery, charId, config);
        expect((await DB.getCharacter(charId))!.memories).toEqual(profile.memories);
        expect((await MemoryNodeDB.getById(nodeId))!.content).toBe(node.content);
        expect(localStorage.getItem('mp_lastMsgId_' + charId)).toBe('333');
    });
    it('supports archive-only recovery without reverting an already-calibrated palace node', async () => {
        const { charId, nodeId, patch } = await divergent('archive-only');
        patch.nodeEdits = []; patch.eventBoxEdits = []; patch.anticipationEdits = []; patch.roomPlateEdits = []; patch.legacyEdits = [];
        const before = await MemoryNodeDB.getById(nodeId);
        let recovery: any;
        embed.mockClear();
        expect(await applyMemoryOverwrite(patch, charId, config, undefined, async r => { recovery = r; return true; })).toMatchObject({ nodes: 0, vectors: 0, archives: 1 });
        expect(recovery.nodeEdits).toEqual([]);
        await applyMemoryOverwrite(recovery, charId, config);
        expect(await MemoryNodeDB.getById(nodeId)).toEqual(before);
        expect((await DB.getCharacter(charId))!.memories![0].summary).toBe('单独编辑过的档案原话');
        expect(embed).not.toHaveBeenCalled();
    });
    it('refuses absent, wrong, cross-character and retargeted links before writing', async () => {
        for (const kind of ['missing', 'wrong-link', 'foreign-node', 'retargeted', 'duplicate']) {
            const { charId, nodeId, node, patch, profile } = await divergent(kind);
            if (kind === 'missing') patch.linkedArchiveEdits![0].id = 'absent';
            if (kind === 'wrong-link') patch.linkedArchiveEdits![0].palaceMemoryId = nodeId + '-absent';
            if (kind === 'foreign-node') await MemoryNodeDB.save({ ...node, charId: 'another-role' });
            if (kind === 'retargeted') { profile.memories![0].palaceMemoryId = nodeId + '-elsewhere'; await DB.saveCharacter(profile); }
            if (kind === 'duplicate') patch.linkedArchiveEdits!.push({ ...patch.linkedArchiveEdits![0] });
            await expect(applyMemoryOverwrite(patch, charId, config)).rejects.toThrow();
            expect((await DB.getCharacter(charId))!.memories).toEqual(profile.memories);
            expect((await MemoryNodeDB.getById(nodeId))!.content).toBe(node.content);
        }
    });
    it('rechecks divergent archive text after embedding and rolls back all selected writes', async () => {
        const { charId, nodeId, node, patch, profile } = await divergent('concurrent');
        embed.mockImplementationOnce(async () => {
            const current = (await DB.getCharacter(charId))!;
            current.memories![0].summary = '预览之后的新编辑'; await DB.saveCharacter(current);
            return [new Float32Array([0, 1])];
        });
        await expect(applyMemoryOverwrite(patch, charId, config)).rejects.toThrow('关联档案');
        expect(await MemoryNodeDB.getById(nodeId)).toEqual(node);
        expect((await DB.getCharacter(charId))!.memories![0].summary).toBe('预览之后的新编辑');
        expect((await RoomPlateDB.get(charId, 'bedroom'))!.entries[0].text).toBe('旧门牌');
    });
});

it('reverse palace edits preserve preexisting explicitly calibrated divergent archive text', async () => {
    const {charId, nodeId, node, patch, profile} = await fixture('linked-preexisting');
    profile.memories![0].summary = '档案已校准且与宫殿不同'; await DB.saveCharacter(profile);
    patch.linkedArchiveEdits = [{id:'linked',palaceMemoryId:nodeId,before:'档案旧文',after:profile.memories![0].summary}];
    embed.mockImplementation(async (nodes: unknown[]) => nodes.map(() => new Float32Array([0,1])));
    let recovery:any;
    await applyMemoryOverwrite(patch,charId,config,undefined,async r=>{recovery=r;return true;});
    expect(recovery.linkedArchiveEdits[0].before).toBe(recovery.linkedArchiveEdits[0].after);
    await applyMemoryOverwrite(recovery,charId,config);
    expect((await DB.getCharacter(charId))!.memories![0].summary).toBe('档案已校准且与宫殿不同');
    expect((await MemoryNodeDB.getById(nodeId))!.content).toBe(node.content);
});

describe('event box regroup with original IDs', () => {
    async function scenario(id: string) {
        const f = await fixture('regroup-' + id);
        const old = (await EventBoxDB.getById(f.node.eventBoxId!))!;
        const boxId = old.id + '-split';
        const summary: MemoryNode = { ...f.node, id: f.charId + '-summary', origin: 'system',
            eventBoxId: boxId, isBoxSummary: true, content: '已经完成', embedded: false };
        const box = { ...old, id: boxId, name: '经过和结果', summaryNodeId: summary.id,
            liveMemoryIds: [] as string[], archivedMemoryIds: [f.nodeId] };
        const data = { type: 'sully_memory_palace_regroup', version: 1, charId: f.charId,
            before: { nodes: [f.node], eventBoxes: [old] },
            after: { nodes: [{ ...f.node, archived: true, eventBoxId: boxId }, summary], eventBoxes: [box] } };
        return { ...f, old, box, summary, data };
    }
    it('moves, archives, embeds only the summary, and reverses with the same IDs', async () => {
        const f = await scenario('reverse');
        const { data, charId, summary, old, box } = f;
        await MemoryNodeDB.save({ ...f.node, accessCount: 42 });
        embed.mockReset().mockResolvedValue([new Float32Array([0, 1])]);
        let recovery: unknown;
        const result = await applyMemoryOverwrite(data, charId, config, undefined, async file => { recovery = file; return true; });
        expect(result.regroup).toEqual({ added: 1, removed: 0, addedBoxes: 1, removedBoxes: 1, detached: 0, restored: 0 });
        expect(embed.mock.calls[0][0].map((n: MemoryNode) => n.id)).toEqual([summary.id]);
        expect(await MemoryNodeDB.getById(f.nodeId)).toMatchObject({ archived: true, eventBoxId: box.id, accessCount: 42 });
        expect(await EventBoxDB.getById(old.id)).toBeFalsy();
        expect(await MemoryVectorDB.getByMemoryId(summary.id)).toBeTruthy();
        expect((await reviewMemoryOverwrite(data, charId)).nodes).toBe(0);
        const link = { id: charId + '-edge', sourceId: summary.id, targetId: f.nodeId, type: 'temporal' as const, strength: 0.5 };
        await MemoryLinkDB.save(link);
        let redo: unknown;
        await applyMemoryOverwrite(recovery, charId, config, undefined, async file => { redo = file; return true; });
        expect(await MemoryLinkDB.getByNodeId(summary.id)).toEqual([]);
        expect(await MemoryNodeDB.getById(summary.id)).toBeFalsy();
        expect(await MemoryVectorDB.getByMemoryId(summary.id)).toBeFalsy();
        expect(await EventBoxDB.getById(old.id)).toEqual(old);
        expect(await MemoryNodeDB.getById(f.otherId)).toEqual(f.newNode);
        expect(embed).toHaveBeenCalledTimes(1);
        await applyMemoryOverwrite(redo, charId, config, undefined, async () => true);
        expect(await MemoryLinkDB.getByNodeId(summary.id)).toEqual([link]);
    });
    it('rejects incomplete graphs, edits to sources, and missing recovery before embedding', async () => {
        const { data, charId, box } = await scenario('guards');
        embed.mockReset();
        await expect(applyMemoryOverwrite(data, charId, config)).rejects.toThrow('恢复文件');
        await expect(applyMemoryOverwrite(data, charId, config, undefined, async () => false)).rejects.toThrow('取消');
        const edited = structuredClone(data);
        edited.after.nodes[0].content = 'tampered';
        await expect(reviewMemoryOverwrite(edited, charId)).rejects.toThrow('原始片段');
        box.archivedMemoryIds.push('missing');
        await expect(reviewMemoryOverwrite(data, charId)).rejects.toThrow('引用冲突');
        expect(embed).not.toHaveBeenCalled();
    });
    it('leaves concurrent box edits intact even after embedding', async () => {
        const { data, charId, summary, old } = await scenario('race');
        embed.mockReset().mockImplementationOnce(async () => {
            await EventBoxDB.save({ ...old, name: '刚手改' });
            return [new Float32Array([0, 1])];
        });
        await expect(applyMemoryOverwrite(data, charId, config, undefined, async () => true)).rejects.toThrow('已变化');
        expect((await EventBoxDB.getById(old.id))?.name).toBe('刚手改');
        expect(await MemoryNodeDB.getById(summary.id)).toBeFalsy();
        expect(await MemoryVectorDB.getByMemoryId(summary.id)).toBeFalsy();
    });
});
