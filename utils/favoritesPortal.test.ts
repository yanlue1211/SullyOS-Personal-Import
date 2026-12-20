// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FavoritesPortal from '../components/chat/VoiceFavoritesPortal';
import type { ContentFavorite } from './contentFavorites';
import type { VoiceFavorite } from './voiceFavorites';

const mocks = vi.hoisted(() => ({ content: vi.fn(), voices: vi.fn(), audio: vi.fn(), confirm: vi.fn(), remove: vi.fn(), save: vi.fn() }));
vi.mock('./contentFavorites', () => ({
    CONTENT_FAVORITES_CHANGED_EVENT: 'content-changed',
    listContentFavorites: mocks.content,
    resolveContentFavorite: async (favorite: ContentFavorite) => {
        if (favorite.kind === 'image') return { favorite, imageUrl: null };
        return { favorite, message: favorite.snapshot || { type: 'text', content: '旧版原话' }, sourceAvailable: true };
    },
}));
vi.mock('./voiceFavorites', () => ({
    VOICE_FAVORITES_CHANGED_EVENT: 'voices-changed',
    listVoiceFavorites: mocks.voices,
    getVoiceFavoriteBlob: mocks.audio,
    removeVoiceFavoriteById: mocks.remove,
    voiceFavoriteSourceLabel: (source: string) => source === 'call' ? '通话' : '见面',
}));
vi.mock('../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({requestConfirm: mocks.confirm}) }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: mocks.save }));

const base = { charId: 'private-a', charName: '小星', sourceTimestamp: 100, favoritedAt: 100 };
const chat: ContentFavorite = {
    ...base, id: 'chat-a', kind: 'chat', messageId: 10,
    snapshot: { type: 'text', role: 'assistant', content: '看星星的约定', timestamp: 100 },
};
const voice: VoiceFavorite = {
    ...base, id: 'voice-a', source: 'call', sourceKey: 'private-source', sourceTimestamp: 200,
    originalText: '今晚看星星', spokenText: 'Meet at midnight', translation: '今晚见',
};
const other = { ...voice, id: 'voice-b', charId: 'private-b', source: 'date' as const, originalText: '明天看星星', spokenText: '', translation: '' };
let host: HTMLDivElement, root: Root;
const jump = vi.fn();
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    mocks.content.mockResolvedValue([chat, { ...base, id: 'photo', kind: 'image', references: [] }]);
    mocks.voices.mockResolvedValue([voice, other]);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});
const render = () => act(async () => { root.render(React.createElement(FavoritesPortal, { inline: true, onClose: vi.fn(), onJumpToMessage: jump })); });
const click = (selector: string) => act(async () => { host.querySelector<HTMLButtonElement>(selector)!.click(); });
const search = () => click('[aria-label="搜索收藏"]');
const rows = () => [...host.querySelectorAll('article')].map(item => item.textContent);
const query = (value: string) => act(async () => {
    const input = host.querySelector('input[type=search]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
});
const choose = (value: string) => act(async () => {
    const select = host.querySelector('select')!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
});

it('关键词混排聊天和语音，译文、朗读文本、来源也可搜索，播放前不读取音频', async () => {
    await render();
    await search();
    await query('星星');
    expect(rows()).toEqual(['今晚看星星', '明天看星星', '看星星的约定'].map(text => expect.stringContaining(text)));
    await click('article:last-child button');
    expect(jump).toHaveBeenCalledWith('private-a', 10);
    await query('今晚见');
    expect(rows()).toHaveLength(1);
    await query('  ＭＥＥＴ   AT ');
    expect(rows()[0]).toContain('Meet at midnight');
    await query('通话');
    expect(rows()).toHaveLength(1);
    expect(mocks.audio).not.toHaveBeenCalled();
    mocks.audio.mockResolvedValueOnce(null);
    await click('[aria-label="播放"]');
    expect(mocks.audio.mock.calls).toEqual([['voice-a']]);
});

it('同名角色按 ID 分开，角色筛选适用于图片、聊天和语音，不上报查询或身份', async () => {
    await render();
    const options = [...host.querySelectorAll('option')];
    expect(new Set(options.map(option => option.textContent)).size).toBe(3);
    await choose('char:private-b');
    expect(rows()).toHaveLength(0);
    await click('[role=tab]:last-child');
    expect(rows()).toHaveLength(0);
    await choose('char:private-a');
    expect(rows()).toHaveLength(1);
    await search();
    await query('星星');
    expect(rows()).toHaveLength(2);
    await choose('');
    expect(rows()).toHaveLength(3);
    await click('[aria-label="关闭收藏搜索"]');
    expect(rows()).toHaveLength(1);
});

it('保留语音来源，允许查看全部命中并在筛选后回到第一页', async () => {
    mocks.voices.mockResolvedValue([voice, ...Array.from({ length: 11 }, (_, i) => ({ ...other, id: 'b' + i }))]);
    await render();
    await click('[role=tab]:nth-child(2)');
    await click('[aria-label="按语音来源筛选"] button:nth-child(3)');
    await search();
    await query('星星');
    expect(rows()).toEqual([expect.stringContaining('今晚看星星')]);
    await click('[role=tab]:first-child');
    await click('[aria-label="下一页"]');
    expect(rows()).toHaveLength(3);
    await choose('char:private-a');
    expect(rows()).toHaveLength(2);
    expect(host.querySelector('footer')?.textContent).toContain('第 1 / 1 页');
});

it('旧收藏无快照时补读原消息，群聊与同一发言人的私聊分开', async () => {
    mocks.content.mockResolvedValue([chat, { ...chat, id: 'legacy', groupId: 'g', charName: '旅行群', snapshot: undefined }]);
    await render();
    await search();
    await query('旧版原话');
    expect(rows()).toHaveLength(1);
    await choose('char:private-a');
    expect(rows()).toHaveLength(0);
    await choose('group:g');
    expect(rows()[0]).toContain('旧版原话');
    await click('article:last-child button');
    expect(jump).toHaveBeenCalledWith('private-a', 10, 'g');
});

it('联合搜索结果下载原文件，取消后可重试且不删除收藏', async () => {
    const blob = new Blob(['sample'], { type: 'audio/mpeg' });
    mocks.audio.mockResolvedValue(blob);
    mocks.save.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('downloaded');
    await render();
    await search();
    await query('今晚见');
    const download = () => act(async () => {
        [...host.querySelectorAll('article button')].find(b => b.textContent?.includes('下载音频'))!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await download();
    await download();
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[1][0].blob).toBe(blob);
    expect(mocks.save.mock.calls[1][0].fileName).toMatch(/\.mp3$/);
    expect(mocks.remove).not.toHaveBeenCalled();
});

it('两次选择取消收藏，只有确认的一次删除当前命中的语音', async () => {
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render();
    await search();
    await query('今晚见');
    await click('[aria-label="取消收藏"]');
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(1);
    await click('[aria-label="取消收藏"]');
    expect(mocks.remove.mock.calls).toEqual([['voice-a']]);
    expect(rows()).toHaveLength(0);
});
