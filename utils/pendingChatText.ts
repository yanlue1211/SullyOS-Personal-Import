import type { Message } from '../types';

export interface PendingChatText { message: Message; savedId?: number }

/** Only the visual list consumes previews; a real persisted ID replaces its preview without duplicate bubbles. */
export function appendPendingChatText(messages: Message[], pending: PendingChatText[], charId?: string | null): Message[] {
    if (!charId || !pending.length) return messages;
    const savedIds = new Set(messages.map(message => message.id));
    const visible = pending.filter(item => item.message.charId === charId && (item.savedId === undefined || !savedIds.has(item.savedId)));
    return visible.length ? [...messages, ...visible.map(item => item.message)] : messages;
}

/** Stable visual identity only: use persisted IDs for all business actions. */
export function chatTextRenderId(id: number, identity: ReadonlyMap<number, number>): number {
    return identity.get(id) ?? id;
}
