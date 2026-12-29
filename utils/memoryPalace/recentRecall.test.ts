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

it('does not lose the first ordinary-recalled live memories when the recent window renders the last eight', async () => {
    const stamp = Date.now();
    const live = Array.from({length:10}, (_, i) => node('m'+i, i, {content:'独有片段【'+i+'】', eventBoxId:'b', createdAt: stamp-(10-i)*hour}));
    const summary = node('summary-id',20,{isBoxSummary:true, eventBoxId:'b', content:'独有摘要【B】', createdAt:stamp-20*hour});
    const other = node('reserve-id',500,{content:'补位正文【R】',createdAt:stamp-500*hour});
    const b = box('b',{liveMemoryIds:live.map(n=>n.id),summaryNodeId:summary.id});
    const all = [...live,summary,other];
    vi.spyOn(MemoryNodeDB,'getByCharId').mockResolvedValue(all);
    vi.spyOn(MemoryNodeDB,'getById').mockImplementation(async id=>all.find(n=>n.id===id));
    vi.spyOn(EventBoxDB,'getByCharId').mockResolvedValue([b]);
    vi.spyOn(EventBoxDB,'getById').mockResolvedValue(b);
    let ids: string[] = [];
    const output=await expandAndFormat([{node:live[0],finalScore:1} as any],'c',[],undefined,1,{readOnly:true,recentRecall:resolveRecentMemoryRecall(),reserveResults:[{node:other,finalScore:.2} as any],onInjectedIds:x=>{ids=x}});
    for (const n of [...live,summary]) {
        expect(output.split(n.content)).toHaveLength(2);
        expect(ids).toContain(n.id);
    }
    expect(output.split('事件盒：b')).toHaveLength(2);
    expect(output).not.toContain('同盒活节点未展示');
    expect(output).not.toContain(other.content); // 有新正文的普通盒仍占一个普通名额
    expect(ids).not.toContain(other.id);
});

// 其余测试只用合成记忆；覆盖两路普通名额、预算、归档和置顶。
function recallFixture(count: number, options: { pin?: boolean; long?: boolean; archived?: boolean; summary?: boolean } = {}) {
    const stamp = Date.now();
    const live = Array.from({length:count}, (_, i) => node('m'+i, i, {
        content:'原文片段【'+i+'】'+(options.long ? '甲'.repeat(200) : ''), eventBoxId:'b', createdAt:stamp-(count-i)*hour,
        ...(options.pin && i === 0 ? { pinnedUntil: stamp+hour } : {}),
    }));
    const summary = node('summary-id',20,{isBoxSummary:true, eventBoxId:'b', content:'摘要【B】', createdAt:stamp-20*hour});
    const old = node('archived-id',12,{archived:true,eventBoxId:'b',content:'归档原文【ARCHIVE】',createdAt:stamp-12*hour});
    const reserve = node('reserve-id',500,{content:'补位正文【R】',createdAt:stamp-500*hour});
    const foreign = node('foreign',0,{charId:'another',eventBoxId:'b',content:'外国角色【X】',createdAt:stamp});
    const actualSummary = options.summary === false ? [] : [summary];
    const all = [...live,...actualSummary,reserve,...(options.archived ? [old] : [])];
    const b = box('b',{liveMemoryIds:[...live.map(n=>n.id),foreign.id],summaryNodeId:actualSummary.length ? summary.id : null, archivedMemoryIds: options.archived ? [old.id]:[]});
    vi.spyOn(MemoryNodeDB,'getByCharId').mockResolvedValue(all);
    vi.spyOn(MemoryNodeDB,'getById').mockImplementation(async id=>[...all,foreign].find(n=>n.id===id));
    vi.spyOn(EventBoxDB,'getByCharId').mockResolvedValue([b]);
    vi.spyOn(EventBoxDB,'getById').mockResolvedValue(b);
    return {live,summary,reserve,old,foreign,b};
}
const scored = (n: MemoryNode, finalScore = 1) => ({node:n, finalScore, similarity:0,bm25Score:0,roomScore:0});

it('fully covered ordinary box leaves an ordinary slot for an independent reserve', async () => {
    const { live, summary, reserve, foreign }=recallFixture(4);
    const output = await expandAndFormat([scored(live[1])],'c',[],undefined,1,{
        readOnly:true,recentRecall:resolveRecentMemoryRecall(),reserveResults:[scored(reserve,.2)]
    });
    for (const n of [...live,summary,reserve]) expect(output.split(n.content)).toHaveLength(2);
    expect(output).not.toContain(foreign.content);
});

