// Repair clearly complete orphaned visual cards before chat/push splitting.
// Existing paired cards stay unchanged. Incomplete suffixes are not rendered as dialogue.
function rootEnd(body: string): number {
    if (!/^<(div|svg|html|section|article)\b/i.test(body)) return -1;
    const tokens = /<!--[\s\S]*?-->|<\/?[a-zA-Z][\w:.-]*(?=\s|\/?>)(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
    const voids = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
    const stack: string[] = [];
    let cursor = 0;
    let token: RegExpExecArray | null;
    while ((token = tokens.exec(body)) !== null) {
        if (body.slice(cursor, token.index).includes('<')) return -1;
        cursor = tokens.lastIndex;
        if (token[0].startsWith('<!--')) continue;
        const tag = token[0].match(/^<(\/?)([\w:.-]+)/);
        if (!tag) return -1;
        const name = tag[2].toLowerCase();
        if (name === 'script') return -1;
        if (tag[1]) {
            if (stack.pop() !== name) return -1;
        } else if (!/\/\s*>$/.test(token[0]) && !voids.test(name)) {
            stack.push(name);
        }
        if (!stack.length) return cursor;
    }
    return -1;
}

function recoverOrphan(source: string): string {
    const body = source.trim();
    const end = rootEnd(body);
    if (end < 0) return '';
    const suffix = body.slice(end);
    // A closed root followed by a new, ordinary prose line is a trustworthy
    // boundary. Stray markup/code after it is not a second chat message.
    if (suffix.trim() && (!/^\s*\r?\n/.test(suffix) ||
        /(?:^|\n)[ \t]*(?:<|```|[{};]|(?:const|let|var|function|return)\b|[\w-]+\s*:)/i.test(suffix))) return '';
    return '[html]' + body.slice(0, end) + '[/html]' + suffix;
}

export function normalizeVisualCardReply(text: string): string {
    if (!/\[html\]|(?:^|\n)[ \t]*(?:<(?:svg|div|section|article|html|style|!doctype\s+html)\b|```(?:html|svg)\b)/i.test(text)) return text;
    const tags = /\[\/?html\]/gi;
    let cursor = 0;
    let open = -1;
    let output = '';
    const bare = (plain: string): string => {
        const match = /(?:^|\n)[ \t]*(<(?:svg|div|section|article|html|style|!doctype\s+html)\b|```(?:html|svg)[ \t]*(?:\r?\n|$))/i.exec(plain);
        if (!match) return plain;
        const start = match.index + (match[0].startsWith('\n') ? 1 : 0);
        const body = plain.slice(start).trimStart();
        if (body.startsWith('```')) {
            const inner = body.replace(/^```(?:html|svg)[ \t]*(?:\r?\n|$)/i, '');
            const close = /\r?\n[ \t]*```[ \t]*(?=\r?\n|$)/.exec(inner);
            if (close) {
                return plain.slice(0, start) + recoverOrphan(inner.slice(0, close.index)) +
                    bare(inner.slice(close.index + close[0].length));
            }
            return plain.slice(0, start) + recoverOrphan(inner);
        }
        return plain.slice(0, start) + recoverOrphan(body);
    };
    let match: RegExpExecArray | null;
    while ((match = tags.exec(text)) !== null) {
        if (match[0].toLowerCase() === '[html]') {
            if (open < 0) output += bare(text.slice(cursor, match.index));
            else {
                // A later opener inside a structurally complete existing card
                // may be literal text. Keep the original outer envelope.
                const candidate = text.slice(open + 6).trimStart();
                const end = rootEnd(candidate);
                const bodyOffset = text.indexOf(candidate, open + 6);
                if (end >= 0 && match.index < bodyOffset + end) continue;
            }
            open = match.index;
        } else if (open >= 0) {
            output += text.slice(open, tags.lastIndex);
            cursor = tags.lastIndex;
            open = -1;
        }
    }
    if (open >= 0) output += recoverOrphan(text.slice(open + 6));
    else output += bare(text.slice(cursor));
    return output;
}
