// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import TheaterPanel from '../../apps/theater/TheaterPanel';
import { stageFor, discardStage } from '../../apps/theater/stageDraft';
import { DB } from '../db';
import { settleTurns } from '../testSettle';
import { saveProduction, saveWrittenScript, THEATER_SAVED } from './theaterResults';
import type { VRScript, VRStagedPlay } from '../../types';

vi.mock('../../context/OSContext', () => ({ useOS: () => ({ characters: [{id:'actor',name:'小白'}], userProfile: {name: '观众'}, groups: [], apiConfig: {} }) }));
const readScript = vi.hoisted(() => vi.fn());
vi.mock('./theater', async importOriginal => ({
    ...await importOriginal<typeof import('./theater')>(),
    resolveTheaterApi: async () => ({}), charActorCount: (cast: unknown[]) => cast.length,
    collectActorNotes: readScript,
}));
vi.mock('../../components/Like520Event', () => ({CreatorIframe: () => null}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const script: VRScript = { id:'s', title:'冬夜', logline:'开场', roles:[], body:'第一幕', authorId:'llm', authorName:'编剧', source:'llm',createdAt:1 };
const play: VRStagedPlay = { id:'p',scriptId:'s',title:'新演出',logline:'简介',cast:[],notes:[],stage:[{kind:'narration',text:'雪花落下'}],reviews:[],rating:'A',createdAt:1 };
const actor = (actorId:string, isNpc = false) => ({roleName:actorId, actorId, actorName:actorId, isNpc});
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
beforeEach(() => { document.body.append(host); root = createRoot(host); });
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove(); vi.restoreAllMocks(); discardStage(script.id);
    for (const p of await DB.getVRStagedPlays()) await DB.deleteVRStagedPlay(p.id);
    for (const s of await DB.getVRScripts()) await DB.deleteVRScript(s.id);
});
async function mount() {
    await act(async () => root.render(<TheaterPanel />));
    await act(settleTurns);
}
async function click(text:string) {
    const button = [...host.querySelectorAll('button')].find(b => b.textContent?.includes(text));
    expect(button, text).toBeTruthy();
    await act(async () => button!.click());
    await act(settleTurns);
}
async function finish(p:VRStagedPlay) {
    await act(async () => { await saveProduction(p); });
    await act(settleTurns);
}

it('保存事务失败时不发落幕卡，不向剧院报告完成', async () => {
    const send = vi.spyOn(DB,'saveMessage');
    const saved = vi.fn();
    window.addEventListener(THEATER_SAVED, saved);
    try {
        vi.spyOn(DB,'saveVRStagedPlay').mockRejectedValue(new Error('保存失败'));
        await expect(saveProduction({...play,cast:[actor('甲')]})).rejects.toThrow('保存失败');
        expect(send).not.toHaveBeenCalled();
        expect(saved).not.toHaveBeenCalled();
    } finally { window.removeEventListener(THEATER_SAVED, saved); }
});
it('先落库，个别聊天写入失败不丢演出，不阻断其他演员，跳过临演', async () => {
    vi.spyOn(console,'warn').mockImplementation(() => {});
    const saved = vi.spyOn(DB,'saveMessage').mockRejectedValueOnce(new Error('失败')).mockResolvedValue(2);
    const result = await saveProduction({...play,cast:[actor('甲'),actor('临演',true),actor('乙')]});
    expect(result).toBe(1);
    expect(saved.mock.calls.map(([message])=>message.charId)).toEqual(['甲','乙']);
    expect((await DB.getVRStagedPlays())[0].id).toBe('p');
});
it('重开剧院后收到代写稿，在历史页收到演出只更新列表', async () => {
    await mount();
    let release!: () => void;
    const writing = new Promise<void>(resolve => { release = resolve; }).then(() => saveWrittenScript(script));
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    await act(async () => { release(); await writing; }); await act(settleTurns);
    expect(host.textContent).toContain('冬夜');
    await click('历史舞台剧');
    await finish(play);
    expect(host.textContent).toContain('1 场演出');
    expect(host.textContent).toContain('新演出');
});
it('仅当前编排的剧本可以触发回放，按演出编号精确选择', async () => {
    await DB.saveVRScript(script);
    await DB.saveVRStagedPlay({...play,id:'other',title:'另一场',createdAt:10});
    await mount(); await click('冬夜'); await click('编排这出戏');
    await finish({...play,id:'unrelated',scriptId:'other'});
    expect(host.textContent).toContain('编排《冬夜》');
    await finish(play);
    expect(host.textContent).not.toContain('编排《冬夜》');
    expect(host.textContent).toContain('新演出');
});