it('a fixed box over budget does not suppress the ordinary first eight; archived sources remain excluded', async () => {
    const { live, summary, old, foreign }=recallFixture(10,{long:true,archived:true});
    const output = await expandAndFormat([scored(live[0])],'c',[],undefined,1,{
        readOnly:true,recentRecall:{hours:48,maxTokens:500}
    });
    expect(output).not.toContain(RECENT_RECALL_HEADER.trim());
    for (const n of [...live.slice(0,8),summary]) expect(output.split(n.content)).toHaveLength(2);
    for (const n of [...live.slice(8),old,foreign]) expect(output).not.toContain(n.content);
});

it('a higher-scored non-overlap ordinary item cuts the ordinary box before merging, retaining the fixed budget', async () => {
    const { live, summary, reserve }=recallFixture(10);
    const output = await expandAndFormat([scored(live[0]),scored(reserve,2)],'c',[],undefined,1,{
        readOnly:true,recentRecall:resolveRecentMemoryRecall()
    });
    for (const n of [...live.slice(2),summary,reserve]) expect(output.split(n.content)).toHaveLength(2);
    for (const n of live.slice(0,2)) expect(output).not.toContain(n.content);
});

it('a pinned hit can still expand other parts of a summary-free box; the pinned text is not repeated', async () => {
    const { live, foreign }=recallFixture(11,{pin:true,summary:false});
    const output=await expandAndFormat([scored(live[0])],'c',[],undefined,1,{
        readOnly:true,recentRecall:resolveRecentMemoryRecall(),omitDates:true
    });
    for (const n of live) expect(output.split(n.content)).toHaveLength(2);
    expect(output).not.toContain(foreign.content);
    expect(output.split('事件盒：b')).toHaveLength(2);
});

it('a hit already in the recent last eight still expands the ordinary first eight when there is novel content', async () => {
    const { live }=recallFixture(12);
    const output=await expandAndFormat([scored(live[11])],'c',[],undefined,1,{
        readOnly:true,recentRecall:resolveRecentMemoryRecall()
    });
    for (const n of live) expect(output.split(n.content)).toHaveLength(2);
});

it('disabled fixed recall leaves the normal first-eight rule unchanged', async () => {
    const { live, summary }=recallFixture(10);
    const output=await expandAndFormat([scored(live[0])],'c',[],undefined,1,{
        readOnly:true,recentRecall:{hours:0,maxTokens:500}
    });
    for (const n of [...live.slice(0,8),summary]) expect(output.split(n.content)).toHaveLength(2);
    for (const n of live.slice(8)) expect(output).not.toContain(n.content);
    expect(output).not.toContain(RECENT_RECALL_HEADER.trim());
});

it('a short summary-free box entirely covered by fixed recall does not consume ordinary capacity', async () => {
    const {live,reserve}=recallFixture(3,{pin:true,summary:false});
    const output=await expandAndFormat([scored(live[0])],'c',[],undefined,1,{
        readOnly:true,recentRecall:resolveRecentMemoryRecall(),reserveResults:[scored(reserve,.2)]
    });
    for (const n of [...live,reserve]) expect(output.split(n.content)).toHaveLength(2);
    expect(output.split('事件盒：b')).toHaveLength(2);
});

it('a short box over fixed budget is still expanded by a pinned ordinary hit', async () => {
    const {live,summary,reserve}=recallFixture(4,{pin:true,long:true});
    let ids:string[]=[];
    const output=await expandAndFormat([scored(live[0])],'c',[],undefined,1,{
        readOnly:true,recentRecall:{hours:48,maxTokens:500},reserveResults:[scored(reserve,.2)],onInjectedIds:v=>ids=v
    });
    expect(output).not.toContain(RECENT_RECALL_HEADER.trim());
    for(const n of [...live,summary]) {
        expect(output.split(n.content)).toHaveLength(2);
        expect(ids).toContain(n.id);
    }
    expect(output).not.toContain(reserve.content);
});

it('a cached independent hit whose live node is now in a selected box does not duplicate or lose its full box', async () => {
    const {live,summary,reserve}=recallFixture(4);
    const staleHit={...live[0],eventBoxId:undefined};
    const output=await expandAndFormat([scored(staleHit),scored(live[1])],'c',[],undefined,1,{
        readOnly:true,recentRecall:resolveRecentMemoryRecall(),reserveResults:[scored(reserve,.2)]
    });
    for(const n of [...live,summary,reserve]) expect(output.split(n.content)).toHaveLength(2);
    expect(output.split('事件盒：b')).toHaveLength(2);
});

