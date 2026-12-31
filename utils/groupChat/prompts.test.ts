import { describe, it, expect } from 'vitest';
import {
    buildDirectorInstruction,
    buildEmojiContextStr,
    buildGroupHistoryBlock,
    buildRoundRobinInstruction,
    GROUP_HISTORY_GAP_THRESHOLD_MS,
    usesGroupHumanStyle,
} from './prompts';
import type { Message, CharacterProfile } from '../../types';

const char = (id: string, name: string): CharacterProfile => ({ id, name } as CharacterProfile);

const msg = (id: number, role: Message['role'], content: string, timestamp: number, charId = ''): Message =>
    ({ id, role, type: 'text', content, timestamp, charId } as Message);

describe('buildGroupHistoryBlock 时间跳变分隔行', () => {
    const chars = [char('c1', '小夏')];
    const base = Date.UTC(2026, 6, 1, 12, 0, 0);

    it('相邻消息隔得久时插一条"隔了约 N 天"的分隔行', () => {
        const msgs: Message[] = [
            msg(1, 'assistant', '在吗', base, 'c1'),
            // 3 天后用户回来发一句
            msg(2, 'user', '我回来了', base + 3 * 24 * 60 * 60 * 1000),
        ];
        const { text } = buildGroupHistoryBlock(msgs, chars, [], '用户');
        expect(text).toContain('约 3 天');
        expect(text).toContain('中间群里没人说话');
        // 分隔行应夹在两条消息之间
        expect(text.indexOf('小夏: 在吗')).toBeLessThan(text.indexOf('约 3 天'));
        expect(text.indexOf('约 3 天')).toBeLessThan(text.indexOf('用户: 我回来了'));
    });

    it('间隔在阈值以内不插分隔行', () => {
        const msgs: Message[] = [
            msg(1, 'assistant', '早', base, 'c1'),
            msg(2, 'user', '早呀', base + 60 * 1000),
        ];
        const { text } = buildGroupHistoryBlock(msgs, chars, [], '用户');
        expect(text).not.toContain('中间群里没人说话');
        expect(text).toContain('小夏: 早');
        expect(text).toMatch(/\[(?:刚刚|约 .+前)\] 小夏: 早/);
        expect(text).toContain('用户: 早呀');
    });

    it('阈值常量为 3 小时', () => {
        expect(GROUP_HISTORY_GAP_THRESHOLD_MS).toBe(3 * 60 * 60 * 1000);
    });
});

describe('buildGroupHistoryBlock 识图 API', () => {
    it('接入时使用文字描述，不再附带 image_url 原图', () => {
        const image = {
            ...msg(10, 'user', 'data:image/jpeg;base64,AAAA', Date.now()),
            type: 'image' as const,
            metadata: { visionDescription: '三个人在海边举着写有生日快乐的横幅。' },
        };
        const history = buildGroupHistoryBlock(
            [image],
            [char('c1', '小夏')],
            [],
            '用户',
            3,
            { useVisionDescriptions: true },
        );

        expect(history.text).toContain('[图片：三个人在海边举着写有生日快乐的横幅。]');
        expect(history.attachedImages).toEqual([]);
        expect(history.attachedImagesNote).toBe('');
        expect(history.text).not.toContain('data:image');
    });
});

describe('群聊中的 U 与关系连续性', () => {
    const history = { text: '用户: 今天大家聊什么？', attachedImages: [], attachedImagesNote: '' };

    it('导演模式坚持群像，但不会因切换场景重置角色与 U 的关系', () => {
        const prompt = buildDirectorInstruction(history, '无');

        expect(prompt).toContain('群像优先，不等于忽视用户');
        expect(prompt).toContain('U 还是 U');
        expect(prompt).toContain('关系不能因场景切换而重置');
        expect(prompt).toContain('不要自动全员跟队');
        expect(prompt).toContain('不要让所有人重复同一种态度');
    });

    it('轮询模式允许自然沉默，并要求成员从自己与 U 的关系出发', () => {
        const prompt = buildRoundRobinInstruction('小夏', history, '无');

        expect(prompt).toContain('只输出 `[[SKIP]]` 保持沉默');
        expect(prompt).toContain('U 还是 U');
        expect(prompt).toContain('不能因进入群聊就重置关系');
        expect(prompt).toContain('按你自己和 U 的关系反应');
    });
});

