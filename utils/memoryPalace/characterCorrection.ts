import { withMemoryActivity } from './overwriteGate';
import { DB } from '../db';
import { bm25Search } from './bm25';
import { EventBoxDB, MemoryNodeDB, RoomPlateDB } from './db';
import { newEventBox } from './eventBox';
import { EVENT_BOX_LIVE_HARD_CAP } from './types';
import type { EmbeddingConfig, EventBox, MemoryNode, RemoteVectorConfig } from './types';
import { vectorizeAndStore } from './vectorStore';

export const CORRECTION_REQUEST_EVENT = 'sullyos:memory-correction-request';
const assetPrefix = (charId: string) => `memory-correction-request:${charId}:`;

type Draft = { targetId: string; content: string; oldFact?: string; currentFact?: string };
export type CorrectionRequest = Draft & {
    id: string;
    charId: string;
    learnedAt: number;
    originalContent: string;
    evidenceMessageId?: number;
    searchId?: string;
};

export const CORRECTION_GUIDE = '发现旧认知可能有误或事实后来变了时，可以先正常回复，再单独一行输出 [[SEARCH_MEMORY_FOR_CORRECTION:{"query":"要核对的旧事实"}]]。只有明确需要核对时才搜索。';

export type CorrectionSearchRecord = {
    id: string;
    query: string;
    anchorId: number;
    startedAt: number;
    status: 'searching' | 'pending' | 'unchanged' | 'missing' | 'failed' | 'confirmed' | 'rejected';
    candidates: { id: string; content: string; createdAt: number }[];
    reason?: string;
};
const searchPrefix = (charId: string) => `memory-correction-search:${charId}:`;

export function parseCorrectionSearch(text: string) {
    const visible = text.replace(/<(think|thinking|thought|心声)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|(?![\s\S]))|```[\s\S]*?(?:```|(?![\s\S]))|`[^`\n]*`|^[ \t]*>[^\n]*/gim, '');
    const match = visible.match(/^[ \t]*\[\[SEARCH_MEMORY_FOR_CORRECTION:[ \t]*(\{[^\n]*\})[ \t]*\]\][ \t]*$/im);
    let query: string | undefined;
    try {
        const value = match && JSON.parse(match[1]).query;
        if (typeof value === 'string') query = value.trim().slice(0, 160) || undefined;
    } catch { /* Ignore malformed directives. */ }
    return { query, text: text.replace(/\[\[SEARCH_MEMORY_FOR_CORRECTION:[^\n]*?(?:\]\]|$)/gim, '').trim() };
}

export async function searchCorrectionMemories(
    charId: string, query: string, embedding?: EmbeddingConfig, signal?: AbortSignal,
): Promise<CorrectionSearchRecord['candidates']> {
    const eligible = (node: MemoryNode) => node.charId === charId && node.content?.trim() && !node.isBoxSummary;
    const nodes = (await MemoryNodeDB.getByCharId(charId)).filter(eligible);
    signal?.throwIfAborted();
    let matches = bm25Search(query, nodes, 4).map(result => result.node);
    if (!matches.length && nodes.length && embedding?.baseUrl && embedding.apiKey) {
        const [{ getEmbedding }, { vectorSearch }] = await Promise.all([import('./embedding'), import('./vectorSearch')]);
        const vector = await getEmbedding(query, embedding);
        signal?.throwIfAborted();
        matches = (await vectorSearch(vector, charId, 0.5, 8)).map(result => result.node).filter(eligible).slice(0, 4);
    }
    return matches.map(({id, content, createdAt}) => ({ id, content, createdAt }));
}

export function newCorrectionSearch(charId: string, anchorId: number, query: string): CorrectionSearchRecord {
    return { id: searchPrefix(charId) + crypto.randomUUID(), anchorId, startedAt: Date.now(), query, candidates: [], status: 'searching' };
}

export async function saveCorrectionSearch(charId: string, record: CorrectionSearchRecord) {
    await DB.saveAsset(record.id, JSON.stringify(record));
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CORRECTION_REQUEST_EVENT, { detail: charId }));
}

export async function getCorrectionSearches(charId: string): Promise<CorrectionSearchRecord[]> {
    const rows = await DB.getAllAssets(searchPrefix(charId));
    return rows.flatMap(row => {
        try {
            const value = JSON.parse(row.data);
            if (value.id !== row.id || !Number.isSafeInteger(value.anchorId)) return [];
            if (value.status === 'searching' && Date.now() - value.startedAt > 10 * 60_000) {
                return [{ ...value, status: 'failed', reason: '上次核对未完成' }];
            }
            return [value];
        } catch { return []; }
    });
}

export async function resolveCorrectionSearch(request: CorrectionRequest, status: 'confirmed' | 'rejected') {
    if (!request.searchId?.startsWith(searchPrefix(request.charId))) return;
    const raw = await DB.getAsset(request.searchId);
    if (!raw) return;
    await saveCorrectionSearch(request.charId, { ...JSON.parse(raw), status });
}

export function parseCorrection(text: string): { text: string; draft?: Draft } {
    const visible = text.replace(/<(think|thinking|thought|心声)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|(?![\s\S]))|```[\s\S]*?(?:```|(?![\s\S]))|`[^`\n]*`|^[ \t]*>[^\n]*/gim, '');
    const match = visible.match(/^[ \t]*\[\[MEMORY_CORRECTION:[ \t]*(\{[^\n]*\})[ \t]*\]\][ \t]*$/im);
    const cleaned = text.replace(/\[\[MEMORY_CORRECTION:[^\n]*?\]\]/gi, '').trim();
    if (match) {
        try {
            const { targetId, content, oldFact, currentFact } = JSON.parse(match[1]);
            if (typeof targetId === 'string' && typeof content === 'string' && content.trim() && content.length <= 3000) {
                return { text: cleaned, draft: {
                    targetId, content: content.trim(),
                    oldFact: typeof oldFact === 'string' ? oldFact.trim().slice(0, 300) : undefined,
                    currentFact: typeof currentFact === 'string' ? currentFact.trim().slice(0, 300) : undefined,
                } };
            }
        } catch { /* malformed model action */ }
    }
    return { text: cleaned };
}

