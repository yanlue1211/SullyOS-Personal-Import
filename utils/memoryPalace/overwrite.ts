import { parseRegroup, planRegroup, type RegroupPatch } from './overwriteRegroup';
import { readCalibrationField, writeCalibrationField } from './overwriteSnapshot';
import { withMemoryOverwrite } from './overwriteGate';
/**
 * Personal import adapter: apply an externally reviewed edit patch to existing IDs.
 * Text patches never create/remove rows. Regroup uses separate, closed snapshots.
 * Neither path reads or writes the waterline.
 * The normal JSON append importer remains unchanged.
 */
import type { CharacterProfile } from '../../types';
import { openDB } from '../db';
import { bm25Index } from './bm25Index';
import { notifyMemoryNodesChanged } from './nodeChanges';
import { ROOM_PLATES_UPDATED_EVENT, plateId, MemoryVectorDB } from './db';
import { PLATE_ROOMS } from './types';
import type { MemoryNode, EventBox, Anticipation, RoomPlate, PlateRoom, EmbeddingConfig, RemoteVectorConfig, MemoryVector } from './types';
import { getMemoryEmbeddings } from './memoryEmbeddings';
import { hasRelativeTime, hasMatchingRelativeSource } from './relativeTime';
import { lockMemoryForTurnRevision } from './pipeline';
import { readPlateJobInFlightRaw } from './roomPlateCloud';
import { exportMemoryPalace } from './export';

type TextEdit = { id: string; before: string; after: string };
type LinkedArchiveEdit = TextEdit & { palaceMemoryId: string };
type NodeEdit = TextEdit & { beforeTags: string[]; afterTags: string[] };
type BoxEdit = { id: string; beforeName: string; afterName: string; beforeTags: string[]; afterTags: string[] };
type PlateEdit = TextEdit & { room: PlateRoom };

export interface MemoryOverwritePatch {
    type: 'sully_memory_palace_edit_patch_preview';
    version: 1;
    charId: string;
    nodeEdits: NodeEdit[];
    eventBoxEdits: BoxEdit[];
    anticipationEdits: TextEdit[];
    roomPlateEdits: PlateEdit[];
    legacyEdits?: TextEdit[];
    linkedArchiveEdits?: LinkedArchiveEdit[];
    monthlyEdits?: TextEdit[];
    profileEdits?: TextEdit[];
}

export const MEMORY_OVERWRITE_COMMITTED = 'sully:memory-overwrite-committed';
export interface MemoryOverwriteDetail {
    charId: string;
    nodeEdits: TextEdit[];
    legacyEdits: TextEdit[];
    linkedArchiveEdits?: LinkedArchiveEdit[];
    monthlyEdits?: TextEdit[];
    profileEdits?: TextEdit[];
    fence?: CharacterProfile['memoryOverwriteFence'];
}
export interface MemoryOverwriteResult {
    regroup?: { added: number; removed: number; addedBoxes: number; removedBoxes: number; detached: number; restored: number };
    nodes: number; vectors: number; boxes: number; anticipations: number; plates: number; archives: number;
}
type Input = MemoryOverwritePatch & { structure?: ReturnType<typeof parseRegroup> };
function prepare(data: unknown, charId: string): Input {
    if ((data as RegroupPatch)?.type !== 'sully_memory_palace_regroup') {
        const { structure: _, ...plain } = validateMemoryOverwritePatch(data, charId) as Input;
        return plain;
    }
    const structure = parseRegroup(data, charId);
    return { type: 'sully_memory_palace_edit_patch_preview', version: 1, charId, structure,
        nodeEdits: [], eventBoxEdits: [], anticipationEdits: [], roomPlateEdits: [] };
}
type Plan = {
    regroup?: ReturnType<typeof planRegroup>;
    nodes: MemoryNode[]; boxes: EventBox[]; anticipations: Anticipation[]; plates: RoomPlate[];
    changedTexts: MemoryNode[]; originalPlates: RoomPlate[];
    character: CharacterProfile; originalCharacter: CharacterProfile; archives: number;
};

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(v => typeof v === 'string');
const nonempty = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function checkRows(rows: unknown, valid: (row: any) => boolean, key = (row: any) => row.id): void {
    if (!Array.isArray(rows) || rows.length > 10000 || rows.some(row => !row || !nonempty(row.id) || !valid(row))
        || new Set(rows.map(key)).size !== rows.length) throw new Error('校准文件存在缺失、重复或无效的条目');
}
const validTextEdit = (r: any) => nonempty(r.before) && nonempty(r.after);

