import { describe, expect, it } from 'vitest';
import { directorPreviewBubbles } from './streamPreview';
import { extractStreamingDirectorActions } from './parse';

describe('group director partial responses', () => {
    it('shows complete objects only and ignores other speakers and thoughts', () => {
        const line = { charId: 'a', content: '你好呀' };
        const partial = '<think>[{"charId":"a","content":"草稿"}]</think>['
            + JSON.stringify({ ...line, psyche: '内情' }) + ',{"charId":"b","content":"未完';
        expect(directorPreviewBubbles(partial, ['a'])).toEqual([{ charId: 'a', text: '你好呀' }]);
        expect(directorPreviewBubbles(partial, ['b'])).toEqual([]);
        const escaped = { charId: 'a', content: '"}]"' };
        expect(extractStreamingDirectorActions(JSON.stringify([escaped]))).toEqual([escaped]);
    });
    it('holds private, rich and action-only messages until dispatch', () => {
        for (const content of ['[[PRIVATE:私下\n第二行]]', '[[PRIVATE:未闭合', '[[SEND_EMOJI:笑]]',
            '<语音>测试</语音>', '[html]测试[/html]', '[[DIARY_START]]内容[[DIARY_END]]']) {
            expect(directorPreviewBubbles(JSON.stringify([{ charId: 'a', content }]), ['a'])).toEqual([]);
        }
    });
});
