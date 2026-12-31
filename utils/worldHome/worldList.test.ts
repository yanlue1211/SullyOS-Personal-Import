// @vitest-environment jsdom
// 家园：演绎途中退回世界列表，这一轮结束后列表上的进度跟着更新。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import WorldHomeApp from '../../apps/WorldHomeApp';
import { DB } from '../db';
import { mergeRelationshipEdits, retryWorldChapter, isWorldRunning } from './engine';
import { settleTurns } from '../testSettle';


const os = vi.hoisted(() => ({ characters: [], apiConfig: {}, apiPresets: [], userProfile: { name: '小明' }, addToast: vi.fn(), closeApp: vi.fn() }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));

it('这一轮结束后列表上的进度跟着更新', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const world = { id: 'w', name: '镇', worldview: '', mode: 'light', timeMode: 'sim', clockSegs: 4, storyClock: 0, memberIds: [], npcs: [], houses: [], relationships: [], createdAt: 0, updatedAt: 0 } as any;
    await DB.saveWorld(world);
    const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
    try {
        await act(async () => root.render(createElement(WorldHomeApp))); await act(settleTurns);
        expect(host.textContent).toContain('第1天');
        await act(async () => { await DB.saveWorld({ ...world, storyClock: 8 }); window.dispatchEvent(new CustomEvent('world-episode-done', { detail: { worldId: world.id } })); }); await act(settleTurns);
        expect(host.textContent).toContain('第3天');
    } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

it('保存世界设置时只覆盖改过的关系，演绎写入的其他变化保留', () => {
    const rel = (fromId: string, toId: string, value: number, label?: string) => ({ fromId, toId, value, label });
    const before = [rel('a', 'b', 10, '朋友'), rel('b', 'a', 5), rel('a', 'c', 0)];
    const edited = [rel('a', 'b', 10, '恋人'), rel('b', 'a', 5), rel('c', 'a', 3)];
    const latest = [rel('a', 'b', 14, '朋友'), rel('b', 'a', 7), rel('a', 'c', 1), rel('b', 'c', 2)];
    expect(mergeRelationshipEdits(before, before, [])).toEqual([]);
    expect(mergeRelationshipEdits(before, edited, latest)).toEqual([
        rel('a', 'b', 14, '恋人'), rel('b', 'a', 7), rel('b', 'c', 2), rel('c', 'a', 3),
    ]);
});

it('模拟世界在第 60 轮还剩五天，第 80 轮显示单独补写入口', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const world: import('../../types').WorldProfile = { id: 'chapter-ui', name: '镇', worldview: '', mode: 'light', timeMode: 'sim', clockSegs: 4, storyClock: 60,
        memberIds: [], npcs: [], houses: [], relationships: [], createdAt: 1, updatedAt: 1 };
    await DB.saveWorld(world);
    const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
    try {
        await act(async () => root.render(createElement(WorldHomeApp, { launchWorldId: world.id })));
        await act(settleTurns);
        await act(settleTurns);
        expect(host.textContent).toContain('还有 5 天');
        expect(host.textContent).not.toContain('补写第');
        await act(async () => {
            await DB.updateWorld(world.id, { storyClock: 80 });
            window.dispatchEvent(new CustomEvent('world-episode-done', { detail: { worldId: world.id } }));
        });
        await act(settleTurns);
        expect(host.textContent).toContain('补写第 1 卷总结');
    } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

it('等待期间可停止，收尾后恢复观测按钮并在重新进入时保留提示', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const world: import('../../types').WorldProfile = { id: 'stop-ui', name: '镇', worldview: '', mode: 'light', timeMode: 'sim', clockSegs: 4, storyClock: 80,
        memberIds: [], npcs: [], houses: [], relationships: [], createdAt: 1, updatedAt: 1 };
    await DB.saveWorld(world);
    const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
    const open = async (key:string) => {
        await act(async () => root.render(createElement(WorldHomeApp, {key, launchWorldId:world.id})));
        await act(settleTurns);
        await act(settleTurns);
    };
    try {
        await open('before');
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        vi.spyOn(DB, 'getWorld').mockImplementationOnce(async () => { await gate; return world; });
        let run!: ReturnType<typeof retryWorldChapter>;
        await act(async () => { run = retryWorldChapter({ world, characters:[], apiConfig:os.apiConfig as any }); });
        const stop = [...host.querySelectorAll('button')].find(b => b.textContent === '停止')!;
        await act(async () => stop.click());
        expect(stop.disabled).toBe(true);
        expect(isWorldRunning(world.id)).toBe(true);
        await act(async () => { release(); await run; });
        expect(host.textContent).toContain('观测 · 推进一段');
        expect(host.textContent).toContain('已停止');
        await open('after');
        expect(host.textContent).toContain('原文已保留');
    } finally { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
