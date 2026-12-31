import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { rerollWorldCharBeat, runWorldEpisode, worldNotice, isWorldRunning, stopWorldRun } from './engine';
import type { WorldProfile, WorldEpisode } from '../../types';

vi.mock('../chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('../chatRequestPayload', () => ({ buildChatRequestPayload: vi.fn(async () => ({ systemPrompt: '', cleanedApiMessages: [] })) }));
vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
import { safeFetchJson } from '../safeApi';

const chars = [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }] as any[];
const mkWorld = (id: string, patch: Partial<WorldProfile> = {}): WorldProfile => ({
    id, name: '镇', worldview: '旧设定', mode: 'light', timeMode: 'sim', clockSegs: 4, storyClock: 0,
    memberIds: ['a', 'b'], npcs: [], houses: [], relationships: [{ fromId: 'a', toId: 'b', value: 10 }], createdAt: 0, updatedAt: 0, ...patch,
});
const reply = (content: string) => ({ choices: [{ message: { content } }] });
const beat = (narrative: string, extra: object = {}) => reply(JSON.stringify({ narrative, location: '家', mood: '平静', ...extra }));
const turnOf = (options: any): string => JSON.parse(options.body).messages.at(-1).content;
/** 逐次请求依次执行；函数里可以在“等待模型”期间改动数据，再返回回复或抛错。 */
const answer = (...steps: ((turn: string) => any)[]) => {
    const mock = vi.mocked(safeFetchJson).mockReset();
    for (const step of steps) mock.mockImplementationOnce(async (_url, options) => step(turnOf(options)));
};
const deps = (world: WorldProfile) => ({
    world, characters: chars, apiConfig: { baseUrl: 'https://test.invalid', model: 'test', reasoningEffort:'medium' } as any,
    userProfile: { name: '小明' } as any, groups: [], trigger: 'observe' as const,
});
const directive = (id: string, charId: string) => ({ id, charId, impulseText: '想辞职', text: `心声${id}`, createdRound: 0 });
const seed = (id: string, charId: string, status: 'pending' | 'armed') =>
    ({ id, charId, charName: charId, text: `秘密${id}`, hideFrom: [], round: 0, storyTime: '之前', status });

beforeEach(async () => { for (const char of chars) await DB.saveCharacter(char); });
afterEach(() => { vi.restoreAllMocks(); });
const cardsOf = async (charId: string, worldId: string) => (await DB.getMessagesByCharId(charId, true)).filter(m => (m.metadata as any)?.worldId === worldId);

