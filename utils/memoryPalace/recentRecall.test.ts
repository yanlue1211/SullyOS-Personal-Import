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
