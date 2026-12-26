import { getLocalDateKey } from '../localDate';
/**
 * Memory Palace — 召回结果格式化（EventBox 感知）
 *
 * 输入：hybridSearch + spreadActivation 后排序好的 ScoredMemory[]
 * 输出：注入 system prompt 的 markdown 文本
 *
 * 关键规则：
 *  - 命中盒内任一活节点 → 整盒（summary + 所有活节点）作为 1 个名额
 *  - 命中独立记忆（无 eventBoxId）→ 1 个名额
 *  - 同一 box 多次命中只算 1 次（按 box id 去重）
 *  - 总名额上限 MAX_OUTPUT_ITEMS（默认 15）
 *  - 便利贴置顶不占名额
 */

import type { Anticipation, EventBox, MemoryNode, ScoredMemory } from './types';
import { ROOM_CONFIGS, getRoomLabel } from './types';
import { MemoryNodeDB, EventBoxDB } from './db';
import { recordRecallReceipt } from './recallReceipts';
import {
    effectiveNodeEventTime,
    formatMemoryNodeDate,
    resolveNodeDateRange,
} from './memoryDate';
import { memoryContentWithDates } from './relativeTime';
import type { RecentMemoryRecallConfig } from '../../types';
import { findRecentRecallCandidates, RECENT_RECALL_HEADER, selectRecentRecallItems } from './recentRecall';

const DEFAULT_MAX_OUTPUT_ITEMS = 15;
const MAX_LIVE_NODES_PER_BOX = 8; // 单盒最多展开多少条活节点（防止超大盒污染）

interface BoxRenderPart {
    id: string;
    text: string;
    eventTime: number;
}

interface BoxRender {
    id: string;
    heading: string;
    summary: BoxRenderPart | null;
    live: BoxRenderPart[];
    allLiveIds: string[];
}

interface RenderItem {
    /** 精确信号命中项在普通 score 排序前保底进入。 */
    guaranteed: boolean;
    /** 用于排序：取该 item 内最高的 finalScore */
    score: number;
    /** 用于按房间分组的代表房间 */
    room: string;
    /** 渲染好的内容文本块（不含 room 头） */
    body: string;
    /** 创建时间（用于次级排序） */
    createdAt: number;
    /** 重要性（用于次级排序） */
    importance: number;
    /** 调试日志用 */
    debugLabel: string;
    /** 实际落到 prompt 里的 memoryId 列表（事件盒会展开成 summary + 活节点） */
    sourceIds: string[];
    box?: BoxRender;
}

/**
 * 话题盒展开 + 格式化为 Markdown
 *
 * 1. 加载便利贴置顶（不占 15 条名额）
 * 2. 把 ScoredMemory 按 eventBoxId 去重分组：
 *    - 命中带 eventBoxId 的记忆 → 整盒展开（summary + 活节点）
 *    - 独立记忆 → 单条展开
 * 3. 占用 MAX_OUTPUT_ITEMS 个名额，按 score 排序后按房间渲染
 */