describe('群聊表情包名称不可省略', () => {
    it('导演和轮询都提示使用图库里的完整名称（角色本人也不例外）', () => {
        const list = buildEmojiContextStr(
            [{ name: '张真源表情包：无语', url: 'sticker-1', categoryId: 'people' }],
            [{ id: 'people', name: '成员表情' }],
            ['c1'],
        );
        expect(list).toContain('成员表情: [张真源表情包：无语]');
        const history = { text: '', attachedImages: [], attachedImagesNote: '' };
        for (const prompt of [
            buildDirectorInstruction(history, list),
            buildRoundRobinInstruction('张真源', history, list),
        ]) {
            expect(prompt).toContain('逐字复制表情库方括号内的**完整名称**');
            expect(prompt).toContain('[[SEND_EMOJI: 张真源表情包：无语]]');
            expect(prompt).toContain('[[SEND_EMOJI: 无语]]');
            expect(prompt).toContain('方括号外的分类名不写入命令');
        }
    });
});

describe('群聊口语短句约束', () => {
    it('导演与轮询复用同一条自然群聊节奏，不修改原输出协议', () => {
        const history = { text: '用户: 在干嘛', attachedImages: [], attachedImagesNote: '' };
        const director = buildDirectorInstruction(history, '无');
        const roundRobin = buildRoundRobinInstruction('小夏', history, '无');
        for (const prompt of [director, roundRobin]) {
            expect(prompt).toContain('【群聊线上打字：短句、口语】');
            expect(prompt).toContain('1—3 个短气泡');
            expect(prompt).toContain('5—15 个汉字');
            expect(prompt).toContain('不要写成书面汇报');
            expect(prompt).toContain('认真争论、倾诉或需要回答复杂问题时');
            expect(prompt).toContain('不要求增加整轮的 JSON 条目');
        }
        expect(director).toContain('### 输出格式 (JSON Array)');
        expect(director).toContain('1 到 6 条');
        expect(roundRobin).toContain('[[SKIP]]');
    });
});

describe('群独立拟人化开关', () => {
    const history = { text: '用户: 讨论模型', attachedImages: [], attachedImagesNote: '' };
    it('旧群默认开启，显式关闭与其他群独立', () => {
        expect(usesGroupHumanStyle()).toBe(true);
        expect(usesGroupHumanStyle({})).toBe(true);
        expect(usesGroupHumanStyle({ humanStyleEnabled: true })).toBe(true);
        expect(usesGroupHumanStyle({ humanStyleEnabled: false })).toBe(false);
        expect(buildDirectorInstruction(history, '无')).toBe(buildDirectorInstruction(history, '无', true));
        expect(buildRoundRobinInstruction('AI', history, '无')).toBe(buildRoundRobinInstruction('AI', history, '无', true));
    });
    it('关闭时移除短句和人类生活模拟，保留群聊协议与关系', () => {
        const director = buildDirectorInstruction(history, '无', false);
        const round = buildRoundRobinInstruction('AI', history, '无', false);
        for (const prompt of [director, round]) {
            for (const removed of ['【群聊线上打字：短句、口语】', '5—15 个汉字', '短句多发几条', '情绪要有层次', '参考后宫漫']) {
                expect(prompt).not.toContain(removed);
            }
            for (const kept of ['讨论模型', 'U 还是 U', '[[PRIVATE:', '[[SEND_EMOJI:', '[[QUOTE:', '[[GRAB_PACKET]]']) {
                expect(prompt).toContain(kept);
            }
            expect(prompt).toContain('不强制模拟人类身份或生活');
        }
        expect(director).toContain('JSON Array');
        expect(round).toContain('[[SKIP]]');
    });
});

it('keeps user and member visual descriptions with their authors without uploading images', () => {
    const now = Date.now();
    const history = buildGroupHistoryBlock([
        msg(1,'user','[[虚拟图片:雨后的窗户]]',now-2,'user'),
        msg(2,'assistant','[[虚拟视频:猫在打滚]]',now-1,'c1'),
    ],[char('c1','小夏')],[],'用户');
    expect(history.text).toContain('用户: [[虚拟图片:雨后的窗户]]');
    expect(history.text).toContain('小夏: [[虚拟视频:猫在打滚]]');
    expect(history.attachedImages).toEqual([]);
});