describe('演绎写回', () => {
    it('等待期间的心声、伏笔、私信和世界设置都保留，本轮产出照常并入', async () => {
        const w = mkWorld('concurrent', {
            seeds: [seed('s1', 'a', 'pending'), seed('s2', 'b', 'pending')],
            threads: [{ id: 'group_main', kind: 'group', memberIds: ['a', 'b'], messages: [
                { id: 'm1', fromId: 'a', fromName: '甲', text: '旧一', round: 0, storyTime: '', timestamp: 0 },
                { id: 'm2', fromId: 'a', fromName: '甲', text: '旧二', round: 0, storyTime: '', timestamp: 0 },
            ] }],
        });
        await DB.saveWorld(w);
        answer(
            async () => {
                await DB.updateWorld(w.id, cur => ({
                    worldview: '新设定',
                    directives: [directive('d1', 'a')],
                    seeds: cur.seeds!.filter(s => s.id !== 's2').map(s => ({ ...s, status: 'armed' as const })),
                    threads: cur.threads!.map(t => ({ ...t, messages: t.messages.filter(m => m.id !== 'm1') })),
                }));
                return beat('甲的一天', { phone: { group: ['新消息'] }, secrets: [{ text: '新秘密' }], relationships: [{ with: '乙', delta: 2 }] });
            },
            async () => beat('乙的一天'),
        );
        expect((await runWorldEpisode(deps(w))).ok).toBe(true);
        expect(JSON.parse(String(vi.mocked(safeFetchJson).mock.calls[0][1].body))).toMatchObject({reasoning_effort:'medium'});
        const saved = (await DB.getWorld(w.id))!;
        expect(saved.worldview).toBe('新设定');
        expect(saved.directives?.map(d => d.id)).toEqual(['d1']);
        expect(saved.seeds!.map(s => [s.text, s.status])).toEqual([['秘密s1', 'armed'], ['新秘密', 'pending']]);
        expect(saved.threads![0].messages.map(m => m.text)).toEqual(['旧二', '新消息']);
        expect(saved.relationships[0].value).toBe(12);
        expect(saved.storyClock).toBe(1);
    });

    it('演绎期间删除的世界不会写回来，也不留下无主纪事', async () => {
        const w = mkWorld('deleted');
        await DB.saveWorld(w);
        answer(async () => { await DB.deleteWorld(w.id); return beat('甲'); }, async () => beat('乙'));
        expect((await runWorldEpisode(deps(w))).ok).toBe(false);
        expect(await DB.getWorld(w.id)).toBeNull();
        expect(await DB.getWorldEpisodes(w.id)).toEqual([]);
        expect(safeFetchJson).toHaveBeenCalledTimes(1);
    });

    it('每演完一人就落库：中途停在第二人时，第一人的剧情、时钟和聊天卡片都已保存，未演的列为待补', async () => {
        const w = mkWorld('interrupted', { timeMode: 'real', directives: [directive('d1', 'a'), directive('d2', 'b')] });
        await DB.saveWorld(w);
        let midway: { world: WorldProfile; episode: WorldEpisode; cards: number } | undefined;
        answer(async () => beat('甲的一天'), async () => {
            midway = {
                world: (await DB.getWorld(w.id))!, episode: (await DB.getWorldEpisodes(w.id))[0],
                cards: (await DB.getMessagesByCharId('a', true)).filter(m => (m.metadata as any)?.worldId === w.id).length,
            };
            return beat('乙的一天');
        });
        await runWorldEpisode(deps(w));
        expect(midway!.episode.beats.map(b => b.narrative)).toEqual(['甲的一天']);
        expect(midway!.episode.failedCharIds).toEqual(['b']);
        expect(midway!.episode.summary).toContain('甲');
        expect(midway!.world.storyClock).toBe(1);
        expect(midway!.world.realClock).toBeTruthy();
        expect(midway!.world.directives?.map(d => d.id)).toEqual(['d2']);
        expect(midway!.cards).toBe(1);

        const episodes = await DB.getWorldEpisodes(w.id);
        expect(episodes).toHaveLength(1);
        expect(episodes[0].id).toBe(midway!.episode.id);
        expect(episodes[0].beats.map(b => b.narrative)).toEqual(['甲的一天', '乙的一天']);
        expect(episodes[0].failedCharIds).toBeUndefined();
        expect((await DB.getWorld(w.id))!.storyClock).toBe(1);
        expect((await DB.getMessagesByCharId('a', true)).filter(m => (m.metadata as any)?.worldId === w.id)).toHaveLength(1);
    });

    it('失败的角色不消费心声，点燃的伏笔没有演到就继续保留；重演带上两者，成功后才消费', async () => {
        const w = mkWorld('directive', { directives: [directive('d1', 'a')], seeds: [{ ...seed('s1', 'a', 'armed'), hideFrom: ['甲'] }] });
        await DB.saveWorld(w);
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
        answer(async () => reply(''), async () => beat('乙'));
        const result = await runWorldEpisode(deps(w));
        expect(result.episode!.failedCharIds).toEqual(['a']);
        let saved = (await DB.getWorld(w.id))!;
        expect(saved.directives?.map(d => d.id)).toEqual(['d1']);
        expect(saved.seeds![0].status).toBe('armed');

        const reroll = () => rerollWorldCharBeat({ ...deps(w), episodeId: result.episode!.id, charId: 'a' });
        answer(async () => { throw new Error('断网'); });
        expect((await reroll()).ok).toBe(false);
        expect((await DB.getWorld(w.id))!.directives).toHaveLength(1);

        let turn = '';
        answer(async t => { turn = t; return beat('甲补上'); });
        expect((await reroll()).ok).toBe(true);
        expect(turn).toContain('心声d1');
        expect(turn).toContain('秘密s1');
        saved = (await DB.getWorld(w.id))!;
        expect(saved.directives).toEqual([]);
        expect(saved.seeds![0].status).toBe('resolved');

        // 已经演过的一拍再重演时，新传的心声留给下一轮
        await DB.updateWorld(w.id, { directives: [directive('d2', 'a')] });
        answer(async t => { turn = t; return beat('甲再来'); });
        expect((await reroll()).ok).toBe(true);
        expect(turn).not.toContain('心声d2');
        expect((await DB.getWorld(w.id))!.directives).toHaveLength(1);
        quiet.mockRestore();
    });

    it('重演时模型返回空正文，原来的一拍保持不变', async () => {
        const w = mkWorld('empty-reroll');
        await DB.saveWorld(w);
        answer(async () => beat('甲原文'), async () => beat('乙'));
        const { episode } = await runWorldEpisode(deps(w));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        answer(async () => reply(''));
        expect((await rerollWorldCharBeat({ ...deps(w), episodeId: episode!.id, charId: 'a' })).ok).toBe(false);
        expect((await DB.getWorldEpisodes(w.id))[0].beats[0].narrative).toBe('甲原文');
    });

    it('演绎期间删除的角色不再写入聊天卡片', async () => {
        const w = mkWorld('gone-char', { timeMode: 'real' });
        await DB.saveWorld(w);
        answer(async () => { await DB.deleteCharacter('a'); return beat('甲'); }, async () => beat('乙'));
        await runWorldEpisode(deps(w));
        expect(await cardsOf('a', w.id)).toHaveLength(0);
        expect(await cardsOf('b', w.id)).toHaveLength(1);
    });
});

