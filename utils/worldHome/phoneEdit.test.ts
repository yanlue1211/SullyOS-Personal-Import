import { beforeEach, expect, it } from 'vitest';
import type { WorldProfile, WorldEpisode } from '../../types';
import { DB } from '../db';
import { editPhoneEntry, type PhoneEntry } from './phoneEdit';

const id = 'phone-world', episodeId = 'episode-phone';
const target = { episodeId, round: 2, charId: 'a', idx: 0, original: ['一', '二', '三'], type: 'post' } as const;
const comments = [{ from: '甲', text: '早安' }, { from: '乙', text: '晚安' }];
const save = (t: PhoneEntry, text: string | null = null) => DB.commitWorldEpisode(id, t.episodeId,
    (world, ep) => editPhoneEntry(world, ep, t, text));
const read = async () => (await DB.getWorldEpisodes(id))[0];

beforeEach(async () => {
    await DB.saveWorld({ id, relationships: [], feedReactions: {
        '2_a_0': { likes: 3, comments }, '2_a_2': { likes: 8, comments: [] },
        '2_b_0': { likes: 1, comments: [] },
    } } as unknown as WorldProfile);
    await DB.saveWorldEpisode({ id: episodeId, worldId: id, round: 2, beats: [
        { charId: 'a', phone: { posts: [...target.original] }, memo: ['家'] },
        { charId: 'b', narrative: '散步' },
    ] } as WorldEpisode);
});

it('并发删除只成功一次，跳过没有互动的动态，保留其他角色与最新进度', async () => {
    await DB.updateWorld(id, { storyClock: 19 });
    const results = await Promise.all([save(target), save(target)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await read()).beats[0].phone?.posts).toEqual(['二', '三']);
    const world = await DB.getWorld(id);
    expect(world?.storyClock).toBe(19);
    expect(world?.feedReactions).toEqual({ '2_a_1': { likes: 8, comments: [] }, '2_b_0': { likes: 1, comments: [] } });
});

it('编辑备忘保留刚改过的动态，旧编辑无法覆盖新正文', async () => {
    await save(target, '新动态');
    await save({ ...target, type: 'memo', original: ['家'] }, '新备忘');
    expect(await save(target, '旧动态')).toBeNull();
    expect((await read()).beats).toMatchObject([{ phone: { posts: ['新动态','二','三'] }, memo: ['新备忘'] }, { narrative: '散步' }]);
});

it('删除评论保留新点赞，重复点击不误删后一条', async () => {
    const comment = { ...target, type: 'comment', comments, commentIndex: 0 } as const;
    await DB.updateWorld(id, w => ({ feedReactions: { ...w.feedReactions, '2_a_0': { likes: 18, comments } } }));
    await save(comment);
    expect(await save(comment)).toBeNull();
    expect((await DB.getWorld(id))?.feedReactions?.['2_a_0']).toEqual({ likes: 18, comments: [comments[1]] });
});

it('纪事写入失败，已经发起的世界写入也回滚', async () => {
    await expect(DB.commitWorldEpisode(id, episodeId, (w, ep) => {
        w.storyClock = 999;
        return { ...ep!, invalid: () => {} };
    })).rejects.toThrow();
    expect((await DB.getWorld(id))?.storyClock).not.toBe(999);
    expect((await read()).beats[0].phone?.posts).toEqual(target.original);
});

it('拒绝跨世界、缺失纪事和已删世界，不能重建旧记录', async () => {
    await DB.saveWorld({ id: 'other', relationships: [] } as unknown as WorldProfile);
    expect(await DB.commitWorldEpisode('other', episodeId, (_, ep) => ep!)).toBeNull();
    expect(await save({ ...target, episodeId: 'missing' })).toBeNull();
    await DB.deleteWorld(id);
    expect(await save(target)).toBeNull();
    expect(await DB.getWorld(id)).toBeNull();
    expect(await DB.getWorldEpisodes(id)).toEqual([]);
});