export function validateMemoryOverwritePatch(data: unknown, charId: string): MemoryOverwritePatch {
    const p = data as MemoryOverwritePatch;
    if (!p || p.type !== 'sully_memory_palace_edit_patch_preview' || p.version !== 1) throw new Error('请选择原ID校准文件，而不是普通追加备份');
    if (!nonempty(charId) || p.charId !== charId) throw new Error('校准文件与当前角色ID不一致，未修改任何数据');
    checkRows(p.nodeEdits, r => validTextEdit(r) && strings(r.beforeTags) && strings(r.afterTags));
    checkRows(p.eventBoxEdits, r => nonempty(r.beforeName) && nonempty(r.afterName) && strings(r.beforeTags) && strings(r.afterTags));
    checkRows(p.anticipationEdits, validTextEdit);
    checkRows(p.roomPlateEdits, r => validTextEdit(r) && PLATE_ROOMS.includes(r.room) && r.after.length <= 90,
        r => r.room + ':' + r.id);
    checkRows(p.legacyEdits ?? [], validTextEdit);
    checkRows(p.linkedArchiveEdits ?? [], r => validTextEdit(r) && nonempty(r.palaceMemoryId));
    if ((p.linkedArchiveEdits ?? []).some(e => p.legacyEdits?.some(l => l.id === e.id))) {
        throw new Error('同一档案不能同时作为独立档案与关联档案校准');
    }
    checkRows(p.monthlyEdits ?? [], r => validTextEdit(r) && /^\d{4}-\d{2}$/.test(r.id));
    checkRows(p.profileEdits ?? [], r => validTextEdit(r) && /^(writerPersona|selfInsights:\d+)$/.test(r.id));
    return p;
}

/** No fuzzy matching: only explicitly linked fragments and explicitly named legacy IDs. */
export function applyArchiveOverwrite(character: CharacterProfile, detail: MemoryOverwriteDetail): CharacterProfile {
    if (character.id !== detail.charId) return character;
    const linked = new Map(detail.nodeEdits.map(e => [e.id, e]));
    const legacy = new Map(detail.legacyEdits.map(e => [e.id, e]));
    const explicit = new Map((detail.linkedArchiveEdits ?? []).map(e => [e.id, e]));
    let changed = false;
    const memories = character.memories?.map(memory => {
        const edit = legacy.get(memory.id);
        const linkedEdit = memory.palaceMemoryId ? linked.get(memory.palaceMemoryId) : undefined;
        const ownEdit = explicit.get(memory.id);
        let next: string | undefined;
        if (ownEdit) {
            if (ownEdit.palaceMemoryId === memory.palaceMemoryId
                && (memory.summary === ownEdit.before || memory.summary === ownEdit.after)) next = ownEdit.after;
        } else if (memory.palaceMemoryId) {
            if (linkedEdit && (memory.summary === linkedEdit.before || memory.summary === linkedEdit.after)) next = linkedEdit.after;
        } else if (edit && (memory.summary === edit.before || memory.summary === edit.after)) next = edit.after;
        if (next === undefined || next === memory.summary) return memory;
        changed = true;
        return { ...memory, summary: next };
    });
    const result: CharacterProfile = {
        ...character, ...(changed ? { memories } : {}),
        ...(detail.fence ? { memoryOverwriteFence: detail.fence } : {}),
        memoryPalaceInjection: undefined, roomPlatesInjection: undefined,
    };
    for (const edit of detail.monthlyEdits ?? []) {
        if (result.refinedMemories?.[edit.id] === edit.before) result.refinedMemories = { ...result.refinedMemories, [edit.id]: edit.after };
    }
    for (const edit of detail.profileEdits ?? []) {
        if (readCalibrationField(result, edit.id) === edit.before) writeCalibrationField(result, edit.id, edit.after);
    }
    return result;
}