export async function expandAndFormat(
    results: ScoredMemory[],
    charId: string,
    anticipations: Anticipation[] = [],
    userName?: string,
    /** 注入上限。rerank 启用时传 15 + topN，让 rerank 额外召回的不被切。 */
    maxOutputItems: number = DEFAULT_MAX_OUTPUT_ITEMS,
    options?: { readOnly?: boolean; omitDates?: boolean; onInjectedIds?: (ids: string[]) => void; recentRecall?: RecentMemoryRecallConfig; reserveResults?: ScoredMemory[] },
): Promise<string> {
    const MAX_OUTPUT_ITEMS = maxOutputItems;
    const omitDates = options?.omitDates === true;
    // 0. 加载便利贴置顶记忆（pinnedUntil > now，不占 15 条名额）
    const now = Date.now();
    const allCharNodes = await MemoryNodeDB.getByCharId(charId);
    const pinnedNodes = allCharNodes.filter(n => n.pinnedUntil && n.pinnedUntil > now && !n.archived);
    const pinnedIds = new Set(pinnedNodes.map(n => n.id));

    const localNodeMap = new Map(allCharNodes.map(n => [n.id, n]));
    const fixedEnabled = !!options?.recentRecall?.hours;
    let recentItems: Array<{ key: string; item: RenderItem; text: string }> = [];
    const selectedRecentBoxes = new Map<string, EventBox>();
    let recallBoxes: EventBox[] | undefined;
    if (fixedEnabled) {
        try {
            const boxes = await EventBoxDB.getByCharId(charId);
            recallBoxes = boxes;
            const candidates = findRecentRecallCandidates(allCharNodes, boxes, charId, options!.recentRecall!.hours, now, pinnedIds);
            const rendered: typeof recentItems = [];
            for (const candidate of candidates) {
                const item = candidate.box
                    ? await buildBoxItem(candidate.box, 0, localNodeMap, now, false, omitDates, pinnedIds, true)
                    : buildStandaloneItem({ node: candidate.node!, finalScore: 0, similarity: 0, bm25Score: 0, roomScore: 0 }, localNodeMap, now, omitDates);
                if (!item) continue;
                const roomLabel = getRoomLabel(item.room as any, userName);
                rendered.push({ key: candidate.key, item, text: `**[${roomLabel}]** ${item.body}\n\n` });
            }
            recentItems = selectRecentRecallItems(rendered, options!.recentRecall!.maxTokens);
            const selectedBoxIds = new Set(recentItems.flatMap(entry => entry.item.box ? [entry.item.box.id] : []));
            for (const box of boxes) if (selectedBoxIds.has(box.id)) selectedRecentBoxes.set(box.id, box);
        } catch (error) {
            // 独立读层失败时保留原召回，不阻断聊天。
            console.warn('[RecentRecall] 本地读取失败，继续普通召回', error);
        }
    }
    const recentIds = new Set(recentItems.flatMap(entry => entry.item.sourceIds));
    if (fixedEnabled && (recentItems.length || pinnedIds.size) && options?.reserveResults?.length) {
        const existing = new Set(results.map(result => result.node.id));
        // 备用只补去重后的空位，不参与扩散、访问计数或原始排序。
        results = [...results, ...options.reserveResults.filter(result => !existing.has(result.node.id))
            .map((result, index) => ({ ...result, finalScore: -1000000 - index }))];
    }

    if (results.length === 0 && anticipations.length === 0 && pinnedNodes.length === 0 && recentItems.length === 0) return '';

    // 1. 按 eventBoxId 去重分组（同一 box 多次命中合并；保留命中里最高分作 box 分）
    //    boxItem: { boxId, topScore, hitNodeIds[] }
    const boxHits = new Map<string, { topScore: number; hitNodeIds: Set<string>; sample: ScoredMemory; guaranteed: boolean }>();
    const standaloneItems: ScoredMemory[] = [];

    const seenStandalone = new Set<string>();
    for (const original of results) {
        // 固定召回、置顶命中使用同一轮本地快照的实际归属，避免旧检索结果误认独立节点。
        const current = (fixedEnabled || pinnedIds.has(original.node.id)) ? localNodeMap.get(original.node.id) : undefined;
        const r = current ? { ...original, node: current } : original;
        if (fixedEnabled && r.node.charId !== charId) continue;
        if (r.node.archived) continue;          // 防御：理论上 archived 不会到这里

        const ebId = r.node.eventBoxId;
        // 节点重复不代表同盒其余正文已读。只过滤真正独立的重复项；
        // 盒候选要等按普通规则展开后，才知道是否有未注入的片段。
        if (!ebId && (recentIds.has(r.node.id) || pinnedIds.has(r.node.id))) continue;
        if (ebId) {
            const cur = boxHits.get(ebId);
            if (!cur) {
                boxHits.set(ebId, {
                    topScore: r.finalScore,
                    hitNodeIds: new Set([r.node.id]),
                    sample: r,
                    guaranteed: r.recallGuarantee === 'explicit_entity',
                });
            } else {
                if (r.finalScore > cur.topScore) cur.topScore = r.finalScore;
                cur.hitNodeIds.add(r.node.id);
                if (r.recallGuarantee === 'explicit_entity') cur.guaranteed = true;
            }
        } else {
            if (fixedEnabled && seenStandalone.has(r.node.id)) continue;
            seenStandalone.add(r.node.id);
            standaloneItems.push(r);
        }
    }

    // 2. 加载所有 box 的完整内容
    const renderItems: RenderItem[] = [];

    for (const [boxId, hit] of boxHits) {
        const box = selectedRecentBoxes.get(boxId) || await EventBoxDB.getById(boxId);
        const pinnedHit = [...hit.hitNodeIds].some(id => pinnedIds.has(id));
        if (!box || ((fixedEnabled || pinnedHit) && box.charId !== charId)) {
            // box 丢失 → 退化为单条命中；不能重复已写入的固定或置顶正文。
            if (!recentIds.has(hit.sample.node.id) && !pinnedIds.has(hit.sample.node.id)) {
                renderItems.push(buildStandaloneItem(hit.sample, localNodeMap, now, omitDates));
            }
            continue;
        }
        const pinnedBox = pinnedHit || (box.summaryNodeId && pinnedIds.has(box.summaryNodeId)) || box.liveMemoryIds.some(id => pinnedIds.has(id));
        const item = await buildBoxItem(box, hit.topScore, localNodeMap, now, hit.guaranteed, omitDates, pinnedIds, false, fixedEnabled || !!pinnedBox);
        if (!item) continue;
        // 先按原普通通道选择最早 8 个活节点，再按实际注入 ID 去重。
        // 不能先排除近期节点再选 8 个，那会悄悄扩大普通召回范围。
        const novel = fixedEnabled ? removeCoveredBoxParts(item, recentIds) : item;
        if (novel) renderItems.push(novel);
    }

    for (const r of standaloneItems) {
        renderItems.push(buildStandaloneItem(r, localNodeMap, now, omitDates));
    }

    // 3. 排序（finalScore 降序，同分时较新者优先）+ 截断到 MAX_OUTPUT_ITEMS
    renderItems.sort((a, b) => {
        if (a.guaranteed !== b.guaranteed) return a.guaranteed ? -1 : 1;
        if (b.score !== a.score) return b.score - a.score;
        return b.createdAt - a.createdAt;
    });
    let finalItems = renderItems.slice(0, MAX_OUTPUT_ITEMS);
    if (MAX_OUTPUT_ITEMS > 1 && finalItems.some(i => i.box)) {
        try {
            const boxes = recallBoxes ?? await EventBoxDB.getByCharId(charId);
            finalItems = await supplementContinuations(finalItems, MAX_OUTPUT_ITEMS, boxes, charId, selectedRecentBoxes, async box => {
                const local = { ...box, liveMemoryIds: box.liveMemoryIds.filter(id => localNodeMap.has(id)),
                    summaryNodeId: box.summaryNodeId && localNodeMap.has(box.summaryNodeId) ? box.summaryNodeId : null };
                const item = await buildBoxItem(local, 0, localNodeMap, now, false, omitDates, pinnedIds, false, true);
                return item && fixedEnabled ? removeCoveredBoxParts(item, recentIds) : item;
            });
        } catch (err) {
            console.warn('[MemoryPalace] 延续盒补充失败，保留原召回', err);
        }
    }
    const includedBoxes = new Set(finalItems.map(i => i.box?.id));
    const cutItems = renderItems.filter(i => i.box ? !includedBoxes.has(i.box.id) : !finalItems.includes(i));

    // 同盒两路均有正文时，按两边已选片段的并集就地展示一份完整盒块。
    // 固定预算仍在合并前按原块估算，普通补充仍消耗一个普通名额；
    // 普通候选被 cap 截断则不会被偷偷合入近期块。
    const mergedOrdinaryItems = new Set<RenderItem>();
    const recentByBox = new Map(recentItems.filter(entry => entry.item.box).map(entry => [entry.item.box!.id, entry]));
    for (const item of finalItems) {
        const entry = item.box && recentByBox.get(item.box.id);
        if (!entry) continue;
        const mergedBox = mergeBoxRender(entry.item.box!, item.box!);
        entry.item = withBoxRender(entry.item, mergedBox);
        const roomLabel = getRoomLabel(entry.item.room as any, userName);
        entry.text = `**[${roomLabel}]** ${entry.item.body}\n\n`;
        mergedOrdinaryItems.add(item);
    }

    // ── 召回回执：把这次实际注入 prompt 的 memoryId 落到 localStorage ──
    // 用途见 ./recallReceipts.ts。便利贴也算注入（用户对某条便利贴可能纠正）。
    // 截断/过期记忆不计入（cut 部分没进 prompt，pinnedIds 已经过 archived 过滤）。
    const injectedIds = [...new Set([...recentIds, ...finalItems.flatMap(item => item.sourceIds), ...pinnedIds])];
    options?.onInjectedIds?.(injectedIds);
    try {
        if (!options?.readOnly) recordRecallReceipt(charId, injectedIds);
    } catch (e) {
        console.warn('🏰 [MemoryPalace] recordRecallReceipt failed:', e);
    }

    // ─── 调试：打印最终注入 prompt 的完整列表 ─────────────
    //
    // 打开控制台展开这个 group，能看到：
    //  - 每条的 rank / score / 所属房间 / 完整文字 / 字数
    //  - 是独立记忆还是事件盒（盒子会打印 summary + 所有活节点完整内容，
    //    验证盒内成员有没有真的一起出来）
    //  - 被截断的 item 也会列出来（标 ✂️），方便判断是不是应该注入的事件盒被挤掉了
    const finalTotalChars = finalItems.reduce((s, it) => s + it.body.length, 0);
    const pinnedTotalChars = pinnedNodes.reduce((s, n) => s + n.content.length, 0);
    console.groupCollapsed(
        `🏰 [MemoryPalace] 最终注入 prompt：${finalItems.length} 条 · ${finalTotalChars} 字`
        + `（便利贴 ${pinnedNodes.length}/${pinnedTotalChars}字 | 盒子 ${boxHits.size} | 独立 ${standaloneItems.length}`
        + `${cutItems.length > 0 ? ` | ✂️ cut ${cutItems.length}` : ''}）`
    );
    if (pinnedNodes.length > 0) {
        console.groupCollapsed(`📌 便利贴置顶（不占 ${MAX_OUTPUT_ITEMS} 条名额）${pinnedNodes.length} 条 · ${pinnedTotalChars} 字`);
        for (const p of pinnedNodes) {
            const daysLeft = Math.ceil((p.pinnedUntil! - now) / (24 * 60 * 60 * 1000));
            console.log(
                `📌 [${p.room}] 剩余 ${daysLeft} 天 · ${p.content.length} 字\n${p.content}`
            );
        }
        console.groupEnd();
    }
    finalItems.forEach((it, i) => {
        const isBox = it.debugLabel.startsWith('box ');
        const scoreStr = it.score.toFixed(3);
        const chars = it.body.length;
        if (isBox) {
            // 从 boxHits 里找到具体是哪个盒子 + 命中了几条
            const boxId = it.debugLabel.slice(4).split(' ')[0];
            const hit = boxHits.get(boxId);
            const hitCount = hit?.hitNodeIds.size ?? 0;
            const meta = it.debugLabel.slice(4 + boxId.length + 1); // "(N live + summary)"
            console.log(
                `#${i + 1} [${it.room}] score=${scoreStr}`
                + ` 📦 ${boxId} ${meta} · 命中 ${hitCount} 条 · ${chars} 字\n${it.body}`
            );
        } else {
            const nodeId = it.debugLabel.slice(4); // "mem xxx" → "xxx"
            console.log(
                `#${i + 1} [${it.room}] score=${scoreStr}`
                + ` 🔹 独立 ${nodeId} · ${chars} 字\n${it.body}`
            );
        }
    });
    if (cutItems.length > 0) {
        console.groupCollapsed(`✂️ 被截断的 ${cutItems.length} 条（本轮不注入）`);
        cutItems.forEach((it, i) => {
            console.log(
                `#${MAX_OUTPUT_ITEMS + i + 1} [${it.room}] score=${it.score.toFixed(3)}`
                + ` ${it.debugLabel.startsWith('box ') ? '📦' : '🔹'} ${it.debugLabel} · ${it.body.length} 字`
            );
        });
        console.groupEnd();
    }
    console.groupEnd();

    // 4. 按房间分组渲染
    let output = `### 记忆宫殿 (Memory Palace)\n`;
    output += `以下是你脑海中浮现的相关记忆片段，它们可能影响你此刻的感受和反应：\n\n`;

    // 4a. 便利贴置顶记忆
    if (pinnedNodes.length > 0) {
        output += `📌 **便利贴（近期重要事项）**\n`;
        // 便利贴不占名额、每轮全量注入，置顶最长 30 天。没有这句分寸，「记着一件事」
        // 会退化成每段结尾都追问一遍进展、催对方快去办。同仓库里 Notion 笔记块
        // （chatPrompts 的「不要每次都提」）和用药提醒（lifeRecords 的「别反复催」）
        // 早就配了同类措辞，这里补齐。
        output += `（这些是你这几天一直记着的事。记着不等于要一直说——话赶到那儿了顺口提一句就够了，没赶到就让它待在心里；同一件事不必每次聊天都追问进展，也不必替 ta 安排什么时候去做。）\n`;
        for (const node of pinnedNodes) {
            if (omitDates) {
                output += `- ${node.content}\n`;
            } else {
                const daysLeft = Math.ceil((node.pinnedUntil! - now) / (24 * 60 * 60 * 1000));
                const pinnedBox = node.isBoxSummary && node.eventBoxId
                    ? await EventBoxDB.getById(node.eventBoxId)
                    : null;
                const dateLabel = formatMemoryNodeDate(node, now, pinnedBox, id => localNodeMap.get(id));
                const content = (node.isBoxSummary || node.summaryDateRange !== undefined)
                    ? node.content
                    : memoryContentWithDates(node);
                output += dateLabel
                    ? `- [${dateLabel}] ${content}（剩余 ${daysLeft} 天）\n`
                    : `- ${content}（剩余 ${daysLeft} 天）\n`;
            }
        }
        output += `\n`;
        console.log(`📌 [MemoryPalace] 便利贴置顶 ${pinnedNodes.length} 条`);
    }

    if (recentItems.length) output += RECENT_RECALL_HEADER + recentItems.map(entry => entry.text).join('');

    // 按房间分组（保持房间显示顺序：卧室 > 客厅 > 书房 > 用户房间 > 自我房间 > 阁楼 > 窗台）
    const byRoom = new Map<string, RenderItem[]>();
    for (const it of finalItems) {
        if (mergedOrdinaryItems.has(it)) continue;
        const arr = byRoom.get(it.room) || [];
        arr.push(it);
        byRoom.set(it.room, arr);
    }
    const roomOrder = ['bedroom', 'living_room', 'study', 'user_room', 'self_room', 'attic', 'windowsill'];
    for (const room of roomOrder) {
        const items = byRoom.get(room);
        if (!items || items.length === 0) continue;
        const roomLabel = getRoomLabel(room as any, userName);
        const roomDesc = ROOM_CONFIGS[room as keyof typeof ROOM_CONFIGS]?.description || '';
        for (const it of items) {
            output += `**[${roomLabel} · ${roomDesc}]** ${it.body}\n\n`;
        }
    }

    // 5. 窗台期盼
    const activeAnticipations = anticipations.filter(a => a.status === 'active' || a.status === 'anchor');
    if (activeAnticipations.length > 0) {
        output += `> **窗台期盼**:\n`;
        // 同便利贴：active/anchor 的期盼每轮全量注入，anchor 更是长期挂着。
        output += `> （这是你心里盼着的事，不是待办清单。它影响你的心情多过你的话头，不必每次都提起来。）\n`;
        for (const ant of activeAnticipations) {
            const label = ant.status === 'anchor' ? '🔒 锚点' : '✨ 期盼';
            output += `> - ${label}: ${ant.content}\n`;
        }
        output += `\n`;
    }

    const injected = new Set(injectedIds);
    const recalledBoxes = new Set([...finalItems, ...recentItems.map(entry => entry.item)].filter(item => item.debugLabel.startsWith('box '))
        .map(item => item.debugLabel.slice(4).split(' ')[0]));
    const confirmed = allCharNodes.filter(node => {
        const correction = node.confirmedCorrection;
        if (!correction) return false;
        const currentSourceBox = localNodeMap.get(correction.targetId)?.eventBoxId;
        return injected.has(node.id) || injected.has(correction.targetId)
            || !!(currentSourceBox && recalledBoxes.has(currentSourceBox))
            || !!(correction.originalBoxId && recalledBoxes.has(correction.originalBoxId));
    }).sort((a, b) => a.createdAt - b.createdAt);
    if (confirmed.length) {
        output += '\n### 已确认的认知更新\n以下只更新对应事实。旧记录反映当时的理解，当前情况以日期较新的确认为准。\n';
        for (const node of confirmed) {
            const target = localNodeMap.get(node.confirmedCorrection!.targetId);
            output += `- ${getLocalDateKey(new Date(node.createdAt))} · ${node.content}${target ? `（对应历史记忆：${target.content}）` : ''}\n`;
        }
        options?.onInjectedIds?.([...new Set([...injectedIds, ...confirmed.map(node => node.id)])]);
    }
    const trimmed = output.trim();
    console.log(`🏰 [MemoryPalace] 本次召回 ${finalItems.length} 条 (${boxHits.size} 个 box + ${standaloneItems.length} 条独立)，${trimmed.length} 字`);
    return trimmed;
}

