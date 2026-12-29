// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import JournalApp from '../apps/JournalApp';
import { DB } from './db';
import { settleTurns } from './testSettle';
import { beginJournalExchange, isJournalWriting, mergeJournalReply } from './journalExchangeRun';
import type { DiaryEntry } from '../types';

const os = vi.hoisted(() => ({
    activeCharacterId: 'journal-a', characters: [{ id: 'journal-a', name: '甲' }, { id: 'journal-b', name: '乙' }],
    apiConfig: { apiKey: 'test', baseUrl: 'https://example.invalid', model: 'test' }, userProfile: { name: '用户' },
    theme: {}, groups: [], characterGroups: [], addToast: vi.fn(), closeApp: vi.fn(), updateCharacter: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_:unknown, messages:unknown) => messages } }));
vi.mock('./amsgStateSync', () => ({ discardAmsgPendingState: vi.fn(), markAmsgStateDirty: vi.fn() }));
vi.mock('../components/journal/JournalAppearanceEditor', () => ({default: () => null, JournalAppearanceStyle: () => null}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const entry = (id: string, charId = 'journal-a'): DiaryEntry => ({
    id, charId, date: id === 'a' ? '2026-12-07' : '2026-12-06', kind: 'exchange', isArchived: false, timestamp: 1,
    userPage: {text: '原文'+id, paperStyle:'grid', stickers:[]}, charPage: {text:'旧稿'+id, paperStyle:'plain', stickers:[]},
});
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
let answer: (result:Response) => void;
const settle = async () => { await act(settleTurns); };
const mount = async () => { await act(async () => root.render(<JournalApp />)); await settle(); };
const click = async (sel: string, index = 0) => {
    await act(async () => host.querySelectorAll<HTMLElement>(sel)[index].click());
    await settle();
};
const editor = () => host.querySelector<HTMLTextAreaElement>('textarea')!;
const entries = '.sully-journal-entry';
const rewrite = '[data-testid=journal-rewrite-character-page]';
const back = '[aria-label=返回日记列表]';
const finish = async () => {
    answer(Response.json({choices:[{message:{content:JSON.stringify({text:'新回信', paperStyle:'plain', stickers:[]})}}]}));
    await settle();
};
beforeEach(async () => {
    document.body.append(host);
    localStorage.setItem('journal_app_intro_seen_v4', '1');
    os.activeCharacterId = 'journal-a';
    os.addToast.mockClear();
    root = createRoot(host);
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { answer = resolve; })));
    await Promise.all([DB.saveDiary(entry('a')),DB.saveDiary(entry('b')), DB.saveDiary(entry('c','journal-b'))]);
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove(); vi.unstubAllGlobals();
    for (const char of os.characters) {
        for (const item of await DB.getDiariesByCharId(char.id)) {
            if (item.chatCardMessageId) await DB.deleteMessage(item.chatCardMessageId);
            await DB.deleteDiary(item.id);
        }
    }
});

it('重写中退出再打开，仍能识别正在写的那篇，完成后显示新页和唯一的聊天卡片', async () => {
    await mount(); await click(entries); await click(rewrite);
    expect(isJournalWriting('a')).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(host); await mount(); await click(entries);
    expect(host.querySelector(rewrite)).toBeNull();
    expect(beginJournalExchange('a')).toBeUndefined();
    await finish();
    expect(editor().value).toBe('新回信');
    expect(fetch).toHaveBeenCalledTimes(1);
    const stored = (await DB.getDiariesByCharId('journal-a')).find(d => d.id === 'a')!;
    expect((await DB.getMessageById(stored.chatCardMessageId!))?.content).toContain('新回信');
});

it('回信只刷新原日记，另一篇可以编辑，回列表打开原日记显示新回复', async () => {
    await mount(); await click(entries); await click(rewrite); await click(back); await click(entries,1);
    expect(editor().readOnly).toBe(false);
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(editor(),'未保存的编辑');
        editor().dispatchEvent(new Event('input',{bubbles:true}));
    });
    await finish();
    expect(editor().value).toBe('未保存的编辑');
    await click(back); await click(entries);
    expect(editor().value).toBe('新回信');
});

it('切换角色后旧回信不能换掉当前日记本', async () => {
    await mount(); await click(entries); await click(rewrite);
    os.activeCharacterId = 'journal-b'; await mount();
    await finish(); await click(entries);
    expect(editor().value).toBe('旧稿c');
    expect((await DB.getDiariesByCharId('journal-b'))[0].chatCardMessageId).toBeUndefined();
});

it('同一篇只补角色页和卡片，保留当前用户页样式；已结束的旧回调不能解锁下一次生成', () => {
    const draft = entry('d');
    const saved = {...entry('d'), chatCardMessageId: 7};
    expect(mergeJournalReply(draft, saved)?.userPage).toBe(draft.userPage);
    expect(mergeJournalReply(draft, {...saved, charId:'journal-b'})).toBe(draft);
    const first = beginJournalExchange('d')!; first();
    const second = beginJournalExchange('d')!; first();
    expect(isJournalWriting('d')).toBe(true);
    second();
});

it('重写发起前旧档已删时不创建替代日记，不发请求', async () => {
    await mount(); await click(entries);
    await DB.deleteDiary('a');
    await click(rewrite);
    expect(fetch).not.toHaveBeenCalled();
    expect(isJournalWriting('a')).toBe(false);
    expect((await DB.getDiariesByCharId('journal-a')).map(item => item.id)).toEqual(['b']);
});

it('请求失败后保留旧页，释放占用，用户可手动重试', async () => {
    await mount(); await click(entries); await click(rewrite);
    answer(new Response('繁忙', {status: 503})); await settle();
    expect(editor().value).toBe('旧稿a');
    expect(isJournalWriting('a')).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    await click(rewrite); await finish();
    expect(editor().value).toBe('新回信');
    expect(fetch).toHaveBeenCalledTimes(2);
});

it('首写交换日记离开后仍能回到原条目，其他条目不受影响', async () => {
    const initial = { ...entry('a'), charPage: undefined };
    await DB.saveDiary(initial);
    await mount(); await click(entries); await click('.sully-journal-tab', 1);
    const invite = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('查看 TA 的今日'));
    await act(async () => invite!.click()); await settle();
    expect(isJournalWriting('a')).toBe(true);
    await click(back); await finish(); await click(entries);
    expect(editor().value).toBe('新回信');
    const list = await DB.getDiariesByCharId('journal-a');
    expect(list.find(d => d.id === 'a')?.userPage).toEqual(initial.userPage);
    expect(list.find(d => d.id === 'b')).toEqual(entry('b'));
});
