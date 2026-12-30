import type { ChatDraft } from '../../hooks/useChatDraft';

// Keep Android's composing region and selection native. Only external edits
// (send, @ insertion, restore) should ever write back to the focused control.
export function bindGroupInput(field: HTMLTextAreaElement, draft: ChatDraft, suggest?: (query: string) => void) {
    let composing = false;
    let published = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    function sync() {
        const value = draft.read();
        if (field.value !== value) field.value = value;
        if (!suggest) return;
        clearTimeout(timer);
        if (published) {
            published = '';
            suggest('');
        }
        if (!composing && value.trim()) {
            timer = setTimeout(() => {
                if (composing || field.value !== value || draft.read() !== value) return;
                published = value;
                suggest(value);
            }, 240);
        }
    }
    function start() {
        composing = true;
        clearTimeout(timer);
        if (published) {
            published = '';
            suggest?.('');
        }
    }
    function end() {
        composing = false;
        draft.set(field.value);
        sync();
    }
    field.addEventListener('compositionstart', start);
    field.addEventListener('compositionend', end);
    const unsubscribe = draft.subscribe(sync);
    suggest?.('');
    sync();
    return () => {
        clearTimeout(timer);
        unsubscribe();
        field.removeEventListener('compositionstart', start);
        field.removeEventListener('compositionend', end);
    };
}

export function mentionQuery(text: string) {
    return text.slice(-25).match(/[@＠]([^@＠\s]{0,24})$/)?.[1].toLowerCase() ?? null;
}
