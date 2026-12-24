import type { EventBox, MemoryNode, MemoryLink } from './types';

// Both snapshots include the complete membership of every touched box, even
// unchanged members. Never infer deletion from an ordinary palace export.
export interface RegroupSnapshot { nodes: MemoryNode[]; eventBoxes: EventBox[] }
export interface RegroupPatch {
    type: 'sully_memory_palace_regroup';
    version: 1;
    charId: string;
    before: RegroupSnapshot;
    after: RegroupSnapshot;
    restoreLinks?: MemoryLink[];
}
const text = (s: unknown) => typeof s === 'string' && !!s.trim();
const strings = (a: unknown) => Array.isArray(a) && a.every(x => typeof x === 'string');
const invalid = (why: string): never => { throw new Error('事件盒重组失败：' + why); };
const index = <T extends { id: string }>(items: T[]) => new Map(items.map(x => [x.id, x]));
const union = <T>(a: Iterable<T>, b: Iterable<T>) => [...new Set([...a, ...b])];
const members = (b: EventBox) => [...b.liveMemoryIds, ...b.archivedMemoryIds, ...(b.summaryNodeId ? [b.summaryNodeId] : [])];
function stable(row: unknown) {
    return JSON.stringify(row, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}
function comparable(n: MemoryNode) {
    const { accessCount, lastAccessedAt, embedded, digestedAt, ...rest } = n;
    return rest;
}
function snapshot(s: RegroupSnapshot, charId: string) {
    if (!Array.isArray(s?.nodes) || !Array.isArray(s.eventBoxes) || s.nodes.length > 10000 || s.eventBoxes.length > 3000)
        invalid('缺少完整的前后快照或条目过多');
    for (const r of [...s.nodes, ...s.eventBoxes]) {
        if (!r || r.charId !== charId || !text(r.id) || !strings(r.tags) || !Number.isFinite(r.createdAt)) invalid('角色或条目格式不符');
    }
    const nodes = index(s.nodes), boxes = index(s.eventBoxes);
    if (nodes.size !== s.nodes.length || boxes.size !== s.eventBoxes.length) invalid('重复 ID');
    const seen = new Set<string>();
    for (const b of boxes.values()) {
        if (!text(b.name) || !strings(b.liveMemoryIds) || !strings(b.archivedMemoryIds)
            || !(b.summaryNodeId == null || text(b.summaryNodeId))
            || !Number.isInteger(b.compressionCount) || b.compressionCount < 0 || !Number.isFinite(b.updatedAt)
            || (b.lastCompressedAt != null && !Number.isFinite(b.lastCompressedAt))
            || (b.sealed != null && typeof b.sealed !== 'boolean')
            || (b.archivedMemoryIds.length && !b.summaryNodeId)) invalid('无效事件盒 ' + b.name);
        const archived = new Set(b.archivedMemoryIds);
        for (const id of members(b)) {
            const n = nodes.get(id);
            if (!n || seen.has(id) || n.eventBoxId !== b.id || !!n.archived !== archived.has(id)
                || !!n.isBoxSummary !== (id === b.summaryNodeId)) invalid('成员、归档或摘要引用冲突 ' + b.name);
            seen.add(id);
        }
    }
    for (const n of nodes.values()) {
        if (!text(n.content) || !text(n.mood) || !Number.isFinite(n.importance) || !Number.isFinite(n.accessCount)
            || !Number.isFinite(n.lastAccessedAt) || typeof n.embedded !== 'boolean'
            || !['living_room','bedroom','study','user_room','self_room','attic','windowsill'].includes(n.room)
            || (n.archived != null && typeof n.archived !== 'boolean') || (n.isBoxSummary != null && typeof n.isBoxSummary !== 'boolean')
            || (n.eventBoxId != null && !text(n.eventBoxId)) || 'relativeTimeExport' in n
            || (!seen.has(n.id) && (n.eventBoxId || n.archived || n.isBoxSummary))) invalid('节点格式或归属错误 ' + n.id);
    }
    return { nodes, boxes };
}

export function parseRegroup(data: unknown, charId: string) {
    const patch = data as RegroupPatch;
    if (patch?.type !== 'sully_memory_palace_regroup' || patch.version !== 1 || !text(charId) || patch.charId !== charId)
        invalid('请核对重组文件和角色 ID');
    const before = snapshot(patch.before, charId), after = snapshot(patch.after, charId);
    const nodeIds = union(before.nodes.keys(), after.nodes.keys());
    const boxIds = union(before.boxes.keys(), after.boxes.keys());
    if (!boxIds.length || !nodeIds.length) invalid('空重组');
    for (const id of nodeIds) {
        const a = before.nodes.get(id), b = after.nodes.get(id);
        if (!a || !b) {
            const row = (a ?? b)!;
            if (row.confirmedCorrection || (row.origin !== 'system' && row.origin !== 'digestion'))
                invalid('不能增删聊天原文或纠错记录');
            continue;
        }
        // Reorganizing a source only changes membership. Summary edits may
        // additionally update text, tags and the source date interval.
        const allowed = { ...comparable(a), eventBoxId: b.eventBoxId, archived: b.archived };
        if (a.isBoxSummary && b.isBoxSummary) Object.assign(allowed, {
            content: b.content, tags: b.tags, summaryDateRange: b.summaryDateRange,
        });
        if (stable(allowed) !== stable(comparable(b))) invalid('不能改写原始片段或其他元数据 ' + id);
    }
    const restoreLinks = patch.restoreLinks ?? [];
    if (!Array.isArray(restoreLinks) || restoreLinks.length > 50000 || restoreLinks.some(l =>
        !l || !text(l.id) || !text(l.sourceId) || !text(l.targetId) || !text(l.type) || !Number.isFinite(l.strength)
        || ![l.sourceId, l.targetId].some(id => after.nodes.has(id) && !before.nodes.has(id)))
        || index(restoreLinks).size !== restoreLinks.length) invalid('恢复连接格式或端点错误');
    return { patch, before, after, nodeIds, boxIds, restoreLinks };
}

export function planRegroup(g: ReturnType<typeof parseRegroup>, current: RegroupSnapshot, linked: Set<string>, links: MemoryLink[] = []) {
    const nodes = index(current.nodes), boxes = index(current.eventBoxes);
    const { before, after, nodeIds, boxIds } = g;
    const matches = (s: typeof before) => nodeIds.every(id => {
        const n = nodes.get(id), expected = s.nodes.get(id);
        return n && expected ? stable(comparable(n)) === stable(comparable(expected)) : n === expected;
    }) && boxIds.every(id => stable(boxes.get(id)) === stable(s.boxes.get(id)));
    const scopedNodes = new Set(nodeIds), scopedBoxes = new Set(boxIds);
    const removed = new Set(nodeIds.filter(id => !after.nodes.has(id)));
    const removedBoxes = new Set(boxIds.filter(id => !after.boxes.has(id)));
    for (const b of current.eventBoxes) {
        if (!scopedBoxes.has(b.id) && members(b).some(id => scopedNodes.has(id))) invalid('其他盒子已引用本批节点，请重新导出');
    }
    for (const b of [...current.eventBoxes.filter(x => !scopedBoxes.has(x.id)), ...after.boxes.values()]) {
        if (b.predecessorBoxId && removedBoxes.has(b.predecessorBoxId)) invalid('仍有后续盒子关联 ' + b.name);
    }
    for (const n of current.nodes) {
        if (!scopedNodes.has(n.id) && n.eventBoxId && scopedBoxes.has(n.eventBoxId)) invalid('盒内新增了记忆，请重新导出');
        if (!removed.has(n.id) && ((n.sourceId && removed.has(n.sourceId)) ||
            (n.confirmedCorrection && removed.has(n.confirmedCorrection.targetId)))) invalid('去重项仍被其他记忆引用');
    }
    if ([...removed].some(id => linked.has(id))) invalid('去重项仍有关联档案，不能删除');
    if (matches(after)) return undefined;
    if (!matches(before)) invalid('选中的记忆或盒子已变化，请重新导出。没有覆盖新内容');
    const writes: MemoryNode[] = [], changedTexts: MemoryNode[] = [];
    for (const target of after.nodes.values()) {
        const live = nodes.get(target.id);
        if (live && stable(comparable(live)) === stable(comparable(target))) continue;
        const next = { ...target };
        if (live) {
            next.accessCount = live.accessCount;
            next.lastAccessedAt = live.lastAccessedAt;
            next.digestedAt = live.digestedAt;
            next.embedded = live.embedded;
        }
        if (!live || live.content !== next.content) {
            next.embedded = false;
            changedTexts.push(next);
        }
        writes.push(next);
    }
    const boxWrites = [...after.boxes.values()].filter(b => stable(b) !== stable(boxes.get(b.id)));
    // Links have no charId. Only detach edges with both endpoints owned
    // by this character. Never follow a file-supplied link to another role.
    const detached = [...index(links).values()].sort((a,b) => a.id.localeCompare(b.id));
    for (const edge of detached) {
        if (!nodes.has(edge.sourceId) || !nodes.has(edge.targetId)) invalid('关联连接缺失端点或跨角色');
    }
    const exists = (id: string) => scopedNodes.has(id) ? after.nodes.has(id) : nodes.has(id);
    for (const edge of g.restoreLinks) {
        if (!exists(edge.sourceId) || !exists(edge.targetId)) invalid('恢复连接的端点缺失');
    }
    const reverse: RegroupPatch = {
        ...g.patch, before: g.patch.after, restoreLinks: detached,
        after: { nodes: g.patch.before.nodes.map(n => nodes.get(n.id)!), eventBoxes: g.patch.before.eventBoxes },
    };
    return { writes, changedTexts, boxWrites, removed, removedBoxes, reverse, detached, restored: g.restoreLinks.length,
        added: writes.filter(n => !nodes.has(n.id)).length, addedBoxes: boxWrites.filter(b => !boxes.has(b.id)).length };
}
