import { describe, expect, it } from 'vitest';
import type { CharacterProfile, Message } from '../types';
import { DB } from './db';
import { storyFloorArchived } from './storyTheaterMirrors';

it('真实陪伴只等已开宫殿的镜像接收人，关闭时核对可读月份，分支隔离', () => {
    const row = {timestamp: new Date(2026, 11, 1).getTime(), metadata:{theaterMirrorIds:{a:10,b:11,c:12}}} as Message;
    const real = {writesToCharacterMemory:true};
    const a = {id:'a',memoryPalaceEnabled:true}, b = {id:'b',memoryPalaceEnabled:true}, npc = {id:'c',memoryPalaceEnabled:false};
    expect(storyFloorArchived(row, real, [a,b,npc], () => 10)).toBe(false);
    expect(storyFloorArchived(row, real, [a,b,npc], () => 11)).toBe(true);
    expect(storyFloorArchived(row, real, [], () => 99)).toBe(false);
    expect(storyFloorArchived(row, real, [{...npc,hideBeforeMessageId:13}], () => 0)).toBe(false);
    expect(storyFloorArchived(row, real, [{...npc,hideBeforeMessageId:13, activeMemoryMonths:['2026-12']}], () => 0)).toBe(true);
    expect(storyFloorArchived(row, {...real,branch:{} as never}, [a], () => 99)).toBe(false);
    expect(storyFloorArchived(row, {writesToCharacterMemory:false}, [a], () => 99)).toBe(false);
});
import { storyGroupTopics, buildStoryActorRecallMessages, loadStoryActorContext, replaceStoryTheaterReply } from './storyTheaterReply';

it('只有末位成员携带公共盒也按同群演员共享，排除群外角色和缺席成员', () => {
    const actors = Array.from({length: 8}, (_, i) => ({id: String(i), name: '成员' + i}));
    const groups = [{id:'g', members: ['0','1','2','3','4','5','6','absent']}];
    const topics = storyGroupTopics();
    const card = {type:'group_topic_card', content:'群内约饭', metadata:{groupTopicBox:{groupId:'g',id:'b'}}} as unknown as Message;
    topics.collect('成员6', [card]);
    expect(topics.render(actors, groups)).toContain('成员0、成员1、成员2、成员3、成员4、成员5、成员6】');
    expect(topics.render(actors, [])).toContain('知情：成员6】');
    topics.collect('成员2', [card]);
    expect(topics.render(actors, groups).match(/群内约饭/g)).toHaveLength(1);
    expect(topics.render(actors, groups)).not.toContain('成员7');
});

it('多人陪伴按群与盒子合并相同原文，保留普通私聊、缺标识旧卡和版本差异', () => {
    const topics = storyGroupTopics();
    const card = (groupId: string, id: string, content: string) => ({
        type: 'group_topic_card', content, metadata: { groupTopicBox: { groupId, id } },
    } as unknown as Message);
    const chat = {type: 'text', content: '约饭'} as Message;
    const old = card('g', '', '旧卡');
    for (let i = 1; i <= 7; i++) {
        const rows = [chat, card('g', 'b', '约饭'), old];
        expect(topics.collect('成员'+i, rows)).toEqual([chat, old]);
        expect(rows).toHaveLength(3);
    }
    expect(topics.render().match(/约饭/g)).toHaveLength(1);
    expect(topics.render()).toContain('成员7');
    topics.collect('成员1', [card('g2','b','约饭'), card('g','b2','约饭'), card('g','b','改期')]);
    expect(topics.render().match(/约饭/g)).toHaveLength(3);
    expect(topics.render()).toContain('成员1】\n改期');
    expect(storyGroupTopics().render()).toBe('');
});

