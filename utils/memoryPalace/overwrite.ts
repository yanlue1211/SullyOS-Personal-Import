/**
 * Personal import adapter: apply an externally reviewed edit patch to existing IDs.
 * No deletions, no new nodes, no extraction, no waterline reads or writes.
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

type TextEdit = { id: string; before: string; after: string };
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
}

export const MEMORY_OVERWRITE_COMMITTED = 'sully:memory-overwrite-committed';
export interface MemoryOverwriteDetail {
    charId: string;
    nodeEdits: TextEdit[];
    legacyEdits: TextEdit[];
}
export interface MemoryOverwriteResult {
    nodes: number; vectors: number; boxes: number; anticipations: number; plates: number; archives: number;
}
type Plan = {
    nodes: MemoryNode[]; boxes: EventBox[]; anticipations: Anticipation[]; plates: RoomPlate[];
    changedTexts: MemoryNode[];
    character: CharacterProfile; archives: number;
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
    return p;
}

/** No fuzzy matching: only explicitly linked fragments and explicitly named legacy IDs. */
export function applyArchiveOverwrite(character: CharacterProfile, detail: MemoryOverwriteDetail): CharacterProfile {
    if (character.id !== detail.charId) return character;
    const linked = new Map(detail.nodeEdits.map(e => [e.id, e.after]));
    const legacy = new Map(detail.legacyEdits.map(e => [e.id, e]));
    let changed = false;
    const memories = character.memories?.map(memory => {
        const edit = legacy.get(memory.id);
        const next = memory.palaceMemoryId ? linked.get(memory.palaceMemoryId)
            : edit && (memory.summary === edit.before || memory.summary === edit.after) ? edit.after : undefined;
        if (next === undefined || next === memory.summary) return memory;
        changed = true;
        return { ...memory, summary: next };
    });
    return {
        ...character, ...(changed ? { memories } : {}),
        memoryPalaceInjection: undefined, roomPlatesInjection: undefined,
    };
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
    patch: MemoryOverwritePatch,
    commit?: { vectors: Map<string, MemoryVector>; expected: Map<string, string> },
): Promise<Plan> {
    const db = await openDB();
    const charId = patch.charId;
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORES, commit ? 'readwrite' : 'readonly');
        let plan: Plan | undefined;
        let failure: unknown;
        const get = (store: string, id: string) => tx.objectStore(store).get(id);
        const characterReq = get('characters', charId);
        const nodes = patch.nodeEdits.map(e => get('memory_nodes', e.id));
        const boxes = patch.eventBoxEdits.map(e => get('event_boxes', e.id));
        const ants = patch.anticipationEdits.map(e => get('anticipations', e.id));
        const rooms = [...new Set(patch.roomPlateEdits.map(e => e.room))];
        const plates = rooms.map(room => get('room_plates', plateId(charId, room)));
        const reads = [characterReq, ...nodes, ...boxes, ...ants, ...plates];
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
                // Linked archives can have been edited independently since the palace export.
                // Never replace a newer archive merely because its link ID still matches.
                for (const fragment of character.memories ?? []) {
                    const edit = fragment.palaceMemoryId
                        ? patch.nodeEdits.find(e => e.id === fragment.palaceMemoryId) : undefined;
                    if (edit && fragment.summary !== edit.before && fragment.summary !== edit.after) {
                        throw conflict('关联档案', fragment.id);
                    }
                }
                const detail = { charId, nodeEdits: patch.nodeEdits, legacyEdits: patch.legacyEdits ?? [] };
                const nextChar = applyArchiveOverwrite(character, detail);
                const archives = (nextChar.memories || []).filter((m, i) => m !== character.memories?.[i]).length;
                plan = { nodes: nextNodes, boxes: nextBoxes, anticipations: nextAnts, plates: nextPlates, changedTexts, character: nextChar, archives };
                if (!commit) return;
                // A node that now needs a different embedding than the reviewed snapshot must not be written.
                for (const node of changedTexts) {
                    const vector = commit.vectors.get(node.id);
                    if (!vector || commit.expected.get(node.id) !== node.content) throw conflict('待向量化记忆', node.id);
                    node.embedded = true;
                    const f32 = vector.vector as Float32Array;
                    tx.objectStore('memory_vectors').put({ ...vector, vector: new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength) });
                }
                nextNodes.forEach(n => tx.objectStore('memory_nodes').put(n));
                nextBoxes.forEach(b => tx.objectStore('event_boxes').put(b));
                nextAnts.forEach(a => tx.objectStore('anticipations').put(a));
                nextPlates.forEach(p => tx.objectStore('room_plates').put(p));
                if (nextNodes.length || nextBoxes.length || nextAnts.length || nextPlates.length || archives) tx.objectStore('characters').put(nextChar);
            } catch (error) { failure = error; tx.abort(); }
        };
    });
}
function counts(plan: Plan): MemoryOverwriteResult {
    return { nodes: plan.nodes.length, vectors: plan.changedTexts.length, boxes: plan.boxes.length,
        anticipations: plan.anticipations.length, plates: plan.plates.length, archives: plan.archives };
}
export async function reviewMemoryOverwrite(data: unknown, charId: string, remote?: RemoteVectorConfig): Promise<MemoryOverwriteResult> {
    const patch = validateMemoryOverwritePatch(data, charId);
    assertLocalOnly(remote); assertNoPlateJob(charId);
    return counts(await transact(patch));
}

export async function applyMemoryOverwrite(data: unknown, charId: string, embedding: EmbeddingConfig, remote?: RemoteVectorConfig): Promise<MemoryOverwriteResult> {
    const patch = validateMemoryOverwritePatch(data, charId);
    assertLocalOnly(remote); assertNoPlateJob(charId);
    const release = lockMemoryForTurnRevision(charId);
    if (!release) throw new Error('角色记忆正在整理，请结束后再覆盖');
    try {
        const plan = await transact(patch);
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
            if (generated.length !== plan.changedTexts.length || generated.some(v => v.length !== embedding.dimensions || !Array.from(v).every(Number.isFinite))) {
                throw new Error('向量结果不完整，原数据未修改');
            }
            plan.changedTexts.forEach((node, i) => {
                vectors.set(node.id, { memoryId: node.id, charId, vector: generated[i], dimensions: embedding.dimensions, model: embedding.model });
                expected.set(node.id, node.content);
            });
        }
        assertLocalOnly(remote); assertNoPlateJob(charId);
        const result = await transact(patch, { vectors, expected });
        bm25Index.onNodesSaved(result.nodes);
        notifyMemoryNodesChanged(charId);
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent<MemoryOverwriteDetail>(MEMORY_OVERWRITE_COMMITTED, { detail: {
                charId, nodeEdits: patch.nodeEdits, legacyEdits: patch.legacyEdits ?? [],
            } }));
            if (result.plates.length) window.dispatchEvent(new CustomEvent(ROOM_PLATES_UPDATED_EVENT, { detail: { charId, rooms: result.plates.map(p => p.room) } }));
        }
        return counts(result);
    } finally { release(); }
}
