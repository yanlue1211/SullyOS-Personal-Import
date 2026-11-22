import { DB } from '../db';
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
};

export async function correctionGuide(charId: string, ids: string[]) {
    const nodes = await Promise.all(ids.map(id => MemoryNodeDB.getById(id)));
    const recalled = nodes.filter((node): node is MemoryNode => node?.charId === charId);
    return {
        ids: recalled.map(node => node.id),
        text: recalled.length ? `本轮实际召回的记忆索引。如果当前对话明确纠正了你过去的误解，或说明事实后来变了，可另起一行输出 [[MEMORY_CORRECTION:{"targetId":"实际ID","content":"第三人称记忆，交代之前的认知和今天才确认的信息","oldFact":"原记忆中那条事实的原文短句","currentFact":"纠正后的独立事实短句"}]]。只提议一条。尚存疑问可正常聊。\n${recalled.map(node => `${node.id} · ${node.content.slice(0, 100)}`).join('\n')}` : '',
    };
}

export function parseCorrection(text: string): { text: string; draft?: Draft } {
    const visible = text.replace(/<(think|thinking|thought|心声)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|```[\s\S]*?(?:```|$)|`[^`\n]*`|^[ \t]*>[^\n]*/gim, '');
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
    charId: string, draft: Draft, recalledIds: string[], learnedAt: number, signal: AbortSignal, evidenceMessageId?: number,
): Promise<void> {
    if (!recalledIds.includes(draft.targetId) || signal.aborted) return;
    const node = await MemoryNodeDB.getById(draft.targetId);
    if (!node || node.charId !== charId || node.content === draft.content || signal.aborted) return;
    const [pending, nodes] = await Promise.all([getCorrectionRequests(charId), MemoryNodeDB.getByCharId(charId)]);
    if (nodes.some(known => known.confirmedCorrection?.targetId === draft.targetId && known.content === draft.content)) return;
    if (pending.some(request => request.targetId === draft.targetId && request.content === draft.content) || signal.aborted) return;
    const id = `${assetPrefix(charId)}${crypto.randomUUID()}`;
    const request: CorrectionRequest = { ...draft, id, charId, learnedAt, originalContent: node.content, evidenceMessageId };
    await DB.saveAsset(id, JSON.stringify(request));
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CORRECTION_REQUEST_EVENT, { detail: charId }));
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

export async function saveApprovedCorrection(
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