describe('剧情重写上下文和保存', () => {
    it('本剧情的用户/助手镜像都不回流，仍保留其他来源和剧情的可见原文', async () => {
        const char = { id: 'reroll-actor', contextRangeMode: 'manual', contextLimit: 20, contextRangePolicyVersion: 1 } as CharacterProfile;
        for (const [content, metadata] of [
            ['私聊', { source: 'chat' }],
            ['别的剧情', { source: 'story_theater_memory', theaterId: 'other' }],
            ['本轮输入', { source: 'story_theater_memory', theaterId: 'current' }],
            ['旧回复', { source: 'story_theater_memory', theaterId: 'current' }],
        ] as const) await DB.saveMessage({ charId: char.id, role: 'assistant', type: 'text', content, metadata });
        expect((await loadStoryActorContext(char, 'current', 20)).map(message => message.content)).toEqual(['私聊', '别的剧情']);
    });
    const seed = async (id: string): Promise<Message> => {
        const centralId = await DB.saveMessage({ charId: id, role: 'assistant', type: 'text', content: '旧回复' });
        const mirrorId = await DB.saveMessage({ charId: id + '-actor', role: 'assistant', type: 'text', content: '旧回复' });
        await DB.updateMessageMetadata(centralId, () => ({ theaterMirrorIds: { actor: mirrorId } }));
        return (await DB.getMessagesByCharId(id, true))[0];
    };
    it('虚构楼层重写不改旧镜像', async () => {
        const old = await seed('reroll-fiction');
        await replaceStoryTheaterReply(old, '虚构新回复', {}, [], { writesToCharacterMemory: false });
        expect((await DB.getMessagesByCharId(old.charId, true))[0].content).toBe('虚构新回复');
        expect((await DB.getMessagesByCharId(old.charId + '-actor', true))[0].content).toBe('旧回复');
    });
    it('成功后原位原子替换，中央正文和镜像不会多出一条', async () => {
        const old = await seed('reroll-save');
        await replaceStoryTheaterReply(old, '新回复', { theaterPromptTokens: 123 }, [], { writesToCharacterMemory: true });
        const rows = await DB.getMessagesByCharId(old.charId, true);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ id: old.id, content: '新回复', metadata: { theaterPromptTokens: 123 } });
        expect((await DB.getMessagesByCharId(old.charId + '-actor', true))[0].content).toBe('新回复');
    });
    it('任意镜像在请求期间被编辑，整个事务回滚保留用户修改和原正文', async () => {
        const old = await seed('reroll-conflict');
        const mirrorId = Number((old.metadata?.theaterMirrorIds as Record<string, number>).actor);
        await DB.updateMessage(mirrorId, '手动编辑');
        await expect(replaceStoryTheaterReply(old, '新回复', {}, [], { writesToCharacterMemory: true })).rejects.toThrow('已被修改');
        expect((await DB.getMessagesByCharId(old.charId, true))[0].content).toBe('旧回复');
        expect((await DB.getMessagesByCharId(old.charId + '-actor', true))[0].content).toBe('手动编辑');
    });
});

describe('剧情共享上下文与召回线索', () => {
 it('真实时间携带完整共享窗口；虚构模式仍尊重独立条数和用户断点', async () => {
  const char={id:'story-full-window',contextRangeMode:'manual',contextLimit:150,contextRangePolicyVersion:1} as CharacterProfile;
  for(let i=0;i<130;i++) await DB.saveMessage({charId:char.id,role:'user',type:'text',content:`消息${i}`});
  const all=await loadStoryActorContext(char,'scene');
  expect(all).toHaveLength(130);
  expect(await loadStoryActorContext(char,'scene',100)).toHaveLength(100);
  expect(await loadStoryActorContext({...char,contextUserStartMessageId:all[120].id},'scene')).toHaveLength(10);
  expect(await loadStoryActorContext(char,'scene',0)).toEqual([]);
 });
 it('当前剧情用户输入成为最新召回线索，保留私聊且不重复或改写原数组', () => {
  const old={id:1,role:'user',content:'旧私聊'} as Message;
  const fresh={id:2,role:'user',content:'现在剧情里找钥匙'} as Message;
  const carried=[old,fresh];
  const result=buildStoryActorRecallMessages(carried,[fresh]);
  expect(result).toEqual([old,fresh]);
  expect(carried).toEqual([old,fresh]);
  expect(buildStoryActorRecallMessages([old],[fresh]).at(-1)).toBe(fresh);
 });
});