it('排练中离开，重新进入后仍跟随这次读本，意见、选角和导演要求按剧本隔离', async () => {
    const s = {...script,roles:[{name:'主角',persona:'安静'}]};
    await DB.saveVRScript(s);
    let finishReading!: (result: unknown[]) => void;
    readScript.mockImplementationOnce(() => new Promise(resolve => { finishReading = resolve; }));
    vi.spyOn(DB,'saveMessage').mockResolvedValue(1);
    await mount(); await click('冬夜'); await click('编排这出戏');
    const select = host.querySelector('select')!;
    await act(async () => {
        select.value = 'actor';
        select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await click('固定两次'); await click('开始编排');
    expect(readScript).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount(); await click('冬夜'); await click('编排这出戏');
    expect(host.textContent).toContain('演员们在读剧本');
    expect(stageFor(s).begin('重复')).toBe(false);
    await act(async () => finishReading([{actorId:'actor', actorName:'小白', roleName:'主角', note:'想看雪', cooperative:true}]));
    await act(settleTurns);
    expect(host.textContent).toContain('想看雪');
    const input = host.querySelector('textarea')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,'结尾下雪');
        input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await click('剧本投稿'); await click('冬夜'); await click('编排这出戏');
    expect(host.querySelector('textarea')?.value).toBe('结尾下雪');
    expect(stageFor(s).read().assign['主角'].actorId).toBe('actor');
    expect(stageFor(s).read().mode).toBe('two-call');
    expect(readScript).toHaveBeenCalledTimes(1);
    expect(stageFor({...s,id:'other'}).read().step).toBe('cast');
    discardStage('other');
});
it('同编号替换剧本或删除后重建，旧请求不能修改新编排', () => {
    const old = stageFor(script);
    old.begin('读本');
    const next = stageFor({...script,body:'新正文'});
    expect(old.current()).toBe(false);
    expect(next.current()).toBe(true);
    old.update({userReq:'过期',step:'notes'});
    expect(next.read()).toMatchObject({userReq:'',step:'cast',busy:''});
    next.update({userReq:'初稿'});
    discardStage(script.id);
    expect(stageFor(script).read().userReq).toBe('');
});

it('手动补读只向新成功的演员发卡，不为失败或已经收到的意见再发卡', async () => {
    const s = {...script, roles:[{name:'主角',persona:'安静'},{name:'配角',persona:'活泼'}]};
    const lead = { roleName:'主角',actorId:'actor',actorName:'小白',isNpc:false };
    const other = { roleName:'配角',actorId:'other',actorName:'小灰',isNpc:false };
    const success = {...other, note:'已有意见', cooperative:true};
    const failed = {...lead, note:'没读完', failed:true, cooperative:true};
    const saved = vi.spyOn(DB,'saveMessage').mockResolvedValue(1);
    await DB.saveVRScript(s);
    stageFor(s).update({assign:{主角:lead,配角:other}, notes:[failed,success],step:'notes'});
    readScript.mockResolvedValueOnce([failed,success]).mockResolvedValueOnce([{...lead,note:'新意见',cooperative:true},success]);
    await mount(); await click('冬夜'); await click('编排这出戏');
    await click('请小白重新读本');
    expect(saved).not.toHaveBeenCalled();
    await click('请小白重新读本');
    expect(saved.mock.calls.map(([m])=>m.charId)).toEqual(['actor']);
    expect(host.textContent).toContain('已有意见');
    expect(host.textContent).toContain('新意见');
    expect(host.textContent).not.toContain('请小白重新读本');
});
