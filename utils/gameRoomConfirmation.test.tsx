// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import GameApp from '../apps/GameApp';
import RoomApp from '../apps/RoomApp';
import { DB } from './db';

vi.mock('./analytics', () => ({trackEvent: vi.fn()}));
vi.mock('./context', () => ({ContextBuilder: {}}));
vi.mock('./memoryPalace/pipeline', () => ({injectMemoryPalace: vi.fn()}));
vi.mock('../features/interweave/request', () => ({loadGroupRelationshipContext: vi.fn()}));
vi.mock('../apps/DreamTheater', () => ({default: () => null}));
vi.mock('../apps/WorldHomeApp', () => ({default: () => null}));
vi.mock('./dailySchedule', () => ({getDailyScheduleForChar: vi.fn()}));
vi.mock('./db', () => ({DB: {
    getAllGames: async () => [{id:'g', title:'测试存档', theme:'fantasy', playerCharIds:[], status:{inventory:[]},
        logs:[{id:'1', role:'player', content:'前进'}, {id:'2', role:'gm', content:'原回合'}]}],
    saveGame: vi.fn(), deleteGame: vi.fn(), getAsset: vi.fn(), getRoomTodo: async () => ({items:[{text:'散步'}]}),
    getRoomNotes: async () => [{id:'a',content:'新记事',timestamp:2},{id:'b',content:'旧记事',timestamp:1,relatedMessageId:7}],
    deleteMessage: vi.fn(), deleteRoomNote: vi.fn(), saveRoomTodo: vi.fn()
}}));
const os = {characters:[{id:'c',name:'测试角色',roomConfig:{items:[]}}], characterGroups:[], activeCharacterId:'c',
    setActiveCharacterId:vi.fn(), userProfile:{name:'我'}, apiConfig:{apiKey:'fixture'}, addToast:vi.fn()};
vi.mock('../context/OSContext', () => ({useOS:()=>os}));
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
const originalScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
beforeEach(() => {
    if (!originalScrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    if (!originalScrollTo) Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
    localStorage.removeItem('room_sample_offer_dismissed_c');
    vi.unstubAllGlobals();
});
const click = async (el: Element | null) => {
    expect(el).toBeTruthy();
    await act(async () => (el as HTMLElement).click());
};
const button = (label:string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!;
it('跑团取消删除和重抽都保留原回合，不调用模型', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch',fetch);
    await act(async () => root.render(<GameApp/>));
    const title = host.querySelector('h3')!;
    await click(host.querySelector('[aria-label=删除存档]'));
    await click(button('取消'));
    expect(DB.deleteGame).not.toHaveBeenCalled();
    await click(title);
    const draft = host.querySelector('textarea')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(draft, '未发送草稿');
        draft.dispatchEvent(new Event('input', {bubbles:true}));
    });
    await click(host.querySelector('[title="重新生成上一轮"]'));
    await click(button('取消'));
    expect(host.textContent).toContain('原回合');
    expect(draft.value).toBe('未发送草稿');
    expect(DB.saveGame).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await click(host.querySelector('[aria-label=跑团系统菜单]'));
    await click(button('重置当前游戏'));
    await click(button('取消'));
    expect(DB.saveGame).not.toHaveBeenCalled();
});
it('小屋记事删除前说明关联对话，取消不删除，确认后末页回到有效页', async () => {
    localStorage.setItem('room_sample_offer_dismissed_c','1');
    await act(async () => root.render(<RoomApp/>));
    await click([...host.querySelectorAll('button')].find(b=>b.textContent?.includes('测试角色'))!);
    await click(host.querySelector('[aria-label=展开生活碎片]'));
    await click(host.querySelector('[aria-label=删除计划]'));
    await click(button('取消'));
    expect(DB.saveRoomTodo).not.toHaveBeenCalled();
    await click(host.querySelector('[aria-label=删除计划]'));
    await click(button('确认删除'));
    expect(DB.saveRoomTodo).toHaveBeenCalledWith(expect.objectContaining({items:[]}));
    await click(button('私密记事'));
    await click(button('← 旧的'));
    await click(host.querySelector('[title="删除此页"]'));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('关联的对话');
    await click(button('取消'));
    expect(DB.deleteMessage).not.toHaveBeenCalled();
    expect(DB.deleteRoomNote).not.toHaveBeenCalled();
    await click(host.querySelector('[title="删除此页"]'));
    await click(button('确认删除'));
    expect(DB.deleteMessage).toHaveBeenCalledWith(7);
    expect(DB.deleteRoomNote).toHaveBeenCalledWith('b');
    expect(host.textContent).toContain('1 / 1');
    expect(host.textContent).toContain('新记事');
});

it('确认删除仅删除所选存档', async () => {
    await act(async () => root.render(<GameApp/>));
    await click(host.querySelector('[aria-label=删除存档]'));
    expect(document.body.textContent).toContain('删除存档「测试存档」');
    await click(button('删除'));
    expect(DB.deleteGame).toHaveBeenCalledTimes(1);
    expect(DB.deleteGame).toHaveBeenCalledWith('g');
    expect(host.textContent).not.toContain('测试存档');
});
it('确认期间离开角色不会把旧计划写回', async () => {
    localStorage.setItem('room_sample_offer_dismissed_c','1');
    await act(async () => root.render(<RoomApp/>));
    await click([...host.querySelectorAll('button')].find(b=>b.textContent?.includes('测试角色'))!);
    await click(host.querySelector('[aria-label=展开生活碎片]'));
    await click(host.querySelector('[aria-label=删除计划]'));
    try {
        os.activeCharacterId = 'other';
        await act(async () => root.render(<RoomApp/>));
        const confirm = button('确认删除');
        if (confirm) await click(confirm);
        expect(DB.saveRoomTodo).not.toHaveBeenCalled();
    } finally {
        os.activeCharacterId = 'c';
    }
});