function assertLocalOnly(remote?: RemoteVectorConfig): void {
    let configured = false;
    try {
        const r = JSON.parse(localStorage.getItem('os_remote_vector_config') || '{}');
        configured = Boolean(r.enabled || r.initialized);
    } catch { throw new Error('云端向量配置无法读取，请先检查配置；未修改任何数据'); }
    if (configured || remote?.enabled || remote?.initialized) {
        throw new Error('当前版本的原ID覆盖仅支持本地向量库；检测到云端向量配置，未修改任何数据');
    }
}
function assertNoPlateJob(charId: string): void {
    if (readPlateJobInFlightRaw(charId)) throw new Error('角色仍有云端门牌整理任务，请待其正常结束后重新校准');
}

const conflict = (type: string, id: string) => new Error(type + '已变化、缺失或不属于当前角色：' + id + '；请重新导出并校准');
function requireOwned<T extends { charId: string }>(row: T | undefined, charId: string, type: string, id: string): T {
    if (!row || row.charId !== charId) throw conflict(type, id);
    return row;
}
function textState(current: string, edit: TextEdit, type: string): boolean {
    if (current === edit.after) return false;
    if (current !== edit.before) throw conflict(type, edit.id);
    return true;
}

const STORES = ['memory_nodes', 'memory_vectors', 'event_boxes', 'anticipations', 'room_plates', 'characters'];
/** Read all selected rows in one transaction. On commit, repeat the comparison inside
 * the same readwrite transaction as the writes, preserving concurrent unrelated records. */
