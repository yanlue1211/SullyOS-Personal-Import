import { describe, it, expect } from 'vitest';
import type { CharacterProfile, Message } from '../../types';
import { cleanApiMessages } from '../promptMessageCleanup';
import { buildGroupHistoryBlock } from './prompts';
import { messageLogText } from './format';
import { directorPreviewBubbles } from './streamPreview';

describe('进模型的历史', () => {
    const chars = [{ id: 'a', name: '阿一' }, { id: 'b', name: '阿二' }] as CharacterProfile[];
    const msg = (id: number, charId: string, content: string, extra: Partial<Message> = {}): Message =>
        ({ id, charId, groupId: 'g', role: charId === 'user' ? 'user' : 'assistant', type: 'text', content, timestamp: Date.now() - 100 + id, ...extra } as Message);

    it('双语只取原文侧，语音照私聊带标签、带说话人；引用双语时引用头不带标记', () => {
        const history = buildGroupHistoryBlock([
            msg(1, 'a', 'こんにちは！\n%%BILINGUAL%%\n你好！'),
            msg(2, 'b', '<语音>Hey there</语音>\n<字幕>嘿</字幕>'),
            msg(3, 'user', '好呀', { replyTo: { id: 1, content: 'こんにちは！\n%%BILINGUAL%%\n你好！', name: '阿一' } }),
        ], chars, [], '用户', 3);
        expect(history.messages).toEqual([
            { role: 'assistant', content: '[刚刚] 阿一: こんにちは！' },
            { role: 'assistant', content: '[刚刚] 阿二: <语音>Hey there</语音>\n<字幕>嘿</字幕>' },
            { role: 'user', content: '[刚刚] [用户 引用了 阿一 说的「こんにちは！」，并回复了 ↓]\n用户: 好呀' },
        ]);
        // 和私聊同一口径：私聊历史经 cleanApiMessages 后也只剩原文
        expect(cleanApiMessages([{ role: 'assistant', content: 'こんにちは！\n%%BILINGUAL%%\n你好！' }])[0].content).toBe('こんにちは！');
        expect(history.text).not.toContain('%%BILINGUAL%%');
    });

    it('成员时间线和话题盒素材里的双语也只取原文', () => {
        expect(messageLogText(msg(1, 'a', 'Hi\n%%BILINGUAL%%\n嗨'))).toBe('Hi');
        expect(messageLogText(msg(2, 'a', '普通一句'))).toBe('普通一句');
    });
});

describe('标签不漏进预览、不串到别的成员', () => {
    it('导演模式：双语成员的标签不显示，也不落到别的成员身上', () => {
        const full = JSON.stringify([
            { charId: 'a', content: '<翻译><原文>Hi</原文><译文>嗨</译文></翻译>\n<语音>Hey</语音><字幕>嘿</字幕>' },
            { charId: 'b', content: '我说中文' },
        ]);
        expect(directorPreviewBubbles(full, ['a', 'b'])).toEqual([{ charId: 'b', text: '我说中文' }]);
    });
});