it('另一窗口已推进时拒绝旧回复，不重复落库', async () => {
    const w = mkWorld('progressed');
    await DB.saveWorld(w);
    answer(async () => {
        await DB.updateWorld(w.id, { storyClock: 1 });
        return beat('旧回复');
    });
    expect((await runWorldEpisode(deps(w))).ok).toBe(false);
    expect(await DB.getWorldEpisodes(w.id)).toEqual([]);
    expect(safeFetchJson).toHaveBeenCalledTimes(1);
});

it('满卷时有人失败，保留补演机会，不自动归档', async () => {
    const w = mkWorld('incomplete', { storyClock: 79 });
    await DB.saveWorld(w);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answer(() => beat('已演'), () => reply(''));
    const result = await runWorldEpisode(deps(w));
    expect(result.episode?.failedCharIds).toEqual(['b']);
    expect(safeFetchJson).toHaveBeenCalledTimes(2);
    expect((await DB.getWorld(w.id))?.simSummarizedClock).toBeUndefined();
    answer(() => beat('补上'));
    expect((await rerollWorldCharBeat({ ...deps(w), episodeId: result.episode!.id, charId: 'b' })).ok).toBe(true);
    expect((await DB.getWorld(w.id))?.storyClock).toBe(80);
    expect((await DB.getWorldEpisodes(w.id))[0].failedCharIds).toBeUndefined();
});