async function transact(
    patch: Input,
    commit?: { vectors: Map<string, MemoryVector>; expected: Map<string, string>; links?: string },
): Promise<Plan> {
    const db = await openDB();
    const charId = patch.charId;
    return new Promise((resolve, reject) => {
        const tx = db.transaction(patch.structure ? [...STORES, 'memory_links'] : STORES, commit ? 'readwrite' : 'readonly');
        let plan: Plan | undefined;
        let failure: unknown;
        const get = (store: string, id: string) => tx.objectStore(store).get(id);
        const characterReq = get('characters', charId);
        const nodes = patch.nodeEdits.map(e => get('memory_nodes', e.id));
        const nodeVectors = patch.nodeEdits.map(e => get('memory_vectors', e.id));
        const archiveNodes = (patch.linkedArchiveEdits ?? []).map(e => get('memory_nodes', e.palaceMemoryId));
        const boxes = patch.eventBoxEdits.map(e => get('event_boxes', e.id));
        const ants = patch.anticipationEdits.map(e => get('anticipations', e.id));
        const rooms = [...new Set(patch.roomPlateEdits.map(e => e.room))];
        const plates = rooms.map(room => get('room_plates', plateId(charId, room)));
        // Read the current character for backlinks, plus global primary keys
        // for collision protection (a different character can own the ID).
        const g = patch.structure;
        const scope = g && {
            nodes: tx.objectStore('memory_nodes').index('charId').getAll(charId),
            boxes: tx.objectStore('event_boxes').index('charId').getAll(charId),
            newNodes: g.nodeIds.filter(id => !g.before.nodes.has(id)).map(id => get('memory_nodes', id)),
            newBoxes: g.boxIds.filter(id => !g.before.boxes.has(id)).map(id => get('event_boxes', id)),
            edges: g.nodeIds.filter(id => !g.after.nodes.has(id)).flatMap(id =>
                ['sourceId', 'targetId'].map(k => tx.objectStore('memory_links').index(k).getAll(id))),
            collisions: g.restoreLinks.map(l => get('memory_links', l.id)),
            vectors: g.nodeIds.map(id => get('memory_vectors', id)),
        };
        const structureReads = scope ? [scope.nodes, scope.boxes, ...scope.newNodes, ...scope.newBoxes, ...scope.vectors, ...scope.edges, ...scope.collisions] : [];
        const reads = [...structureReads, characterReq, ...nodes, ...nodeVectors, ...archiveNodes, ...boxes, ...ants, ...plates];
        let remaining = reads.length;
        tx.oncomplete = () => plan ? resolve(plan) : reject(new Error('未完成校准预览'));
        tx.onabort = () => reject(failure || tx.error || new Error('校准未保存，整笔已回滚'));
        tx.onerror = () => reject(failure || tx.error);
        for (const request of reads) request.onsuccess = () => {
            if (--remaining) return;
            try {
                const character = characterReq.result as CharacterProfile | undefined;
                if (!character || character.id !== charId) throw conflict('角色', charId);
                const nextNodes: MemoryNode[] = [];
                const changedTexts: MemoryNode[] = [];
                patch.nodeEdits.forEach((edit, i) => {
                    const current = requireOwned<MemoryNode>(nodes[i].result, charId, '记忆', edit.id);
                    if (nodeVectors[i].result) requireOwned<MemoryVector>(nodeVectors[i].result, charId, '记忆向量', edit.id);
                    if (current.content === edit.after && same(current.tags, edit.afterTags)) return;
                    if (current.content !== edit.before || !same(current.tags, edit.beforeTags)) throw conflict('记忆', edit.id);
                    const textChanged = current.content !== edit.after;
                    const next = { ...current, content: edit.after, tags: [...edit.afterTags] };
                    if (textChanged) {
                        next.embedded = false;
                        if (!hasRelativeTime(next.content) || !hasMatchingRelativeSource(next.content, current.content)) delete next.relativeTimeAnchor;
                        changedTexts.push(next);
                    }
                    nextNodes.push(next);
                });
                const nextBoxes: EventBox[] = [];
                patch.eventBoxEdits.forEach((edit, i) => {
                    const current = requireOwned<EventBox>(boxes[i].result, charId, '事件盒', edit.id);
                    if (current.name === edit.afterName && same(current.tags, edit.afterTags)) return;
                    if (current.name !== edit.beforeName || !same(current.tags, edit.beforeTags)) throw conflict('事件盒', edit.id);
                    nextBoxes.push({ ...current, name: edit.afterName, tags: [...edit.afterTags] });
                });
                let regroup: Plan['regroup'];
                if (g && scope) {
                    for (const req of [...scope.newNodes, ...scope.newBoxes, ...scope.vectors]) {
                        if (req.result && req.result.charId !== charId) throw conflict('重组 ID', req.result.id || req.result.memoryId);
                    }
                    const linked = new Set<string>();
                    for (const m of character.memories ?? []) if (m.palaceMemoryId) linked.add(m.palaceMemoryId);
                    regroup = planRegroup(g, { nodes: scope.nodes.result, eventBoxes: scope.boxes.result }, linked, scope.edges.flatMap(r => r.result));
                    if (regroup) {
                        if (scope.collisions.some(r => r.result)) throw new Error('恢复连接 ID 已占用');
                        if (commit && commit.links !== JSON.stringify(regroup.detached)) throw new Error('记忆连接已变化，请重新预览');
                        for (let i = 0; i < g.nodeIds.length; i++) {
                            if (!g.before.nodes.has(g.nodeIds[i]) && scope.vectors[i].result) throw conflict('已有向量', g.nodeIds[i]);
                        }
                        for (const n of regroup.changedTexts) {
                            if (linked.has(n.id)) throw conflict('摘要有关联档案', n.id);
                        }
                        nextNodes.push(...regroup.writes);
                        nextBoxes.push(...regroup.boxWrites);
                        changedTexts.push(...regroup.changedTexts);
                    }
                }
                const nextAnts: Anticipation[] = [];
                patch.anticipationEdits.forEach((edit, i) => {
                    const current = requireOwned<Anticipation>(ants[i].result, charId, '期盼', edit.id);
                    if (textState(current.content, edit, '期盼')) nextAnts.push({ ...current, content: edit.after });
                });
                const nextPlates: RoomPlate[] = [];
                rooms.forEach((room, i) => {
                    const current = requireOwned<RoomPlate>(plates[i].result, charId, '门牌', room);
                    if (current.room !== room) throw conflict('门牌', room);
                    let edited = false;
                    const now = Date.now();
                    const entries = current.entries.map(entry => {
                        const edit = patch.roomPlateEdits.find(e => e.room === room && e.id === entry.id);
                        if (!edit || !textState(entry.text, edit, '门牌条目')) return entry;
                        edited = true;
                        return { ...entry, text: edit.after, updatedAt: Math.max(now, entry.updatedAt + 1) };
                    });
                    for (const edit of patch.roomPlateEdits.filter(e => e.room === room)) {
                        if (!entries.some(entry => entry.id === edit.id)) throw conflict('门牌条目', edit.id);
                    }
                    if (edited) nextPlates.push({ ...current, entries, updatedAt: Math.max(now, current.updatedAt + 1), version: current.version + 1 });
                });
                for (const edit of patch.legacyEdits ?? []) {
                    const fragment = character.memories?.find(m => m.id === edit.id);
                    if (!fragment || fragment.palaceMemoryId) throw conflict('独立档案', edit.id);
                    textState(fragment.summary, edit, '独立档案');
                }
                // A divergent linked archive has its own exact reviewed text and link target.
                // Validate both IDs, ownership and text again inside the commit transaction.
                (patch.linkedArchiveEdits ?? []).forEach((edit, i) => {
                    requireOwned<MemoryNode>(archiveNodes[i].result, charId, '关联节点', edit.palaceMemoryId);
                    const fragment = character.memories?.find(m => m.id === edit.id);
                    if (!fragment || fragment.palaceMemoryId !== edit.palaceMemoryId) throw conflict('关联档案', edit.id);
                    textState(fragment.summary, edit, '关联档案');
                });
                // Linked archives can have been edited independently since the palace export.
                // Never replace a newer archive merely because its link ID still matches.
                for (const fragment of character.memories ?? []) {
                    const edit = fragment.palaceMemoryId
                        ? patch.nodeEdits.find(e => e.id === fragment.palaceMemoryId) : undefined;
                    if (edit && !(patch.linkedArchiveEdits ?? []).some(e => e.id === fragment.id)
                        && fragment.summary !== edit.before && fragment.summary !== edit.after) {
                        throw conflict('关联档案', fragment.id);
                    }
                }
                let derived = 0;
                for (const edit of patch.monthlyEdits ?? []) {
                    const text = character.refinedMemories?.[edit.id];
                    if (typeof text !== 'string') throw conflict('月度总结', edit.id);
                    if (textState(text, edit, '月度总结')) derived++;
                }
                for (const edit of patch.profileEdits ?? []) {
                    const text = readCalibrationField(character, edit.id);
                    if (typeof text !== 'string') throw conflict('长期资料', edit.id);
                    if (textState(text, edit, '长期资料')) derived++;
                }
                const detail = { charId, nodeEdits: patch.nodeEdits, legacyEdits: patch.legacyEdits ?? [], linkedArchiveEdits: patch.linkedArchiveEdits ?? [], monthlyEdits: patch.monthlyEdits, profileEdits: patch.profileEdits };
                const nextChar = applyArchiveOverwrite(character, detail);
                const archives = (nextChar.memories || []).filter((m, i) => m !== character.memories?.[i]).length + derived;
                if (regroup || nextNodes.length || nextBoxes.length || nextAnts.length || nextPlates.length || archives) {
                    nextChar.memoryOverwriteFence = {
                        revision: Math.max(Date.now(), (character.memoryOverwriteFence?.revision ?? 0) + 1),
                        monthlyKeys: [...new Set([...(character.memoryOverwriteFence?.monthlyKeys ?? []), ...(patch.monthlyEdits ?? []).map(e => e.id)])],
                        profileKeys: [...new Set([...(character.memoryOverwriteFence?.profileKeys ?? []), ...(patch.profileEdits ?? []).map(e => e.id)])],
                        archiveIds: [...new Set([...(character.memoryOverwriteFence?.archiveIds ?? []),
                            ...(nextChar.memories ?? []).filter((m, i) => m !== character.memories?.[i]).map(m => m.id)])],
                    };
                }
                plan = { regroup, nodes: nextNodes, boxes: nextBoxes, anticipations: nextAnts, plates: nextPlates, changedTexts, originalPlates: plates.map(p => p.result), character: nextChar, originalCharacter: character, archives };
                if (!commit) return;
                // A node that now needs a different embedding than the reviewed snapshot must not be written.
                for (const node of changedTexts) {
                    const vector = commit.vectors.get(node.id);
                    if (!vector || commit.expected.get(node.id) !== node.content) throw conflict('待向量化记忆', node.id);
                    node.embedded = true;
                    const f32 = vector.vector as Float32Array;
                    tx.objectStore('memory_vectors').put({ ...vector, vector: new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength) });
                }
                if (regroup) {
                    const edges = tx.objectStore('memory_links');
                    for (const edge of regroup.detached) edges.delete(edge.id);
                    for (const edge of g!.restoreLinks) edges.add(edge);
                    for (const id of regroup.removed) {
                        tx.objectStore('memory_nodes').delete(id);
                        tx.objectStore('memory_vectors').delete(id);
                    }
                    for (const id of regroup.removedBoxes) tx.objectStore('event_boxes').delete(id);
                }
                nextNodes.forEach(n => tx.objectStore('memory_nodes').put(n));
                nextBoxes.forEach(b => tx.objectStore('event_boxes').put(b));
                nextAnts.forEach(a => tx.objectStore('anticipations').put(a));
                nextPlates.forEach(p => tx.objectStore('room_plates').put(p));
                if (regroup || nextNodes.length || nextBoxes.length || nextAnts.length || nextPlates.length || archives) tx.objectStore('characters').put(nextChar);
            } catch (error) { failure = error; tx.abort(); }
        };
    });
}
function counts(plan: Plan): MemoryOverwriteResult {
    const g = plan.regroup;
    return { nodes: plan.nodes.length + (g?.removed.size ?? 0), vectors: plan.changedTexts.length,
        boxes: plan.boxes.length + (g?.removedBoxes.size ?? 0),
        ...(g ? { regroup: { added: g.added, removed: g.removed.size, addedBoxes: g.addedBoxes, removedBoxes: g.removedBoxes.size, detached: g.detached.length, restored: g.restored } } : {}),
        anticipations: plan.anticipations.length, plates: plan.plates.length, archives: plan.archives };
}
export async function reviewMemoryOverwrite(data: unknown, charId: string, remote?: RemoteVectorConfig): Promise<MemoryOverwriteResult> {
    const patch = prepare(data, charId);
    assertLocalOnly(remote); assertNoPlateJob(charId);
    return counts(await transact(patch));
}

