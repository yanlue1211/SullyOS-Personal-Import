import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Journal character-page rewrite feedback', () => {
  it('silently saves the draft and reports the real rewrite operation globally', () => {
    const source = readFileSync(path.resolve(__dirname, '../apps/JournalApp.tsx'), 'utf8');
    const exchangeStart = source.indexOf('const handleExchange = async () =>');
    const archiveStart = source.indexOf('const handleArchiveDiary = async', exchangeStart);
    const exchangeSource = source.slice(exchangeStart, archiveStart);

    expect(source).toContain("const saveEntry = async (options: { silent?: boolean } = {})");
    expect(source).toContain("if (!options.silent) addToast('日记已保存', 'success')");
    expect(exchangeSource).toContain('if (!isRewrite) await saveEntry({ silent: true })');
    expect(exchangeSource).toContain('filterDiaryGenerationHistory(await loadCharacterContextMessages(selectedChar), currentEntry)');
    expect(exchangeSource).toContain('await injectMemoryPalace(diaryChar, recentMsgs');
    expect(exchangeSource).toContain('await DB.replaceGeneratedDiaryCard(updatedEntry, expected');
    expect(exchangeSource).not.toContain('syncDiaryCardToChat(updatedEntry');
    expect(exchangeSource).not.toContain('请**务必**阅读这些记录');
    expect(exchangeSource).not.toContain('saveEntry();');
    expect(exchangeSource).toContain('正在请 ${selectedChar.name} 重新写这篇日记');
    expect(exchangeSource).toContain('角色日记已重新写好 · 已同步到聊天');
    expect(exchangeSource).toContain("'重新写日记' : '交换日记'");
    expect(source).toContain('data-testid="journal-rewrite-character-page"');
    expect(source).toContain('aria-label="重新写角色日记"');
  });
});
