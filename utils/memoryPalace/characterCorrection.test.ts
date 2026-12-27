import { describe, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { EventBoxDB, MemoryNodeDB, MemoryVectorDB, RoomPlateDB } from './db';
import { newEventBox } from './eventBox';
import { expandAndFormat } from './formatter';
import {
    buildCorrectionPlan, getCorrectionRequests, parseCorrectionSearch, searchCorrectionMemories, loadCorrectionContext, parseCorrection, rejectMemoryCorrection,
    requestMemoryCorrection, saveApprovedCorrection, suggestCorrectionPlateEdits,
} from './characterCorrection';
import type { MemoryNode } from './types';

const embeddings = vi.hoisted(() => vi.fn(async (texts: string[]) => texts.map(() => Float32Array.of(1, 0))));
vi.mock('./embedding', async importOriginal => ({ ...await importOriginal<object>(), getEmbeddings: embeddings }));

const config = { baseUrl: 'https://embedding.example', apiKey: 'test', model: 'test', dimensions: 2 };
const learnedAt = Date.parse('2026-11-12T10:00:00+08:00');
const oldFact = '言略不喜欢吃草莓';
const currentFact = '言略不喜欢的是草莓味糖果';
const corrected = `张真源今天才知道，${currentFact}，她能吃新鲜草莓。`;

async function fixture(charId: string, sealed = false) {
    const box = newEventBox(charId, '饮食喜好', []);
    const target: MemoryNode = {
        id: `${charId}-original`, charId, content: oldFact, room: 'user_room', tags: ['草莓'],
        eventBoxId: box.id, embedded: false, importance: 5, mood: 'neutral', accessCount: 0,
        addedAt: 123, createdAt: Date.parse('2026-11-10T12:00:00+08:00'), lastAccessedAt: 0,
    };
    const summary = { ...target, id: `${charId}-summary`, content: `${oldFact}。她喜欢喝茶。`, isBoxSummary: true };
    await MemoryNodeDB.save(target);
    await MemoryNodeDB.save(summary);
    await EventBoxDB.save({ ...box, sealed, liveMemoryIds: [target.id], summaryNodeId: summary.id });
    const plate = {
        id: `${charId}:user_room`, charId, room: 'user_room' as const, updatedAt: 1, version: 1,
        entries: [{ id: 'food', text: oldFact, firstLearnedAt: 1, updatedAt: 1, sourceCount: 1 }],
    };
    await RoomPlateDB.save(plate);
    const draft = { targetId: target.id, content: corrected, oldFact, currentFact };
    const signal = new AbortController().signal;
    return { target, summary, box, plate, draft, signal };
}

describe('角色记忆纠错', () => {
    it('只认正文动作和实际召回 ID，拒绝申请不会写记忆', async () => {
        const { target, draft, signal } = await fixture('correction-reject');
        const tag = `[[MEMORY_CORRECTION:${JSON.stringify(draft)}]]`;
        expect(parseCorrection(`<think>${tag}</think>`).draft).toBeUndefined();
        expect(parseCorrection(`嗯，我记住了。\n${tag}`)).toEqual({ text: '嗯，我记住了。', draft });
        await requestMemoryCorrection(target.charId, draft, ['different-id'], learnedAt, signal);
        expect(await getCorrectionRequests(target.charId)).toHaveLength(0);
        await requestMemoryCorrection(target.charId, draft, [target.id], learnedAt, signal);
        const [request] = await getCorrectionRequests(target.charId);
        expect((await DB.getMessagesByCharId(target.charId)).length).toBe(0);
        await rejectMemoryCorrection(request);
        expect(await getCorrectionRequests(target.charId)).toHaveLength(0);
        expect(await MemoryNodeDB.getByCharId(target.charId)).toHaveLength(2);
    });

    it('首次同意只预览，第二次原子保存，更改正文、开盒总结与门牌', async () => {
        const { target, summary, box, draft, signal } = await fixture('correction-open');
        await requestMemoryCorrection(target.charId, draft, [target.id], learnedAt, signal);
        const [request] = await getCorrectionRequests(target.charId);
        const context = await loadCorrectionContext(request);
        const revised = `${corrected} 之前记岔了。`;
        const plan = buildCorrectionPlan(request, context, revised, suggestCorrectionPlateEdits(request, context));
        expect(await MemoryNodeDB.getById(plan.correction.id)).toBeUndefined();
        expect((await MemoryNodeDB.getById(summary.id))?.content).toBe(summary.content);
        await saveApprovedCorrection(request, context, plan, config);
        expect(await MemoryNodeDB.getById(target.id)).toEqual(target);
        expect(await MemoryNodeDB.getById(plan.correction.id)).toMatchObject({ content: revised, createdAt: learnedAt, eventBoxId: box.id });
        expect((await EventBoxDB.getById(box.id))?.liveMemoryIds).toContain(plan.correction.id);
        expect((await MemoryNodeDB.getById(summary.id))?.content).toContain('她喜欢喝茶。');
        expect((await MemoryNodeDB.getById(summary.id))?.content).toContain(revised);
        expect((await RoomPlateDB.get(target.charId, 'user_room'))?.entries[0].text).toBe(currentFact);
        expect(await MemoryVectorDB.getAllByCharId(target.charId)).toHaveLength(2);
        await expect(saveApprovedCorrection(request, context, plan, config)).rejects.toThrow('此申请已处理');
    });

    it('封盒创建继承盒，旧盒召回自动携带最新认知', async () => {
        const { target, summary, box, draft, signal } = await fixture('correction-sealed', true);
        await requestMemoryCorrection(target.charId, draft, [target.id], learnedAt, signal);
        const [request] = await getCorrectionRequests(target.charId);
        const context = await loadCorrectionContext(request);
        const plan = buildCorrectionPlan(request, context, corrected, {});
        expect(plan.updatedBox.predecessorBoxId).toBe(box.id);
        expect(plan.updatedSummary).toBeNull();
        await saveApprovedCorrection(request, context, plan, config);
        expect(await MemoryNodeDB.getById(summary.id)).toEqual(summary);
        const recalled = await expandAndFormat([{ node: summary, finalScore: 1 }] as any, target.charId);
        expect(recalled).toContain('当前情况以日期较新的确认为准');
        expect(recalled).toContain(corrected);
    });

    it('向量失败或预览后的门牌冲突均不产生半条新记录，保留待审申请', async () => {
        const { target, summary, plate, draft, signal } = await fixture('correction-rollback');
        await requestMemoryCorrection(target.charId, draft, [target.id], learnedAt, signal);
        const [request] = await getCorrectionRequests(target.charId);
        const context = await loadCorrectionContext(request);
        const plan = buildCorrectionPlan(request, context, corrected, {});
        embeddings.mockRejectedValueOnce(new Error('embedding offline'));
        await expect(saveApprovedCorrection(request, context, plan, config)).rejects.toThrow('embedding offline');
        await RoomPlateDB.save({ ...plate, version: 2 });
        await expect(saveApprovedCorrection(request, context, plan, config)).rejects.toThrow('门牌已变化');
        expect(await MemoryNodeDB.getById(plan.correction.id)).toBeUndefined();
        expect(await MemoryNodeDB.getById(summary.id)).toEqual(summary);
        expect(await getCorrectionRequests(target.charId)).toHaveLength(1);
    });
});

it('finds a character’s old original without a recall ID and rejects quoted tool instructions', async () => {
    const { target } = await fixture('correction-search');
    await fixture('correction-other-character');
    const directive = '[[SEARCH_MEMORY_FOR_CORRECTION:{"query":"草莓"}]]';
    expect(parseCorrectionSearch(`嗯。\n${directive}`)).toEqual({ text: '嗯。', query: '草莓' });
    expect(parseCorrectionSearch(`<think>\n${directive}\n</think>`).query).toBeUndefined();
    expect(parseCorrectionSearch('> ' + directive).query).toBeUndefined();
    expect(await searchCorrectionMemories(target.charId, '草莓')).toEqual([
        { id: target.id, content: target.content, createdAt: target.createdAt },
    ]);
    expect(await searchCorrectionMemories(target.charId, '量子理论')).toEqual([]);
    expect(await MemoryNodeDB.getById(target.id)).toEqual(target);
});
