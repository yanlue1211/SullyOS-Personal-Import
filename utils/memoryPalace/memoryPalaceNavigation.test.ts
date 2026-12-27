// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MemoryPalaceApp from '../../apps/MemoryPalaceApp';
import { MemoryNodeDB } from './db';
import type { MemoryNode } from './types';

const addToast = vi.fn();
const mockChar = {
    id: 'char_nav_test',
    name: '阿泽',
    avatar: '',
    memoryPalaceEnabled: true,
    personalityStyle: 'narrative',
};

vi.mock('../../context/OSContext', () => ({
    useOS: () => ({
        activeCharacterId: mockChar.id,
        characters: [mockChar],
        updateCharacter: vi.fn(),
        setActiveCharacterId: vi.fn(),
        closeApp: vi.fn(),
        apiPresets: [],
        userProfile: { name: '小夏' },
        memoryPalaceConfig: {
            embedding: { baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'm', dimensions: 4 },
            lightLLM: { baseUrl: '', apiKey: '', model: '' },
            rerank: { enabled: false, baseUrl: '', apiKey: '', model: '', topN: 5 },
            relativeTimeAnnotations: false,
        },
        updateMemoryPalaceConfig: vi.fn(),
        remoteVectorConfig: { enabled: false, initialized: false, supabaseUrl: '', supabaseAnonKey: '' },
        updateRemoteVectorConfig: vi.fn(),
        addToast,
        apiConfig: { baseUrl: '', apiKey: '', model: '' },
        characterGroups: [],
        groups: [],
        realtimeConfig: {},
    }),
}));

vi.mock('../../components/os/TokenImg', () => ({
    default: () => null,
}));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function makeNode(id: string, content: string, createdAt: number, extra: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id,
        charId: mockChar.id,
        content,
        room: 'bedroom',
        tags: ['旧标签'],
        importance: 7,
        mood: 'tender',
        embedded: true,
        createdAt,
        lastAccessedAt: createdAt,
        accessCount: 0,
        pinnedUntil: null,
        eventBoxId: null,
        ...extra,
    };
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

function findClickableByText(text: string): HTMLElement {
    const all = Array.from(host.querySelectorAll<HTMLElement>('*'));
    const match = all.reverse().find(el => el.textContent?.trim() === text || el.textContent?.includes(text));
    if (!match) throw new Error(`Element not found for text: ${text}`);
    return match;
}

