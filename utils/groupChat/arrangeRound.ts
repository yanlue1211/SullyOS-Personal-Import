import type { GroupNpc } from '../../types';
import {
    applyCallbackOps, assembleOrchestratorMessages, assembleTimeline, buildCallbackPrompt,
    buildCallbackView, buildOrchestratorSystemPrompt, buildOrchestratorTail, fallbackTimeline,
    mapCallbackOps, parseCallbackOps, parseOrchestration, timelineToActions, type MemberDraft,
} from './orchestrate';

export async function arrangeRound(input: {
    groupName: string;
    userName: string;
    drafts: MemberDraft[];
    npcs: GroupNpc[];
    history: {role:'user'|'assistant'; content:string}[];
    signal: AbortSignal;
    nameOf: (id:string) => string;
    request: (messages:{role:string;content:string}[], memberId?:string) => Promise<string>;
    notice: (text:string) => void;
}) {
    const {drafts, npcs, signal, nameOf, request, notice} = input;
    const truncated = new Set(drafts.filter(d => d.truncated).map(d => d.charId));
    let timeline = fallbackTimeline(drafts);
    try {
        signal.throwIfAborted();
        const systemPrompt = buildOrchestratorSystemPrompt({
            groupName: input.groupName, userName: input.userName, members: drafts, npcs, emojiContextStr:'',
        }) + '\n用户明确点名时，优先安排被问的角色回应。群友只发文字或独立的虚拟图片、虚拟视频，不得代替正式角色说话。';
        const tail = buildOrchestratorTail({ drafts, groupGap:'', memberStates:[] });
        const parsed = parseOrchestration(await request(assembleOrchestratorMessages({systemPrompt, history:input.history, tail})));
        if (!parsed) throw Error('编排格式无效');
        const result = assembleTimeline(drafts, parsed, npcs);
        timeline = result.timeline;
        for (const {charId, reason} of result.callbacks) {
            signal.throwIfAborted();
            try {
                const view = buildCallbackView(timeline, charId, nameOf);
                const prompt = buildCallbackPrompt({memberName:nameOf(charId), reason, timelineText:view.text});
                const raw = await request([{role:'user', content:prompt}], charId);
                const ops = parseCallbackOps(raw, view.indexMap.length);
                if (ops !== 'skip') timeline = applyCallbackOps(timeline, charId, mapCallbackOps(ops, view.indexMap, timeline.length));
            } catch {
                signal.throwIfAborted();
                notice(nameOf(charId) + ' 补答失败，保留原稿');
            }
        }
    } catch {
        signal.throwIfAborted();
        notice('编排不可用，按原顺序发送已有草稿');
    }
    signal.throwIfAborted();
    return timelineToActions(timeline, drafts, truncated);
}