// ─── 子渲染：单条独立记忆 ──────────────────────────────

function buildStandaloneItem(
    r: ScoredMemory,
    localNodeMap: Map<string, MemoryNode>,
    now: number,
    omitDates = false,
): RenderItem {
    const node = localNodeMap.get(r.node.id) || r.node;
    const isSummaryLike = Boolean(node.isBoxSummary || node.summaryDateRange !== undefined);
    const dateLabel = omitDates ? null : formatMemoryNodeDate(node, now);
    const text = (omitDates || isSummaryLike) ? node.content : memoryContentWithDates(node);
    const body = dateLabel
        ? `(${dateLabel}, 重要性: ${node.importance})\n${text}`
        : `(重要性: ${node.importance})\n${text}`;
    return {
        guaranteed: r.recallGuarantee === 'explicit_entity',
        score: r.finalScore,
        room: node.room,
        body,
        createdAt: effectiveNodeEventTime(node),
        importance: node.importance,
        debugLabel: `mem ${node.id}`,
        sourceIds: [node.id],
    };
}

// ─── 子渲染：整个 EventBox（summary + 活节点） ──────────

// 仅从原始入选盒走一步。已有配对、精确命中和新增配对不作为替换目标。
async function supplementContinuations(
    selected: RenderItem[], cap: number, boxes: EventBox[], charId: string,
    recent: ReadonlyMap<string, EventBox>, render: (box: EventBox) => Promise<RenderItem | null>,
): Promise<RenderItem[]> {
    const items = selected.slice();
    const byId = new Map(boxes.filter(b => b.charId === charId).map(b => [b.id, b]));
    const children = new Map<string, EventBox[]>();
    const parent = new Map<string, EventBox>();
    for (const box of byId.values()) {
        const prev = box.predecessorBoxId && byId.get(box.predecessorBoxId);
        if (!prev || prev.id === box.id || prev.predecessorBoxId === box.id) continue;
        parent.set(box.id, prev);
        const list = children.get(prev.id) || [];
        list.push(box);
        children.set(prev.id, list);
    }
    const seen = new Set([...recent.keys(), ...selected.flatMap(i => i.box ? [i.box.id] : [])]);
    const keep = new Set(selected.filter(i => i.guaranteed));
    const forward: [RenderItem, EventBox][] = [];
    const backward: [RenderItem, EventBox][] = [];
    for (const seed of selected) {
        if (!seed.box) continue;
        const id = seed.box.id;
        const prev = parent.get(id);
        if (prev) backward.push([seed, prev]);
        const next = children.get(id) || [];
        next.sort((a, b) => b.createdAt - a.createdAt);
        for (const child of next) forward.push([seed, child]);
    }
    const links = [...forward, ...backward];
    for (const [seed, box] of links) if (seen.has(box.id)) keep.add(seed);
    let added = 0;
    for (const [seed, box] of links) {
        if (added >= 3) break;
        const index = items.indexOf(seed);
        if (index < 0 || seen.has(box.id)) continue;
        let slot = items.length;
        if (slot >= cap) {
            do { slot--; } while (slot > index && keep.has(items[slot]));
            if (slot <= index) continue;
        }
        const item = await render(box);
        if (!item || !item.box) continue;
        const relation = box.predecessorBoxId === seed.box!.id ? '后续' : '前情';
        const name = byId.get(seed.box!.id)!.name;
        const extra = withBoxRender(item, { ...item.box, heading: item.box.heading + '（《' + name + '》的' + relation + '）' });
        items[slot] = extra;
        keep.add(extra);
        keep.add(seed);
        seen.add(box.id);
        added++;
    }
    return items;
}