beforeEach(() => {
    vi.clearAllMocks();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

describe('MemoryPalaceApp list scroll preservation and return sync', () => {
    it('restores scrollTop and reflects edited metadata when returning from memory detail to all memories', async () => {
        const n1 = makeNode('nav_n1', '第一条夏夜散步记忆', new Date(2026, 6, 15, 12, 0).getTime());
        const n2 = makeNode('nav_n2', '第二条海边烟花记忆', new Date(2026, 6, 1, 12, 0).getTime());
        await MemoryNodeDB.saveMany([n1, n2]);

        await act(async () => {
            root.render(React.createElement(MemoryPalaceApp));
        });

        // 从角色选择进入阿泽的宫殿概览，再打开「查看全部记忆」
        await act(async () => {
            findClickableByText('阿泽').click();
        });
        await act(async () => {
            findClickableByText('查看全部记忆').click();
        });

        const allScroll = host.querySelector<HTMLDivElement>('[data-mp-scroll-view="all"]');
        expect(allScroll).not.toBeNull();
        allScroll!.scrollTop = 420;
        act(() => {
            allScroll!.dispatchEvent(new Event('scroll'));
        });

        // 点进第二条记忆详情，确认详情使用独立滚动容器且起始为 0
        await act(async () => {
            findClickableByText('第二条海边烟花记忆').click();
        });
        const detailScroll = host.querySelector<HTMLDivElement>('[data-mp-scroll-view="memory"]');
        expect(detailScroll).not.toBeNull();
        expect(detailScroll!.scrollTop).toBe(0);

        await act(async () => { findClickableByText('删除这条记忆').click(); });
        expect(dialog()?.textContent).toContain('删除后无法恢复');
        await choose('取消');
        expect(dialog()).toBeNull();
        expect(host.textContent).toContain('第二条海边烟花记忆');

        // 编辑标签并保存（不改正文，不触发 Embedding API）
        await act(async () => {
            findClickableByText('编辑').click();
        });
        const tagInput = host.querySelector<HTMLInputElement>('input[placeholder*="标签1"]')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(tagInput, '烟花, 纪念日');
            tagInput.dispatchEvent(new Event('input', { bubbles: true }));
            tagInput.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await act(async () => {
            findClickableByText('保存修改').click();
            await new Promise(resolve => setTimeout(resolve, 30));
        });
        expect(addToast).toHaveBeenCalledWith('记忆设置已保存', 'success');

        // 左上角返回「全部记忆」：滚动位置仍为 420，且新标签立即展示在列表中
        await act(async () => {
            findClickableByText('← 返回 全部记忆').click();
        });

        const restoredScroll = host.querySelector<HTMLDivElement>('[data-mp-scroll-view="all"]');
        expect(restoredScroll).not.toBeNull();
        expect(restoredScroll!.scrollTop).toBe(420);
        expect(host.textContent).toContain('纪念日');
    });

    it('returns to palace overview with preserved scroll when opening a sticky note from overview', async () => {
        const pinned = makeNode(
            'nav_pinned',
             '便利贴里的约定事项',
            new Date(2026, 10, 10, 12, 0).getTime(),
            { pinnedUntil: Date.now() + 7 * 24 * 3600 * 1000 },
        );
        await MemoryNodeDB.saveMany([pinned]);

        await act(async () => {
            root.render(React.createElement(MemoryPalaceApp));
        });
        await act(async () => {
            findClickableByText('阿泽').click();
        });

        const palaceScroll = host.querySelector<HTMLDivElement>('[data-mp-scroll-view="palace"]');
        expect(palaceScroll).not.toBeNull();
        palaceScroll!.scrollTop = 260;
        act(() => {
            palaceScroll!.dispatchEvent(new Event('scroll'));
        });

        await act(async () => {
            findClickableByText('便利贴里的约定事项').click();
        });

        expect(host.textContent).toContain('← 返回 记忆宫殿');
        await act(async () => {
            findClickableByText('← 返回 记忆宫殿').click();
        });

        const restoredPalace = host.querySelector<HTMLDivElement>('[data-mp-scroll-view="palace"]');
        expect(restoredPalace).not.toBeNull();
        expect(restoredPalace!.scrollTop).toBe(260);
        expect(host.textContent).toContain('阿泽 的记忆宫殿');
    });
});

const dialog = () => document.querySelector('[role="dialog"]');
const choose = async (label: string) => {
    const button = [...dialog()!.querySelectorAll('button')].find(b => b.textContent === label)!;
    await act(async () => { button.click(); });
};
it('本地清空保留两步确认，第二步取消不执行清空', async () => {
    await act(async () => { root.render(React.createElement(MemoryPalaceApp)); });
    await act(async () => { host.querySelector<HTMLElement>('[title^="记忆宫殿全局配置"]')!.click(); });
    await act(async () => { findClickableByText('仅清空本地').click(); });
    expect(dialog()?.textContent).toContain('云端保留');
    await choose('继续');
    expect(dialog()?.textContent).toContain('再次确认清空');
    await choose('取消');
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain('仅清空本地');
});

it('批量删除先展示数量，取消保留勾选和正文', async () => {
    await MemoryNodeDB.saveMany([makeNode('batch-confirm', '周末出门散步', Date.now())]);
    await act(async () => { root.render(React.createElement(MemoryPalaceApp)); });
    for (const label of ['阿泽', '查看全部记忆', '选择', '全选']) {
        await act(async () => { findClickableByText(label).click(); });
    }
    const button = [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('删除 ('))!;
    expect(button.disabled).toBe(false);
    await act(async () => { button.click(); });
    expect(dialog()?.textContent).toContain('选中的 ' + button.textContent!.match(/\d+/)![0] + ' 条记忆');
    await choose('取消');
    expect(button.disabled).toBe(false);
    expect(host.textContent).toContain('周末出门散步');
});
