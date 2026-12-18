import { describe, expect, it } from 'vitest';
import { estimateRecentRecallTokens, findRecentRecallCandidates, RECENT_RECALL_HEADER, resolveRecentMemoryRecall, selectRecentRecallItems } from './recentRecall';
import type { EventBox, MemoryNode } from './types';

const now = new Date(2026, 11, 15, 21, 0).getTime();
const hour = 3600000;
const node = (id: string, hoursAgo: number, extra: Partial<MemoryNode> = {}): MemoryNode => ({
    id, charId: 'c', content: id, room: 'living_room', tags: [], importance: 5, mood: 'neutral',
    embedded: true, createdAt: now - hoursAgo * hour, lastAccessedAt: now, accessCount: 0, ...extra,
});
const box = (id: string, extra: Partial<EventBox> = {}): EventBox => ({
    id, charId: 'c', name: id, tags: [], summaryNodeId: null, liveMemoryIds: [], archivedMemoryIds: [],
    compressionCount: 0, createdAt: now, updatedAt: now, lastCompressedAt: null, ...extra,
});
describe('recent fixed recall', () => {
    it('defaults to 48h / 4000 and respects disable and budget bounds', () => {
        expect(resolveRecentMemoryRecall()).toEqual({ hours: 48, maxTokens: 4000 });
        expect(resolveRecentMemoryRecall({ hours: 0, maxTokens: 100 })).toEqual({ hours: 0, maxTokens: 500 });
    });
    it('groups recent box members once and ignores a recent compression of old events', () => {
        const nodes = [
            node('old', 200, { archived: true, eventBoxId: 'old-box' }),
            node('old-summary', 1, { isBoxSummary: true, eventBoxId: 'old-box' }),
            node('new', 4, { archived: true, eventBoxId: 'new-box' }),
            node('new-summary', 2, { isBoxSummary: true, eventBoxId: 'new-box' }),
            node('live', 1, { eventBoxId: 'new-box' }),
            node('single', 3), node('pin', 2), node('other', 0, { charId: 'other' }),
        ];
        const boxes = [
            box('old-box', { summaryNodeId: 'old-summary', archivedMemoryIds: ['old'] }),
            box('new-box', { summaryNodeId: 'new-summary', archivedMemoryIds: ['new'], liveMemoryIds: ['live'] }),
        ];
        expect(findRecentRecallCandidates(nodes, boxes, 'c', 48, now, new Set(['pin'])).map(x => x.key))
            .toEqual(['box:new-box', 'mem:single']);
        expect(findRecentRecallCandidates(nodes, boxes, 'c', 0, now, new Set())).toEqual([]);
    });
    it('keeps whole rendered blocks within the estimated token budget', () => {
        const items = [{ text: '甲'.repeat(10) }, { text: '乙'.repeat(100) }, { text: '丙'.repeat(5) }];
        const cap = estimateRecentRecallTokens(RECENT_RECALL_HEADER) + 15;
        expect(selectRecentRecallItems(items, cap)).toEqual([items[0], items[2]]);
    });
});

import {vi,afterEach} from 'vitest';
import {MemoryNodeDB,EventBoxDB} from './db';
import {expandAndFormat} from './formatter';
import {injectMemoryPalace} from './pipeline';
afterEach(()=>{vi.restoreAllMocks()});
it('keeps fresh items once, refills ordinary recall and isolates malformed box members',async()=>{
 const fresh=node('recent-id',0,{content:'近期正文',createdAt:Date.now(),eventBoxId:'box'});
 const old=node('old-id',3000,{content:'补位正文',createdAt:Date.now()-3000*hour});
 const foreign=node('foreign',0,{charId:'another',content:'其他角色正文',eventBoxId:'box'});
 vi.spyOn(MemoryNodeDB,'getByCharId').mockResolvedValue([fresh,old]);
 vi.spyOn(MemoryNodeDB,'getById').mockResolvedValue(foreign);
 vi.spyOn(EventBoxDB,'getByCharId').mockResolvedValue([box('box',{liveMemoryIds:[fresh.id,foreign.id]})]);
 const output=await expandAndFormat([{node:fresh,finalScore:1} as any],'c',[],undefined,1,{readOnly:true,recentRecall:resolveRecentMemoryRecall(),reserveResults:[{node:old,finalScore:.2} as any]});
 expect(output.split('近期正文')).toHaveLength(2);
 expect(output).toContain('补位正文');
 expect(output).not.toContain('其他角色正文');
});
it('uses local recall without embedding and removes its snapshot after switching off',async()=>{
 vi.spyOn(MemoryNodeDB,'getByCharId').mockResolvedValue([node('local',0,{createdAt:Date.now(),content:'本机内容'})]);
 vi.spyOn(EventBoxDB,'getByCharId').mockResolvedValue([]);
 const c={id:'c',memoryPalaceEnabled:true,memoryPalaceInjection:'',recentMemoryRecall:resolveRecentMemoryRecall()};
 await injectMemoryPalace(c,[]);
 expect(c.memoryPalaceInjection).toContain('本机内容');
 c.recentMemoryRecall.hours=0;
 await injectMemoryPalace(c,[]);
 expect(c.memoryPalaceInjection).toBe('');
});