async function buildBoxItem(
    box: EventBox,
    topScore: number,
    localNodeMap: Map<string, MemoryNode>,
    now: number,
    guaranteed: boolean = false,
    omitDates: boolean = false,
    excludedIds?: ReadonlySet<string>,
    preferRecent = false,
    strictMembership = preferRecent,
): Promise<RenderItem | null> {
    // 加载 summary（如有）
    let summary: MemoryNode | null = null;
    if (box.summaryNodeId) {
        const s = localNodeMap.get(box.summaryNodeId) || (await MemoryNodeDB.getById(box.summaryNodeId)) || null;
        if (s && (!strictMembership || (s.charId===box.charId && !s.archived)) && !excludedIds?.has(s.id)) summary = s;
    }
    // 加载活节点（按时间升序）
    const liveNodes: MemoryNode[] = [];
    for (const id of box.liveMemoryIds) {
        const n = localNodeMap.get(id) || (await MemoryNodeDB.getById(id));
        if (n && (!strictMembership || (n.charId===box.charId && n.eventBoxId===box.id)) && !n.archived && !excludedIds?.has(n.id)) liveNodes.push(n);
    }
    liveNodes.sort((a, b) => effectiveNodeEventTime(a) - effectiveNodeEventTime(b));

    if (!summary && liveNodes.length === 0) return null; // 空盒，跳过

    // 决定房间：summary 优先；否则用最重要的活节点的房间
    const repNode = summary || liveNodes.reduce((acc, n) => (n.importance > acc.importance ? n : acc), liveNodes[0]);
    const room = repNode.room;
    const importance = repNode.importance;
    const summaryResolved = summary ? resolveNodeDateRange(summary, box, id => localNodeMap.get(id)) : null;
    const summaryEventTs = summaryResolved && summaryResolved !== 'use_created_at' ? summaryResolved.end : undefined;
    const createdAt = summaryEventTs
        || (liveNodes.length > 0 ? effectiveNodeEventTime(liveNodes[liveNodes.length - 1]) : undefined)
        || summary?.createdAt
        || box.updatedAt;

    // 渲染：盒子标题 + summary（如有）+ 活节点条目
    const liveToShow = preferRecent ? liveNodes.slice(-MAX_LIVE_NODES_PER_BOX) : liveNodes.slice(0, MAX_LIVE_NODES_PER_BOX);
    let heading = `📦 **事件盒：${box.name}**`;
    if (box.tags.length > 0) heading += `  〈${box.tags.slice(0, 6).join(' · ')}〉`;
    const summaryPart = summary ? {
        id: summary.id,
        eventTime: effectiveNodeEventTime(summary),
        text: (() => {
            const sDate = omitDates ? null : formatMemoryNodeDate(summary, now, box, id => localNodeMap.get(id));
            return sDate ? `- [${sDate}] ${summary.content}\n` : `- ${summary.content}\n`;
        })(),
    } : null;
    const liveParts: BoxRenderPart[] = liveToShow.map(n => {
        const d = omitDates ? null : formatMemoryNodeDate(n, now);
        const content = omitDates || n.summaryDateRange !== undefined ? n.content : memoryContentWithDates(n);
        return { id: n.id, eventTime: effectiveNodeEventTime(n), text: d ? `- [${d}] ${content}\n` : `- ${content}\n` };
    });
    const boxRender = { id: box.id, heading, summary: summaryPart, live: liveParts, allLiveIds: liveNodes.map(n => n.id) };

    return {
        guaranteed,
        score: topScore,
        room,
        body: renderBoxBody(boxRender),
        createdAt,
        importance,
        debugLabel: `box ${box.id} (${liveNodes.length} live${summary ? ' + summary' : ''})`,
        sourceIds: boxSourceIds(boxRender),
        box: boxRender,
    };
}

