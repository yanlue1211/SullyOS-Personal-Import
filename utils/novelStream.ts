export interface NovelStreamPreview {
    body: string;
    comment: string;
    analysis: string;
    bookMeta?: { title?: string; summary?: string };
}

interface JsonString {
    value: string;
    end: number;
    complete: boolean;
}

// Decode incrementally so a literal newline or invalid escape cannot erase the preceding text.
// For value strings, tolerate an unescaped quotation mark when it is clearly not a delimiter.
function readString(raw: string, start: number, isKey: boolean): JsonString {
    let value = '';
    let end = start + 1;
    for (; end < raw.length; end++) {
        const c = raw[end];
        if (c === '"') {
            let next = end + 1;
            while (next < raw.length && /\s/.test(raw[next])) next++;
            if (isKey || next === raw.length || /[,}\]]/.test(raw[next])
                || (raw[next] === '"' && /^"[^"]+"\s*:/.test(raw.slice(next)))) {
                return { value: value.replace(/[\uD800-\uDBFF]$/, ''), end: end + 1, complete: true };
            }
            value += c;
        } else if (c === '\\') {
            if (!raw[end + 1]) break;
            const width = raw[end + 1] === 'u' ? 6 : 2;
            if (end + width > raw.length) break;
            const escape = raw.slice(end, end + width);
            try {
                value += JSON.parse('"' + escape + '"');
                end += width - 1;
            } catch {
                // Retain an unknown escape literally, without swallowing following prose.
                value += c;
            }
        } else {
            value += c;
        }
    }
    return { value: value.replace(/[\uD800-\uDBFF]$/, ''), end, complete: false };
}

function appendText(previous: string, next: string): string {
    if (!next) return previous;
    if (!previous) return next;
    return previous + '\n\n' + next;
}

/** Shared preview/final recovery. Keep duplicate fields and successive JSON objects in wire order. */
export function readNovelStreamPreview(raw: string): NovelStreamPreview {
    const preview: NovelStreamPreview = { body: '', comment: '', analysis: '' };
    const stack: string[] = [];
    let key = '';
    let expectingKey = true;
    let reaction = '';
    // Skip wrappers, not arbitrary nested objects; only known direct task fields become prose.
    let index = raw.indexOf('{');
    if (index < 0) return preview;
    for (; index < raw.length; index++) {
        const character = raw[index];
        if (!stack.length) {
            if (character === '{') {
                stack.push('');
                key = '';
                expectingKey = true;
            }
            continue;
        }
        if (character === '"') {
            const token = readString(raw, index, expectingKey);
            if (expectingKey) {
                if (!token.complete) break;
                key = token.value;
                expectingKey = false;
            } else if (stack.length === 2) {
                const object = stack[1];
                if (object === 'writer' && key === 'content') preview.body = appendText(preview.body, token.value);
                if (object === 'comment' && key === 'content') preview.comment = appendText(preview.comment, token.value);
                if (object === 'analysis' && key === 'reaction') reaction = appendText(reaction, token.value);
                if (object === 'analysis' && key === 'critique') preview.analysis = appendText(preview.analysis, token.value);
                if (object === 'bookMeta' && token.complete && (key === 'title' || key === 'summary')) {
                    (preview.bookMeta ??= {})[key] = token.value;
                }
            }
            if (!token.complete) break;
            index = token.end - 1;
            // Recover missing commas between adjacent named fields.
            if (!expectingKey && raw.slice(index + 1).match(/^\s*"[^"]+"\s*:/)) expectingKey = true;
        } else if (character === '{' || character === '[') {
            stack.push(character === '{' ? key : '');
            expectingKey = character === '{';
        } else if (character === '}' || character === ']') {
            stack.pop();
            expectingKey = false;
        } else if (character === ',') {
            expectingKey = true;
        }
    }
    if (!preview.analysis) preview.analysis = reaction;
    return preview;
}

/** A malformed or incomplete later chunk must not erase a previously readable draft.
 * Only use within one accumulated response; callers reset on a new request.
 */
export function keepNovelPreview(previous: NovelStreamPreview | null, next: NovelStreamPreview): NovelStreamPreview {
    if (!previous) return next;
    return {
        ...next,
        body: next.body.length < previous.body.length ? previous.body : next.body,
        comment: next.comment.length < previous.comment.length ? previous.comment : next.comment,
        // A completed critique may intentionally replace a reaction.
        analysis: next.analysis || previous.analysis,
        ...(previous.bookMeta || next.bookMeta ? { bookMeta: { ...previous.bookMeta, ...next.bookMeta } } : {}),
    };
}