describe('pinned-memory hits are not a reason to skip their whole event box', () => {
    it.each([0,48] as const)('keeps a short box when only its pinned member is vector-hit (fixed=%i)', async hours => {
        const {live,summary,reserve,foreign}=recallFixture(4,{pin:true,long:true});
        let ids:string[]=[];
        const output=await expandAndFormat([scored(live[0]),scored(reserve,.2)],'c',[],undefined,1,{
            readOnly:true,recentRecall:{hours,maxTokens:500},onInjectedIds:v=>ids=v
        });
        for(const n of [...live,summary]) {
            expect(output.split(n.content)).toHaveLength(2);
            expect(ids).toContain(n.id);
        }
        expect(output).not.toContain(reserve.content);
        expect(ids).not.toContain(reserve.id);
        expect(output).not.toContain(foreign.content);
        expect(ids).not.toContain(foreign.id);
    });

    it.each([0,48] as const)('a fully covered pinned-only box leaves the normal slot open (fixed=%i)', async hours => {
        const {live,reserve}=recallFixture(1,{pin:true,summary:false});
        // A clean no-other-body box, not a dangling reference to foreign test data.
        const b=box('b',{liveMemoryIds:[live[0].id]});
        vi.spyOn(EventBoxDB,'getByCharId').mockResolvedValue([b]);
        vi.spyOn(EventBoxDB,'getById').mockResolvedValue(b);
        const output=await expandAndFormat([scored(live[0]),scored(reserve,.2)],'c',[],undefined,1,{
            readOnly:true,recentRecall:{hours,maxTokens:500}
        });
        for(const n of [...live,reserve]) expect(output.split(n.content)).toHaveLength(2);
        expect(output).not.toContain('事件盒：b');
    });

    it('fixed-enabled reserve fills a vacated slot when only a pinned node/box is covered and no fixed blocks selected', async () => {
        const {live,reserve}=recallFixture(1,{pin:true,summary:false});
        const b=box('b',{liveMemoryIds:[live[0].id]});
        vi.spyOn(EventBoxDB,'getByCharId').mockResolvedValue([b]);
        vi.spyOn(EventBoxDB,'getById').mockResolvedValue(b);
        const output=await expandAndFormat([scored(live[0])],'c',[],undefined,1,{
            readOnly:true,recentRecall:{hours:48,maxTokens:500},reserveResults:[scored(reserve,.2)]
        });
        expect(output).not.toContain(RECENT_RECALL_HEADER.trim());
        expect(output).toContain(reserve.content);
        expect(output.split(live[0].content)).toHaveLength(2);
    });

    it.each([0,48] as const)('pinned summary itself is shown once; a vector hit on it still expands other live members (fixed=%i)', async hours => {
        const {live,summary,reserve}=recallFixture(3,{long:true});
        summary.pinnedUntil=Date.now()+hour;
        // Make box too large for fixed budget, guaranteeing this test exercises the ordinary path.
        const output=await expandAndFormat([scored(summary),scored(reserve,.2)],'c',[],undefined,1,{
            readOnly:true,recentRecall:{hours,maxTokens:500}
        });
        for(const n of [...live,summary]) expect(output.split(n.content)).toHaveLength(2);
        expect(output).not.toContain(reserve.content);
    });

    it('an independent pinned node remains only in the pinned section; its ordinary slot goes to the next hit', async () => {
        const p=node('pin',0,{content:'独立便利贴【P】',createdAt:Date.now(),pinnedUntil:Date.now()+hour});
        const other=node('ordinary',500,{content:'普通召回【O】',createdAt:Date.now()-500*hour});
        vi.spyOn(MemoryNodeDB,'getByCharId').mockResolvedValue([p,other]);
        const output=await expandAndFormat([scored(p),scored(other,.2)],'c',[],undefined,1,{
            readOnly:true,recentRecall:{hours:0,maxTokens:500}
        });
        expect(output.split(p.content)).toHaveLength(2);
        expect(output.split(other.content)).toHaveLength(2);
    });
});

it('a disabled-fixed stale vector hit on a now-pinned box member still loads its current box', async () => {
    const {live,summary}=recallFixture(3,{pin:true});
    const output=await expandAndFormat([scored({...live[0],eventBoxId:undefined})],'c',[],undefined,1,{
        readOnly:true,recentRecall:{hours:0,maxTokens:500}
    });
    for(const n of [...live,summary]) expect(output.split(n.content)).toHaveLength(2);
});

it('reads only unexpired live pins when both the recent window and embeddings are off',async()=>{
 const now=Date.now();
 vi.spyOn(MemoryNodeDB,'getByCharId').mockResolvedValue([
    node('pin',0,{pinnedUntil:now+hour,content:'仍然置顶'}),
    node('expired',0,{pinnedUntil:now-1,content:'已过期内容'}),
    node('archived',0,{archived:true,pinnedUntil:now+hour,content:'已压缩原文'}),
    node('other',0,{content:'非固定内容'})
 ]);
 const c={id:'c',memoryPalaceEnabled:true,memoryPalaceInjection:'',recentMemoryRecall:{...resolveRecentMemoryRecall(),hours:0 as const}};
 await injectMemoryPalace(c,[]);
 expect(c.memoryPalaceInjection).toContain('仍然置顶');
 expect(c.memoryPalaceInjection).not.toMatch(/已过期内容|已压缩原文|非固定内容/);
});
