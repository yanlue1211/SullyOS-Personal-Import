import { describe, expect, it } from 'vitest';
import type { GroupProfile, Message } from '../../types';
import {
    buildGroupTopicPrompt,
    buildGroupTopicContext,
    GROUP_TOPIC_HOT_ZONE,
    groupTopicPendingCount,
    makeGroupTopicBox,
    groupTopicDateRange,
    groupTopicSummaryText,
    planGroupTopicBatch,
    normalizeGroupTopicThreshold,
} from './topicBoxes';

const messages = (count: number): Message[] => Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    charId: i % 2 ? 'a' : 'user',
    groupId: 'g1',
    role: i % 2 ? 'assistant' : 'user',
    type: 'text',
    content: `消息${i + 1}`,
    timestamp: 1_700_000_000_000 + i,
}));

const group: GroupProfile = { id: 'g1', name: '测试群', members: ['a', 'b'], createdAt: 1 };

describe('群公共话题盒批处理', () => {
    it('始终保留最近 200 条，热区以前满 200 条后处理前 85%', () => {
        const all = messages(400);
        const plan = planGroupTopicBatch(all, 0, false);
        expect(GROUP_TOPIC_HOT_ZONE).toBe(200);
        expect(plan?.pendingCount).toBe(200);
        expect(plan?.messages).toHaveLength(170);
        expect(plan?.messages[0].id).toBe(1);
        expect(plan?.messages.at(-1)?.id).toBe(170);
    });

    it('各群可设自己的累计条数，旧群仍默认 200，手动始终能提前整理', () => {
        const all = messages(255);
        expect(planGroupTopicBatch(all, 0, false)).toBeNull();
        expect(planGroupTopicBatch(all, 0, false, 60)).toBeNull();
        expect(planGroupTopicBatch(all, 0, false, 50)?.messages).toHaveLength(47);
        expect(planGroupTopicBatch(all, 0, true, 500)?.messages).toHaveLength(55);
        expect(normalizeGroupTopicThreshold(undefined)).toBe(200);
        expect(normalizeGroupTopicThreshold('')).toBe(200);
        expect(normalizeGroupTopicThreshold('45')).toBe(45);
        expect(normalizeGroupTopicThreshold(1)).toBe(20);
        expect(normalizeGroupTopicThreshold(999)).toBe(500);
        expect(planGroupTopicBatch(messages(800), 0, false, 500)?.messages).toHaveLength(200);
    });

    it('公共游标推进后不会重复处理已经成盒的消息', () => {
        const all = messages(400);
        expect(groupTopicPendingCount(all, 120)).toBe(80);
        expect(planGroupTopicBatch(all, 120, false)).toBeNull();
        expect(planGroupTopicBatch(all, 120, true)?.messages[0].id).toBe(121);
    });

    it('话题盒上下文只包含共享总结，不展开旧原文', () => {
        const batch = messages(3);
        const box = makeGroupTopicBox(group, batch, '一起聊旅行', 'A和B商量了周末出行。');
        const text = buildGroupTopicContext({ ...group, topicBoxes: [box] });
        expect(text).toContain('公共话题盒');
        expect(text).toContain('一起聊旅行');
        expect(text).toContain('A和B商量了周末出行');
        expect(text).not.toContain('消息1');
    });

    it('内置总结提示词包含全体成员语义资料，不依赖私聊归档风格', () => {
        const chars: any[] = [
            { id: 'a', name: 'A', description: '冷静', systemPrompt: '说话简洁', worldview: '现代', writerPersona: '克制', refinedMemories: { core: '认识B' } },
            { id: 'b', name: 'B', description: '活泼', systemPrompt: '爱开玩笑', memories: [] },
        ];
        const prompt = buildGroupTopicPrompt(group, messages(2), chars, '用户');
        expect(prompt).toContain('全体成员资料');
        expect(prompt).toContain('说话简洁');
        expect(prompt).toContain('爱开玩笑');
        expect(prompt).toContain('客观视角');
    });
});

describe('话题盒的原始日期', () => {
    it('跨年原始聊天日期进入盒子、群上下文和私聊摘要，归档时间不冒充聊天时间', () => {
        const batch = messages(2).map((m,i)=>({...m,timestamp:new Date(2025,11,31+i,23).getTime()}));
        const box=makeGroupTopicBox(group,batch,'跨年','一起守岁。');
        expect(box.sourceDateRange).toBe('2025-12-31 至 2026-01-01');
        expect(groupTopicSummaryText(box)).toBe('聊天日期：2025-12-31 至 2026-01-01\n一起守岁。');
        expect(buildGroupTopicContext({...group,topicBoxes:[box]})).toContain(box.sourceDateRange!);
        expect(buildGroupTopicPrompt(group,batch,[],'用户')).toContain('2025');
    });
    it('同日不重复区间；无效或缺原日期不编造', () => {
        const time=new Date(2025,1,4).getTime();
        expect(groupTopicDateRange([time,time+60000])).toBe('2025-02-04');
        expect(groupTopicDateRange([])).toBeUndefined();
        expect(groupTopicDateRange([NaN])).toBeUndefined();
        expect(groupTopicSummaryText({summary:'旧摘要'})).toBe('旧摘要');
    });
});
