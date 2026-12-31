import { beforeEach, expect, it, vi } from 'vitest';
import { dreamSimStore as store } from './dreamSimStore';
import { fetchDreamScript, validateDreamResponse } from './dreamScript';
import { lander } from './cloudGen/landers/dream';
import { readCloudGenPending, writeCloudGenPending } from './cloudGen/pending';
import { restoreCloudGenerationState } from './cloudGen/restore';
import type { CharacterProfile, DreamScript } from '../types';
import type { CloudGenJobRecord } from './cloudGen/types';

vi.mock('./db', () => ({ DB: { getCharacter: async (id: string) => ({ id, name: id }) } }));
const script: DreamScript = { archetype: 'sweet', fragments: [{ kind: 'line', text: '月亮' }] };
const response = (content: unknown) => ({ choices: [{ message: { content } }] });
const data = response(JSON.stringify(script));
const ready = (id: string) => ({ status: 'ready' as const, charId: id, charName: id, script });
const job = (id: string, context?: unknown) => ({ charId: id, jobId: id, context } as CloudGenJobRecord);

beforeEach(() => { localStorage.clear(); store.reset(); });

it('两人同时生成，后到的结果和指定跳转互不覆盖', () => {
    store.set({ status: 'loading', charId: 'a', charName: 'a' });
    store.set(ready('b'));
    expect(store.get()).toMatchObject({ charId: 'b' });
    lander.open!(job('a'));
    store.set(ready('a'));
    expect(store.get()).toMatchObject({ charId: 'a', deepLink: true, status: 'ready' });
    store.clearDeepLink();
    store.reset('a');
    expect(store.get()).toEqual(ready('b'));
    expect(store.getFor('a')).toBe(store.getFor('missing'));
});
it('中途退出可再次打开，醒来不重复弹出', () => {
    store.set(ready('b'));
    const leave = store.watch('b');
    expect(store.get().status).toBe('idle');
    expect(store.getFor('b')).toEqual(ready('b'));
    leave();
    expect(store.get()).toEqual(ready('b'));
    const finish = store.watch('b');
    store.reset('b');
    finish();
    expect(store.get().status).toBe('idle');
});
it('同时恢复多个待看剧本，失败不遮住其他人的结果', () => {
    const chars = ['a','b'].map(id => ({ id, name: id } as CharacterProfile));
    chars.forEach(({ id }) => writeCloudGenPending('dream', id, { jobId: 'multi-'+id, script }));
    restoreCloudGenerationState(chars);
    expect(store.getFor('a')).toEqual(ready('a'));
    expect(store.getFor('b')).toEqual(ready('b'));
    store.set({ status: 'error', charId: 'c', charName: 'c' });
    store.reset('a');
    expect(store.get()).toEqual(ready('b'));
});
it('云端绑定抽签，新旧任务都可领取', async () => {
    for (const id of ['new','old']) {
        const record = job(id, id === 'new' ? { archetype: 'ocean' } : {});
        expect(await lander.land(data as never, record, {} as never)).toBe('landed');
        expect(readCloudGenPending('dream', id)).toMatchObject({ script: {
            archetype: id === 'new' ? 'ocean' : 'sweet', cloudGenJobId: id,
        } });
    }
});
it('云端无效输出不写待看', async () => {
    expect(await lander.land(response('{}') as never, job('bad'), {} as never)).toMatchObject({ failed: {code:'invalid-output'} });
    expect(readCloudGenPending('dream','bad')).toBeNull();
});
it('本机一次请求，保留原参数与抽签', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json(data));
    vi.stubGlobal('fetch', fetch);
    try {
        const result = await fetchDreamScript({ baseUrl: 'https://example.invalid/', apiKey:'mock', model:'test' },
            { id:'a', name:'a' }, [], undefined, 'starry');
        expect(result.archetype).toBe('starry');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toMatchObject({ temperature:1, max_tokens:8192 });
    } finally { vi.unstubAllGlobals(); }
});
it.each(['length','MAX_TOKENS','max_output_tokens'])('识别截断 %s', finish_reason => {
    expect(() => validateDreamResponse({ choices:[{ ...data.choices[0], finish_reason }] })).toThrow('截断');
});
it('分块正文、思考块、未转义换行可读', () => {
    const text = '<think>{}</think>{"archetype":"sweet","fragments":[{"kind":"line","text":"月\n亮"}]}';
    expect(validateDreamResponse(response([{ type:'text', text }])).fragments[0].text).toBe('月\n亮');
});
it('忽略伪造任务号和坏字段，保留可读行', () => {
    const result = validateDreamResponse(response(JSON.stringify({
        title:{}, buff:{label:{}}, cloudGenJobId:'fake', fragments:[null, {kind:'dialogue', lines:[{},'问']}, {kind:'other',caption:'答'}],
    })), 'sweet');
    expect(result).toEqual({ archetype:'sweet', fragments:[{kind:'dialogue',lines:['问']},{kind:'line',text:'答'}] });
});
it('只有抽中深眠才可空场，未知类型不入册', () => {
    const empty = response('{"archetype":"deepsleep"}');
    expect(() => validateDreamResponse(empty, 'sweet')).toThrow('为空');
    expect(validateDreamResponse(data,'deepsleep').fragments).toEqual([]);
    expect(() => validateDreamResponse(response('{"archetype":"unknown"}'))).toThrow('解析失败');
});

it('重复投递或迟到失败不重置播放，已看完也不重复弹出', async () => {
    const record = job('duplicate');
    await lander.land(data as never, record, {} as never);
    const first = store.getFor(record.charId);
    const leave = store.watch(record.charId);
    await lander.land(response('{}') as never, record, {} as never);
    await lander.onFailed!(record, { code:'late', message:'late' });
    expect(store.getFor(record.charId)).toBe(first);
    expect(store.get().status).toBe('idle');
    leave();
    store.reset(record.charId);
    localStorage.clear();
    await lander.land(data as never, record, {} as never);
    expect(store.get().status).toBe('idle');
    expect(readCloudGenPending('dream',record.charId)).toBeNull();
});

it('同角色不同任务不覆盖暂存，保留收件箱等下次处理', async () => {
    writeCloudGenPending('dream', 'busy', { jobId:'first', script });
    await expect(lander.land(data as never, job('busy'), {} as never)).rejects.toThrow('待领取');
    expect(readCloudGenPending('dream','busy')).toEqual({jobId:'first',script});
});
