/** Only the tagged track is spoken in bilingual calls. Keep the full track in order. */
export function collectCallSpeech(text: string): string {
    return Array.from(text.matchAll(/<[语語]音[^>]*>([\s\S]*?)<\/\s*[语語]音\s*>/g),
        match => match[1].replace(/<字幕[^>]*>[\s\S]*?<\/字幕>/g, '').trim())
        .filter(Boolean)
        .reduce((all, part) => all ? all + (/[。！？!?.,，…；;]$/.test(all) ? ' ' : '，') + part : part, '');
}
