import type { GroupPreviewBubble } from './streamPreview';

type Bubble = GroupPreviewBubble;
type Row = { id: number; role: string; type: string; charId: string; content: string };
const same = (a: Bubble, b?: Bubble) => !!b && a.charId === b.charId && a.text === b.text;
const interval = (text: string) => Math.min(1300, 550 + text.length * 24);

// Only a matching, already visible prefix is free to commit without a second wait.
export function remainingPreview(shown: Bubble[], rows: readonly Row[], after?: number) {
    if (after == null) return shown;
    let count = 0;
    for (const row of rows) {
        if (row.id <= after || row.role !== 'assistant') continue;
        if (!shown[count] || row.type !== 'text' ||
            !same(shown[count], {charId: row.charId, text: row.content})) return [];
        count++;
    }
    return shown.slice(count);
}

export function groupBubblePace(signal: AbortSignal, publish: (rows: Bubble[]) => void) {
    let shown: Bubble[] = [];
    let queue: Bubble[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let nextAt = 0;
    let consumed = 0;
    let streaming = true;
    const advance = () => {
        timer = undefined;
        if (!streaming || signal.aborted || queue.length <= shown.length) return;
        const wait = nextAt - Date.now();
        if (wait > 0) {
            timer = setTimeout(advance, wait);
            return;
        }
        const row = queue[shown.length];
        shown = [...shown, row];
        nextAt = Date.now() + interval(row.text);
        publish(shown);
        if (queue.length > shown.length) timer = setTimeout(advance, interval(row.text));
    };
    const finish = () => {
        streaming = false;
        clearTimeout(timer);
        queue = [];
        return shown;
    };
    return {
        preview(rows: Bubble[]) {
            if (!streaming || signal.aborted) return;
            if (shown.some((row,i) => !same(row,rows[i]))) {
                shown = [];
                publish(shown);
            }
            queue = rows;
            if (timer === undefined) advance();
        },
        finish,
        async beforeBubble(charId: string, text?: string) {
            if (signal.aborted) return;
            if (shown[consumed] && text && same(shown[consumed], {charId,text})) {
                consumed++;
                return;
            }
            consumed = shown.length;
            const wait = nextAt - Date.now();
            if (wait > 0) await new Promise<void>(resolve => {
                const stop = () => {
                    clearTimeout(timeout);
                    signal.removeEventListener('abort', stop);
                    resolve();
                };
                const timeout = setTimeout(stop, wait);
                signal.addEventListener('abort', stop, { once: true });
            });
            nextAt = Date.now() + interval(text || '');
        },
        refreshed() {
            // Slow storage must not consume the entire gap between visible rows.
            nextAt = Math.max(nextAt, Date.now() + 550);
        },
    };
}
