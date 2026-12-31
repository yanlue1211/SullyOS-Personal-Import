import { beforeEach, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { safeFetchJson } from '../safeApi';
import { chapterDays, dueChapterClock } from './chapters';
import { retryWorldChapter, stopWorldRun } from './engine';
import type { WorldProfile, WorldEpisode, APIConfig, CharacterProfile } from '../../types';

vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
const id = 'retry-chapter';
const world = { id, name: '镇', timeMode: 'sim', memberIds: ['a'], storyClock: 165, createdAt: 1,
    relationships: [], houses: [], npcs: [], worldview: '', threads: [{id: 'g', messages: [{round: 1}, {round: 81}]}],
    feedReactions: { '1_a_0': { likes: 1, comments: [] }, '81_a_0': { likes: 2, comments: [] } },
} as unknown as WorldProfile;
const retry = () => retryWorldChapter({ world, characters: [{id: 'a', name: '甲'} as CharacterProfile],
    apiConfig: { baseUrl: 'https://test.invalid', model:'test' } as APIConfig });
const reply = { choices: [{ message: { content: '{"synopsis":"第一卷"}' } }] };
beforeEach(async () => {
    vi.mocked(safeFetchJson).mockReset();
    await DB.saveWorld(world);
    await DB.saveWorldEpisode({ id: 'retry-ep', worldId: id, round: 1, storyTime: '早上', summary: '起床',
        createdAt: 1, trigger: 'observe', beats: [] } as WorldEpisode);
});

it('每天四段，满 80 轮才结卷，逾期也只补最早一卷', () => {
    expect(chapterDays({...world, storyClock: 60})).toEqual({ passed: 15, left: 5 });
    expect(dueChapterClock({...world, storyClock: 79})).toBeNull();
    expect(dueChapterClock({...world, timeMode: 'real'})).toBeNull();
    expect(dueChapterClock(world)).toBe(80);
    expect(chapterDays(world)).toEqual({ passed: 20, left: 0 });
});

it('补写不推进剧情，保留新设置与下一卷互动，连点和旧页面不能重复补写', async () => {
    vi.mocked(safeFetchJson).mockImplementationOnce(async () => {
        expect((await retry()).reason).toBe('busy');
        await DB.updateWorld(id, { name:'新名字' });
        return reply;
    });
    expect((await retry()).ok).toBe(true);
    const saved = await DB.getWorld(id);
    expect(saved).toMatchObject({ name:'新名字', storyClock:165, simSummarizedClock:80,
        chapters:[{ synopsis:'第一卷', index:1 }], threads:[{messages:[{round:81}]}] });
    expect(Object.keys(saved!.feedReactions!)).toEqual(['81_a_0']);
    expect((await retry()).ok).toBe(false);
    expect(safeFetchJson).toHaveBeenCalledTimes(1);
    expect(await DB.getWorldEpisodes(id)).toHaveLength(1);
});

it.each(['  ', '{"synopsis":""}', '<think>推理</think>'])('无有效正文时保留原文和进度 %s', async content => {
    vi.mocked(safeFetchJson).mockResolvedValueOnce({ choices: [{ message: { content } }] });
    expect((await retry()).ok).toBe(false);
    expect(await DB.getWorld(id)).toEqual(world);
});

it('等待期间世界被删除，不重建世界或纪事', async () => {
    vi.mocked(safeFetchJson).mockImplementationOnce(async () => { await DB.deleteWorld(id); return reply; });
    expect((await retry()).ok).toBe(false);
    expect(await DB.getWorld(id)).toBeNull();
    expect(await DB.getWorldEpisodes(id)).toEqual([]);
});

it('停止补写时丢弃迟到的总结，保留旧线程与原文', async () => {
    vi.mocked(safeFetchJson).mockImplementationOnce(async () => { stopWorldRun(id); return reply; });
    expect((await retry()).reason).toBe('stopped');
    expect((await DB.getWorld(id))!.threads).toEqual(world.threads);
    expect((await DB.getWorld(id))!.chapters?.length || 0).toBe(0);
});
