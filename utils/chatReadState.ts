import type { Message } from '../types';
import { isLegacyChatReplyDiagnostic } from './chatReplyDiagnostics';

export function isPrivateDialogue(message: Pick<Message, 'type' | 'groupId' | 'metadata'>): boolean {
    return !message.groupId && ['text', 'image', 'emoji', 'audio', 'voice'].includes(message.type)
        && !message.metadata?.proactiveHint
        && !['date', 'call', 'home', 'story_theater_memory'].includes(message.metadata?.source);
}

export function chatRecallNote(message: Pick<Message, 'role' | 'metadata'>): string {
    const recall = message.metadata?.chatRecall;
    if (!recall) return '';
    if (message.role === 'assistant') return '你撤回了这条消息。';
    if (recall.replied) return '对方撤回了这条消息，你此前已经看到并回复。';
    if (recall.read) return '对方撤回了这条消息，你此前已经看到原文。';
    return '对方撤回了一条消息，你此前没有看到原文。';
}

export function isUnreadRecall(message: Pick<Message, 'role' | 'metadata'>): boolean {
    return message.role === 'user' && !!message.metadata?.chatRecall && !message.metadata.chatRecall.read;
}

export function privateReadWindowMinutes(value: unknown): number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 60 ? value : 3;
}

export function projectPrivateHistory(history: Message[]): Message[] {
    const hidden = new Set(history.filter(isUnreadRecall).map(message => message.id));
    const diagnostics = new Set(history.filter(isLegacyChatReplyDiagnostic).map(message => message.id));
    if (!hidden.size && !diagnostics.size) return history;
    return history.filter(message => !diagnostics.has(message.id)).map(message => {
        if (hidden.has(message.id)) {
            return { ...message, type: 'text', content: '', replyTo: undefined,
                metadata: { chatRecall: message.metadata.chatRecall } };
        }
        return message.replyTo && (hidden.has(message.replyTo.id) || diagnostics.has(message.replyTo.id)) ? { ...message, replyTo: undefined } : message;
    });
}

export const CHAT_RECALL_GUIDE = `\n【消息撤回】
撤回记录会说明你有没有看过原文。看过的内容你仍然知道，没看过的内容不要猜。按当时的情况自然提及或略过。
你可以撤回自己的消息。另起一行写 [[撤回:上一条]]，撤回你在本轮刚发的上一条消息。要撤回此前唯一能确定的消息，另起一行写 [[撤回原文:"那条消息的完整原文"]]。撤回后可以继续正常聊天。`;

export function privatePendingMessages(history: Message[]): Message[] {
    const boundary = history.findLastIndex(message => message.role === 'assistant' &&
        isPrivateDialogue(message) && !message.metadata?.chatRecall &&
        (message.metadata?.privateReply ?? (!message.metadata?.activeMsg2 && !message.metadata?.source && !message.metadata?.awayMessage)));
    return history.slice(boundary + 1).filter(message => message.role === 'user' && isPrivateDialogue(message) &&
        !message.metadata?.privateRepliedAt && !message.metadata?.chatRecall);
}