export async function getCorrectionRequests(charId: string): Promise<CorrectionRequest[]> {
    const rows = await DB.getAllAssets(assetPrefix(charId));
    return rows.flatMap(row => {
        try {
            const value = JSON.parse(row.data) as CorrectionRequest;
            return value.charId === charId && value.id === row.id && typeof value.content === 'string' ? [value] : [];
        } catch { return []; }
    }).sort((a, b) => a.learnedAt - b.learnedAt);
}

export async function requestMemoryCorrection(
    charId: string, draft: Draft, recalledIds: string[], learnedAt: number, signal: AbortSignal, evidenceMessageId?: number, searchId?: string, expectedContent?: string,
): Promise<boolean | undefined> {
    if (!recalledIds.includes(draft.targetId) || signal.aborted) return;
    const node = await MemoryNodeDB.getById(draft.targetId);
    if (!node || node.charId !== charId || node.content === draft.content || (expectedContent !== undefined && node.content !== expectedContent) || signal.aborted) return;
    const [pending, nodes] = await Promise.all([getCorrectionRequests(charId), MemoryNodeDB.getByCharId(charId)]);
    if (nodes.some(known => known.confirmedCorrection?.targetId === draft.targetId && known.content === draft.content)) return;
    if (pending.some(request => request.targetId === draft.targetId && request.content === draft.content) || signal.aborted) return;
    if (searchId && evidenceMessageId != null) {
        const evidence = await DB.getMessageById(evidenceMessageId);
        if (evidence?.charId !== charId || evidence.role !== 'user' || signal.aborted) return;
    }
    const id = `${assetPrefix(charId)}${crypto.randomUUID()}`;
    const request: CorrectionRequest = { ...draft, id, charId, learnedAt, originalContent: node.content, evidenceMessageId, searchId };
    await DB.saveAsset(id, JSON.stringify(request));
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CORRECTION_REQUEST_EVENT, { detail: charId }));
    return true;
}

export async function rejectMemoryCorrection(request: CorrectionRequest): Promise<void> {
    await DB.deleteAsset(request.id);
}

export async function loadCorrectionContext(request: CorrectionRequest) {
    const target = await MemoryNodeDB.getById(request.targetId);
    if (!target || target.charId !== request.charId || target.content !== request.originalContent) {
        throw new Error('原记忆已经变化，这条申请需要重新提出');
    }
    const [box, plates] = await Promise.all([
        target.eventBoxId ? EventBoxDB.getById(target.eventBoxId) : null,
        RoomPlateDB.getByCharId(request.charId),
    ]);
    const summary = box?.summaryNodeId ? await MemoryNodeDB.getById(box.summaryNodeId) : null;
    return { target, box: box ?? null, plates, summary: summary ?? null };
}

