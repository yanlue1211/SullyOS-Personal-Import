import { beforeEach, expect, it } from 'vitest';
import JSZip from 'jszip';
import { exportChatTranslationStyles, importChatTranslationStyles, readChatTranslationStyle } from './chatTranslationStyle';
beforeEach(() => localStorage.clear());
it('restores per-character styles through a real ZIP without including messages or other local preferences', async () => {
    localStorage.setItem('chat_translate_style_a', 'subtitle');
    localStorage.setItem('chat_translate_style_b', 'bubble');
    localStorage.setItem('chat_translate_style_bad', 'unknown');
    localStorage.setItem('private-unrelated', 'do-not-export');
    const data = { chatTranslateStyleByChar: exportChatTranslationStyles() };
    const zip = new JSZip(); zip.file('backup.json', JSON.stringify(data));
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    localStorage.setItem('chat_translate_style_a', 'bubble');
    const restored = await JSZip.loadAsync(bytes);
    const text = await restored.file('backup.json')!.async('string');
    expect(text).not.toContain('do-not-export'); expect(text).not.toContain('unknown');
    importChatTranslationStyles(JSON.parse(text).chatTranslateStyleByChar);
    expect(readChatTranslationStyle('a')).toBe('subtitle');
    expect(readChatTranslationStyle('b')).toBe('bubble');
    expect(readChatTranslationStyle('legacy')).toBe('bubble');
});
it('keeps destination styles when old or invalid backup fields are absent', () => {
    localStorage.setItem('chat_translate_style_a', 'subtitle');
    for (const data of [undefined, null, [], { a: 'invalid', b: 'subtitle' }]) importChatTranslationStyles(data);
    expect(readChatTranslationStyle('a')).toBe('subtitle');
    expect(readChatTranslationStyle('b')).toBe('subtitle');
});
