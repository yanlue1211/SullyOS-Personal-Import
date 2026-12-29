import type { CharacterProfile, Message } from '../types';
import { isAmsgActiveDate } from './amsgInteractionGuard';
import { DB } from './db';
import { acquireChatReply, isChatReplyActive } from './chatReplyLock';
import { isAmsgInboxDelivering } from './activeMsgRuntime';
import { getInstantChatPending } from './amsgInstantChat';
import { privatePendingMessages } from './chatReadState';
import { readResponseStatus } from '../features/personal/responseStatus/protocol';

const blocked = (charId: string) =>
    isChatReplyActive(charId) || isAmsgActiveDate(charId) || isAmsgInboxDelivering(charId) || !!getInstantChatPending(charId);

export function prepareSocialPrivateReply(charId: string, history: Message[], at: number) {
    const pending = privatePendingMessages(history).filter(message => message.timestamp <= at);
    const ids = pending.map(message => message.id);
    const allowed = pending.length > 0 && !blocked(charId);
    const prompt = allowed ? `\n【顺便回复私聊】你做这次自主活动时顺手看过此刻收到的私聊。你可以现在回复、发一张已有的已读不回卡片，或稍后再聊。待回复消息在前面的私聊里，已经分别等了 ${pending.map(message => Math.max(0, Math.floor((at - message.timestamp) / 60000))).join('、')} 分钟。未发的内容可以略过。` : '';
    return { charId, at, ids, allowed, prompt };
}

export async function commitSocialPrivateReply(
    turn: ReturnType<typeof prepareSocialPrivateReply>,
    value: unknown,
) {
    const { charId, ids, at, allowed } = turn;
    if (!ids.length || isAmsgActiveDate(charId)) return;
    await DB.markPrivateMessagesRead(charId, ids, at);
    if (!allowed || blocked(charId) || !value || typeof value !== 'object') return;
    const release = acquireChatReply(charId);
    if (!release) return;
    try {
        const reply = value as { bubbles?: unknown; status?: unknown };
        const status = readResponseStatus('', { responseStatus: reply.status });
        const bubbles = Array.isArray(reply.bubbles) ? reply.bubbles
            .filter((text): text is string => typeof text === 'string' && !!text.trim())
            .slice(0, 12).map(text => text.trim().slice(0, 2000)) : [];
        if (!bubbles.length && status?.kind !== 'read') return;
        const timestamp = Date.now();
        const rows: Omit<Message, 'id'>[] = bubbles.length
            ? bubbles.map(content => ({ charId, role: 'assistant', type: 'text', content, timestamp,
                metadata: { privateReply: true } }))
            : [{ charId, role: 'assistant', type: 'score_card', content: JSON.stringify(status), timestamp,
                metadata: { responseStatus: status } }];
        const saved = await DB.saveSocialPrivateReply(charId, ids, rows,
            () => isAmsgActiveDate(charId) || isAmsgInboxDelivering(charId) || !!getInstantChatPending(charId));
        if (!saved) return;
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('moments-history-updated', { detail: { charId } }));
    } finally {
        release();
    }
}

/** Record a phone activity only once its actual output has been saved. */
export async function recordPrivateReadFromActivity(char: CharacterProfile, occurredAt: number) {
    try {
        const { loadCharacterContextMessages } = await import('./chatContextRange');
        const history = (await loadCharacterContextMessages(char)).filter(message => message.timestamp <= occurredAt);
        await DB.markPrivateMessagesRead(char.id, privatePendingMessages(history).map(message => message.id), occurredAt);
    } catch (error) {
        console.warn('[私聊已读] 社交活动回执暂未保存', error);
    }
}