function confirmedOldFact(request: CorrectionRequest): string | undefined {
    const text = request.oldFact;
    return text && text.length >= 3 && request.originalContent.includes(text) ? text : undefined;
}

export function suggestCorrectionPlateEdits(request: CorrectionRequest, context: CorrectionContext): Record<string, string> {
    const oldFact = confirmedOldFact(request);
    const newFact = request.currentFact;
    if (!oldFact || !newFact || oldFact === newFact) return {};
    return Object.fromEntries(context.plates.flatMap(plate => plate.entries
        .filter(entry => entry.text === oldFact)
        .map(entry => [entry.id, newFact])));
}

export type CorrectionContext = Awaited<ReturnType<typeof loadCorrectionContext>>;

export function buildCorrectionPlan(
    request: CorrectionRequest,
    context: CorrectionContext,
    content: string,
    plateTexts: Record<string, string>,
) {
    const { target, box, summary } = context;
    const inherited = !!box && (box.sealed || box.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP);
    const now = Date.now();
    const destination: EventBox = (!inherited && box) || newEventBox(request.charId, box?.name || target.tags[0] || '认知更新', box?.tags || target.tags);
    const id = `mem_correction_${request.id.split(':').at(-1)}`;
    const correction: MemoryNode = {
        id, charId: request.charId, content: content.trim(), room: target.room, tags: target.tags,
        importance: target.importance, mood: target.mood, createdAt: request.learnedAt,
        lastAccessedAt: request.learnedAt, accessCount: 0, embedded: false, origin: 'system',
        eventBoxId: destination.id,
        confirmedCorrection: { targetId: target.id, originalBoxId: box?.id, evidenceMessageId: request.evidenceMessageId },
    };
    const updatedBox = {
        ...destination, updatedAt: now,
        ...(inherited ? { predecessorBoxId: box?.id } : {}),
        liveMemoryIds: [...destination.liveMemoryIds, ...(!box && !target.archived ? [target.id] : []), id],
        archivedMemoryIds: [...destination.archivedMemoryIds, ...(!box && target.archived ? [target.id] : [])],
    };
    const oldFact = confirmedOldFact(request);
    const summaryContent = oldFact && summary?.content.includes(oldFact)
        ? summary.content.replaceAll(oldFact, () => `当时以为「${oldFact}」（后来已更新）`)
        : summary?.content;
    const updatedSummary = summary && !box?.sealed && summary.id !== target.id
        ? { ...summary, content: `${summaryContent}\n\n后续认知更新（${new Date(request.learnedAt).toLocaleDateString('zh-CN')}）：${correction.content}` }
        : null;
    const plates = context.plates.flatMap(plate => {
        const entries = plate.entries.map(entry => {
            const next = plateTexts[entry.id]?.trim();
            return next && next !== entry.text ? { ...entry, text: next, updatedAt: now } : entry;
        });
        return entries.some((entry, i) => entry !== plate.entries[i])
            ? [{ ...plate, entries, updatedAt: now, version: plate.version + 1 }]
            : [];
    });
    return { updatedBox, updatedSummary, correction, plates, inherited };
}
export type CorrectionPlan = ReturnType<typeof buildCorrectionPlan>;

async function saveApprovedCorrectionUnlocked(
    request: CorrectionRequest,
    context: CorrectionContext,
    plan: CorrectionPlan,
    embedding: EmbeddingConfig | undefined,
    remote?: RemoteVectorConfig,
) {
    if (!embedding?.baseUrl || !embedding.apiKey || !embedding.model) throw new Error('请先配置记忆宫殿 Embedding API');
    if (!plan.correction.content || plan.correction.content.length > 3000) throw new Error('纠错正文需在 1–3000 字之间');
    const nodes = [plan.correction, ...(plan.updatedSummary ? [plan.updatedSummary] : [])];
    await vectorizeAndStore(nodes, embedding, remote, {
        skipDedup: true,
        commit: entries => EventBoxDB.commitCharacterCorrection(request, context, plan, entries),
    });
}

export const saveApprovedCorrection: typeof saveApprovedCorrectionUnlocked = (...args) =>
    withMemoryActivity(() => saveApprovedCorrectionUnlocked(...args));
