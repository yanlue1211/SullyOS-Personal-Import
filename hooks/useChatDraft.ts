import { useMemo, useLayoutEffect, useRef, useSyncExternalStore, type SetStateAction } from 'react';

// One store per mounted conversation. A late group send can clear its own
// draft without touching the new group's composer, even if the text matches.
function createDraft() {
    let text = '';
    const listeners = new Set<() => void>();
    return {
        read: () => text,
        hasText: () => !!text.trim(),
        set(next: SetStateAction<string>) {
            const value = typeof next === 'function' ? next(text) : next;
            if (value === text) return;
            text = value;
            listeners.forEach(notify => notify());
        },
        subscribe(notify: () => void) {
            listeners.add(notify);
            return () => { listeners.delete(notify); };
        },
    };
}

// Share group stores across app remounts. Late sends still target the same store.
const groups = new Map<string, ReturnType<typeof createDraft>>();
export function groupDraft(id: string) {
    if (!groups.has(id)) groups.set(id, createDraft());
    return groups.get(id)!;
}
export function useChatDraft(conversationId: string | null | undefined) {
    const drafts = useRef(new Map<string, ReturnType<typeof createDraft>>());
    const draft = useMemo(() => (conversationId && drafts.current.get(conversationId)) || createDraft(), [conversationId]);
    useLayoutEffect(() => {
        if (conversationId) drafts.current.set(conversationId, draft);
    }, [conversationId, draft]);
    return draft;
}

export type ChatDraft = ReturnType<typeof useChatDraft>;
const noSubscription = () => () => {};

/** Decoration previews still pass a controlled string without a draft. */
export function useChatDraftText(source: ChatDraft | string) {
    const read = typeof source === 'string' ? () => source : source.read;
    return useSyncExternalStore(typeof source === 'string' ? noSubscription : source.subscribe, read, read);
}
