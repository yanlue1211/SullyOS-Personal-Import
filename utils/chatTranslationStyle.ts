export type ChatTranslationStyle = 'bubble' | 'subtitle';

export function normalizeChatTranslationStyle(value: unknown): ChatTranslationStyle {
    return value === 'subtitle' ? 'subtitle' : 'bubble';
}

export function readChatTranslationStyle(charId: string | null | undefined): ChatTranslationStyle {
    try { return normalizeChatTranslationStyle(localStorage.getItem(`chat_translate_style_${charId}`)); }
    catch { return 'bubble'; }
}

/** Preferences only: no message, voice subtitle or model-context changes. */
export function exportChatTranslationStyles(): Record<string, ChatTranslationStyle> | undefined {
    const styles: Record<string, ChatTranslationStyle> = Object.create(null);
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith('chat_translate_style_')) continue;
        const id = key.slice('chat_translate_style_'.length);
        const value = localStorage.getItem(key);
        if (id && (value === 'bubble' || value === 'subtitle')) styles[id] = value;
    }
    return Object.keys(styles).length ? styles : undefined;
}
export function importChatTranslationStyles(value: unknown): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    for (const [id, style] of Object.entries(value)) {
        if (id && (style === 'bubble' || style === 'subtitle')) localStorage.setItem(`chat_translate_style_${id}`, style);
    }
}