async function applyMemoryOverwriteUnlocked(data: unknown, charId: string, embedding: EmbeddingConfig, remote?: RemoteVectorConfig,
    saveRecovery?: (recovery: unknown) => Promise<boolean>,
): Promise<MemoryOverwriteResult> {
    const patch = prepare(data, charId);
    assertLocalOnly(remote); assertNoPlateJob(charId);
    const release = lockMemoryForTurnRevision(charId);
    if (!release) throw new Error('角色记忆正在整理，请结束后再覆盖');
    try {
        const plan = await transact(patch);
        if (!Object.values(counts(plan)).some(Boolean)) return counts(plan);
        if (plan.regroup && !saveRecovery) throw new Error('重组前必须保存恢复文件');
        if (saveRecovery) {
            const palace = await exportMemoryPalace([{ id: charId, name: plan.character.name }], { includeVectors: true });
            // Ordinary same-ID patch format: the user can restore text without clearing data.
            const recovery = plan.regroup ? {
                ...plan.regroup.reverse,
                recoveryBackup: { palace, character: plan.originalCharacter,
                    note: '在原ID覆盖入口选择此文件可反向重组。恢复新增和正文变化的节点会重新生成向量。' },
            } : {
                ...patch,
                nodeEdits: patch.nodeEdits.filter(e => plan.nodes.some(n => n.id === e.id)).map(e => ({ ...e, before: e.after, after: e.before, beforeTags: e.afterTags, afterTags: e.beforeTags })),
                eventBoxEdits: patch.eventBoxEdits.filter(e => plan.boxes.some(b => b.id === e.id)).map(e => ({ ...e, beforeName: e.afterName, afterName: e.beforeName, beforeTags: e.afterTags, afterTags: e.beforeTags })),
                anticipationEdits: patch.anticipationEdits.filter(e => plan.anticipations.some(a => a.id === e.id)).map(e => ({ ...e, before: e.after, after: e.before })),
                roomPlateEdits: patch.roomPlateEdits.filter(e => plan.originalPlates.find(p => p.room === e.room)?.entries.find(p => p.id === e.id)?.text !== e.after).map(e => ({ ...e, before: e.after, after: e.before })),
                legacyEdits: (patch.legacyEdits ?? []).filter(e => plan.originalCharacter.memories?.find(m => m.id === e.id)?.summary !== e.after).map(e => ({ ...e, before: e.after, after: e.before })),
                // Keep unchanged explicit rows as exact text guards: otherwise reversing a palace
                // node would either reject their divergent text or auto-replace a preexisting edit.
                linkedArchiveEdits: (patch.linkedArchiveEdits ?? []).map(e => ({ ...e, before: e.after,
                    after: plan.originalCharacter.memories!.find(m => m.id === e.id)!.summary })),
                monthlyEdits: (patch.monthlyEdits ?? []).filter(e => plan.originalCharacter.refinedMemories?.[e.id] !== e.after).map(e => ({ ...e, before: e.after, after: e.before })),
                profileEdits: (patch.profileEdits ?? []).filter(e => readCalibrationField(plan.originalCharacter, e.id) !== e.after).map(e => ({ ...e, before: e.after, after: e.before })),
                recoveryBackup: { palace, character: plan.originalCharacter,
                    note: '此文件顶层是反向校准补丁，仅恢复列出的正文。仍检查原文冲突，恢复时正文变化需重建向量。不要清库；完整原始备份请另行保留。' },
            };
            if (!await saveRecovery(recovery)) throw new Error('恢复文件未确认保存，覆盖已取消，原数据未修改');
        }
        const vectors = new Map<string, MemoryVector>();
        const expected = new Map<string, string>();
        if (plan.changedTexts.length) {
            if (!embedding?.baseUrl || !embedding.apiKey || !embedding.model || !(embedding.dimensions > 0)) throw new Error('请先完整配置 Embedding API');
            const existing = await MemoryVectorDB.getAllByCharId(charId);
            const normalize = (model: string) => model.replace(/^Pro\//i, '').trim().toLowerCase();
            if (existing.some(v => (v.model && normalize(v.model) !== normalize(embedding.model)) || v.dimensions !== embedding.dimensions)) {
                throw new Error('已有向量与当前模型或维度不一致，请先核对向量配置');
            }
            const generated = await getMemoryEmbeddings(plan.changedTexts, embedding);
            if (generated.length !== plan.changedTexts.length || generated.some(v => v.length !== embedding.dimensions || !Array.from(v).every(Number.isFinite) || !Math.hypot(...v))) {
                throw new Error('向量结果不完整，原数据未修改');
            }
            plan.changedTexts.forEach((node, i) => {
                vectors.set(node.id, { memoryId: node.id, charId, vector: generated[i], dimensions: embedding.dimensions, model: embedding.model });
                expected.set(node.id, node.content);
            });
        }
        assertLocalOnly(remote); assertNoPlateJob(charId);
        const result = await transact(patch, { vectors, expected, links: JSON.stringify(plan.regroup?.detached) });
        // A successful IDB commit must never be reported as a rolled-back import
        // just because a UI/cache notification fails afterwards.
        try {
            if (patch.structure) bm25Index.drop(charId);
            else bm25Index.onNodesSaved(result.nodes);
            notifyMemoryNodesChanged(charId);
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent<MemoryOverwriteDetail>(MEMORY_OVERWRITE_COMMITTED, { detail: {
                    charId, nodeEdits: patch.nodeEdits, legacyEdits: patch.legacyEdits ?? [], linkedArchiveEdits: patch.linkedArchiveEdits ?? [], monthlyEdits: patch.monthlyEdits, profileEdits: patch.profileEdits, fence: result.character.memoryOverwriteFence,
                } }));
                if (typeof BroadcastChannel !== 'undefined') {
                    const channel = new BroadcastChannel(MEMORY_OVERWRITE_COMMITTED);
                    channel.postMessage({ charId, nodeEdits: patch.nodeEdits, legacyEdits: patch.legacyEdits ?? [], linkedArchiveEdits: patch.linkedArchiveEdits ?? [], monthlyEdits: patch.monthlyEdits, profileEdits: patch.profileEdits, fence: result.character.memoryOverwriteFence });
                    channel.close();
                }
                if (result.plates.length) window.dispatchEvent(new CustomEvent(ROOM_PLATES_UPDATED_EVENT, { detail: { charId, rooms: result.plates.map(p => p.room) } }));
            }
        } catch (notificationError) {
            bm25Index.drop(charId);
            console.warn('记忆覆盖已保存；界面通知失败，请重新打开页面', notificationError);
        }
        return counts(result);
    } finally { release(); }
}

export const applyMemoryOverwrite: typeof applyMemoryOverwriteUnlocked = (...args) =>
    withMemoryOverwrite(() => applyMemoryOverwriteUnlocked(...args));