it('等 NPC 回应时动态被修改，旧评论不能挂到新正文上', async () => {
    const w = mkWorld('late-npc', { npcs: [{ id:'n', name:'邻居' } as WorldProfile['npcs'][number]] });
    await DB.saveWorld(w);
    answer(() => beat('甲', {phone: { posts: ['原文'] }}), () => beat('乙', {phone: { posts: ['保留'] }}), async () => {
        const ep = (await DB.getWorldEpisodes(w.id))[0];
        await DB.commitWorldEpisode(w.id, ep.id, (_, stored) => {
            stored!.beats[0].phone!.posts = ['新正文'];
            return stored!;
        });
        return reply(JSON.stringify({ scene:'晴', feedReactions: [{ ref:'1_a_0',likes:3 },{ref:'1_b_0',likes:5}] }));
    });
    const result = await runWorldEpisode(deps(w));
    expect(result.episode?.beats[0].phone?.posts).toEqual(['新正文']);
    expect((await DB.getWorld(w.id))?.feedReactions).toEqual({'1_b_0': {likes:5,comments:[]}});
});

describe('家园停止与服务繁忙', () => {
    it('停止只影响本世界，迟到回复不能写入，补演仍用原轮次和心声', async () => {
        const w = mkWorld('stop-mid', { directives: [directive('d', 'b')] });
        await DB.saveWorld(w);
        answer(() => beat('甲'), async () => {
            stopWorldRun('another');
            const signal = vi.mocked(safeFetchJson).mock.calls[1][1].signal!;
            expect(signal.aborted).toBe(false);
            stopWorldRun(w.id);
            expect(signal.aborted).toBe(true);
            expect(isWorldRunning(w.id)).toBe(true);
            return beat('过期的乙');
        });
        const result = await runWorldEpisode(deps(w));
        expect(result.reason).toBe('stopped');
        expect(isWorldRunning(w.id)).toBe(false);
        expect(worldNotice(w.id)).toContain('已保存');
        const [episode] = await DB.getWorldEpisodes(w.id);
        expect(episode.failedCharIds).toEqual(['b']);
        expect((await DB.getWorld(w.id))!.directives).toHaveLength(1);
        answer(() => beat('补演'));
        expect((await rerollWorldCharBeat({...deps(w), episodeId:episode.id, charId:'b'})).ok).toBe(true);
        expect(worldNotice(w.id)).toBeUndefined();
        expect((await DB.getWorld(w.id))!.storyClock).toBe(1);
        expect((await DB.getWorldEpisodes(w.id))[0].failedCharIds?.length || 0).toBe(0);
    });

    it.each(['API Error 429: busy','API返回了HTML而非JSON (HTTP 503): busy','API Error 529: overloaded'])('首人繁忙不继续，也不推进时钟 %s', async message => {
        const w = mkWorld(message);
        await DB.saveWorld(w);
        answer(() => {throw new Error(message)}, () => beat('不应调用'));
        await runWorldEpisode(deps(w));
        expect(safeFetchJson).toHaveBeenCalledTimes(1);
        expect(worldNotice(w.id)).toContain('服务繁忙');
        expect((await DB.getWorld(w.id))!.storyClock).toBe(0);
    });

    it('第二人繁忙保留第一人，不再请求 NPC', async () => {
        const w = mkWorld('busy-mid',{npcs:[{name:'邻居'} as any]});
        await DB.saveWorld(w);
        answer(() => beat('甲'), () => {throw {cause:{httpStatus:503}}});
        const result = await runWorldEpisode(deps(w));
        expect(result.issue).toBe('overloaded');
        expect(result.episode?.failedCharIds).toEqual(['b']);
        expect(safeFetchJson).toHaveBeenCalledTimes(2);
    });

    it('重演停止保留之前的剧情', async () => {
        const w = mkWorld('stop-roll');
        await DB.saveWorld(w);
        answer(() => beat('甲'), () => beat('乙'));
        const before = (await runWorldEpisode(deps(w))).episode!;
        answer(() => { stopWorldRun(w.id); return beat('迟到'); });
        const result = await rerollWorldCharBeat({...deps(w), episodeId:before.id, charId:'a'});
        expect(result.reason).toBe('stopped');
        expect((await DB.getWorldEpisodes(w.id))[0].beats).toEqual(before.beats);
    });
});
