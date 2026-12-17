// Repair clearly complete orphaned visual cards before chat/push splitting.
// Existing paired cards stay unchanged. Incomplete suffixes are not rendered as dialogue.
function completeRoot(body: string): boolean {
    if (!/^<(div|svg|html|section|article)\b/i.test(body)) return false;
    const tokens = /<!--[\s\S]*?-->|<\/?[a-zA-Z][\w:.-]*(?=\s|\/?>)(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
    const voids = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
    const stack: string[] = [];
    let cursor = 0;
    let token: RegExpExecArray | null;
    while ((token = tokens.exec(body)) !== null) {
        if (body.slice(cursor, token.index).includes('<')) return false;
        cursor = tokens.lastIndex;
        if (token[0].startsWith('<!--')) continue;
        const tag = token[0].match(/^<(\/?)([\w:.-]+)/);
        if (!tag) return false;
        const name = tag[2].toLowerCase();
        if (name === 'script') return false;
        if (tag[1]) {
            if (stack.pop() !== name) return false;
        } else if (!/\/\s*>$/.test(token[0]) && !voids.test(name)) {
            stack.push(name);
        }
        if (!stack.length) return cursor === body.length;
    }
    return false;
}

export function normalizeVisualCardReply(text: string): string {
    if (!/\[html\]|(?:^|\n)[ \t]*(?:<svg\b|```(?:html|svg)\b)/i.test(text)) return text;
    const tags = /\[\/?html\]/gi;
    let cursor = 0;
    let open = -1;
    let output = '';
    const bare = (plain: string): string => {
        const match = /(?:^|\n)[ \t]*(<svg\b|```(?:html|svg)[ \t]*(?:\r?\n|$))/i.exec(plain);
        if (!match) return plain;
        const start = match.index + (match[0].startsWith('\n') ? 1 : 0);
        let body = plain.slice(start).trim();
        if (body.startsWith('```')) {
            body = body.replace(/^```(?:html|svg)[ \t]*\r?\n/i, '').replace(/\r?\n[ \t]*```$/, '').trim();
        }
        return plain.slice(0, start) + (completeRoot(body) ? '[html]' + body + '[/html]' : '');
    };
    let match: RegExpExecArray | null;
    while ((match = tags.exec(text)) !== null) {
        if (match[0].toLowerCase() === '[html]') {
            if (open < 0) output += bare(text.slice(cursor, match.index));
            open = match.index;
        } else if (open >= 0) {
            output += text.slice(open, tags.lastIndex);
            cursor = tags.lastIndex;
            open = -1;
        }
    }
    if (open >= 0) {
        const body = text.slice(open + 6).trim();
        if (completeRoot(body)) output += '[html]' + body + '[/html]';
    } else {
        output += bare(text.slice(cursor));
    }
    return output;
}