/** Box-level metadata is only a grouping key; coverage means actual rendered text. */
function boxSourceIds(box: BoxRender): string[] {
    return [...(box.summary ? [box.summary.id] : []), ...box.live.map(part => part.id)];
}

function renderBoxBody(box: BoxRender): string {
    let body = box.heading + '\n';
    if (box.summary) body += box.summary.text;
    if (box.live.length > 0) {
        if (box.summary) body += '_新增片段_：\n';
        body += box.live.map(part => part.text).join('');
        const shown = new Set(box.live.map(part => part.id));
        const omitted = box.allLiveIds.filter(id => !shown.has(id)).length;
        if (omitted > 0) body += `（另有 ${omitted} 条同盒活节点未展示）\n`;
    }
    return body.trimEnd();
}

function withBoxRender(item: RenderItem, box: BoxRender): RenderItem {
    return { ...item, box, body: renderBoxBody(box), sourceIds: boxSourceIds(box) };
}

function removeCoveredBoxParts(item: RenderItem, coveredIds: ReadonlySet<string>): RenderItem | null {
    if (!item.box) return item;
    const box = item.box;
    const summary = box.summary && !coveredIds.has(box.summary.id) ? box.summary : null;
    const live = box.live.filter(part => !coveredIds.has(part.id));
    if (!summary && live.length === 0) return null;
    return withBoxRender(item, { ...box, summary, live });
}

function mergeBoxRender(recent: BoxRender, ordinary: BoxRender): BoxRender {
    const liveById = new Map(recent.live.map(part => [part.id, part]));
    for (const part of ordinary.live) if (!liveById.has(part.id)) liveById.set(part.id, part);
    const live = [...liveById.values()].sort((a, b) => a.eventTime - b.eventTime);
    return {
        ...recent,
        summary: recent.summary || ordinary.summary,
        live,
        allLiveIds: [...new Set([...recent.allLiveIds, ...ordinary.allLiveIds])],
    };
}
