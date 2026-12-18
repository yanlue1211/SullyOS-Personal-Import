import type { RecentMemoryRecallConfig } from '../../types';
import type { EventBox, MemoryNode } from './types';
import { isValidMemoryTimestamp, resolveNodeDateRange } from './memoryDate';

export function resolveRecentMemoryRecall(config?: Partial<RecentMemoryRecallConfig>): RecentMemoryRecallConfig {
    const hours = config?.hours;
    const budget = config?.maxTokens;
    return {
        hours: hours === 0 || hours === 24 || hours === 48 || hours === 72 ? hours : 48,
        maxTokens: typeof budget === 'number' && Number.isFinite(budget)
            ? Math.max(500, Math.min(16000, Math.floor(budget))) : 4000,
    };
}

// 与角色统计使用同一估算公式；不代表供应商实际计费 token。
export function estimateRecentRecallTokens(text: string): number {
    let ascii = 0, other = 0;
    for (const character of text) {
        if (character.codePointAt(0)! <= 127) ascii++;
        else other++;
    }
    return Math.ceil(ascii / 4 + other);
}

export const RECENT_RECALL_HEADER = '### 近期生活记忆\n这些是你近期经历过的事情，知道即可，与当前话题无关时不必主动提起。\n\n';

export function recentEventTime(node: MemoryNode, now: number, box?: EventBox, lookup?: (id: string) => MemoryNode | undefined): number | null {
    const range = resolveNodeDateRange(node, box, lookup);
    if (range === null) return null;
    const ts = range === 'use_created_at' ? node.createdAt : range.end;
    if (!isValidMemoryTimestamp(ts)) return null;
    // 提取节点的可靠日期粒度可能只有“日”，当日中午占位值可晚于当前时刻。
    if (ts > now) return new Date(ts).toDateString() === new Date(now).toDateString() ? now : null;
    return ts;
}

export type RecentRecallCandidate =
    | { key: string; latest: number; node: MemoryNode; box?: never }
    | { key: string; latest: number; box: EventBox; node?: never };

export function findRecentRecallCandidates(nodes: MemoryNode[], boxes: EventBox[], charId: string, hours: number, now: number, pinnedIds: ReadonlySet<string>): RecentRecallCandidate[] {
    if (!hours) return [];
    const cutoff = now - hours * 3600000;
    const owned = nodes.filter(node => node.charId === charId);
    const lookup = new Map(owned.map(node => [node.id, node]));
    const ownedBoxes = boxes.filter(box => box.charId === charId);
    const byBox = new Map(ownedBoxes.map(box => [box.id, box]));
    const out: RecentRecallCandidate[] = [];
    for (const box of ownedBoxes) {
        const summary = box.summaryNodeId ? lookup.get(box.summaryNodeId) : undefined;
        const live = box.liveMemoryIds.map(id => lookup.get(id)).filter((n): n is MemoryNode => !!n && !n.archived && n.eventBoxId === box.id);
        if ((!summary || summary.archived || pinnedIds.has(summary.id)) && !live.some(n => !pinnedIds.has(n.id))) continue;
        let latest = -Infinity;
        for (const node of live) latest = Math.max(latest, recentEventTime(node, now) ?? -Infinity);
        if (summary && !summary.archived) {
            latest = Math.max(latest, recentEventTime(summary, now, box, id => lookup.get(id)) ?? -Infinity);
            // 旧盒子可能缺少部分归档来源，仍可用已知真实事件日期判断是否近期。
            for (const id of box.archivedMemoryIds ?? []) {
                const node = lookup.get(id);
                if (node && node.archived && node.eventBoxId === box.id) latest = Math.max(latest, recentEventTime(node, now) ?? -Infinity);
            }
        }
        if (latest >= cutoff) out.push({ key: 'box:' + box.id, latest, box });
    }
    for (const node of owned) {
        if (node.archived || pinnedIds.has(node.id) || (node.eventBoxId && byBox.has(node.eventBoxId))) continue;
        const latest = recentEventTime(node, now);
        if (latest !== null && latest >= cutoff) out.push({ key: 'mem:' + node.id, latest, node });
    }
    return out.sort((a, b) => b.latest - a.latest || a.key.localeCompare(b.key));
}

/** 预算按最终渲染文本估算。整块超限则跳过，不截断正文。 */
export function selectRecentRecallItems<T extends { text: string }>(items: T[], maxTokens: number): T[] {
    const selected: T[] = [];
    let used = estimateRecentRecallTokens(RECENT_RECALL_HEADER);
    for (const item of items) {
        const cost = estimateRecentRecallTokens(item.text);
        if (used + cost > maxTokens) continue;
        selected.push(item);
        used += cost;
    }
    return selected;
}
